// Draws a small grid of pixels (one per cell) blown up to fill the screen with
// hard edges. Uses WebGL so the GPU does the scaling; falls back to a 2D canvas
// scaled by CSS if WebGL isn't available.
//
//   const r = createPixelRenderer(canvas);
//   r.resize(cols, rows, cellSize, dpr, width, height);
//   r.pixels[cell] = packedRGBA; …
//   r.present();

export function createPixelRenderer(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
  });
  return gl ? webglRenderer(canvas, gl) : canvasRenderer(canvas);
}

// Centre the grid on the page, on device-pixel boundaries. Any leftover
// (under one cell) shows the page background.
function place(canvas, cols, rows, cell, ratio, w, h) {
  const snap = (v) => Math.round(v * ratio) / ratio;
  Object.assign(canvas.style, {
    position: 'absolute',
    width: `${cols * cell}px`,
    height: `${rows * cell}px`,
    left: `${snap((w - cols * cell) / 2)}px`,
    top: `${snap((h - rows * cell) / 2)}px`,
  });
}

const VERTEX = `
attribute vec2 p;
varying vec2 uv;
void main() {
  uv = vec2(p.x + 1.0, 1.0 - p.y) * 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 uv;
uniform sampler2D grid;
void main() {
  gl_FragColor = texture2D(grid, uv);
}`;

function webglRenderer(canvas, gl) {
  let cols = 0;
  let rows = 0;
  let bytes = new Uint8Array(0);
  let texture = null;
  let lost = false;

  function setup() {
    const shader = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (cols && rows) allocate();
  }

  function allocate() {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  // iOS can drop WebGL contexts (e.g. under memory pressure); rebuild after.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    setup();
  });

  setup();

  const renderer = {
    pixels: new Uint32Array(0),
    resize(c, r, cell, ratio, w, h) {
      cols = c;
      rows = r;
      canvas.width = Math.round(cols * cell * ratio);
      canvas.height = Math.round(rows * cell * ratio);
      place(canvas, cols, rows, cell, ratio, w, h);
      renderer.pixels = new Uint32Array(cols * rows);
      bytes = new Uint8Array(renderer.pixels.buffer);
      if (!lost) allocate();
    },
    present() {
      if (lost || !cols) return;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
  return renderer;
}

function canvasRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  canvas.classList.add('pixelated');
  let image = null;
  const renderer = {
    pixels: new Uint32Array(0),
    resize(cols, rows, cell, ratio, w, h) {
      canvas.width = cols;
      canvas.height = rows;
      place(canvas, cols, rows, cell, ratio, w, h);
      image = ctx.createImageData(cols, rows);
      renderer.pixels = new Uint32Array(image.data.buffer);
    },
    present() {
      if (image) ctx.putImageData(image, 0, 0);
    },
  };
  return renderer;
}
