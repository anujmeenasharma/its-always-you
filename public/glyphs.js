// Draws the ASCII scene on the GPU: one point per character. `p` (0 to 1) shrinks
// the whole picture, still playing, into a single dot at the centre.
const VERT = `#version 300 es
precision highp float;
layout(location=0) in float glyph;
uniform vec2 res, grid, origin;
uniform float cell, p, levels, dotSize;
out float vGlyph;
out vec4 vColour;
out float vFill;

void main() {
  float id = float(gl_VertexID);
  vec2 at = vec2(mod(id, grid.x), floor(id / grid.x));
  vec2 mid = res * .5;
  vec2 from = origin + (at + .5) * vec2(cell, cell * 2.) - mid;

  float t = clamp(p / .8, 0., 1.);
  float e = t * t * t * (t * (t * 6. - 15.) + 10.);
  float core = min(res.x, res.y) * .45;
  float size = pow(mix(1., pow(dotSize / core, 1. / 1.4), e), 1.4);

  // A soft circle closes in, so any video ends up round, not rectangular.
  float iris = mix(length(res) * .75, core, smoothstep(0., .6, e));
  // Too small to read, the characters fill in and glow instead of fading.
  vFill = smoothstep(.2, .7, e);
  float alpha = (glyph < .5 ? vFill : 1.) * (1. - smoothstep(iris * .72, iris, length(from)));
  alpha *= 1. - smoothstep(.82, .9, p);

  float lum = glyph / (levels - 1.);
  vec3 col = lum < .5
    ? mix(vec3(.36, .11, .2), vec3(.88, .39, .52), lum * 2.)
    : mix(vec3(.88, .39, .52), vec3(1., .91, .92), lum * 2. - 1.);
  col = mix(col, vec3(1., .361, .525), smoothstep(.3, .85, e));

  vGlyph = glyph;
  vColour = vec4(col * alpha, alpha);
  gl_PointSize = max(cell * 2. * size, 2.);
  vec2 pos = mid + from * size;
  gl_Position = alpha <= 0. ? vec4(2., 2., 2., 1.) : vec4(pos / res * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D atlas;
uniform float levels;
in float vGlyph;
in vec4 vColour;
in float vFill;
out vec4 colour;
void main() {
  vec2 uv = vec2((floor(vGlyph + .5) + gl_PointCoord.x) / levels, gl_PointCoord.y);
  colour = vColour * mix(texture(atlas, uv).a, 1., vFill);
}`;

export function createGlyphs(canvas, font) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false });
  if (!gl) return null;

  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const u = Object.fromEntries(
    ["res", "grid", "origin", "cell", "p", "levels", "dotSize", "atlas"].map((n) => [n, gl.getUniformLocation(program, n)])
  );
  gl.uniform1i(u.atlas, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 1, gl.UNSIGNED_BYTE, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  let count = 0;
  let last = null;

  function atlas(ramp, cell) {
    // Drawn at twice the on-screen size, so the mipmap used at rest is exact.
    const px = Math.max(16, Math.min(128, Math.round(cell * 4)));
    const sheet = new OffscreenCanvas(px * ramp.length, px);
    const c = sheet.getContext("2d");
    c.font = `100px ${font}`;
    c.font = `${((px / 2) / c.measureText("M").width) * 100}px ${font}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#fff";
    [...ramp].forEach((ch, i) => c.fillText(ch, (i + 0.5) * px, px / 2));
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  return {
    // `dot` is the radius of the final dot in CSS pixels.
    layout(scene, dot) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = (canvas.width = Math.round(canvas.clientWidth * dpr));
      const h = (canvas.height = Math.round(canvas.clientHeight * dpr));
      const cell = Math.max(w / scene.cols, h / (scene.rows * 2)); // cover the screen
      gl.viewport(0, 0, w, h);
      gl.uniform2f(u.res, w, h);
      gl.uniform2f(u.grid, scene.cols, scene.rows);
      gl.uniform2f(u.origin, (w - cell * scene.cols) / 2, (h - cell * 2 * scene.rows) / 2);
      gl.uniform1f(u.cell, cell);
      gl.uniform1f(u.levels, scene.ramp.length);
      gl.uniform1f(u.dotSize, dot * dpr);
      atlas(scene.ramp, cell);
      count = scene.cols * scene.rows;
      last = null;
    },
    draw(frame, p) {
      if (frame !== last) gl.bufferData(gl.ARRAY_BUFFER, frame, gl.DYNAMIC_DRAW);
      last = frame;
      gl.uniform1f(u.p, p);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, count);
    },
  };
}
