// Display filters (SovEmu's docs/DISPLAY_FILTERS.md), one per system, chosen in the in-game menu
// or the account menu and kept on the server.
//
// Sharp and Smooth are the video element itself, scaled by the browser (`.pixelated` for sharp):
// no upload per frame, and the frame on screen is the one the latency meter times. The others are
// drawn on a WebGL canvas over the (then invisible) video element, which keeps decoding and
// playing audio: each new frame is uploaded as a texture and drawn once through the filter's
// program, `display-filters.glsl` (a copy of SovEmu's docs/display-filters.glsl, kept identical),
// compiled the first time the filter is chosen.

import SHADER from "./display-filters.glsl?raw";
import type { Enum } from "./gql";

export type FilterMode = Enum<"DisplayFilter">;

/** Every filter, in the order and with the labels every client shows. */
export const FILTERS: { mode: FilterMode; label: string }[] = [
  { mode: "SHARP", label: "Sharp pixels" },
  { mode: "SMOOTH", label: "Smooth" },
  { mode: "SCANLINES", label: "Scanlines" },
  { mode: "CRT", label: "CRT" },
  { mode: "LCD", label: "Handheld LCD" },
  { mode: "COMPOSITE", label: "Composite" },
];

/** The filter's number in the shader (`#define FILTER n`). */
const NUMBER: Record<FilterMode, number> = { SHARP: 0, SMOOTH: 1, SCANLINES: 2, CRT: 3, LCD: 4, COMPOSITE: 5 };

/** A filter as the server named it, or Sharp for one this build does not know. */
export function filterMode(value: string | null | undefined): FilterMode {
  return FILTERS.some((f) => f.mode === value) ? (value as FilterMode) : "SHARP";
}

export function filterLabel(mode: FilterMode): string {
  return FILTERS.find((f) => f.mode === mode)?.label ?? "Sharp pixels";
}

/** The systems the account menu's Display filters lists: those with games, and any with a
 *  filter of its own (its games may come back). */
export function displayFilterSystems<S extends { id: string; gameCount: number }>(
  systems: S[],
  list: { system: string; filter: string }[],
): S[] {
  return systems.filter((s) => s.gameCount > 0 || systemFilter(list, s.id) !== "SHARP");
}

/** The filter chosen for a system in the server's list (`displayFilters`): Sharp if none. */
export function systemFilter(list: { system: string; filter: string }[], system: string): FilterMode {
  return filterMode(list.find((f) => f.system === system)?.filter);
}

/** The server's list after choosing `mode` for `system`: Sharp is no entry, as the server keeps it. */
export function withFilter<T extends { system: string; filter: string }>(
  list: T[],
  system: string,
  mode: FilterMode,
): { system: string; filter: FilterMode }[] {
  const others = list
    .filter((f) => f.system !== system)
    .map((f) => ({ system: f.system, filter: filterMode(f.filter) }));
  return mode === "SHARP"
    ? others
    : [...others, { system, filter: mode }].sort((a, b) => a.system.localeCompare(b.system));
}

/** Whether a filter needs the canvas: anything the video element cannot draw by itself. */
export function drawnOnCanvas(mode: FilterMode): boolean {
  return mode !== "SHARP" && mode !== "SMOOTH";
}

const VERTEX = `
attribute vec2 pos;
varying vec2 uv;
void main() {
  uv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

/** A filter's whole fragment shader: what the reference expects above it, then it. */
export function fragmentShader(mode: FilterMode): string {
  return `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
