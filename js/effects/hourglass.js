// Hourglass: sand starts in the top bulb, all one colour, and trickles
// through the neck. Grains that pass through the neck change to a new colour,
// the same for every grain on that pass. Flip the phone and grains flowing back
// through change to yet another colour; grains that never went through the
// neck keep whatever colour they had.

import { createSand } from '../sand.js';
import { huePacked } from '../pixel.js';

const GRAIN = 6; // CSS pixels per grain
const NECK = 2; // neck width in cells
const NECK_LENGTH = 4; // rows of straight neck
const SHOULDER = 10; // radius (cells) rounding the bulbs' outer ends
const FILL = 0.7; // share of the top bulb filled with sand at the start
const FLIP_TILT = 0.35; // g along the hourglass needed to count as flipped
const MIN_HUE_GAP = 60; // new colours differ from recent ones by at least this

export default {
  id: 'hourglass',
  title: 'Hourglass',
  create,
};

function create(canvas, { motion }) {
  let hue = new Float32Array(0);
  let neckRow = 0; // first row of the bottom half
  let cols = 0;
  let flow = 0; // +1 sand falling down the screen, -1 falling up
  const passHue = { 1: 0, '-1': 0 }; // colour for grains crossing in each direction
  let recent = [];

  function newHue() {
    let h;
    let tries = 0;
    do {
      h = Math.random() * 360;
      tries++;
    } while (tries < 50 && recent.some((r) => Math.abs(((h - r + 540) % 360) - 180) < MIN_HUE_GAP));
    recent = [h, ...recent].slice(0, 3);
    return h;
  }

  // Sand changes direction: grains crossing that way get a brand new colour.
  function setFlow(direction) {
    flow = direction;
    passHue[direction] = newHue();
  }

  return createSand(canvas, motion, {
    grain: GRAIN,
    dig: false,

    // The hourglass outline: two bulbs joined by a narrow neck. The sides
    // never get steeper than one cell sideways per row, so sand can always
    // slide down them into the neck.
    buildWalls({ cols: c, rows }) {
      cols = c;
      neckRow = Math.floor(rows / 2);
      const wall = new Uint8Array(cols * rows).fill(1);
      const axis = Math.floor((cols - NECK) / 2) + NECK / 2;
      const neckHalf = NECK / 2;
      // Widest the bulbs get, leaving at least one wall column on each side
      const maxHalf = Math.min(axis - 1.5, cols - 1.5 - axis);
      const halfHeight = rows / 2 - 1;
      const funnel = Math.min(halfHeight - SHOULDER, 1.6 * (maxHalf - neckHalf));

      for (let y = 1; y < rows - 1; y++) {
        const d = Math.abs(y + 0.5 - rows / 2);
        const t = Math.min(1, Math.max(0, d - NECK_LENGTH / 2) / funnel);
        let half = neckHalf + (maxHalf - neckHalf) * t * t * (3 - 2 * t);
        const toEnd = halfHeight - d;
        if (toEnd < SHOULDER) half -= SHOULDER - Math.sqrt(SHOULDER ** 2 - (SHOULDER - toEnd) ** 2);
        for (let x = 0; x < cols; x++) {
          if (Math.abs(x + 0.5 - axis) <= half) wall[y * cols + x] = 0;
        }
      }

      // Wall cells touching the inside are drawn as the glass outline
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const c0 = y * cols + x;
          if (!wall[c0]) continue;
          for (let dy = -1; dy <= 1 && wall[c0] === 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !wall[ny * cols + nx]) {
                wall[c0] = 2;
                break;
              }
            }
          }
        }
      }
      return wall;
    },

    // Fill the top bulb from the neck upwards, all in one colour.
    populate(world) {
      const top = [];
      for (let y = neckRow - 1; y >= 0; y--) {
        for (let x = 0; x < world.cols; x++) {
          const c = y * world.cols + x;
          if (world.isOpen(c)) top.push(c);
        }
      }
      const count = Math.round(top.length * FILL);
      recent = [];
      const start = newHue();
      hue = new Float32Array(count).fill(start);
      for (let i = 0; i < count; i++) world.addGrain(top[i]);
      setFlow(motion.y < 0 ? -1 : 1);
    },

    colour: (g) => huePacked(hue[g]),

    // Grains crossing the middle of the neck take on the colour of this pass
    onMove(g, from, to) {
      const fromBottom = from >= neckRow * cols;
      const toBottom = to >= neckRow * cols;
      if (fromBottom !== toBottom) hue[g] = passHue[toBottom ? 1 : -1];
    },

    update() {
      if (motion.y > FLIP_TILT && flow !== 1) setFlow(1);
      else if (motion.y < -FLIP_TILT && flow !== -1) setFlow(-1);
    },
  });
}
