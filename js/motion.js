// Shared device-motion state.
//
// `motion.x` / `motion.y` is the gravity vector in *screen* coordinates
// (x right, y down) in units of g. It includes shakes, so jiggling the phone
// jostles things around. Effects just read it every frame.
//
// Sources, best first:
//   1. devicemotion.accelerationIncludingGravity (has shakes; sign convention
//      differs between iOS and other platforms, so it is calibrated against…)
//   2. deviceorientation beta/gamma (consistent everywhere, but no shakes)
//   3. Arrow keys (desktop testing)

const G = 9.80665;
const MAX_G = 3; // clamp violent shakes

const isIOS =
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);

export const motion = {
  x: 0,
  y: 1,
  source: 'none', // 'motion' | 'orientation' | 'keys' | 'none'
};

// accelerationIncludingGravity * sign = direction gravity pulls, in device coords.
// iOS reports it that way round; the spec (and Chrome/Android) report the reverse.
// Votes from deviceorientation correct this if a platform disagrees.
let signVotes = isIOS ? 4 : -4;
let orientGravity = null; // [x, y] device coords (y up), from deviceorientation
let lastMotionAt = 0;

function screenAngle() {
  // window.orientation is deprecated but is the most reliable value on older iOS
  if (typeof window.orientation === 'number') return window.orientation;
  return screen.orientation?.angle ?? 0;
}

// Device coords (x right, y up the screen in portrait) -> screen coords (x right, y down)
function setFromDevice(dx, dy, smoothing) {
  const a = (screenAngle() * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  let sx = dx * c - dy * s;
  let sy = -(dx * s + dy * c);
  const mag = Math.hypot(sx, sy);
  if (mag > MAX_G) {
    sx *= MAX_G / mag;
    sy *= MAX_G / mag;
  }
  motion.x += (sx - motion.x) * smoothing;
  motion.y += (sy - motion.y) * smoothing;
}

function onOrientation(e) {
  if (e.beta == null || e.gamma == null) return;
  const b = (e.beta * Math.PI) / 180;
  const g = (e.gamma * Math.PI) / 180;
  // Gravity (0,0,-1) rotated into the device frame (Z-X'-Y'' Euler angles)
  orientGravity = [Math.sin(g) * Math.cos(b), -Math.sin(b)];
  if (performance.now() - lastMotionAt > 500) {
    motion.source = 'orientation';
    setFromDevice(orientGravity[0], orientGravity[1], 0.35);
  }
}

function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || a.x == null || a.y == null) return;
  const ax = a.x / G;
  const ay = a.y / G;
  const az = (a.z ?? 0) / G;

  // Calibrate the sign while the phone is held still and clearly tilted.
  if (orientGravity) {
    const [ox, oy] = orientGravity;
    const still = Math.abs(Math.hypot(ax, ay, az) - 1) < 0.15;
    if (still && Math.hypot(ox, oy) > 0.5) {
      const dot = ax * ox + ay * oy;
      signVotes = Math.max(-20, Math.min(20, signVotes + Math.sign(dot)));
    }
  }

  const sign = signVotes >= 0 ? 1 : -1;
  lastMotionAt = performance.now();
  motion.source = 'motion';
  setFromDevice(ax * sign, ay * sign, 0.6);
}

window.addEventListener('devicemotion', onMotion);
window.addEventListener('deviceorientation', onOrientation);

// Desktop testing: arrow keys tilt the "phone".
const keys = new Set();
const keyDirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
window.addEventListener('keydown', (e) => {
  if (!keyDirs[e.key]) return;
  keys.add(e.key);
  updateKeys();
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.key);
  updateKeys();
});
function updateKeys() {
  if (motion.source === 'motion' || motion.source === 'orientation') return;
  let x = 0;
  let y = 0;
  for (const k of keys) {
    x += keyDirs[k][0];
    y += keyDirs[k][1];
  }
  if (!x && !y) y = 1;
  const m = Math.hypot(x, y);
  motion.x = x / m;
  motion.y = y / m;
  motion.source = 'keys';
}

export const needsPermission =
  typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';

// Must be called synchronously from a user gesture (tap) for iOS to show the prompt.
export function requestMotionPermission() {
  const requests = [];
  if (needsPermission) requests.push(DeviceMotionEvent.requestPermission());
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    requests.push(DeviceOrientationEvent.requestPermission());
  }
  return Promise.allSettled(requests).then((results) =>
    results.some((r) => r.status === 'fulfilled' && r.value === 'granted') || results.length === 0,
  );
}

export function debugInfo() {
  return `src ${motion.source}  sign ${signVotes}\ng  ${motion.x.toFixed(2)}, ${motion.y.toFixed(2)}\nangle ${screenAngle()}`;
}