#define FILTER ${NUMBER[mode]}
uniform sampler2D tex;
uniform vec2 sourceSize;
uniform vec2 outputSize;
varying vec2 uv;
vec3 frame(vec2 p) { return texture2D(tex, p).rgb; }
${SHADER}
void main() { gl_FragColor = vec4(clamp(filtered(), 0.0, 1.0), 1.0); }
`;
}

type Program = {
  program: WebGLProgram;
  sourceSize: WebGLUniformLocation | null;
  outputSize: WebGLUniformLocation | null;
};

export class VideoFilter {
  private gl: WebGLRenderingContext | null;
  private texture: WebGLTexture | null = null;
  private programs = new Map<FilterMode, Program | null>();
  private mode: FilterMode = "SHARP";
  private running = false;
  /** The size, in CSS pixels, to draw the picture at, centred on the canvas; null for its own. */
  private drawnSize: { width: number; height: number } | null = null;

  /**
   * `always`: every filter on the canvas, Sharp and Smooth too, through the reference shader:
   * a preview of the paused game, whose video element is not on screen there.
   */
  constructor(
    private readonly video: HTMLVideoElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly always = false,
  ) {
    this.gl = canvas.getContext("webgl", { alpha: false, antialias: false, desynchronized: true });
    if (this.gl) this.setup(this.gl);
  }

  /** Whether the canvas is what shows: a filter the video element cannot draw, and WebGL for it. */
  get active(): boolean {
    return (this.always || drawnOnCanvas(this.mode)) && this.program() !== null;
  }

  /** Whether the video element, when it shows, scales with sharp pixels. */
  get pixelated(): boolean {
    return this.mode !== "SMOOTH";
  }

  setMode(mode: FilterMode) {
    this.mode = mode;
    // Drawn again at once: a paused game sends no frames, and its menu stays open over it.
    if (this.running && this.active) this.draw();
  }

  /**
   * Draws the picture as though the canvas were `width` × `height` CSS pixels, centred on it,
   * its edges cutting the rest: a preview showing the middle of the picture at the size the game
   * is drawn, where scanlines and masks look as they will. Null for the canvas's own size.
   */
  setDrawnSize(size: { width: number; height: number } | null) {
    this.drawnSize = size;
  }

  /** Draws the video's current frame now (a paused game's, for a preview). */
  drawNow() {
    if (this.active) this.draw();
  }

  start() {
    if (!this.gl || this.running) return;
    this.running = true;
    const video = this.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    const draw = () => {
      if (!this.running) return;
      if (this.active) this.draw();
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(draw);
      else requestAnimationFrame(draw);
    };
    draw();
  }

  stop() {
    this.running = false;
  }

  private setup(gl: WebGLRenderingContext) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    // Linear: every filter places its own reads, and blends with the GPU's bilinear filtering.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** The current filter's program, compiled the first time it is asked for; null if it fails. */
  private program(): Program | null {
    const gl = this.gl;
    if (!gl) return null;
    const known = this.programs.get(this.mode);
    if (known !== undefined) return known;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vertex = compile(gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentShader(this.mode));
    const program = gl.createProgram();
    let made: Program | null = null;
    if (vertex && fragment && program) {
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.bindAttribLocation(program, 0, "pos");
      gl.linkProgram(program);
      if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
        made = {
          program,
          sourceSize: gl.getUniformLocation(program, "sourceSize"),
          outputSize: gl.getUniformLocation(program, "outputSize"),
        };
      }
    }
    this.programs.set(this.mode, made);
    return made;
  }

  private draw() {
    const gl = this.gl;
    const { videoWidth: vw, videoHeight: vh } = this.video;
    const program = this.program();
    if (!gl || !program || !vw || !vh) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook.
    gl.useProgram(program.program);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const [x, y, dw, dh] = viewport(w, h, this.drawnSize, dpr);
    gl.viewport(x, y, dw, dh);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.video);
    gl.uniform2f(program.sourceSize, vw, vh);
    gl.uniform2f(program.outputSize, dw, dh);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

/**
 * Where a picture is drawn on a `width` × `height` (device pixel) canvas: all of it, or, given a
 * drawn size in CSS pixels, that size centred on it, as `[x, y, width, height]`.
 */
export function viewport(
  width: number,
  height: number,
  drawn: { width: number; height: number } | null,
  dpr: number,
): [number, number, number, number] {
  if (!drawn || drawn.width <= 0 || drawn.height <= 0) return [0, 0, width, height];
  const w = Math.round(drawn.width * dpr);
  const h = Math.round(drawn.height * dpr);
  return [Math.round((width - w) / 2), Math.round((height - h) / 2), w, h];
}
