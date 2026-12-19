// main.js — Aurora Archipelago: Lantern Run. Game state, keyboard and mouse
// input, the fixed-step flight loop, ring scoring, arrival verdicts, and
// the ?shot= staging modes that pose real game states for screenshots.

import { buildCourse, buildTown, buildBoats, terrainHeight, RUNWAY } from './world.js';
import {
  newPlane, stepFlight, crossedRing, groundContact, judgeTouchdown,
  clamp, STALL_SPEED,
} from './flight.js';
import { Renderer, VIEW_W, VIEW_H } from './render.js';
import { LanternAudio } from './audio.js';

const canvas = document.getElementById('sky');
const renderer = new Renderer(canvas);
const audio = new LanternAudio();
const params = new URLSearchParams(location.search);

const state = {
  mode: 'title',            // title | flying | paused | ended
  plane: newPlane(),
  rings: buildCourse(1),
  nextRing: 0,
  run: 1,
  score: 0,
  ringScore: 0,
  elapsed: 0,
  time: 0,
  wind: 0,
  town: buildTown(),
  boats: buildBoats(),
  particles: [],
  verdict: null,
  message: '',
  messageUntil: 0,
};

const keys = new Set();
const mouse = { x: 0.5, y: 0.5, active: false };

function say(text, seconds = 2.6) {
  state.message = text;
  state.messageUntil = state.time + seconds;
}

function startRun(run) {
  state.run = run;
  state.plane = newPlane();
  state.plane.fuel = Math.max(62, 100 - (run - 1) * 9);
  state.rings = buildCourse(run);
  state.nextRing = 0;
  state.score = 0;
  state.ringScore = 0;
  state.elapsed = 0;
  state.wind = run === 1 ? 0 : (run % 2 === 0 ? 1 : -1) * Math.min(9, 2.5 + run * 1.4);
  state.particles = [];
  state.verdict = null;
  state.mode = 'flying';
  say(run === 1
    ? '🏮 Thread the golden rings — then land on RWY 36'
    : `🏮 Lantern Run ${run} — tighter rings, ${state.wind > 0 ? 'east' : 'west'} wind`);
}

function endRun(verdict) {
  state.message = '';
  state.verdict = verdict;
  state.score += verdict.score;
  // Unflown rings are simply lost; a crash keeps whatever was banked.
  state.mode = 'ended';
  if (verdict.outcome === 'crash') {
    audio.thump();
    burst(state.plane.x, state.plane.y, state.plane.z, 'rgba(255,140,70,A)', 46, 9);
    burst(state.plane.x, state.plane.y, state.plane.z, 'rgba(90,80,100,A)', 30, 6);
  } else if (verdict.outcome === 'splash') {
    audio.splash();
    burst(state.plane.x, 3, state.plane.z, 'rgba(190,235,255,A)', 52, 7);
  } else {
    audio.thump();
    audio.fanfare();
    burst(state.plane.x, state.plane.y + 4, state.plane.z, 'rgba(255,217,138,A)', 40, 6);
  }
}

function burst(x, y, z, colour, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const up = Math.random() * speed;
    state.particles.push({
      x, y, z,
      vx: Math.cos(a) * speed * Math.random(),
      vy: up,
      vz: Math.sin(a) * speed * Math.random(),
      age: 0, life: 0.9 + Math.random() * 1.1,
      size: 0.22 + Math.random() * 0.4,
      colour, alpha: 0.95,
    });
  }
}

function readInput() {
  let pitch = 0, roll = 0, throttleDelta = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) pitch += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) pitch -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) roll -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) roll += 1;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Equal')) throttleDelta += 1;
  if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('Minus')) throttleDelta -= 1;
  // Mouse steering: offset from centre banks and pitches gently.
  if (mouse.active && pitch === 0 && roll === 0) {
    roll = clamp((mouse.x - 0.5) * 2.4, -1, 1);
    pitch = clamp((0.5 - mouse.y) * 2.0, -1, 1);
    if (Math.abs(roll) < 0.08) roll = 0;
    if (Math.abs(pitch) < 0.08) pitch = 0;
  }
  return { pitch, roll, throttleDelta, boost: keys.has('Space') };
}

