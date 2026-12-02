// Falling-sand engine shared by the sand effects.
//
// The screen is a grid of big 8-bit pixels; each cell is empty, holds one
// grain, or is wall. Every tick, each grain tries to move one cell in the
// direction of gravity, and if that's blocked, one cell diagonally, so grains
// pack with no gaps and pile into slopes. Gravity comes from the phone's tilt
// and can point any way.
//
// An effect supplies its own walls, starting grains and colour rules:
//
//   createSand(canvas, motion, {
//     grain,                    // CSS pixels per cell
//     dig,                      // true: fingers push grains aside
//     buildWalls({ cols, rows, cornerRadius }) -> Uint8Array
//                               // per cell: 0 open, 1 hidden wall, 2 visible wall
//     populate(world)           // place grains with world.addGrain(cell)
//     colour(g) -> packed RGBA  // colour of grain g (see pixel.js)
//     onMove(g, from, to)       // optional: grain g moved between cells
//     update(dt)                // optional: called once per frame
//   })

import { hexPacked } from './pixel.js';

const FALL_SPEED = 720; // CSS px per second when tilted by 1 g
const MAX_TILT = 3; // shakes beyond this many g don't speed things up further
const MIN_TILT = 0.12; // below this (phone lying flat) the sand stays put
const MAX_TICKS_PER_FRAME = 8;
const TOUCH_RADIUS = 36; // CSS px dug out around a finger

export const BG = '#040408';
const OUTLINE = '#2c2c48';

// The 8 neighbour directions, clockwise from "right", in screen coordinates
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
const ORDER_BUCKETS = 64; // gravity angles that get their own processing order

// Walls that keep grains out of cells hidden by the screen's rounded corners
export function cornerWalls({ cols, rows, grain, cornerRadius }) {
  const wall = new Uint8Array(cols * rows);
  if (!cornerRadius) return wall;
  const W = cols * grain;
  const H = rows * grain;
  const R = cornerRadius;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = (x + 0.5) * grain;
      const py = (y + 0.5) * grain;
      const dx = Math.max(R - px, 0, px - (W - R));
      const dy = Math.max(R - py, 0, py - (H - R));
      if (dx > 0 && dy > 0 && dx * dx + dy * dy > R * R) wall[y * cols + x] = 1;
    }
  }
  return wall;
}

