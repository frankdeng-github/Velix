import type { TileFrame } from '../types/velix';

export type RenderBackend = 'webgl2' | 'canvas2d';

/**
 * Decodes the zero-base64 binary IPC tile payload:
 * [width: u32 LE, height: u32 LE, elapsed_us: u32 LE, ...RGBA8 pixels]
 */
export function decodeTileResponse(buffer: ArrayBuffer): TileFrame {
  if (buffer.byteLength < 12) {
    throw new Error(`Invalid tile frame: expected >=12 bytes, got ${buffer.byteLength}`);
  }
  const view = new DataView(buffer);
  const width = view.getUint32(0, true);
  const height = view.getUint32(4, true);
  const elapsed_us = view.getUint32(8, true);
  const expectedBytes = 12 + width * height * 4;
  if (buffer.byteLength < expectedBytes) {
    throw new Error(
      `Truncated tile frame: expected ${expectedBytes} bytes for ${width}x${height}, got ${buffer.byteLength}`
    );
  }
  const rgba = new Uint8Array(buffer, 12, width * height * 4);
  return { width, height, elapsed_us, rgba };
}

interface LruEntry {
  key: string;
  texture: WebGLTexture | null;
  width: number;
  height: number;
  lastUsed: number;
}

/**
 * WebGL2 tile texture LRU compositor with automatic Canvas 2D fallback.
 */
export class TileRenderer {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly ctx2d: CanvasRenderingContext2D | null;
  private readonly backend: RenderBackend;
  private readonly maxCacheEntries: number;
  private readonly cache = new Map<string, LruEntry>();
  private tick = 0;

  constructor(canvas: HTMLCanvasElement, maxCacheEntries = 64) {
    this.maxCacheEntries = maxCacheEntries;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        preserveDrawingBuffer: false,
      });
    } catch {
      gl = null;
    }

    if (gl) {
      this.gl = gl;
      this.ctx2d = null;
      this.backend = 'webgl2';
    } else {
      this.gl = null;
      this.ctx2d = canvas.getContext('2d');
      this.backend = 'canvas2d';
    }
  }

  getBackend(): RenderBackend {
    return this.backend;
  }

  getCacheSize(): number {
    return this.cache.size;
  }

  uploadAndDrawTile(key: string, frame: TileFrame, dx = 0, dy = 0): void {
    this.tick += 1;
    if (this.backend === 'webgl2' && this.gl) {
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
      }
      return;
    }

    // Canvas 2D fallback path
    if (this.ctx2d) {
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
    }
    this.cache.clear();
  }
}
