import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EMBER, EMPTY, FIRE, OIL, SAND, SMOKE, STEAM, STONE, Simulation, WATER, WOOD,
} from '../src/simulation.ts';

function fill(sim: Simulation, t: number, x0: number, y0: number, x1: number, y1: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) sim.set(sim.index(x, y), t);
}
const count = (sim: Simulation, t: number) => sim.type.reduce((n, c) => n + (c === t ? 1 : 0), 0);
const run = (sim: Simulation, n: number) => { while (n--) sim.step(); };
/** Mean row of an element: larger is lower. */
function depth(sim: Simulation, t: number) {
  let sum = 0;
  for (let y = 0; y < sim.height; y++)
    for (let x = 0; x < sim.width; x++) if (sim.type[sim.index(x, y)] === t) sum += y;
  return sum / count(sim, t);
}

test('sand falls into a pile without losing grains', () => {
  const sim = new Simulation(41, 40);
  fill(sim, SAND, 20, 0, 20, 29);
  run(sim, 300);
  assert.equal(count(sim, SAND), 30);
  assert.equal(sim.type[sim.index(20, 39)], SAND);
  assert.equal(sim.type[sim.index(20, 20)], EMPTY);
});

test('water levels out and sand sinks through it', () => {
  const sim = new Simulation(20, 30);
  fill(sim, WATER, 0, 10, 9, 29);
  run(sim, 400);
  assert.equal(count(sim, WATER), 200);
  for (let x = 0; x < 20; x++) assert.equal(sim.type[sim.index(x, 21)], WATER);
  fill(sim, SAND, 5, 0, 14, 1);
  run(sim, 600);
  assert.equal(count(sim, SAND), 20);
  assert.ok(depth(sim, SAND) > 27);
});

test('oil floats on water', () => {
  const sim = new Simulation(20, 30);
  fill(sim, OIL, 0, 20, 19, 29);
  fill(sim, WATER, 0, 10, 19, 19);
  run(sim, 1500);
  assert.equal(count(sim, OIL), 200);
  assert.ok(depth(sim, OIL) < 15.5 && depth(sim, WATER) > 23.5);
});

test('water turns fire into steam', () => {
  const sim = new Simulation(20, 20);
  fill(sim, WATER, 0, 10, 19, 19);
  fill(sim, FIRE, 5, 9, 14, 9);
  sim.step();
  assert.ok(count(sim, STEAM) > 0);
  run(sim, 80);
  assert.equal(count(sim, FIRE), 0);
});

test('fire burns wood and oil away, making smoke', () => {
  for (const fuel of [WOOD, OIL]) {
    const sim = new Simulation(30, 40);
    fill(sim, fuel, 0, 35, 29, 39);
    fill(sim, FIRE, 10, 34, 20, 34);
    let smoke = 0;
    for (let n = 0; n < 6000; n++) {
      sim.step();
      smoke = Math.max(smoke, count(sim, SMOKE));
    }
    assert.ok(smoke > 0);
    assert.ok(count(sim, fuel) < 15, `${count(sim, fuel)} left of fuel ${fuel}`);
    assert.equal(count(sim, FIRE) + count(sim, EMBER), 0);
  }
});

test('thin diagonal stone walls do not leak', () => {
  for (const t of [SAND, WATER, OIL]) {
    const sim = new Simulation(40, 40);
    for (let n = 0; n < 40; n++) sim.set(sim.index(n, n < 20 ? n + 10 : 49 - n), STONE);
    fill(sim, t, 15, 0, 24, 9);
    run(sim, 500);
    assert.equal(count(sim, t), 100);
    assert.equal(count(sim, STONE), 40);
    for (let x = 0; x < 40; x++) assert.notEqual(sim.type[sim.index(x, 39)], t);
  }
});

test('resizing keeps the floor in place', () => {
  const sim = new Simulation(20, 20);
  fill(sim, STONE, 0, 19, 19, 19);
  const bigger = new Simulation(30, 40);
  bigger.copyFrom(sim);
  assert.equal(bigger.type[bigger.index(5, 39)], STONE);
  assert.equal(count(bigger, STONE), 20);
  const smaller = new Simulation(10, 8);
  smaller.copyFrom(sim);
  assert.equal(count(smaller, STONE), 10);
});

test('steps a full-screen grid well inside a 60 FPS frame', () => {
  const sim = new Simulation(500, 400);
  fill(sim, WATER, 0, 200, 499, 399);
  fill(sim, SAND, 0, 50, 499, 150);
  fill(sim, FIRE, 0, 20, 499, 40);
  const start = performance.now();
  run(sim, 120);
  const ms = (performance.now() - start) / 120;
  console.log(`${ms.toFixed(2)} ms per step`);
  assert.ok(ms < 16);
});
