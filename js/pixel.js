// Shared 8-bit colour helpers.

// Neon: fully saturated colours. Blues and purples look dim at the same
// lightness as yellows and greens, so they get lifted a little.
export const SATURATION = 1;
const lightness = (h) => 0.55 + 0.1 * Math.max(0, Math.cos(((h - 250) * Math.PI) / 180));

function hslRGB(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return [f(0), f(8), f(4)];
}

// Hues snap to HUE_STEPS steps around the wheel (5° each, which looks smooth).
const HUE_STEPS = 72;

// Packed RGBA (for a Uint32Array view of ImageData, little-endian) per hue step
const packed = new Uint32Array(HUE_STEPS);
for (let i = 0; i < HUE_STEPS; i++) {
  const [r, g, b] = hslRGB((i * 360) / HUE_STEPS, SATURATION, lightness((i * 360) / HUE_STEPS));
  packed[i] = (255 << 24) | (b << 16) | (g << 8) | r;
}

// A flat colour for a hue in degrees, packed for writing straight into ImageData.
export function huePacked(hue) {
  return packed[((Math.round((hue / 360) * HUE_STEPS) % HUE_STEPS) + HUE_STEPS) % HUE_STEPS];
}

// Pack a #rrggbb colour the same way.
export function hexPacked(hex) {
  const n = parseInt(hex.slice(1), 16);
  return ((255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
}