function update(dt) {
  state.time += dt;
  // Particles always drift, even behind the verdict panel.
  for (const p of state.particles) {
    p.age += dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vy -= 5.5 * dt;
  }
  state.particles = state.particles.filter((p) => p.age < p.life);

  if (state.mode === 'title') {
    // Attract mode: the amphibian cruises the archipelago on autopilot.
    const plane = state.plane;
    plane.heading += dt * 0.045;
    plane.roll = Math.sin(state.time * 0.22) * 0.16;
    plane.pitch = Math.sin(state.time * 0.3) * 0.03;
    plane.x += Math.sin(plane.heading) * plane.speed * dt;
    plane.z += Math.cos(plane.heading) * plane.speed * dt;
    plane.y = 300 + Math.sin(state.time * 0.18) * 26;
    return;
  }
  if (state.mode !== 'flying') return;

  state.elapsed += dt;
  const plane = state.plane;
  const prev = { x: plane.x, y: plane.y, z: plane.z };
  stepFlight(plane, readInput(), dt, state.wind);
  audio.updateFlight(plane.throttle, plane.speed, plane.boost, plane.stalled);

  // Exhaust puffs trail behind the engine.
  if (Math.random() < dt * 22) {
    state.particles.push({
      x: plane.x - Math.sin(plane.heading) * 6,
      y: plane.y - 1,
      z: plane.z - Math.cos(plane.heading) * 6,
      vx: -Math.sin(plane.heading) * 4, vy: 1.2, vz: -Math.cos(plane.heading) * 4,
      age: 0, life: 1.3, size: 0.34, colour: 'rgba(230,225,240,A)', alpha: 0.4,
    });
  }
  // Wingtip vapour in hard turns.
  if (Math.abs(plane.roll) > 0.72 && Math.random() < dt * 30) {
    for (const dir of [-1, 1]) {
      state.particles.push({
        x: plane.x + Math.cos(plane.heading) * dir * 7.4,
        y: plane.y + 1.4,
        z: plane.z - Math.sin(plane.heading) * dir * 7.4,
        vx: 0, vy: -0.4, vz: 0, age: 0, life: 0.8,
        size: 0.3, colour: 'rgba(255,255,255,A)', alpha: 0.55,
      });
    }
  }

  // Ring gates, in order.
  const ring = state.rings[state.nextRing];
  if (ring && crossedRing(prev, plane, ring)) {
    ring.passed = true;
    state.nextRing += 1;
    const centred = 1 - Math.min(1,
      Math.hypot(plane.y - ring.alt, 0) / ring.r);
    const gained = 250 + Math.round(150 * centred);
    state.ringScore += gained;
    state.score += gained;
    audio.ringChime(state.nextRing - 1);
    burst(ring.x, ring.alt, ring.z, 'rgba(255,217,138,A)', 34, 8);
    say(state.nextRing < state.rings.length
      ? `🏮 Ring ${state.nextRing} lit!  +${gained}`
      : `🏮 All rings lit!  Land RWY 36 — gear (G)`, 3.2);
  }

  // Arrival: deck, water or island.
  const verdict = groundContact(plane);
  if (verdict) {
    if (state.nextRing < state.rings.length && verdict.outcome !== 'crash') {
      verdict.note += ` (${state.rings.length - state.nextRing} rings unlit)`;
    }
    endRun(verdict);
  }
}