export function createSand(canvas, motion, spec) {
  const { grain } = spec;
  const ctx = canvas.getContext('2d', { alpha: false });
  canvas.classList.add('pixelated');
  const bgPacked = hexPacked(BG);
  const outlinePacked = hexPacked(OUTLINE);
  const pointers = new Map();

  let cols = 0;
  let rows = 0;
  let grid = new Int32Array(0); // grain index per cell, or -1 when empty
  let wall = new Uint8Array(0);
  let finger = new Uint8Array(0); // cells under a finger this frame
  let moved = new Uint32Array(0); // tick stamp of each grain's last move
  let count = 0;
  let stamp = 0;
  let tickAccumulator = 0;
  let orders = new Map();
  let image = null;
  let pixels = null;

  const world = {
    get cols() {
      return cols;
    },
    get rows() {
      return rows;
    },
    get count() {
      return count;
    },
    isOpen: (c) => grid[c] < 0 && !wall[c],
    // Put a new grain in cell c; returns its index (0, 1, 2, …)
    addGrain(c) {
      const g = count++;
      if (g >= moved.length) {
        const grown = new Uint32Array(Math.max(256, moved.length * 2));
        grown.set(moved);
        moved = grown;
      }
      grid[c] = g;
      return g;
    },
  };

  const isFree = (c) => grid[c] < 0 && !wall[c] && !finger[c];

  function cellFree(x, y) {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return -1;
    const c = y * cols + x;
    return isFree(c) ? c : -1;
  }

  function moveGrain(from, to) {
    const g = grid[from];
    grid[to] = g;
    grid[from] = -1;
    moved[g] = stamp;
    spec.onMove?.(g, from, to);
  }

  // Cells sorted so those farthest "downhill" come first: a grain then always
  // moves into space that has already been settled this tick.
  function orderFor(angle) {
    const bucket = Math.round((angle / 360) * ORDER_BUCKETS) % ORDER_BUCKETS;
    let order = orders.get(bucket);
    if (order) return order;
    const a = (bucket / ORDER_BUCKETS) * Math.PI * 2;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const keys = new Float64Array(cols * rows);
    order = new Int32Array(cols * rows);
    for (let c = 0; c < order.length; c++) {
      order[c] = c;
      keys[c] = (c % cols) * ux + Math.floor(c / cols) * uy + Math.random() * 0.01;
    }
    order.sort((p, q) => keys[q] - keys[p]);
    orders.set(bucket, order);
    return order;
  }

  // angle: direction of gravity in degrees, clockwise from "right"
  function tick(angle) {
    stamp++;
    const octant = angle / 45;
    const k0 = Math.floor(octant);
    const between = octant - k0; // how far gravity sits towards the next direction
    const order = orderFor(angle);
    for (let o = 0; o < order.length; o++) {
      const c = order[o];
      const g = grid[c];
      if (g < 0 || moved[g] === stamp) continue;
      const x = c % cols;
      const y = (c - x) / cols;
      // Fall in one of the two directions either side of gravity, in proportion
      const k = (k0 + (Math.random() < between ? 1 : 0)) & 7;
      let to = cellFree(x + DX[k], y + DY[k]);
      if (to < 0) {
        // Blocked: slide diagonally, picking a side at random
        const s = Math.random() < 0.5 ? 1 : 7;
        to = cellFree(x + DX[(k + s) & 7], y + DY[(k + s) & 7]);
        if (to < 0) to = cellFree(x + DX[(k + 8 - s) & 7], y + DY[(k + 8 - s) & 7]);
      }
      if (to >= 0) moveGrain(c, to);
    }
  }

  // ---- Fingers dig holes ---------------------------------------------------

  function dig() {
    finger.fill(0);
    if (!pointers.size) return;
    stamp++;
    const r = TOUCH_RADIUS / grain;
    for (const p of pointers.values()) {
      const px = p.x / grain;
      const py = p.y / grain;
      const x0 = Math.max(0, Math.floor(px - r));
      const x1 = Math.min(cols - 1, Math.ceil(px + r));
      const y0 = Math.max(0, Math.floor(py - r));
      const y1 = Math.min(rows - 1, Math.ceil(py + r));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if ((x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2 <= r * r) finger[y * cols + x] = 1;
        }
      }
    }
    // Push every grain under a finger outwards to the nearest free cell
    for (let c = 0; c < finger.length; c++) {
      if (!finger[c] || grid[c] < 0) continue;
      const x = c % cols;
      const y = (c - x) / cols;
      let best = null;
      for (const p of pointers.values()) {
        const dx = x + 0.5 - p.x / grain;
        const dy = y + 0.5 - p.y / grain;
        const d = Math.hypot(dx, dy);
        if (!best || d < best.d) best = { dx, dy, d };
      }
      let ux = best.d > 0.01 ? best.dx / best.d : Math.random() - 0.5;
      let uy = best.d > 0.01 ? best.dy / best.d : Math.random() - 0.5;
      const m = Math.hypot(ux, uy);
      ux /= m;
      uy /= m;
      for (let t = 1; t < r * 4; t++) {
        const to = cellFree(Math.round(x + ux * t), Math.round(y + uy * t));
        if (to >= 0) {
          moveGrain(c, to);
          break;
        }
      }
    }
  }

  if (spec.dig) {
    const pointerPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    canvas.addEventListener('pointerdown', (e) => pointers.set(e.pointerId, pointerPos(e)));
    canvas.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pointerPos(e));
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
    }
  }

  // ---- Drawing -----------------------------------------------------------

  function draw() {
    for (let c = 0; c < grid.length; c++) {
      const g = grid[c];
      pixels[c] = g >= 0 ? spec.colour(g) : wall[c] === 2 ? outlinePacked : bgPacked;
    }
    ctx.putImageData(image, 0, 0);
  }

  return {
    resize(w, h, ratio, { cornerRadius = 0 } = {}) {
      // One canvas pixel per cell, scaled up by CSS and centred on
      // device-pixel boundaries. Any leftover (under one cell) is background.
      cols = Math.floor(w / grain);
      rows = Math.floor(h / grain);
      canvas.width = cols;
      canvas.height = rows;
      const snap = (v) => Math.round(v * ratio) / ratio;
      Object.assign(canvas.style, {
        width: `${cols * grain}px`,
        height: `${rows * grain}px`,
        left: `${snap((w - cols * grain) / 2)}px`,
        top: `${snap((h - rows * grain) / 2)}px`,
      });
      image = ctx.createImageData(cols, rows);
      pixels = new Uint32Array(image.data.buffer);
      orders = new Map();
      wall = spec.buildWalls({ cols, rows, grain, cornerRadius });
      grid = new Int32Array(cols * rows).fill(-1);
      finger = new Uint8Array(cols * rows);
      count = 0;
      spec.populate(world);
      draw();
    },

    frame(dt) {
      if (!cols || !rows) return;
      spec.update?.(dt);
      if (spec.dig) dig();
      const tilt = Math.hypot(motion.x, motion.y);
      if (tilt >= MIN_TILT) {
        const angle = ((Math.atan2(motion.y, motion.x) * 180) / Math.PI + 360) % 360;
        tickAccumulator += (dt * FALL_SPEED * Math.min(tilt, MAX_TILT)) / grain;
        let ticks = 0;
        while (tickAccumulator >= 1 && ticks < MAX_TICKS_PER_FRAME) {
          tick(angle);
          tickAccumulator -= 1;
          ticks++;
        }
        if (ticks === MAX_TICKS_PER_FRAME) tickAccumulator = 0;
      } else {
        tickAccumulator = 0;
      }
      draw();
    },
  };
}
