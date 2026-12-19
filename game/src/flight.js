// flight.js — how the little amphibian actually flies: throttle and energy,
// pitch/roll discipline, stall, wind, ring gates, terrain and water impact,
// and the landing grade that ends every lantern run.

import { terrainHeight, RUNWAY } from './world.js';

export const STALL_SPEED = 27;      // m/s, clean wing
export const MAX_SPEED = 118;       // m/s in a dive with boost
export const KNOTS = 1.94384;       // m/s -> knots for the HUD
export const FEET = 3.28084;        // metres -> feet for the HUD

export function newPlane() {
  return {
    x: 0, y: 240, z: -2100,          // airborne over Home Cay, heading north
    heading: 0, pitch: 0.02, roll: 0,
    speed: 58, throttle: 0.62, boost: false,
    fuel: 100, gear: false, flaps: false,
    vy: 0, airborne: true, stalled: false,
    hull: 100, splash: 0,
  };
}

// One physics step. input = {pitch, roll, throttleDelta, boost} in -1..1.
// wind is the run's crosswind in m/s. Returns events for sound and score.
export function stepFlight(plane, input, dt, wind) {
  const events = [];
  plane.throttle = clamp(plane.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  plane.boost = input.boost && plane.fuel > 1;

  // Fuel: cruise sips, full throttle drinks, boost gulps.
  const burn = (0.16 + plane.throttle * plane.throttle * 0.85 + (plane.boost ? 1.5 : 0)) * dt;
  plane.fuel = Math.max(0, plane.fuel - burn);
  const power = plane.fuel > 0 ? plane.throttle : 0;

  // Pitch and roll answer slower when slow: controls need airflow.
  const authority = clamp(plane.speed / 55, 0.35, 1.15);
  plane.pitch = clamp(plane.pitch + input.pitch * dt * 0.85 * authority, -0.62, 0.55);
  plane.roll = clamp(plane.roll + input.roll * dt * 2.1 * authority, -1.15, 1.15);
  if (input.roll === 0) plane.roll *= Math.pow(0.35, dt);        // wings level themselves
  if (input.pitch === 0) plane.pitch *= Math.pow(0.55, dt);      // nose settles to cruise

  // Stall: below the wing's speed the nose drops and lift goes soft.
  const stallAt = STALL_SPEED - (plane.flaps ? 6 : 0);
  plane.stalled = plane.speed < stallAt && plane.airborne;
  if (plane.stalled) {
    plane.pitch = Math.max(-0.5, plane.pitch - dt * 0.9);
    events.push('stall');
  }

  // Energy: thrust fights drag, climbing trades speed for height.
  const thrust = power * 26 + (plane.boost ? 17 : 0);
  const drag = 0.0038 * plane.speed * plane.speed
             + (plane.gear ? 2.4 : 0) + (plane.flaps ? 1.8 : 0)
             + Math.abs(plane.roll) * 1.6;
  plane.speed = clamp(
    plane.speed + (thrust - drag - Math.sin(plane.pitch) * 11.5) * dt,
    9, MAX_SPEED);

  // Turn: banked lift curves the flight path; slow turns tighter.
  const turnRate = Math.tan(plane.roll) * 9.81 / Math.max(30, plane.speed);
  plane.heading = wrapAngle(plane.heading + turnRate * dt);

  // Move through the air, plus the run's crosswind pushing sideways.
  const climb = Math.sin(plane.pitch) * plane.speed - (plane.stalled ? 7.5 : 0);
  plane.vy = climb;
  plane.x += (Math.sin(plane.heading) * Math.cos(plane.pitch) * plane.speed + wind) * dt;
  plane.z += (Math.cos(plane.heading) * Math.cos(plane.pitch) * plane.speed) * dt;
  plane.y += climb * dt;
  plane.y = Math.min(plane.y, 1400);
  return events;
}

// Did the plane just cross this ring's face inside its rim?
// prev is the position before the step, so fast planes cannot tunnel past.
export function crossedRing(prev, plane, ring) {
  const nx = Math.sin(ring.heading), nz = Math.cos(ring.heading);
  const before = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
  const after = (plane.x - ring.x) * nx + (plane.z - ring.z) * nz;
  if (before >= 0 || after < 0) return false;
  const t = before / (before - after);
  const cx = prev.x + (plane.x - prev.x) * t;
  const cy = prev.y + (plane.y - prev.y) * t;
  const cz = prev.z + (plane.z - prev.z) * t;
  const side = Math.hypot(cx - ring.x, cz - ring.z);
  const up = cy - ring.alt;
  return Math.hypot(side * 0.92, up) < ring.r;
}

// Where the plane sits relative to the floating runway deck.
export function runwayFrame(plane) {
  const dx = plane.x - RUNWAY.x, dz = plane.z - RUNWAY.z;
  const along = dx * Math.sin(RUNWAY.heading) + dz * Math.cos(RUNWAY.heading);
  const across = dx * Math.cos(RUNWAY.heading) - dz * Math.sin(RUNWAY.heading);
  return { along, across, overDeck: Math.abs(along) < RUNWAY.length / 2
                                   && Math.abs(across) < RUNWAY.width / 2 };
}

// Touchdown verdict: grade the arrival the way a harbour pilot would.
// Returns {outcome: 'landed'|'rough'|'crash'|'splash', grade, score, note}.
export function judgeTouchdown(plane) {
  const frame = runwayFrame(plane);
  const sink = -plane.vy;                       // positive = descending
  const headingOff = Math.abs(wrapAngle(plane.heading - RUNWAY.heading));
  if (!frame.overDeck) {
    if (terrainHeight(plane.x, plane.z) < 1) {
      // The amphibian can alight on water — gently, wings level, gear up.
      if (sink < 3.2 && plane.speed < 52 && Math.abs(plane.roll) < 0.25 && !plane.gear) {
        return { outcome: 'splash', grade: 'Water alighting', score: 350,
                 note: 'Pontoons kissed the lagoon. The lanterns stay dry.' };
      }
      return { outcome: 'crash', grade: 'Ditched hard', score: 0,
               note: 'Too fast, too steep, or gear down on water.' };
    }
    return { outcome: 'crash', grade: 'Into the island', score: 0,
             note: 'The jungle does not forgive. Aim for the lit deck.' };
  }
  if (!plane.gear) {
    return { outcome: 'crash', grade: 'Belly landing', score: 60,
             note: 'Sparks on the deck — the gear was still up. Press G.' };
  }
  if (sink > 7.5 || plane.speed > 78 || headingOff > 0.5 || Math.abs(plane.roll) > 0.45) {
    return { outcome: 'crash', grade: 'Deck crash', score: 0,
             note: 'Arrived too hot or crooked for the floating deck.' };
  }
  const centre = 1 - Math.abs(frame.across) / (RUNWAY.width / 2);
  const gentle = 1 - Math.min(1, sink / 6);
  const pace = 1 - Math.min(1, Math.abs(plane.speed - 42) / 36);
  const score = Math.round(400 + 600 * (centre * 0.35 + gentle * 0.4 + pace * 0.25));
  if (sink < 1.6 && centre > 0.72) {
    return { outcome: 'landed', grade: 'Silk landing', score,
             note: 'Greased it onto the centreline. The port cheers.' };
  }
  if (sink < 3.6) {
    return { outcome: 'landed', grade: 'Smooth landing', score,
             note: 'A tidy arrival on the lantern deck.' };
  }
  return { outcome: 'rough', grade: 'Rough landing', score,
           note: 'Down in one piece — the deck crew felt that one.' };
}

// Ground contact test after a step: returns a touchdown verdict or null.
export function groundContact(plane) {
  const frame = runwayFrame(plane);
  const ground = frame.overDeck ? RUNWAY.deckAlt
               : Math.max(0, terrainHeight(plane.x, plane.z));
  if (plane.y <= ground + 2.2 && plane.vy <= 0.5) {
    plane.y = ground + 2.2;
    return judgeTouchdown(plane);
  }
  return null;
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
export function headingDegrees(plane) {
  return ((plane.heading * 180 / Math.PI) % 360 + 360) % 360;
}
