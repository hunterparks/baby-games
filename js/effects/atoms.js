// Atoms: falling sand that fills the whole screen. Grains pour whichever way
// the phone is tipped. Every grain slowly drifts around the colour wheel, and
// grains that are on the move cycle through it faster. A finger digs into the
// sand.

import { createSand, cornerWalls } from '../sand.js';
import { huePacked } from '../pixel.js';

const GRAIN = 6; // CSS pixels per grain
const FILL = 0.25; // share of the screen filled with sand

const HUE_DRIFT = 8; // degrees per second, always
const HEAT_PER_MOVE = 6; // extra deg/s each time a grain moves
const HEAT_MAX = 720; // fastest colour cycling, deg/s
const HEAT_DECAY = 2; // how quickly the extra speed fades (per second)

export default {
  id: 'atoms',
  title: 'Atoms',
  create,
};

function create(canvas, { motion }) {
  let hue = new Float32Array(0);
  let heat = new Float32Array(0);

  return createSand(canvas, motion, {
    grain: GRAIN,
    dig: true,
    buildWalls: cornerWalls,

    // Scatter grains across the screen; they pour down once play starts.
    populate(world) {
      const cells = world.cols * world.rows;
      let open = 0;
      for (let c = 0; c < cells; c++) if (world.isOpen(c)) open++;
      const count = Math.round(open * FILL);
      const oldHue = hue;
      hue = new Float32Array(count);
      heat = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        let c;
        do c = Math.floor(Math.random() * cells);
        while (!world.isOpen(c));
        const g = world.addGrain(c);
        hue[g] = g < oldHue.length ? oldHue[g] : Math.random() * 360;
      }
    },

    colour: (g) => huePacked(hue[g]),

    onMove(g) {
      heat[g] = Math.min(HEAT_MAX, heat[g] + HEAT_PER_MOVE);
    },

    update(dt) {
      const decay = Math.exp(-HEAT_DECAY * dt);
      for (let g = 0; g < hue.length; g++) {
        hue[g] = (hue[g] + (HUE_DRIFT + heat[g]) * dt) % 360;
        heat[g] *= decay;
      }
    },
  });
}
