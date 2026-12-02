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
import { createPixelRenderer } from './render.js';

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
  const renderer = createPixelRenderer(canvas);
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

  // Try to move the grain in cell c one step "downhill".
  // k0/between pick between the two directions either side of gravity.
  function stepGrain(c, k0, between) {
    const g = grid[c];
    if (g < 0 || moved[g] === stamp) return;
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

  // A shuffled order for visiting cells along a row or column, so no side is
  // favoured. Each line starts at a random point in it.
  let lineOrder = new Int32Array(0);
  function shuffleLine(n) {
    if (lineOrder.length !== n) lineOrder = Int32Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = lineOrder[i];
      lineOrder[i] = lineOrder[j];
      lineOrder[j] = t;
    }
  }

  // One tick: sweep rows (or columns, when gravity is mostly sideways) starting
  // from the "downhill" side, so grains move into space already settled this
  // tick. angle: direction of gravity in degrees, clockwise from "right".
  function tick(angle) {
    stamp++;
    const octant = angle / 45;
    const k0 = Math.floor(octant);
    const between = octant - k0;
    const rad = (angle * Math.PI) / 180;
    const gx = Math.cos(rad);
    const gy = Math.sin(rad);
    if (Math.abs(gy) >= Math.abs(gx)) {
      shuffleLine(cols);
      for (let i = 0; i < rows; i++) {
        const row = (gy > 0 ? rows - 1 - i : i) * cols;
        const offset = Math.floor(Math.random() * cols);
        for (let j = 0; j < cols; j++) stepGrain(row + lineOrder[(j + offset) % cols], k0, between);
      }
    } else {
      shuffleLine(rows);
      for (let i = 0; i < cols; i++) {
        const x = gx > 0 ? cols - 1 - i : i;
        const offset = Math.floor(Math.random() * rows);
        for (let j = 0; j < rows; j++) stepGrain(lineOrder[(j + offset) % rows] * cols + x, k0, between);
      }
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
    const pixels = renderer.pixels;
    for (let c = 0; c < grid.length; c++) {
      const g = grid[c];
      pixels[c] = g >= 0 ? spec.colour(g) : wall[c] === 2 ? outlinePacked : bgPacked;
    }
    renderer.present();
  }

  return {
    resize(w, h, ratio, { cornerRadius = 0 } = {}) {
      cols = Math.floor(w / grain);
      rows = Math.floor(h / grain);
      renderer.resize(cols, rows, grain, ratio, w, h);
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