// ---- input ---------------------------------------------------------------
window.addEventListener('keydown', (event) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
    event.preventDefault();
  }
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'Enter') {
    audio.wake();
    if (state.mode === 'title') startRun(1);
    else if (state.mode === 'ended') {
      startRun(state.verdict.outcome === 'crash' ? state.run : state.run + 1);
    }
  }
  if (event.code === 'KeyM') say(audio.toggleMute() ? '🔇 Sound off' : '🔊 Sound on', 1.4);
  if (state.mode === 'flying' || state.mode === 'paused') {
    if (event.code === 'KeyP' || event.code === 'Escape') {
      state.mode = state.mode === 'flying' ? 'paused' : 'flying';
    }
    if (event.code === 'KeyR') startRun(state.run);
  }
  if (state.mode === 'flying') {
    if (event.code === 'KeyG') {
      state.plane.gear = !state.plane.gear;
      audio.wake(); audio.gearClunk();
      say(state.plane.gear ? '🛬 Gear DOWN' : '🛫 Gear UP', 1.5);
    }
    if (event.code === 'KeyF') {
      state.plane.flaps = !state.plane.flaps;
      say(state.plane.flaps ? 'Flaps DOWN — slower, draggier' : 'Flaps UP', 1.5);
    }
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
canvas.addEventListener('pointermove', (event) => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = (event.clientX - rect.left) / rect.width;
  mouse.y = (event.clientY - rect.top) / rect.height;
  mouse.active = true;
});
canvas.addEventListener('pointerdown', () => {
  audio.wake();
  if (state.mode === 'title') startRun(1);
  else if (state.mode === 'ended') {
    startRun(state.verdict.outcome === 'crash' ? state.run : state.run + 1);
  }
});

// ---- screenshot staging: real states, posed through the same rules -------
function stageShot(name) {
  let plane = state.plane;
  state.time = 14.25;   // fixed aurora/smoke phase for repeatable shots
  if (name === 'title') {
    state.mode = 'title';
    Object.assign(plane, {
      x: -1250, y: 345, z: -350, heading: 0.46, pitch: 0.02, roll: 0.14,
      speed: 60, throttle: 0.66, gear: false, flaps: false,
    });
  } else if (name === 'flight') {
    // Mid-course: three rings lit, banking toward the Emberpeak gate.
    startRun(1);
    plane = state.plane;
    state.rings.forEach((ring, i) => { ring.passed = i < 2; });
    state.nextRing = 2;
    state.ringScore = 760;
    state.score = 760;
    state.elapsed = 64;
    const gate = state.rings[2];
    Object.assign(plane, {
      x: gate.x - Math.sin(gate.heading) * 660,
      y: gate.alt + 12,
      z: gate.z - Math.cos(gate.heading) * 660,
      heading: gate.heading + 0.05, pitch: 0.03, roll: -0.22,
      speed: 64, throttle: 0.78, fuel: 71, gear: false, flaps: false,
    });
    say('🏮 Ring 2 lit!  +380', 99);
  } else if (name === 'approach') {
    // On final: all rings lit, gear and flaps down, deck and PAPI ahead.
    startRun(1);
    plane = state.plane;
    state.rings.forEach((ring) => { ring.passed = true; });
    state.nextRing = state.rings.length;
    state.ringScore = 2980;
    state.score = 2980;
    state.elapsed = 214;
    Object.assign(plane, {
      x: RUNWAY.x + 10, y: 76, z: RUNWAY.z - RUNWAY.length / 2 - 450,
      heading: 0.015, pitch: -0.045, roll: 0.03,
      speed: 44, throttle: 0.34, fuel: 38, gear: true, flaps: true,
    });
    say('🏮 All rings lit!  Land RWY 36 — gear (G)', 99);
  } else if (name === 'landing') {
    startRun(1);
    plane = state.plane;
    state.rings.forEach((ring) => { ring.passed = true; });
    state.nextRing = state.rings.length;
    state.ringScore = 2980;
    state.score = 2980;
    state.elapsed = 248;
    Object.assign(plane, {
      x: RUNWAY.x + 4, y: RUNWAY.deckAlt + 3.4, z: RUNWAY.z - 120,
      heading: 0, pitch: 0.01, roll: 0,
      speed: 43, throttle: 0.12, fuel: 34, gear: true, flaps: true, vy: -1.1,
    });
    endRun(judgeTouchdown(plane));
  }
  renderer.draw(state);
}

