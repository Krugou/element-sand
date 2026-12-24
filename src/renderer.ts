import {
  EMBER, FIRE, OIL, SAND, SMOKE, STEAM, STONE, TYPE_COUNT, WATER, WOOD, type Simulation,
} from './simulation';

type RGB = readonly [number, number, number];

const BACKGROUND: RGB = [18, 19, 22];
const GLOW_SHIFT = 3;
const GLOW_CELL = 1 << GLOW_SHIFT;

// Pixels are packed as ABGR, the byte order of RGBA canvas data on little-endian devices.
const pack = (r: number, g: number, b: number) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

function gradient(stops: readonly RGB[], t: number): number {
  const p = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const k = Math.min(p | 0, stops.length - 2);
  const f = p - k;
  const mix = (c: 0 | 1 | 2) => Math.round(stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f);
  return pack(mix(0), mix(1), mix(2));
}

/** One colour per (type, variant). The variant is remaining life for burning things and gases, else shade. */
const palette = new Uint32Array(TYPE_COUNT * 256).fill(pack(...BACKGROUND));
const usesLife = new Uint8Array(TYPE_COUNT);

function ramp(type: number, stops: readonly RGB[], maxLife = 0): void {
  usesLife[type] = maxLife > 0 ? 1 : 0;
  for (let v = 0; v < 256; v++) {
    palette[type * 256 + v] = gradient(stops, v / (maxLife || 255));
  }
}

ramp(SAND, [[222, 178, 98], [240, 202, 124], [250, 220, 150]]);
ramp(WATER, [[48, 128, 218], [62, 146, 234]]);
ramp(STONE, [[104, 108, 117], [128, 132, 141]]);
ramp(WOOD, [[112, 72, 44], [142, 94, 58]]);
ramp(OIL, [[104, 74, 112], [124, 90, 130]]);
ramp(FIRE, [[150, 34, 20], [236, 84, 26], [255, 156, 44], [255, 226, 130]], 60);
ramp(EMBER, [[84, 28, 18], [196, 62, 24], [250, 122, 40]], 255);
ramp(STEAM, [BACKGROUND, [104, 124, 142], [172, 192, 208]], 255);
ramp(SMOKE, [BACKGROUND, [58, 58, 64], [86, 86, 92]], 180);

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly glowCtx: CanvasRenderingContext2D;
  private image!: ImageData;
  private pixels!: Uint32Array;
  private glowImage!: ImageData;
  private heat!: Float32Array;
  private blurred!: Float32Array;
  private wasGlowing = false;

  constructor(canvas: HTMLCanvasElement, glow: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.glowCtx = glow.getContext('2d')!;
  }

  resize(width: number, height: number, cell: number): void {
    const { canvas } = this.ctx;
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * cell}px`;
    canvas.style.height = `${height * cell}px`;
    this.image = this.ctx.createImageData(width, height);
    this.pixels = new Uint32Array(this.image.data.buffer);

    const gw = Math.ceil(width / GLOW_CELL);
    const gh = Math.ceil(height / GLOW_CELL);
    const glow = this.glowCtx.canvas;
    glow.width = gw;
    glow.height = gh;
    glow.style.width = `${gw * GLOW_CELL * cell}px`;
    glow.style.height = `${gh * GLOW_CELL * cell}px`;
    this.glowImage = this.glowCtx.createImageData(gw, gh);
    this.heat = new Float32Array(gw * gh);
    this.blurred = new Float32Array(gw * gh);
  }

  render(sim: Simulation): void {
    const { pixels, heat } = this;
    const { type, life, shade, width, height, stride } = sim;
    const gw = this.glowImage.width;
    let burning = false;
    heat.fill(0);
    let p = 0;
    for (let y = 0; y < height; y++) {
      let i = (y + 1) * stride + 1;
      const glowRow = (y >> GLOW_SHIFT) * gw;
      for (let x = 0; x < width; x++, i++, p++) {
        const t = type[i];
        pixels[p] = palette[(t << 8) | (usesLife[t] ? life[i] : shade[i])];
        if (t === FIRE || t === EMBER) {
          heat[glowRow + (x >> GLOW_SHIFT)]++;
          burning = true;
        }
      }
    }
    this.ctx.putImageData(this.image, 0, 0);
    if (burning || this.wasGlowing) this.renderGlow();
    this.wasGlowing = burning;
  }

  /** Warm halo: a tiny blurred heat map that the browser scales up smoothly. */
  private renderGlow(): void {
    const { width, height, data } = this.glowImage;
    this.blur(this.heat, this.blurred, width, height);
    this.blur(this.blurred, this.heat, width, height);
    for (let i = 0, o = 0; i < this.heat.length; i++, o += 4) {
      data[o] = 255;
      data[o + 1] = 122;
      data[o + 2] = 38;
      data[o + 3] = Math.min(72, this.heat[i] * 3.2);
    }
    this.glowCtx.putImageData(this.glowImage, 0, 0);
  }

  private blur(src: Float32Array, dst: Float32Array, w: number, h: number): void {
    for (let y = 0; y < h; y++) {
      const up = y > 0 ? -w : 0;
      const down = y < h - 1 ? w : 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const l = x > 0 ? -1 : 0;
        const r = x < w - 1 ? 1 : 0;
        dst[i] =
          (src[i] * 4 +
            (src[i + l] + src[i + r] + src[i + up] + src[i + down]) * 2 +
            src[i + up + l] + src[i + up + r] + src[i + down + l] + src[i + down + r]) / 16;
      }
    }
  }
}
