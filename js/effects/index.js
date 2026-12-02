// Every effect is one page in the swipeable pager, in this order.
//
// An effect module exports { id, title, create(canvas, { motion }) } where
// create returns { resize(width, height, dpr, { cornerRadius }), frame(dt) }.
// The canvas is already sized in device pixels before resize() is called.

import atoms from './atoms.js';
import hourglass from './hourglass.js';

export const effects = [atoms, hourglass];