// ---- headless self-test: physics, rings, stall, landing grades ----------
function selfTest() {
  const results = [];
  const check = (name, ok) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}`);

  const plane = newPlane();
  const startSpeed = plane.speed;
  for (let i = 0; i < 240; i++) {
    stepFlight(plane, { pitch: 0, roll: 0, throttleDelta: 1, boost: false }, 1 / 60, 0);
  }
  check('throttle-accelerates', plane.speed > startSpeed + 12 && plane.throttle === 1);

  const turner = newPlane();
  const h0 = turner.heading;
  for (let i = 0; i < 180; i++) {
    stepFlight(turner, { pitch: 0, roll: 1, throttleDelta: 0, boost: false }, 1 / 60, 0);
  }
  check('bank-turns-heading', turner.heading > h0 + 0.25 && turner.roll > 0.5);

  const slow = newPlane();
  slow.speed = STALL_SPEED - 6;
  slow.throttle = 0;
  const events = stepFlight(slow, { pitch: 1, roll: 0, throttleDelta: 0, boost: false }, 1 / 60, 0);
  check('stall-detected', slow.stalled && events.includes('stall'));

  const rings = buildCourse(1);
  const gate = rings[0];
  const before = {
    x: gate.x - Math.sin(gate.heading) * 40, y: gate.alt,
    z: gate.z - Math.cos(gate.heading) * 40,
  };
  const after = {
    x: gate.x + Math.sin(gate.heading) * 40, y: gate.alt,
    z: gate.z + Math.cos(gate.heading) * 40,
  };
  check('ring-crossing-counts', crossedRing(before, after, gate));
  const wide = { ...after, y: gate.alt + gate.r + 60 };
  const wideBefore = { ...before, y: gate.alt + gate.r + 60 };
  check('ring-miss-rejected', !crossedRing(wideBefore, wide, gate));

  const silk = newPlane();
  Object.assign(silk, {
    x: RUNWAY.x, z: RUNWAY.z, y: RUNWAY.deckAlt + 2, heading: 0,
    speed: 42, vy: -1.0, gear: true, roll: 0,
  });
  check('silk-landing-graded', judgeTouchdown(silk).grade === 'Silk landing');

  const belly = { ...silk, gear: false };
  check('belly-landing-punished', judgeTouchdown(belly).outcome === 'crash');

  const splash = newPlane();
  Object.assign(splash, { x: 2600, z: -2600, y: 2, speed: 40, vy: -2, gear: false, roll: 0.05 });
  check('water-alighting-allowed', judgeTouchdown(splash).outcome === 'splash');

  check('terrain-has-islands', terrainHeight(-1500, 2600) > 300
        && terrainHeight(2600, -2600) < 0);
  check('later-runs-harder', buildCourse(3).length > buildCourse(1).length
        && buildCourse(3)[0].r < buildCourse(1)[0].r);

  const passed = results.filter((r) => r.startsWith('PASS')).length;
  document.title = `SELFTEST ${passed}/${results.length}`;
  const pre = document.createElement('pre');
  pre.id = 'selftest';
  pre.textContent = results.join('\n');
  document.body.appendChild(pre);
  return results;
}

// ---- boot ------------------------------------------------------------------
const shot = params.get('shot');
if (shot) {
  document.getElementById('fallback').remove();
  stageShot(shot);
} else if (params.has('selftest')) {
  selfTest();
  renderer.draw(state);
} else {
  let last = performance.now();
  let accumulator = 0;
  const frame = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    accumulator += dt;
    const step = 1 / 120;
    while (accumulator >= step) {
      if (state.mode !== 'paused') update(step);
      accumulator -= step;
    }
    renderer.draw(state);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

export { state, startRun, selfTest, VIEW_W, VIEW_H };
