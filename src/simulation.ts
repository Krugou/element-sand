export const EMPTY = 0;
export const SAND = 1;
export const WATER = 2;
export const STONE = 3;
export const WOOD = 4;
export const FIRE = 5;
export const OIL = 6;
export const STEAM = 7;
export const SMOKE = 8;
/** Burning wood: stays in place, glows and throws off flames. */
export const EMBER = 9;
/** Invisible frame around the grid, so neighbour lookups need no bounds checks. */
const BORDER = 10;
export const TYPE_COUNT = 11;

const MAX_FALL = 32;

// xorshift32: much cheaper than Math.random in the hot loop.
let seed = (Math.random() * 0xffffffff) | 1;
function rnd(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
}

const isGas = (t: number) => t === FIRE || t === STEAM || t === SMOKE;
const isLiquid = (t: number) => t === WATER || t === OIL;

export class Simulation {
  readonly width: number;
  readonly height: number;
  /** Row length including the border. */
  readonly stride: number;
  readonly type: Uint8Array;
  /** Remaining life for fire, embers and gases; fall speed for everything that falls. */
  readonly life: Uint8Array;
  /** Per-grain colour variation. The lowest bit is a liquid's flow direction. */
  readonly shade: Uint8Array;
  private readonly moved: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.stride = width + 2;
    const size = this.stride * (height + 2);
    this.type = new Uint8Array(size);
    this.life = new Uint8Array(size);
    this.shade = new Uint8Array(size);
    this.moved = new Uint8Array(size);
    this.clear();
  }

  index(x: number, y: number): number {
    return (y + 1) * this.stride + x + 1;
  }

  clear(): void {
    const { type, stride, height } = this;
    type.fill(BORDER);
    for (let y = 1; y <= height; y++) {
      type.fill(EMPTY, y * stride + 1, (y + 1) * stride - 1);
    }
  }

  /** Copies another grid in, keeping the floor and horizontal centre aligned. */
  copyFrom(old: Simulation): void {
    const dx = (this.width - old.width) >> 1;
    const dy = this.height - old.height;
    for (let y = Math.max(0, dy); y < this.height; y++) {
      for (let x = Math.max(0, dx); x < Math.min(this.width, old.width + dx); x++) {
        const from = old.index(x - dx, y - dy);
        const to = this.index(x, y);
        this.type[to] = old.type[from];
        this.life[to] = old.life[from];
        this.shade[to] = old.shade[from];
      }
    }
  }

  set(i: number, t: number): void {
    this.type[i] = t;
    this.shade[i] = rnd() * 256;
    this.life[i] =
      t === FIRE ? 25 + rnd() * 35
      : t === EMBER ? 150 + rnd() * 105
      : t === STEAM ? 140 + rnd() * 115
      : t === SMOKE ? 70 + rnd() * 110
      : 0;
  }

  /** Stamps a round brush. A `size` of 1 is a single cell. */
  paint(cx: number, cy: number, size: number, t: number): void {
    const { type, width, height } = this;
    const solid = t === EMPTY || t === STONE || t === WOOD;
    const density = solid || size === 1 ? 1 : isGas(t) && t !== FIRE ? 0.08 : 0.2;
    const r = size - 0.5;
    const r2 = r * r;
    const x1 = Math.min(width - 1, cx + size);
    const y1 = Math.min(height - 1, cy + size);
    for (let y = Math.max(0, cy - size); y <= y1; y++) {
      for (let x = Math.max(0, cx - size); x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy > r2 || (density < 1 && rnd() > density)) continue;
        const i = this.index(x, y);
        const old = type[i];
        if (t === FIRE && old === WOOD) this.set(i, EMBER);
        else if (solid) {
          if (old !== t) this.set(i, t);
        } else if (old === EMPTY || (isGas(old) && old !== t) || (t === FIRE && old === OIL)) {
          this.set(i, t);
        }
      }
    }
  }

  step(): void {
    const { type, moved, stride, width, height } = this;
    moved.fill(0);

    // Falling elements, bottom row first.
    for (let y = height; y >= 1; y--) {
      const leftToRight = rnd() < 0.5;
      const row = y * stride;
      for (let n = 1; n <= width; n++) {
        const i = row + (leftToRight ? n : width + 1 - n);
        const t = type[i];
        if (t === EMPTY || moved[i]) continue;
        if (t === SAND) this.stepSand(i);
        else if (t === WATER || t === OIL) this.stepLiquid(i, t);
      }
    }

    // Rising and burning elements, top row first.
    for (let y = 1; y <= height; y++) {
      const leftToRight = rnd() < 0.5;
      const row = y * stride;
      for (let n = 1; n <= width; n++) {
        const i = row + (leftToRight ? n : width + 1 - n);
        const t = type[i];
        if (t < FIRE || t === OIL || moved[i]) continue;
        if (t === FIRE) this.stepFire(i);
        else if (t === EMBER) this.stepEmber(i);
        else this.stepVapour(i, t);
      }
    }
  }

  private swap(a: number, b: number): void {
    const { type, life, shade, moved } = this;
    const t = type[a];
    const l = life[a];
    const s = shade[a];
    type[a] = type[b];
    life[a] = life[b];
    shade[a] = shade[b];
    type[b] = t;
    life[b] = l;
    shade[b] = s;
    moved[a] = 1;
    moved[b] = 1;
  }

  /** Accelerating free fall through empty cells. */
  private fall(i: number): boolean {
    const { type, life, stride } = this;
    const speed = life[i];
    let j = i;
    for (let n = 1 + (speed >> 3); n > 0 && type[j + stride] === EMPTY; n--) j += stride;
    if (j === i) {
      life[i] = 0;
      return false;
    }
    this.swap(i, j);
    if (speed < MAX_FALL) life[j] = speed + 1;
    return true;
  }

  private stepSand(i: number): void {
    if (this.fall(i)) return;
    const { type, stride } = this;
    const below = type[i + stride];
    if (isGas(below)) return this.swap(i, i + stride);
    if (isLiquid(below)) {
      if (rnd() < 0.22) this.swap(i, i + stride);
      return;
    }
    let d = rnd() < 0.5 ? 1 : -1;
    for (let n = 0; n < 2; n++, d = -d) {
      // The side cell must be open too, or grains leak through thin diagonal walls.
      const side = type[i + d];
      if (side !== EMPTY && !isGas(side) && !isLiquid(side)) continue;
      const target = type[i + stride + d];
      if (target === EMPTY || isGas(target) || (isLiquid(target) && rnd() < 0.12)) {
        return this.swap(i, i + stride + d);
      }
    }
  }

  private stepLiquid(i: number, t: number): void {
    if (this.fall(i)) return;
    const { type, shade, stride } = this;
    const below = type[i + stride];
    if (isGas(below)) return this.swap(i, i + stride);
    if (t === WATER && below === OIL) {
      if (rnd() < 0.4) this.swap(i, i + stride);
      return;
    }
    const dir = shade[i] & 1 ? 1 : -1;
    for (let n = 0, d = dir; n < 2; n++, d = -d) {
      const side = type[i + d];
      if (side !== EMPTY && !isGas(side) && !(t === WATER && side === OIL)) continue;
      const target = type[i + stride + d];
      if (target === EMPTY || isGas(target) || (t === WATER && target === OIL && rnd() < 0.4)) {
        return this.swap(i, i + stride + d);
      }
    }
    // Spread sideways, stopping at the first drop-off. Oil is thicker, so it creeps.
    let j = i;
    for (let n = t === WATER ? 5 : 2; n > 0 && type[j + dir] === EMPTY; n--) {
      j += dir;
      if (type[j + stride] === EMPTY) break;
    }
    if (j !== i) this.swap(i, j);
    else shade[i] ^= 1;
  }

  private neighbour(i: number, n: number): number {
    return n === 0 ? i - this.stride : n === 1 ? i + 1 : n === 2 ? i + this.stride : i - 1;
  }

  private stepFire(i: number): void {
    const { type, life, stride } = this;
    let doused = false;
    let feeding = false;
    for (let n = 0; n < 4; n++) {
      const j = this.neighbour(i, n);
      const t = type[j];
      if (t === WATER) {
        doused = true;
        if (rnd() < 0.3) this.set(j, STEAM);
      } else if (t === OIL) {
        feeding = true;
        if (rnd() < 0.16) this.set(j, FIRE);
      } else if (t === WOOD) {
        if (rnd() < 0.75) feeding = true;
        if (rnd() < 0.06) this.set(j, EMBER);
      }
    }
    if (doused) return this.set(i, STEAM);
    if (life[i] <= 1) return this.set(i, rnd() < 0.45 ? SMOKE : EMPTY);
    life[i]--;
    // Flames cling to oil and lick along wood, so fuel catches before they drift away.
    if (!feeding && rnd() < 0.65) {
      const d = ((rnd() * 3) | 0) - 1;
      const target = type[i - stride + d];
      const side = d === 0 ? EMPTY : type[i + d];
      if ((side === EMPTY || isGas(side)) && (target === EMPTY || target === SMOKE || target === STEAM)) {
        this.swap(i, i - stride + d);
      }
    }
  }

  private stepEmber(i: number): void {
    const { type, life } = this;
    for (let n = 0; n < 4; n++) {
      const j = this.neighbour(i, n);
      if (type[j] === WATER) {
        this.set(j, STEAM);
        return this.set(i, WOOD);
      }
    }
    if (rnd() < 0.5 && --life[i] === 0) return this.set(i, rnd() < 0.5 ? FIRE : SMOKE);
    const j = this.neighbour(i, (rnd() * 4) | 0);
    const t = type[j];
    if (t === EMPTY && rnd() < 0.12) this.set(j, FIRE);
    else if (t === OIL && rnd() < 0.5) this.set(j, FIRE);
    else if (t === WOOD && rnd() < 0.2) this.set(j, EMBER);
  }

  private stepVapour(i: number, t: number): void {
    const { type, life, stride } = this;
    if (rnd() < 0.5) {
      if (life[i] <= 1) return this.set(i, t === STEAM && rnd() < 0.35 ? WATER : EMPTY);
      life[i]--;
    }
    if (rnd() > (t === STEAM ? 0.6 : 0.45)) return;
    const d = ((rnd() * 3) | 0) - 1;
    if (type[i + d] !== EMPTY && d !== 0) return;
    if (type[i - stride + d] === EMPTY) this.swap(i, i - stride + d);
    else if (d !== 0) this.swap(i, i + d);
  }
}
