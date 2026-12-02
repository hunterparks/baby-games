# Baby Games

Full-screen, tilt-to-play visual toys for a baby, built for iPhone Safari.
The site is static and runs entirely on the phone. There is no build step and there are no dependencies.

Live at <https://games.gloriaparks.com> (GitHub Pages, served from the repo root of `main`).

## Effects

Swipe left or right to switch between effects.

1. **Atoms**: 8-bit falling sand. Each grain is one flat pixel on a grid, so grains pack together with no gaps. The sand pours whichever way the phone is tipped and forms slopes as it piles up. Tilting further makes it flow faster, and when the phone lies flat it stays put. Every grain slowly cycles through the rainbow, and moving grains cycle faster. A finger digs into the sand.
2. **Hourglass**: an 8-bit hourglass. The sand starts in the top bulb, all one colour, and trickles through the neck. Every grain that passes through the neck changes to a new colour, the same for the whole pass. Flip the phone and grains flowing back through change to another new colour. Grains that never passed through keep their colour.

## Using it on an iPhone

- Tap **tap to play** once per visit. iOS only lets a page read the motion sensors after a tap, and asks for permission the first time.
- For the most screen space, use **Share → Add to Home Screen**. Launched from there, the page draws edge to edge under the status bar with no Safari toolbars.
- Turn on **Guided Access** (Settings → Accessibility → Guided Access, then triple-click the side button) to keep little hands inside the app.
- Turn on **Portrait Orientation Lock** in Control Center so the screen doesn't rotate mid-play.
- The page asks the phone to stay awake while it is open. Low Power Mode can override this.

## Developing

Serve the folder with any static server:

```sh
python3 -m http.server 8000
```

Motion sensors only work over HTTPS, so test tilt on a real phone using the deployed site or an HTTPS tunnel. On a desktop, the arrow keys tilt the "phone". Add `?debug` to the URL to show the gravity vector, the sensor source and the frame rate.

### Adding an effect

Create `js/effects/<name>.js` exporting `{ id, title, create(canvas, { motion }) }`, then add it to the list in `js/effects/index.js`. `create` returns:

- `resize(width, height, dpr, { cornerRadius })`: sizes are in CSS pixels. The canvas has already been resized to device pixels. An effect may resize it again, for example to a low-resolution canvas with the `pixelated` class.
- `frame(dt)`: called every animation frame while the page is on screen.

`motion.x` and `motion.y` give gravity in screen coordinates (y points down), measured in g. Shakes are included.

Sand effects can use the shared falling-sand engine in `js/sand.js`. The effect supplies the walls, the starting grains and the colour rules, and the engine handles gravity, movement, digging and drawing. Both existing effects show how. `js/pixel.js` has the neon colour helpers.
