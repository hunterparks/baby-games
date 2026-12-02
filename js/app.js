import { effects } from './effects/index.js';
import { motion, requestMotionPermission, debugInfo } from './motion.js';

const pager = document.getElementById('pager');
const dots = document.getElementById('dots');
const startButton = document.getElementById('start');
const debugEl = document.getElementById('debug');
const debug = new URLSearchParams(location.search).has('debug');

// ---- Pages ---------------------------------------------------------------

const pages = effects.map((effect) => {
  const section = document.createElement('section');
  section.className = 'page';
  section.setAttribute('aria-label', effect.title);
  const canvas = document.createElement('canvas');
  section.append(canvas);
  pager.append(section);

  const dot = document.createElement('span');
  dots.append(dot);

  const instance = effect.create(canvas, { motion });
  return { effect, section, canvas, instance, dot };
});

pager.classList.toggle('single', pages.length < 2);
dots.hidden = pages.length < 2;

// Only animate pages that are actually on screen (both neighbours mid-swipe).
// Worked out from the scroll position: IntersectionObserver also counts a page
// whose edge merely touches the screen, which would run it off screen.
function isOnScreen(index) {
  const w = pager.clientWidth || 1;
  return Math.abs(pager.scrollLeft - index * w) < w - 0.5;
}

let currentIndex = 0;
function updateCurrent() {
  const w = pager.clientWidth || 1;
  currentIndex = Math.max(0, Math.min(pages.length - 1, Math.round(pager.scrollLeft / w)));
  pages.forEach((p, i) => p.dot.classList.toggle('on', i === currentIndex));
}
pager.addEventListener('scroll', updateCurrent, { passive: true });
updateCurrent();

// ---- Sizing --------------------------------------------------------------

function resize() {
  const w = pager.clientWidth;
  const h = pager.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  for (const p of pages) {
    p.canvas.width = Math.round(w * dpr);
    p.canvas.height = Math.round(h * dpr);
    p.instance.resize(w, h, dpr, { cornerRadius: screenCornerRadius(w, h) });
  }
  // Stay on the same page across rotations
  pager.scrollLeft = currentIndex * w;
}

// When the page really reaches the physical screen corners, the display's
// rounded corners hide part of it, so effects can treat the walls as rounded.
function screenCornerRadius(w, h) {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  const fillsScreen =
    Math.max(w, h) >= Math.max(screen.width, screen.height) - 1 &&
    Math.min(w, h) >= Math.min(screen.width, screen.height) - 1;
  if (!(standalone || fillsScreen) || !navigator.maxTouchPoints) return 0;
  // Modern iPhones are ~47–62pt; err small so nothing is hidden for long.
  return 44;
}

new ResizeObserver(resize).observe(pager);
window.addEventListener('orientationchange', () => setTimeout(resize, 300));

// ---- Loop ----------------------------------------------------------------

let last = performance.now();
const stats = { frames: 0, work: 0, since: last, text: '' };
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 20);
  last = now;
  const start = performance.now();
  pages.forEach((p, i) => {
    if (isOnScreen(i)) p.instance.frame(dt);
  });
  if (debug) showStats(now, performance.now() - start);
  requestAnimationFrame(frame);
}

// ?debug: frame rate and JavaScript time per frame, averaged over half a second
function showStats(now, work) {
  stats.frames++;
  stats.work += work;
  if (now - stats.since >= 500) {
    const fps = (stats.frames * 1000) / (now - stats.since);
    stats.text = `fps ${fps.toFixed(0)}  js ${(stats.work / stats.frames).toFixed(1)}ms`;
    stats.frames = 0;
    stats.work = 0;
    stats.since = now;
  }
  debugEl.textContent = `${debugInfo()}\n${stats.text}`;
}
requestAnimationFrame((t) => {
  last = t;
  frame(t);
});

// ---- Start: motion permission + keep the screen awake --------------------

let wakeLock = null;
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    // Not supported or refused (e.g. low power mode) — nothing to do.
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && startButton.classList.contains('gone')) keepAwake();
});

startButton.addEventListener('click', () => {
  // Both calls must happen synchronously inside the tap for iOS to allow them.
  requestMotionPermission();
  keepAwake();
  startButton.classList.add('gone');
});

// ---- Block stray iOS gestures --------------------------------------------

for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault());
}
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

if (debug) debugEl.hidden = false;
