import './style.css';
import { Renderer } from './renderer';
import {
  EMPTY, FIRE, OIL, SAND, SMOKE, STEAM, STONE, Simulation, WATER, WOOD,
} from './simulation';

const TICK_MS = 1000 / 60;
const MIN_CELL_PX = 3;
const MAX_CELLS = 200_000;

const ELEMENTS = [
  { name: 'Sand', type: SAND, color: '#f0ca7c' },
  { name: 'Water', type: WATER, color: '#3e92ea' },
  { name: 'Stone', type: STONE, color: '#7c808a' },
  { name: 'Wood', type: WOOD, color: '#8e5e3a' },
  { name: 'Fire', type: FIRE, color: 'linear-gradient(#ffd070, #f2621e)' },
  { name: 'Oil', type: OIL, color: '#7c5a82' },
  { name: 'Steam', type: STEAM, color: '#b4c8d6' },
  { name: 'Smoke', type: SMOKE, color: '#56565c' },
  { name: 'Eraser', type: EMPTY, color: '' },
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage');
const canvas = $<HTMLCanvasElement>('canvas');
const ring = $('ring');
const slider = $<HTMLInputElement>('size');
const pauseButton = $<HTMLButtonElement>('pause');
const renderer = new Renderer(canvas, $<HTMLCanvasElement>('glow'));

let sim: Simulation | undefined;
let cell = MIN_CELL_PX;
let selected = 0;
let paused = false;

function resize(): void {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!w || !h) return;
  cell = Math.max(MIN_CELL_PX, Math.ceil(Math.sqrt((w * h) / MAX_CELLS)));
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  if (sim?.width !== cols || sim.height !== rows) {
    const next = new Simulation(cols, rows);
    if (sim) next.copyFrom(sim);
    sim = next;
  }
  renderer.resize(cols, rows, cell);
  renderer.render(sim);
  updateRing();
}

// Painting: one brush per active pointer, so several fingers can draw at once.
interface Brush { x: number; y: number; erase: boolean }
const brushes = new Map<number, Brush>();

function stroke(b: Brush, x: number, y: number): void {
  if (!sim) return;
  const size = slider.valueAsNumber;
  const type = b.erase ? EMPTY : ELEMENTS[selected].type;
  const distance = Math.hypot(x - b.x, y - b.y);
  const steps = Math.max(1, Math.ceil(distance / Math.max(1, size / 2)));
  for (let n = 1; n <= steps; n++) {
    const f = n / steps;
    sim.paint(Math.floor((b.x + (x - b.x) * f) / cell), Math.floor((b.y + (y - b.y) * f) / cell), size, type);
  }
  b.x = x;
  b.y = y;
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 1) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  const brush = { x: e.clientX, y: e.clientY, erase: e.button === 2 || e.button === 5 };
  brushes.set(e.pointerId, brush);
  stroke(brush, e.clientX, e.clientY);
  $('hint').classList.add('gone');
});
canvas.addEventListener('pointermove', (e) => {
  moveRing(e);
  const brush = brushes.get(e.pointerId);
  if (!brush) return;
  // Coalesced events keep fast curves round instead of cutting corners.
  const points = e.getCoalescedEvents?.() ?? [];
  for (const p of points.length ? points : [e]) stroke(brush, p.clientX, p.clientY);
});
const release = (e: PointerEvent) => brushes.delete(e.pointerId);
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', release);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerleave', () => (ring.hidden = true));

function moveRing(e: PointerEvent): void {
  ring.hidden = e.pointerType === 'touch';
  ring.style.translate = `${e.clientX}px ${e.clientY}px`;
}
function updateRing(): void {
  ring.style.setProperty('--d', `${(slider.valueAsNumber * 2 - 1) * cell}px`);
}

// Toolbar
const swatches = ELEMENTS.map(({ name, color }, i) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'element';
  button.title = `${name} (${i + 1})`;
  const swatch = document.createElement('span');
  swatch.className = color ? 'swatch' : 'swatch eraser';
  if (color) swatch.style.background = color;
  button.append(swatch, name);
  button.addEventListener('click', () => select(i));
  $('elements').append(button);
  return button;
});

function select(i: number): void {
  selected = i;
  swatches.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
}
function togglePause(): void {
  paused = !paused;
  const label = paused ? 'Resume' : 'Pause';
  pauseButton.classList.toggle('paused', paused);
  pauseButton.title = `${label} (Space)`;
  pauseButton.setAttribute('aria-label', label);
}

pauseButton.addEventListener('click', togglePause);
$('clear').addEventListener('click', () => sim?.clear());
slider.addEventListener('input', updateRing);
// After a mouse or touch press, drop focus so Space means pause rather than "press again".
$('toolbar').addEventListener('pointerup', () => {
  requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur());
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const n = Number(e.key);
  if (n >= 1 && n <= ELEMENTS.length) select(n - 1);
  else if (e.key === '[' || e.key === ']') {
    slider.valueAsNumber += e.key === ']' ? 1 : -1;
    updateRing();
  } else if (e.repeat) return;
  else if (e.key.toLowerCase() === 'c') sim?.clear();
  else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    togglePause();
  }
});

// Fixed 60 Hz simulation, so the sand falls equally fast on 60, 120 and 144 Hz displays.
let last = performance.now();
let pending = 0;
function frame(now: number): void {
  // Cap the backlog: a slow device or background tab slows down instead of spiralling.
  pending = Math.min(pending + Math.max(0, now - last), TICK_MS * 2.5);
  last = now;
  if (sim) {
    // The half-millisecond slack keeps timer jitter from dropping a tick at 60 Hz.
    while (pending >= TICK_MS - 0.5) {
      pending -= TICK_MS;
      for (const b of brushes.values()) stroke(b, b.x, b.y);
      if (!paused) sim.step();
    }
    renderer.render(sim);
  }
  requestAnimationFrame(frame);
}

select(0);
new ResizeObserver(resize).observe(stage);
resize();
requestAnimationFrame(frame);
