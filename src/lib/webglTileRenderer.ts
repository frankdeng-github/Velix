import type { TileFrame } from '../types/velix';

export type RenderBackend = 'webgl2' | 'canvas2d';

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
  // Flip V for top-down PDFium RGBA8 buffers
  v_uv = vec2((a_pos.x + 1.0) * 0.5, 1.0 - (a_pos.y + 1.0) * 0.5);
}
`;

const FRAG_SRC = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
out vec4 fragColor;
void main() {
  fragColor = texture(u_tex, v_uv);
}
`;

/**
 * Decodes the zero-base64 binary IPC tile payload:
 * [width: u32 LE, height: u32 LE, elapsed_us: u32 LE, ...RGBA8 pixels]
 */
export function decodeTileResponse(
  buffer: ArrayBuffer | Uint8Array | number[]
): TileFrame {
  const bytes =
    buffer instanceof ArrayBuffer
      ? new Uint8Array(buffer)
      : buffer instanceof Uint8Array
        ? buffer
        : new Uint8Array(buffer);

  if (bytes.byteLength < 12) {
    throw new Error(`Invalid tile frame: expected >=12 bytes, got ${bytes.byteLength}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(0, true);
  const height = view.getUint32(4, true);
  const elapsed_us = view.getUint32(8, true);
  const expectedBytes = 12 + width * height * 4;
  if (bytes.byteLength < expectedBytes) {
    throw new Error(
      `Truncated tile frame: expected ${expectedBytes} bytes for ${width}x${height}, got ${bytes.byteLength}`
    );
  }
  const rgba = bytes.subarray(12, 12 + width * height * 4);
  return { width, height, elapsed_us, rgba };
}

interface LruEntry {
  key: string;
  texture: WebGLTexture | null;
  width: number;
  height: number;
  lastUsed: number;
}

function compileProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  if (!vs || !fs) return null;

  gl.shaderSource(vs, VERT_SRC);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  gl.shaderSource(fs, FRAG_SRC);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/**
 * WebGL2 fullscreen textured-quad tile LRU compositor with automatic Canvas 2D fallback.
 */
export class TileRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null;
  private readonly ctx2d: CanvasRenderingContext2D | null;
  private readonly backend: RenderBackend;
  private readonly program: WebGLProgram | null = null;
  private readonly quadBuffer: WebGLBuffer | null = null;
  private readonly maxCacheEntries: number;
  private readonly cache = new Map<string, LruEntry>();
  private tick = 0;

  constructor(
    canvas: HTMLCanvasElement,
    maxCacheEntries = 64,
    preferredBackend: 'auto' | 'canvas2d' = 'auto'
  ) {
    this.canvas = canvas;
    this.maxCacheEntries = maxCacheEntries;

    let gl: WebGL2RenderingContext | null = null;
    if (preferredBackend !== 'canvas2d') {
      try {
        gl = canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          preserveDrawingBuffer: false,
        });
      } catch {
        gl = null;
      }
    }

    if (gl) {
      const program = compileProgram(gl);
      if (program) {
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW
        );
        const posLoc = gl.getAttribLocation(program, 'a_pos');
        if (posLoc >= 0) {
          gl.enableVertexAttribArray(posLoc);
          gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
        }
        this.gl = gl;
        this.ctx2d = null;
        this.program = program;
        this.quadBuffer = buffer;
        this.backend = 'webgl2';
        return;
      }
    }

    this.gl = null;
    this.ctx2d = canvas.getContext('2d');
    this.backend = 'canvas2d';
  }

  getBackend(): RenderBackend {
    return this.backend;
  }

  getCacheSize(): number {
    return this.cache.size;
  }

  uploadAndDrawTile(key: string, frame: TileFrame, dx = 0, dy = 0): void {
    this.tick += 1;
    if (this.backend === 'webgl2' && this.gl && this.program) {
      let entry = this.cache.get(key);
      if (!entry) {
        this.evictIfNeeded();
        const texture = this.gl.createTexture();
        if (texture) {
          this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
          this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
          this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
          this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
          this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
          this.gl.texImage2D(
            this.gl.TEXTURE_2D,
            0,
            this.gl.RGBA,
            frame.width,
            frame.height,
            0,
            this.gl.RGBA,
            this.gl.UNSIGNED_BYTE,
            frame.rgba
          );
        }
        entry = {
          key,
          texture,
          width: frame.width,
          height: frame.height,
          lastUsed: this.tick,
        };
        this.cache.set(key, entry);
      } else {
        entry.lastUsed = this.tick;
        this.gl.bindTexture(this.gl.TEXTURE_2D, entry.texture);
      }

      if (this.canvas.width !== frame.width) this.canvas.width = frame.width;
      if (this.canvas.height !== frame.height) this.canvas.height = frame.height;
      this.gl.viewport(0, 0, frame.width, frame.height);
      this.gl.useProgram(this.program);
      this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
      return;
    }

    // Canvas 2D fallback path
    if (this.ctx2d) {
      if (this.canvas.width !== frame.width) this.canvas.width = frame.width;
      if (this.canvas.height !== frame.height) this.canvas.height = frame.height;
      const clamped = new Uint8ClampedArray(frame.rgba.length);
      clamped.set(frame.rgba);
      if (typeof ImageData !== 'undefined') {
        const img = new ImageData(clamped, frame.width, frame.height);
        this.ctx2d.putImageData(img, dx, dy);
      }
      this.evictIfNeeded();
      this.cache.set(key, {
        key,
        texture: null,
        width: frame.width,
        height: frame.height,
        lastUsed: this.tick,
      });
    }
  }

  private evictIfNeeded(): void {
    if (this.cache.size < this.maxCacheEntries) return;
    let oldestKey: string | null = null;
    let oldestTick = Infinity;
    for (const [k, v] of this.cache) {
      if (v.lastUsed < oldestTick) {
        oldestTick = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey !== null) {
      const entry = this.cache.get(oldestKey);
      if (entry?.texture && this.gl) {
        this.gl.deleteTexture(entry.texture);
      }
      this.cache.delete(oldestKey);
    }
  }

  dispose(): void {
    if (this.gl) {
      for (const entry of this.cache.values()) {
        if (entry.texture) this.gl.deleteTexture(entry.texture);
      }
      if (this.quadBuffer) this.gl.deleteBuffer(this.quadBuffer);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.cache.clear();
  }
}
