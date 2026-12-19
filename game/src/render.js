// render.js — everything the pilot sees: aurora dusk sky, the projected
// island mesh, lantern rings, the floating runway, the little amphibian in
// chase view, and a lit instrument panel with ALT / SPD / HDG tapes.
// Pure canvas 2D with a hand-rolled perspective camera; no image assets.

import { terrainHeight, terrainColour, ISLANDS, RUNWAY, LIGHTHOUSE, VOLCANO } from './world.js';
import { KNOTS, FEET, headingDegrees, clamp } from './flight.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const FOCAL = 880;

// Camera sits behind and above the plane, looking along its heading with
// part of its pitch, so the horizon breathes without fighting the pilot.
export function makeCamera(plane) {
  const camPitch = plane.pitch * 0.55 - 0.285;  // look down at the plane
  const back = 41, up = 11.5;
  const fx = Math.sin(plane.heading) * Math.cos(camPitch);
  const fy = Math.sin(camPitch);
  const fz = Math.cos(plane.heading) * Math.cos(camPitch);
  const cam = {
    x: plane.x - Math.sin(plane.heading) * back,
    y: plane.y + up - Math.sin(camPitch) * back * 0.4,
    z: plane.z - Math.cos(plane.heading) * back,
    fx, fy, fz,
    rx: Math.cos(plane.heading), ry: 0, rz: -Math.sin(plane.heading),
    roll: plane.roll,
  };
  // Up = forward x right (heading north, right is east, up is +y).
  cam.ux = cam.fy * cam.rz - cam.fz * cam.ry;
  cam.uy = cam.fz * cam.rx - cam.fx * cam.rz;
  cam.uz = cam.fx * cam.ry - cam.fy * cam.rx;
  cam.horizonY = VIEW_H / 2 + Math.tan(camPitch) * FOCAL;
  return cam;
}

// Project a world point. Returns {x, y, scale, depth} or null if behind.
export function project(cam, x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const depth = dx * cam.fx + dy * cam.fy + dz * cam.fz;
  if (depth < 3) return null;
  const side = dx * cam.rx + dy * cam.ry + dz * cam.rz;
  const vert = dx * cam.ux + dy * cam.uy + dz * cam.uz;
  let sx = VIEW_W / 2 + (side / depth) * FOCAL;
  let sy = VIEW_H / 2 - (vert / depth) * FOCAL;
  // Bank the whole world a little against the plane's roll.
  const tilt = -cam.roll * 0.5;
  const cx = sx - VIEW_W / 2, cy = sy - VIEW_H / 2;
  sx = VIEW_W / 2 + cx * Math.cos(tilt) - cy * Math.sin(tilt);
  sy = VIEW_H / 2 + cx * Math.sin(tilt) + cy * Math.cos(tilt);
  return { x: sx, y: sy, scale: FOCAL / depth, depth };
}

export class Renderer {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d');
    this.stars = [];
    let seed = 424242;
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 0; i < 240; i++) {
      this.stars.push({ x: rand() * VIEW_W, y: rand() * 330, r: 0.6 + rand() * 1.5,
                        tw: rand() * Math.PI * 2 });
    }
    this.clouds = [];
    for (let i = 0; i < 26; i++) {
      this.clouds.push({ x: (rand() - 0.5) * 9000, z: rand() * 9000 - 3000,
                         y: 700 + rand() * 340, w: 300 + rand() * 460 });
    }
  }

  draw(state) {
    const { ctx } = this;
    const cam = makeCamera(state.plane);
    this.drawSky(state, cam);
    this.drawSeaBase(cam);
    this.drawTerrain(state, cam);
    this.drawBoats(state, cam);
    this.drawTown(state, cam);
    this.drawLighthouse(state, cam);
    this.drawVolcano(state, cam);
    this.drawRunway(state, cam);
    this.drawRings(state, cam);
    this.drawParticles(state, cam);
    this.drawPlane(state, cam);
    if (state.mode !== 'title') this.drawHud(state, cam);
    if (state.mode === 'title') this.drawTitle(state);
    if (state.mode === 'ended') this.drawVerdict(state);
    if (state.mode === 'paused') this.drawPaused();
    void ctx;
  }

  // ---- sky -------------------------------------------------------------
  drawSky(state, cam) {
    const { ctx } = this;
    const t = state.time;
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, '#0a1030');
    grad.addColorStop(0.34, '#1d2a5e');
    grad.addColorStop(0.55, '#4a3a72');
    grad.addColorStop(0.68, '#b45a6e');
    grad.addColorStop(0.76, '#f08a4b');
    grad.addColorStop(0.82, '#f7b267');
    grad.addColorStop(1, '#2a4a6e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Stars fade in overhead, away from the sunset band.
    for (const s of this.stars) {
      const a = clamp(1 - s.y / 320, 0, 1) * (0.55 + 0.45 * Math.sin(t * 1.7 + s.tw));
      ctx.fillStyle = `rgba(230,240,255,${(a * 0.9).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }

    // Aurora ribbons: three translucent sine curtains drifting slowly.
    const ribbons = [
      { base: 52, amp: 30, hue: 'rgba(64,255,170,', width: 38, speed: 0.11 },
      { base: 92, amp: 38, hue: 'rgba(64,220,255,', width: 46, speed: 0.07 },
      { base: 132, amp: 26, hue: 'rgba(170,110,255,', width: 32, speed: 0.05 },
    ];
    for (const rib of ribbons) {
      for (let layer = 3; layer >= 0; layer--) {
        ctx.beginPath();
        for (let x = -40; x <= VIEW_W + 40; x += 32) {
          const y = rib.base + Math.sin(x * 0.004 + t * rib.speed * 6 + layer) * rib.amp
                  + Math.sin(x * 0.011 - t * rib.speed * 3) * 12 + layer * 9;
          if (x === -40) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `${rib.hue}${0.028 + layer * 0.02})`;
        ctx.lineWidth = rib.width - layer * 10;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    }

    // Moon with a soft halo, upper right.
    const mx = 1002, my = 84;
    const halo = ctx.createRadialGradient(mx, my, 8, mx, my, 90);
    halo.addColorStop(0, 'rgba(240,246,255,0.5)');
    halo.addColorStop(1, 'rgba(240,246,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(mx, my, 90, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#eef3ff';
    ctx.beginPath(); ctx.arc(mx, my, 27, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(180,196,226,0.55)';
    ctx.beginPath(); ctx.arc(mx - 8, my + 5, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + 9, my - 9, 4.5, 0, Math.PI * 2); ctx.fill();

    // Sunset glow where the sun touches the sea, ahead-left.
    const sun = project(cam, state.plane.x - 5200, 60, state.plane.z + 6800);
    if (sun) {
      const glow = ctx.createRadialGradient(sun.x, sun.y, 10, sun.x, sun.y, 420);
      glow.addColorStop(0, 'rgba(255,196,110,0.85)');
      glow.addColorStop(0.25, 'rgba(255,140,80,0.38)');
      glow.addColorStop(1, 'rgba(255,120,70,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(sun.x, sun.y, 420, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd9a0';
      ctx.beginPath(); ctx.arc(sun.x, sun.y, 34, 0, Math.PI * 2); ctx.fill();
    }

    // Dusk clouds: flat-bottomed billboards tinted by the sunset.
    for (const cloud of this.clouds) {
      const p = project(cam, cloud.x, cloud.y, cloud.z);
      if (!p || p.depth > 9000) continue;
      const w = cloud.w * p.scale, h = w * 0.16;
      if (w < 30) continue;
      ctx.fillStyle = 'rgba(74,58,104,0.34)';
      for (const [ox, oy, s] of [[0, 0, 1], [-0.32, 0.18, 0.66], [0.34, 0.14, 0.72], [0.05, -0.3, 0.55]]) {
        ctx.beginPath();
        ctx.ellipse(p.x + ox * w, p.y + oy * h, w * 0.5 * s, h * s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(247,160,110,0.22)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + h * 0.55, w * 0.46, h * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawSeaBase(cam) {
    const { ctx } = this;
    const y = clamp(cam.horizonY, 120, VIEW_H);
    const grad = ctx.createLinearGradient(0, y, 0, VIEW_H);
    grad.addColorStop(0, '#7a5a78');
    grad.addColorStop(0.18, '#2e5a7e');
    grad.addColorStop(1, '#123a5c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, VIEW_W, VIEW_H - y);
  }

  // ---- terrain mesh ------------------------------------------------------
  drawTerrain(state, cam) {
    const { ctx } = this;
    const plane = state.plane;
    const cell = 110, half = 24;
    const cx = Math.round(plane.x / cell) * cell;
    const cz = Math.round((plane.z + 700) / cell) * cell;
    const n = half * 2 + 1;
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        heights[j * n + i] = terrainHeight(cx + (i - half) * cell, cz + (j - half) * cell);
      }
    }
    const quads = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const x0 = cx + (i - half) * cell, z0 = cz + (j - half) * cell;
        const h00 = heights[j * n + i], h10 = heights[j * n + i + 1];
        const h01 = heights[(j + 1) * n + i], h11 = heights[(j + 1) * n + i + 1];
        const dist = Math.hypot(x0 + cell / 2 - cam.x, z0 + cell / 2 - cam.z);
        quads.push({ x0, z0, h00, h10, h01, h11, dist });
      }
    }
    quads.sort((a, b) => b.dist - a.dist);
    for (const q of quads) {
      const sea = Math.max(q.h00, q.h10, q.h01, q.h11) < 0.5;
      const y = (h) => Math.max(h, 0);
      const pts = [
        project(cam, q.x0, y(q.h00), q.z0),
        project(cam, q.x0 + cell, y(q.h10), q.z0),
        project(cam, q.x0 + cell, y(q.h11), q.z0 + cell),
        project(cam, q.x0, y(q.h01), q.z0 + cell),
      ];
      if (pts.some((p) => !p)) continue;
      if (pts.every((p) => p.y < -80 || p.y > VIEW_H + 80)) continue;
      const avgH = (q.h00 + q.h10 + q.h01 + q.h11) / 4;
      const slope = Math.max(Math.abs(q.h10 - q.h00), Math.abs(q.h01 - q.h00)) / cell;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < 4; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.closePath();
      ctx.fillStyle = sea && avgH < -3
        ? this.seaColour(q, state.time)
        : terrainColour(avgH, slope, q.dist);
      ctx.fill();
      // Coast foam where land meets lagoon.
      if (!sea && avgH < 9 && avgH > -2) {
        ctx.strokeStyle = 'rgba(255,244,214,0.35)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
    // Island name labels when close enough to read — the chart come alive.
    ctx.font = '600 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    for (const isl of ISLANDS) {
      const d = Math.hypot(isl.x - plane.x, isl.z - plane.z);
      if (d > 3400 || d < 500) continue;
      const p = project(cam, isl.x, Math.max(isl.h, 30) + 60, isl.z);
      if (!p) continue;
      ctx.fillStyle = 'rgba(10,16,40,0.45)';
      const w = ctx.measureText(isl.name).width + 16;
      roundRect(ctx, p.x - w / 2, p.y - 12, w, 22, 11); ctx.fill();
      ctx.fillStyle = 'rgba(255,232,190,0.92)';
      ctx.fillText(isl.name, p.x, p.y + 3);
    }
  }

  seaColour(quad, time) {
    // Checker of two dusk blues with a slow shimmer, so water has texture.
    const checker = ((quad.x0 / 110) + (quad.z0 / 110)) % 2 === 0;
    const shimmer = 0.5 + 0.5 * Math.sin(time * 0.9 + quad.x0 * 0.01 + quad.z0 * 0.013);
    const fog = Math.min(0.7, Math.max(0, (quad.dist - 900) / 5200));
    const base = checker ? [23, 76, 110] : [21, 71, 105];
    const r = (base[0] + shimmer * 14) * (1 - fog) + 96 * fog;
    const g = (base[1] + shimmer * 16) * (1 - fog) + 74 * fog;
    const b = (base[2] + shimmer * 18) * (1 - fog) + 118 * fog;
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }

  // ---- props -------------------------------------------------------------
  drawBoats(state, cam) {
    const { ctx } = this;
    for (const boat of state.boats) {
      const bob = Math.sin(state.time * 1.3 + boat.phase) * 0.8;
      const p = project(cam, boat.x, 2 + bob, boat.z);
      if (!p || p.depth > 4200) continue;
      const s = Math.max(2, 16 * p.scale);
      ctx.fillStyle = 'rgba(30,26,44,0.9)';
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y);
      ctx.lineTo(p.x + s, p.y);
      ctx.lineTo(p.x + s * 0.6, p.y + s * 0.34);
      ctx.lineTo(p.x - s * 0.6, p.y + s * 0.34);
      ctx.closePath(); ctx.fill();
      // The boat's lantern, reflected in a short gold streak.
      const flicker = 0.75 + 0.25 * Math.sin(state.time * 5 + boat.phase * 3);
      ctx.fillStyle = `rgba(255,196,96,${0.9 * flicker})`;
      ctx.beginPath(); ctx.arc(p.x, p.y - s * 0.42, Math.max(1.6, s * 0.16), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,180,90,${0.28 * flicker})`;
      ctx.fillRect(p.x - s * 0.12, p.y + s * 0.4, s * 0.24, s * 1.1);
    }
  }

  drawTown(state, cam) {
    const { ctx } = this;
    for (const house of state.town) {
      const p = project(cam, house.x, house.h, house.z);
      if (!p || p.depth > 3400) continue;
      const w = Math.min(24, house.size * p.scale), h = w * 0.85;
      if (w < 2.5) {
        ctx.fillStyle = `rgba(255,196,110,${house.warm})`;
        ctx.fillRect(p.x - 1.2, p.y - 1.2, 2.4, 2.4);
        continue;
      }
      ctx.fillStyle = '#3a3350';
      ctx.fillRect(p.x - w / 2, p.y - h, w, h);
      ctx.fillStyle = '#7a3b4a';
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.62, p.y - h);
      ctx.lineTo(p.x, p.y - h * 1.5);
      ctx.lineTo(p.x + w * 0.62, p.y - h);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = `rgba(255,205,120,${house.warm})`;
      ctx.fillRect(p.x - w * 0.28, p.y - h * 0.68, w * 0.2, h * 0.3);
      ctx.fillRect(p.x + w * 0.1, p.y - h * 0.68, w * 0.2, h * 0.3);
    }
  }

  drawLighthouse(state, cam) {
    const { ctx } = this;
    const baseH = terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z);
    const base = project(cam, LIGHTHOUSE.x, baseH, LIGHTHOUSE.z);
    const top = project(cam, LIGHTHOUSE.x, baseH + 92, LIGHTHOUSE.z);
    if (!base || !top || base.depth > 7000) return;
    const w = Math.max(3, 13 * base.scale);
    // Striped tower.
    for (let i = 0; i < 5; i++) {
      const y0 = base.y + (top.y - base.y) * (i / 5);
      const y1 = base.y + (top.y - base.y) * ((i + 1) / 5);
      const wi = w * (1 - i * 0.09);
      ctx.fillStyle = i % 2 ? '#c94f5e' : '#f2ead8';
      ctx.fillRect(base.x - wi / 2, y1, wi, y0 - y1 + 1);
    }
    ctx.fillStyle = '#2c2c44';
    ctx.fillRect(top.x - w * 0.42, top.y - w * 0.5, w * 0.84, w * 0.55);
    // Rotating beam sweeping the dusk.
    const ang = state.time * 0.55;
    const beamLen = Math.min(560, 2600 * base.scale);
    for (const dir of [ang, ang + Math.PI]) {
      const ex = top.x + Math.cos(dir) * beamLen;
      const ey = top.y - w * 0.25 + Math.sin(dir) * beamLen * 0.16;
      const grad = ctx.createLinearGradient(top.x, top.y, ex, ey);
      grad.addColorStop(0, 'rgba(255,240,190,0.5)');
      grad.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y - w * 0.25);
      ctx.lineTo(ex, ey - beamLen * 0.045);
      ctx.lineTo(ex, ey + beamLen * 0.045);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath(); ctx.arc(top.x, top.y - w * 0.25, Math.max(2.5, w * 0.3), 0, Math.PI * 2); ctx.fill();
  }

  drawVolcano(state, cam) {
    const { ctx } = this;
    const peak = project(cam, VOLCANO.x, 438, VOLCANO.z);
    if (!peak || peak.depth > 8000) return;
    const s = peak.scale;
    // Lava glow in the crater.
    const glow = ctx.createRadialGradient(peak.x, peak.y, 2, peak.x, peak.y, 90 * s + 12);
    glow.addColorStop(0, 'rgba(255,120,40,0.85)');
    glow.addColorStop(0.4, 'rgba(230,70,30,0.35)');
    glow.addColorStop(1, 'rgba(200,50,20,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(peak.x, peak.y, 90 * s + 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.ellipse(peak.x, peak.y, Math.max(3, 34 * s), Math.max(1.5, 10 * s), 0, 0, Math.PI * 2);
    ctx.fill();
    // Smoke puffs drifting east on the wind.
    for (let i = 0; i < 9; i++) {
      const life = (state.time * 0.045 + i / 9) % 1;
      const px = VOLCANO.x + life * 620;
      const py = 452 + life * 300;
      const pz = VOLCANO.z + Math.sin(i * 2.4) * 40;
      const p = project(cam, px, py, pz);
      if (!p) continue;
      const r = (26 + life * 130) * p.scale;
      ctx.fillStyle = `rgba(196,178,196,${0.34 * (1 - life)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(120,104,128,${0.2 * (1 - life)})`;
      ctx.beginPath(); ctx.arc(p.x + r * 0.3, p.y + r * 0.25, r * 0.7, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ---- floating runway ---------------------------------------------------
  drawRunway(state, cam) {
    const { ctx } = this;
    const { x, z, length, width, deckAlt } = RUNWAY;
    const corner = (along, across, alt = deckAlt) =>
      project(cam, x + across, alt, z + along);
    const deck = [corner(-length / 2, -width / 2), corner(-length / 2, width / 2),
                  corner(length / 2, width / 2), corner(length / 2, -width / 2)];
    if (deck.some((p) => !p)) return;
    const near = Math.min(...deck.map((p) => p.depth));
    if (near > 7500) return;

    // Pontoons and deck skirt so the strip reads as floating, not painted.
    ctx.fillStyle = '#24304a';
    ctx.beginPath();
    ctx.moveTo(deck[0].x, deck[0].y);
    ctx.lineTo(deck[1].x, deck[1].y);
    ctx.lineTo(deck[1].x, deck[1].y + 14 * deck[1].scale);
    ctx.lineTo(deck[0].x, deck[0].y + 14 * deck[0].scale);
    ctx.closePath(); ctx.fill();

    // Asphalt deck with a warm dusk sheen.
    ctx.beginPath();
    ctx.moveTo(deck[0].x, deck[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(deck[i].x, deck[i].y);
    ctx.closePath();
    ctx.fillStyle = '#2e3242';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,150,0.75)';
    ctx.lineWidth = Math.max(1.5, 2.2 * deck[0].scale);
    ctx.stroke();

    // Centreline dashes converging to the far threshold.
    ctx.fillStyle = '#f4ecd8';
    for (let along = -length / 2 + 60; along < length / 2 - 40; along += 92) {
      const a = corner(along, -2.4), b = corner(along, 2.4);
      const c = corner(along + 46, 2.4), d = corner(along + 46, -2.4);
      if (!a || !b || !c || !d) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
      ctx.closePath(); ctx.fill();
    }
    // Threshold piano keys at the approach end.
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const a = corner(-length / 2 + 14, i * 8 - 2.6), b = corner(-length / 2 + 14, i * 8 + 2.6);
      const c = corner(-length / 2 + 74, i * 8 + 2.6), d = corner(-length / 2 + 74, i * 8 - 2.6);
      if (!a || !b || !c || !d) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
      ctx.closePath(); ctx.fill();
    }
    // Runway number, readable on final.
    const num = corner(-length / 2 + 150, 0);
    if (num && num.depth < 2600) {
      ctx.save();
      ctx.translate(num.x, num.y);
      ctx.scale(1, 0.42);
      ctx.font = `900 ${Math.max(14, 54 * num.scale)}px "Trebuchet MS", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(244,236,216,0.92)';
      ctx.fillText('36', 0, 0);
      ctx.restore();
    }
    // Edge lanterns: warm dots marching down both sides of the deck.
    for (let along = -length / 2; along <= length / 2; along += 70) {
      for (const side of [-width / 2 - 4, width / 2 + 4]) {
        const p = corner(along, side, deckAlt + 3);
        if (!p) continue;
        const r = Math.max(1.6, 3.4 * p.scale);
        ctx.fillStyle = 'rgba(255,190,92,0.35)';
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd98a';
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Approach sequencer: a comet of light running toward the threshold.
    for (let i = 1; i <= 7; i++) {
      const along = -length / 2 - i * 85;
      const p = corner(along, 0, deckAlt + 2);
      if (!p) continue;
      const chase = (state.time * 2.2 - i * 0.32) % 1;
      const bright = chase < 0.18 ? 1 : 0.35;
      const r = Math.min(7, Math.max(1.8, 4.2 * p.scale));
      ctx.fillStyle = `rgba(255,240,200,${bright})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(40,44,66,0.9)';
      ctx.fillRect(p.x - r * 0.4, p.y, r * 0.8, Math.min(26, Math.max(2, 10 * p.scale)));
    }
    // PAPI glidepath lights beside the touchdown zone.
    const plane = state.plane;
    const distToDeck = Math.hypot(plane.x - x, plane.z - (z - length / 2));
    const glide = Math.atan2(plane.y - deckAlt, Math.max(60, distToDeck));
    const whites = glide > 0.075 ? 4 : glide > 0.055 ? 3 : glide > 0.038 ? 2 : glide > 0.02 ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      const p = corner(-length / 2 + 190, -width / 2 - 22 - i * 13, deckAlt + 4);
      if (!p) continue;
      const r = Math.max(2, 4.6 * p.scale);
      ctx.fillStyle = i < whites ? '#ffffff' : '#ff4b4b';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ---- lantern rings -------------------------------------------------------
  drawRings(state, cam) {
    const { ctx } = this;
    const rings = state.rings
      .map((ring) => ({ ring, d: Math.hypot(ring.x - cam.x, ring.z - cam.z) }))
      .sort((a, b) => b.d - a.d);
    for (const { ring } of rings) {
      const isNext = ring === state.rings[state.nextRing];
      if (ring.passed && !isNext) continue;
      const pts = [];
      const segs = 30;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const side = Math.cos(a) * ring.r;
        const up = Math.sin(a) * ring.r;
        const px = ring.x + Math.cos(ring.heading) * side;
        const pz = ring.z - Math.sin(ring.heading) * side;
        pts.push(project(cam, px, ring.alt + up, pz));
      }
      if (pts.some((p) => !p)) continue;
      const centre = project(cam, ring.x, ring.alt, ring.z);
      if (!centre || centre.depth > 6500) continue;
      const pulse = isNext ? 1 + Math.sin(state.time * 4) * 0.06 : 1;
      const tube = Math.max(2, 5.5 * centre.scale * pulse);

      if (isNext) {
        // Light pillar so the gate is findable across the archipelago.
        const foot = project(cam, ring.x, 0, ring.z);
        if (foot) {
          const grad = ctx.createLinearGradient(0, centre.y, 0, foot.y);
          grad.addColorStop(0, 'rgba(255,205,110,0.18)');
          grad.addColorStop(1, 'rgba(255,205,110,0)');
          ctx.fillStyle = grad;
          const w = Math.max(3, ring.r * centre.scale * 0.22);
          ctx.fillRect(centre.x - w / 2, centre.y, w, foot.y - centre.y);
        }
      }
      // Glow pass, then the gold tube, then lantern beads on the rim.
      for (const [widthMul, style] of [[3.1, 'rgba(255,170,60,0.28)'],
                                        [1.7, '#e8963c'],
                                        [1, '#ffd98a']]) {
        ctx.beginPath();
        pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.closePath();
        ctx.strokeStyle = isNext ? style : 'rgba(220,190,140,0.55)';
        ctx.lineWidth = tube * widthMul;
        ctx.stroke();
      }
      for (let i = 0; i < segs; i += 2) {
        const p = pts[i];
        const r = Math.max(1.6, 3.6 * centre.scale);
        ctx.fillStyle = isNext ? '#fff0c0' : 'rgba(255,230,180,0.7)';
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      }
      if (isNext) {
        // Chevron + range label above the gate.
        const topY = Math.min(...pts.map((p) => p.y));
        const bob = Math.sin(state.time * 3.2) * 5;
        ctx.fillStyle = '#ffd98a';
        ctx.beginPath();
        ctx.moveTo(centre.x - 16, topY - 34 + bob);
        ctx.lineTo(centre.x + 16, topY - 34 + bob);
        ctx.lineTo(centre.x, topY - 14 + bob);
        ctx.closePath(); ctx.fill();
        const dist = Math.hypot(ring.x - state.plane.x, ring.z - state.plane.z);
        ctx.font = '700 15px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(10,16,40,0.55)';
        const label = `RING ${state.nextRing + 1} · ${Math.round(dist)} m`;
        const w = ctx.measureText(label).width + 18;
        roundRect(ctx, centre.x - w / 2, topY - 66 + bob, w, 24, 12); ctx.fill();
        ctx.fillStyle = '#ffe9bb';
        ctx.fillText(label, centre.x, topY - 49 + bob);
      }
    }
  }

  drawParticles(state, cam) {
    const { ctx } = this;
    for (const p of state.particles) {
      const s = project(cam, p.x, p.y, p.z);
      if (!s) continue;
      const r = Math.max(1, p.size * s.scale * (1 + p.age * 1.6));
      ctx.fillStyle = p.colour.replace('A', String(Math.max(0, p.alpha * (1 - p.age / p.life))));
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ---- the amphibian, chase view ------------------------------------------
  drawPlane(state, cam) {
    const { ctx } = this;
    const plane = state.plane;
    const p = project(cam, plane.x, plane.y, plane.z);
    if (!p) return;
    const s = p.scale;                       // pixels per metre at the plane
    const cx = p.x, cy = p.y + 0.4 * s;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(plane.roll * 0.92);
    const u = s;                             // 1 unit = 1 metre of aeroplane

    // Propeller disc at the far nose, seen edge-on around the fuselage.
    const propR = 1.55 * u;
    ctx.fillStyle = 'rgba(220,228,245,0.16)';
    ctx.beginPath(); ctx.ellipse(0, -1.15 * u, propR, propR * 0.96, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(240,246,255,0.35)';
    ctx.lineWidth = Math.max(1, 0.07 * u);
    ctx.beginPath(); ctx.ellipse(0, -1.15 * u, propR, propR * 0.96, 0, 0, Math.PI * 2); ctx.stroke();
    const blade = state.time * (6 + plane.throttle * 42);
    ctx.strokeStyle = 'rgba(40,36,52,0.75)';
    ctx.lineWidth = Math.max(2, 0.16 * u);
    for (let i = 0; i < 3; i++) {
      const a = blade + i * (Math.PI * 2 / 3);
      ctx.beginPath();
      ctx.moveTo(0, -1.15 * u);
      ctx.lineTo(Math.cos(a) * propR, -1.15 * u + Math.sin(a) * propR * 0.96);
      ctx.stroke();
    }

    // Main wing: high parasol wing with gentle dihedral, cream over teal.
    const span = 7.6 * u, chord = 1.5 * u;
    const wingY = -1.35 * u;
    for (const dir of [-1, 1]) {
      const grad = ctx.createLinearGradient(0, wingY - chord, 0, wingY + chord);
      grad.addColorStop(0, '#fdf3d8');
      grad.addColorStop(0.55, '#f2dfae');
      grad.addColorStop(1, '#d9b878');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(dir * 0.5 * u, wingY - chord * 0.42);
      ctx.lineTo(dir * span, wingY - chord * 0.95);          // tip rises (dihedral)
      ctx.quadraticCurveTo(dir * (span + 0.35 * u), wingY - chord * 0.62,
                           dir * span, wingY - chord * 0.28);
      ctx.lineTo(dir * 0.5 * u, wingY + chord * 0.5);
      ctx.closePath(); ctx.fill();
      // Teal tip band + orange stripe.
      ctx.fillStyle = '#177e7a';
      ctx.beginPath();
      ctx.moveTo(dir * span * 0.82, wingY - chord * 0.86);
      ctx.lineTo(dir * span, wingY - chord * 0.95);
      ctx.quadraticCurveTo(dir * (span + 0.35 * u), wingY - chord * 0.62,
                           dir * span, wingY - chord * 0.28);
      ctx.lineTo(dir * span * 0.82, wingY - chord * 0.2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f08a4b';
      ctx.fillRect(dir > 0 ? span * 0.6 : -span * 0.66, wingY - chord * 0.78,
                   span * 0.06, chord * 0.95);
      // Aileron hinge line.
      ctx.strokeStyle = 'rgba(120,90,50,0.5)';
      ctx.lineWidth = Math.max(1, 0.05 * u);
      ctx.beginPath();
      ctx.moveTo(dir * span * 0.55, wingY + chord * 0.18);
      ctx.lineTo(dir * span * 0.97, wingY - chord * 0.42);
      ctx.stroke();
    }
    // Lantern pods slung under the wing — tonight's cargo, glowing.
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const lx = dir * (2.1 + i * 1.55) * u;
        const ly = wingY + chord * 0.62 + Math.sin(state.time * 2.4 + i + dir) * 0.05 * u;
        const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 0.85 * u);
        glow.addColorStop(0, 'rgba(255,205,110,0.75)');
        glow.addColorStop(1, 'rgba(255,180,80,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(lx, ly, 0.85 * u, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffdf9e';
        ctx.beginPath(); ctx.ellipse(lx, ly, 0.3 * u, 0.4 * u, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(150,90,40,0.8)';
        ctx.lineWidth = Math.max(1, 0.045 * u);
        ctx.beginPath(); ctx.ellipse(lx, ly, 0.3 * u, 0.4 * u, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lx, ly - 0.4 * u); ctx.lineTo(lx, wingY + chord * 0.3); ctx.stroke();
      }
    }

    // Fuselage tapering away to the nose, teal cheatline, glass canopy.
    const bodyGrad = ctx.createLinearGradient(-1.1 * u, 0, 1.1 * u, 0);
    bodyGrad.addColorStop(0, '#c9b183');
    bodyGrad.addColorStop(0.5, '#fdf3d8');
    bodyGrad.addColorStop(1, '#b89a68');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-0.62 * u, 1.9 * u);
    ctx.quadraticCurveTo(-1.05 * u, 0.2 * u, -0.78 * u, -1.5 * u);
    ctx.quadraticCurveTo(-0.4 * u, -2.05 * u, 0, -2.1 * u);
    ctx.quadraticCurveTo(0.4 * u, -2.05 * u, 0.78 * u, -1.5 * u);
    ctx.quadraticCurveTo(1.05 * u, 0.2 * u, 0.62 * u, 1.9 * u);
    ctx.quadraticCurveTo(0, 2.25 * u, -0.62 * u, 1.9 * u);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#177e7a';
    ctx.beginPath();
    ctx.moveTo(-0.98 * u, -0.1 * u);
    ctx.quadraticCurveTo(0, 0.35 * u, 0.98 * u, -0.1 * u);
    ctx.lineTo(0.9 * u, 0.55 * u);
    ctx.quadraticCurveTo(0, 0.95 * u, -0.9 * u, 0.55 * u);
    ctx.closePath(); ctx.fill();
    // Canopy glass with aurora reflection.
    const glass = ctx.createLinearGradient(0, -1.9 * u, 0, -0.7 * u);
    glass.addColorStop(0, '#bfe8ff');
    glass.addColorStop(0.5, '#3d7ea6');
    glass.addColorStop(1, '#1d4a66');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.ellipse(0, -1.28 * u, 0.52 * u, 0.62 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,255,190,0.35)';
    ctx.beginPath();
    ctx.ellipse(-0.16 * u, -1.5 * u, 0.2 * u, 0.34 * u, -0.4, 0, Math.PI * 2);
    ctx.fill();
    // Spinner.
    ctx.fillStyle = '#f08a4b';
    ctx.beginPath(); ctx.arc(0, -1.15 * u, 0.24 * u, 0, Math.PI * 2); ctx.fill();

    // Tail feathers nearest the camera: fin with lantern emblem, stabiliser.
    ctx.fillStyle = '#177e7a';
    ctx.beginPath();
    ctx.moveTo(-0.14 * u, 2.0 * u);
    ctx.lineTo(-0.14 * u, 0.55 * u);
    ctx.quadraticCurveTo(0, 0.1 * u, 0.14 * u, 0.55 * u);
    ctx.lineTo(0.14 * u, 2.0 * u);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath(); ctx.arc(0, 1.05 * u, 0.3 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f08a4b';
    ctx.beginPath(); ctx.arc(0, 1.05 * u, 0.17 * u, 0, Math.PI * 2); ctx.fill();
    for (const dir of [-1, 1]) {
      const grad = ctx.createLinearGradient(0, 1.4 * u, 0, 2.3 * u);
      grad.addColorStop(0, '#fdf3d8');
      grad.addColorStop(1, '#d9b878');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(dir * 0.3 * u, 1.72 * u);
      ctx.lineTo(dir * 2.9 * u, 1.42 * u);
      ctx.quadraticCurveTo(dir * 3.15 * u, 1.78 * u, dir * 2.9 * u, 2.08 * u);
      ctx.lineTo(dir * 0.3 * u, 2.28 * u);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f08a4b';
      ctx.fillRect(dir > 0 ? 2.45 * u : -2.75 * u, 1.5 * u, 0.3 * u, 0.52 * u);
    }

    // Twin floats on struts — she is an amphibian, after all.
    for (const dir of [-1, 1]) {
      ctx.strokeStyle = '#5a4a38';
      ctx.lineWidth = Math.max(2, 0.11 * u);
      ctx.beginPath();
      ctx.moveTo(dir * 0.7 * u, 0.7 * u); ctx.lineTo(dir * 1.85 * u, 2.5 * u);
      ctx.moveTo(dir * 0.7 * u, -0.6 * u); ctx.lineTo(dir * 1.85 * u, 2.2 * u);
      ctx.moveTo(dir * 3.4 * u, wingY + 0.4 * u); ctx.lineTo(dir * 1.9 * u, 2.35 * u);
      ctx.stroke();
      const floatGrad = ctx.createLinearGradient(0, 2.1 * u, 0, 3.1 * u);
      floatGrad.addColorStop(0, '#fdf3d8');
      floatGrad.addColorStop(0.6, '#e8cf9a');
      floatGrad.addColorStop(1, '#177e7a');
      ctx.fillStyle = floatGrad;
      ctx.beginPath();
      ctx.moveTo(dir * 1.45 * u, 2.95 * u);
      ctx.quadraticCurveTo(dir * 1.4 * u, 2.25 * u, dir * 1.85 * u, 2.12 * u);
      ctx.quadraticCurveTo(dir * 2.3 * u, 2.25 * u, dir * 2.25 * u, 2.95 * u);
      ctx.quadraticCurveTo(dir * 1.85 * u, 3.2 * u, dir * 1.45 * u, 2.95 * u);
      ctx.closePath(); ctx.fill();
      if (plane.gear) {
        ctx.fillStyle = '#22222e';
        ctx.beginPath(); ctx.arc(dir * 1.85 * u, 3.32 * u, 0.3 * u, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c8c8d4';
        ctx.beginPath(); ctx.arc(dir * 1.85 * u, 3.32 * u, 0.13 * u, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Navigation lights: red port, green starboard, white tail strobe.
    const blink = (state.time * 1.4) % 1 < 0.12;
    ctx.fillStyle = '#ff4b4b';
    ctx.beginPath(); ctx.arc(-span, wingY - chord * 0.6, Math.max(2.5, 0.17 * u), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3dff8a';
    ctx.beginPath(); ctx.arc(span, wingY - chord * 0.6, Math.max(2.5, 0.17 * u), 0, Math.PI * 2); ctx.fill();
    if (blink) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(0, 2.2 * u, Math.max(3, 0.22 * u), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Soft shadow blob on ground or water below, a landing height cue.
    const groundY = Math.max(0, terrainHeight(plane.x, plane.z));
    const shadow = project(cam, plane.x + 12, groundY + 0.5, plane.z + 8);
    if (shadow && plane.y - groundY > 9 && plane.y - groundY < 320) {
      const r = Math.min(34, Math.max(6, 8.5 * shadow.scale));
      ctx.fillStyle = `rgba(8,10,28,${0.22 * (1 - (plane.y - groundY) / 340)})`;
      ctx.beginPath(); ctx.ellipse(shadow.x, shadow.y, r, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ---- HUD: tapes, mission panel, minimap, instrument cluster -------------
  drawHud(state, cam) {
    const { ctx } = this;
    const plane = state.plane;
    const spdKt = plane.speed * KNOTS;
    const altFt = plane.y * FEET;
    const hdg = headingDegrees(plane);

    this.drawCompassTape(hdg);
    this.drawSpeedTape(spdKt, plane);
    this.drawAltitudeTape(altFt, plane);
    this.drawMissionPanel(state);
    this.drawMinimap(state);
    this.drawInstrumentPanel(state, spdKt, altFt, hdg);
    this.drawWarnings(state);
    if (state.message && state.time < state.messageUntil) {
      ctx.font = '700 26px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      const w = ctx.measureText(state.message).width + 44;
      ctx.fillStyle = 'rgba(10,16,40,0.62)';
      roundRect(ctx, VIEW_W / 2 - w / 2, 128, w, 44, 22); ctx.fill();
      ctx.fillStyle = '#ffe9bb';
      ctx.fillText(state.message, VIEW_W / 2, 158);
    }
    void cam;
  }

  drawCompassTape(hdg) {
    const { ctx } = this;
    const cx = VIEW_W / 2, y = 16, w = 430, h = 40;
    ctx.fillStyle = 'rgba(8,12,32,0.72)';
    roundRect(ctx, cx - w / 2, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,138,0.5)';
    ctx.lineWidth = 1.2;
    roundRect(ctx, cx - w / 2, y, w, h, 10); ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - w / 2 + 4, y, w - 8, h); ctx.clip();
    ctx.textAlign = 'center';
    for (let d = -60; d <= 60; d += 5) {
      const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
      const offset = ((deg - hdg + 540) % 360) - 180;
      const x = cx + offset * 3.4;
      const major = deg % 30 === 0;
      ctx.strokeStyle = major ? '#ffe9bb' : 'rgba(200,215,245,0.6)';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(x, y + h - 4); ctx.lineTo(x, y + h - (major ? 16 : 10)); ctx.stroke();
      if (major) {
        const label = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W'
                    : String(deg / 10).padStart(2, '0');
        ctx.font = deg % 90 === 0 ? '800 17px "Trebuchet MS", sans-serif'
                                  : '700 13px "Trebuchet MS", sans-serif';
        ctx.fillStyle = deg % 90 === 0 ? '#ffd98a' : '#dbe7ff';
        ctx.fillText(label, x, y + 19);
      }
    }
    ctx.restore();
    // Heading readout box under the tape centre.
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.moveTo(cx - 9, y + h + 2); ctx.lineTo(cx + 9, y + h + 2); ctx.lineTo(cx, y + h + 13);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(8,12,32,0.85)';
    roundRect(ctx, cx - 52, y + h + 14, 104, 30, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,138,0.65)';
    roundRect(ctx, cx - 52, y + h + 14, 104, 30, 8); ctx.stroke();
    ctx.font = '800 19px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9bb';
    ctx.fillText(`HDG ${String(Math.round(hdg)).padStart(3, '0')}°`, cx, y + h + 36);
  }

  drawSpeedTape(spdKt, plane) {
    const { ctx } = this;
    const x = 18, y = 196, w = 92, h = 304, cy = y + h / 2;
    ctx.fillStyle = 'rgba(8,12,32,0.68)';
    roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(140,220,255,0.45)';
    roundRect(ctx, x, y, w, h, 12); ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y + 6, w, h - 12); ctx.clip();
    ctx.textAlign = 'right';
    for (let kt = 0; kt <= 240; kt += 10) {
      const yy = cy + (spdKt - kt) * 2.6;
      if (yy < y + 30 || yy > y + h - 6) continue;
      const major = kt % 20 === 0;
      ctx.strokeStyle = kt < 55 ? '#ff8a7a' : '#bfe3ff';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(x + w - (major ? 20 : 12), yy); ctx.lineTo(x + w - 4, yy); ctx.stroke();
      if (major) {
        ctx.font = '700 14px "Trebuchet MS", sans-serif';
        ctx.fillStyle = kt < 55 ? '#ffb0a0' : '#dbe7ff';
        ctx.fillText(String(kt), x + w - 26, yy + 5);
      }
    }
    // Stall band.
    const stallY = cy + (spdKt - 52) * 2.6;
    ctx.fillStyle = 'rgba(255,75,75,0.28)';
    ctx.fillRect(x + w - 10, Math.max(y, stallY), 6, y + h - Math.max(y, stallY));
    ctx.restore();
    ctx.font = '800 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8cdcff';
    ctx.fillText('SPD · KTS', x + w / 2, y + 22);
    // Current speed box.
    ctx.fillStyle = plane.stalled ? '#a32323' : '#0e2c4a';
    roundRect(ctx, x + 6, cy - 21, w - 12, 42, 8); ctx.fill();
    ctx.strokeStyle = plane.stalled ? '#ff8a7a' : '#8cdcff';
    ctx.lineWidth = 1.6;
    roundRect(ctx, x + 6, cy - 21, w - 12, 42, 8); ctx.stroke();
    ctx.font = '900 27px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(Math.round(spdKt)), x + w / 2, cy + 10);
  }

  drawAltitudeTape(altFt, plane) {
    const { ctx } = this;
    const w = 104, x = VIEW_W - w - 18, y = 208, h = 292, cy = y + h / 2;
    ctx.fillStyle = 'rgba(8,12,32,0.68)';
    roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(140,255,190,0.45)';
    roundRect(ctx, x, y, w, h, 12); ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y + 6, w, h - 12); ctx.clip();
    ctx.textAlign = 'left';
    for (let ft = 0; ft <= 4600; ft += 100) {
      const yy = cy + (altFt - ft) * 0.24;
      if (yy < y + 30 || yy > y + h - 6) continue;
      const major = ft % 500 === 0;
      ctx.strokeStyle = '#baffd6';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(x + 4, yy); ctx.lineTo(x + (major ? 22 : 13), yy); ctx.stroke();
      if (major) {
        ctx.font = '700 13px "Trebuchet MS", sans-serif';
        ctx.fillStyle = '#d9ffe8';
        ctx.fillText(ft >= 1000 ? `${(ft / 1000).toFixed(1)}k` : String(ft), x + 26, yy + 4);
      }
    }
    ctx.restore();
    ctx.font = '800 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8affbe';
    ctx.fillText('ALT · FT', x + w / 2, y + 22);
    ctx.fillStyle = '#0e3a2a';
    roundRect(ctx, x + 6, cy - 21, w - 12, 42, 8); ctx.fill();
    ctx.strokeStyle = '#8affbe';
    ctx.lineWidth = 1.6;
    roundRect(ctx, x + 6, cy - 21, w - 12, 42, 8); ctx.stroke();
    ctx.font = '900 25px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(altFt >= 1000 ? `${(altFt / 1000).toFixed(2)}k` : String(Math.round(altFt)),
                 x + w / 2, cy + 9);
    // Vertical speed arrow beside the box.
    const vyFt = plane.vy * FEET * 60;
    ctx.font = '700 14px "Trebuchet MS", sans-serif';
    ctx.fillStyle = vyFt >= 0 ? '#8affbe' : '#ffb0a0';
    ctx.fillText(`${vyFt >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(vyFt / 10) * 10)} fpm`,
                 x + w / 2, y + h - 14);
  }

  drawMissionPanel(state) {
    const { ctx } = this;
    const x = 18, y = 16, w = 252, h = 132;
    ctx.fillStyle = 'rgba(8,12,32,0.72)';
    roundRect(ctx, x, y, w, h, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,138,0.5)';
    roundRect(ctx, x, y, w, h, 14); ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = '900 17px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText(`🏮 LANTERN RUN ${state.run}`, x + 16, y + 30);
    const done = state.rings.filter((r) => r.passed).length;
    ctx.font = '700 15px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#eaf2ff';
    ctx.fillText(state.nextRing < state.rings.length
      ? `Rings  ${done} / ${state.rings.length}   →  ring ${state.nextRing + 1}`
      : `Rings  ${done} / ${state.rings.length}   →  LAND RWY 36`, x + 16, y + 58);
    // Ring pips.
    state.rings.forEach((ring, i) => {
      const px = x + 22 + i * 24, py = y + 80;
      ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2);
      ctx.fillStyle = ring.passed ? '#ffd98a' : 'rgba(160,175,210,0.35)';
      ctx.fill();
      if (i === state.nextRing) {
        ctx.strokeStyle = '#fff0c0';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 11 + Math.sin(state.time * 4) * 1.6, 0, Math.PI * 2); ctx.stroke();
      }
    });
    const mins = Math.floor(state.elapsed / 60);
    const secs = Math.floor(state.elapsed % 60);
    ctx.font = '700 15px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#eaf2ff';
    ctx.fillText(`Score ${state.score}    Time ${mins}:${String(secs).padStart(2, '0')}`,
                 x + 16, y + 112);
    if (state.wind !== 0) {
      ctx.font = '600 13px "Trebuchet MS", sans-serif';
      ctx.fillStyle = '#bfe3ff';
      ctx.fillText(`Crosswind ${state.wind > 0 ? '→' : '←'} ${Math.abs(state.wind).toFixed(0)} m/s`,
                   x + 150, y + 112);
    }
  }

  drawMinimap(state) {
    const { ctx } = this;
    const cx = VIEW_W - 104, cy = 104, r = 82;
    const scale = r / 4300;
    const mapX = (wx) => cx + (wx - state.plane.x) * scale;
    const mapY = (wz) => cy - (wz - state.plane.z) * scale;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(10,30,58,0.88)';
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    for (const isl of ISLANDS) {
      ctx.fillStyle = isl.kind === 'volcano' ? '#8a6a72' : '#2e7a54';
      ctx.beginPath();
      ctx.arc(mapX(isl.x), mapY(isl.z), isl.r * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,232,190,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Runway strip.
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mapX(RUNWAY.x), mapY(RUNWAY.z - RUNWAY.length / 2));
    ctx.lineTo(mapX(RUNWAY.x), mapY(RUNWAY.z + RUNWAY.length / 2));
    ctx.stroke();
    // Course line and rings.
    ctx.strokeStyle = 'rgba(255,217,138,0.55)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    state.rings.forEach((ring, i) => {
      if (i === 0) ctx.moveTo(mapX(ring.x), mapY(ring.z));
      else ctx.lineTo(mapX(ring.x), mapY(ring.z));
    });
    ctx.stroke();
    ctx.setLineDash([]);
    state.rings.forEach((ring, i) => {
      ctx.beginPath();
      ctx.arc(mapX(ring.x), mapY(ring.z), i === state.nextRing ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = ring.passed ? '#8affbe' : i === state.nextRing ? '#ffd98a' : '#e8eefc';
      ctx.fill();
    });
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,217,138,0.65)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.font = '800 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText('N', cx, cy - r + 16);
    // Plane arrow, rotated to heading (map is north-up).
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.plane.heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f08a4b';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  drawInstrumentPanel(state, spdKt, altFt, hdg) {
    const { ctx } = this;
    const plane = state.plane;
    const y = VIEW_H - 138;
    const grad = ctx.createLinearGradient(0, y, 0, VIEW_H);
    grad.addColorStop(0, 'rgba(16,20,40,0.88)');
    grad.addColorStop(1, 'rgba(8,10,26,0.96)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, VIEW_W, 138);
    ctx.fillStyle = 'rgba(255,217,138,0.55)';
    ctx.fillRect(0, y, VIEW_W, 2);

    const gauges = [
      { x: 330, label: 'ATTITUDE' },
      { x: 478, label: 'AIRSPEED' },
      { x: 626, label: 'ALTIMETER' },
      { x: 774, label: 'HEADING' },
      { x: 922, label: 'VERT SPEED' },
    ];
    const gy = y + 62, gr = 47;
    for (const g of gauges) {
      ctx.beginPath(); ctx.arc(g.x, gy, gr + 5, 0, Math.PI * 2);
      ctx.fillStyle = '#232842'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,217,138,0.6)';
      ctx.lineWidth = 1.6; ctx.stroke();
      ctx.font = '800 11px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd98a';
      ctx.fillText(g.label, g.x, gy + gr + 22);
    }
    this.gaugeAttitude(gauges[0].x, gy, gr, plane);
    this.gaugeAirspeed(gauges[1].x, gy, gr, spdKt);
    this.gaugeAltimeter(gauges[2].x, gy, gr, altFt);
    this.gaugeHeading(gauges[3].x, gy, gr, hdg);
    this.gaugeVsi(gauges[4].x, gy, gr, plane.vy * FEET * 60);

    // Throttle and fuel bars on the left of the panel.
    this.panelBar(56, y + 30, 196, 'THROTTLE', plane.throttle, '#f08a4b',
                  `${Math.round(plane.throttle * 100)}%${plane.boost ? ' BOOST' : ''}`);
    this.panelBar(56, y + 78, 196, 'FUEL', plane.fuel / 100,
                  plane.fuel < 22 ? '#ff6b5e' : '#8affbe', `${Math.round(plane.fuel)}%`);
    // Gear / flaps lamps on the right.
    this.panelLamp(1036, y + 34, 'GEAR', plane.gear, plane.gear ? '#8affbe' : '#5a6480');
    this.panelLamp(1036, y + 74, 'FLAPS', plane.flaps, plane.flaps ? '#8cdcff' : '#5a6480');
    ctx.font = '600 12.5px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(219,231,255,0.85)';
    ctx.fillText('W/S pitch · A/D roll · Shift/Ctrl throttle', 1036, y + 116);
    ctx.fillText('Space boost · G gear · F flaps · P pause', 1036, y + 132 - 14 + 14);
  }

  panelBar(x, y, w, label, frac, colour, value) {
    const { ctx } = this;
    ctx.font = '800 12px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#dbe7ff';
    ctx.fillText(label, x, y - 6);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe9bb';
    ctx.fillText(value, x + w, y - 6);
    ctx.fillStyle = 'rgba(90,100,140,0.5)';
    roundRect(ctx, x, y, w, 15, 7); ctx.fill();
    ctx.fillStyle = colour;
    if (frac > 0.01) { roundRect(ctx, x, y, Math.max(14, w * clamp(frac, 0, 1)), 15, 7); ctx.fill(); }
    ctx.strokeStyle = 'rgba(219,231,255,0.4)';
    roundRect(ctx, x, y, w, 15, 7); ctx.stroke();
  }

  panelLamp(x, y, label, on, colour) {
    const { ctx } = this;
    ctx.beginPath(); ctx.arc(x + 10, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = on ? colour : 'rgba(90,100,128,0.45)';
    ctx.fill();
    ctx.font = '800 14px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = on ? '#ffffff' : 'rgba(190,200,225,0.75)';
    ctx.fillText(`${label} ${on ? 'DOWN' : 'UP'}`, x + 28, y + 5);
  }

  gaugeAttitude(x, y, r, plane) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(x, y);
    ctx.rotate(-plane.roll);
    const pitchPx = plane.pitch * r * 1.5;
    ctx.fillStyle = '#3d7ea6';
    ctx.fillRect(-r * 1.5, -r * 1.5 + pitchPx, r * 3, r * 1.5);
    ctx.fillStyle = '#8a5a3b';
    ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 1.5);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-r * 1.5, pitchPx); ctx.lineTo(r * 1.5, pitchPx); ctx.stroke();
    ctx.lineWidth = 1.2;
    for (const d of [-20, -10, 10, 20]) {
      const yy = pitchPx - d * r / 34;
      const w = Math.abs(d) === 10 ? r * 0.42 : r * 0.26;
      ctx.beginPath(); ctx.moveTo(-w, yy); ctx.lineTo(w, yy); ctx.stroke();
    }
    ctx.restore();
    // Fixed aircraft symbol.
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.62, y); ctx.lineTo(x - r * 0.18, y);
    ctx.lineTo(x - r * 0.18, y + r * 0.16);
    ctx.moveTo(x + r * 0.62, y); ctx.lineTo(x + r * 0.18, y);
    ctx.lineTo(x + r * 0.18, y + r * 0.16);
    ctx.stroke();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fill();
  }

  gaugeDial(x, y, r, frac, colour, ticks, numbers) {
    const { ctx } = this;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#10142c'; ctx.fill();
    ctx.textAlign = 'center';
    for (let i = 0; i <= ticks; i++) {
      const a = Math.PI * 0.75 + (i / ticks) * Math.PI * 1.5;
      const major = i % 2 === 0;
      ctx.strokeStyle = '#dbe7ff';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * (major ? 0.78 : 0.85), y + Math.sin(a) * r * (major ? 0.78 : 0.85));
      ctx.lineTo(x + Math.cos(a) * r * 0.94, y + Math.sin(a) * r * 0.94);
      ctx.stroke();
      if (numbers && major) {
        ctx.font = '700 11px "Trebuchet MS", sans-serif';
        ctx.fillStyle = '#dbe7ff';
        ctx.fillText(numbers(i), x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6 + 4);
      }
    }
    const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(a) * r * 0.18, y - Math.sin(a) * r * 0.18);
    ctx.lineTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82);
    ctx.stroke();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
  }

  gaugeAirspeed(x, y, r, spdKt) {
    this.gaugeDial(x, y, r, spdKt / 240, '#8cdcff', 12, (i) => String(i * 20));
  }

  gaugeAltimeter(x, y, r, altFt) {
    // Hundreds needle sweeps once per 1,000 ft; drum shows the thousands.
    this.gaugeDial(x, y, r, (altFt % 1000) / 1000, '#8affbe', 10, (i) => String(i));
    const { ctx } = this;
    ctx.font = '800 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.floor(altFt / 1000)},${String(Math.floor(altFt % 1000)).padStart(3, '0')}`,
                 x, y + r * 0.7);
  }

  gaugeHeading(x, y, r, hdg) {
    const { ctx } = this;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#10142c'; ctx.fill();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-hdg * Math.PI / 180);
    ctx.textAlign = 'center';
    for (let d = 0; d < 360; d += 30) {
      const a = d * Math.PI / 180 - Math.PI / 2;
      const label = d === 0 ? 'N' : d === 90 ? 'E' : d === 180 ? 'S' : d === 270 ? 'W' : String(d / 10);
      ctx.font = d % 90 === 0 ? '900 15px "Trebuchet MS", sans-serif'
                              : '700 11px "Trebuchet MS", sans-serif';
      ctx.fillStyle = d === 0 ? '#ffd98a' : '#dbe7ff';
      ctx.fillText(label, Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72 + 5);
      ctx.strokeStyle = '#dbe7ff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88);
      ctx.lineTo(Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.moveTo(x - 7, y - r + 2); ctx.lineTo(x + 7, y - r + 2); ctx.lineTo(x, y - r + 13);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f08a4b';
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.34); ctx.lineTo(x + r * 0.2, y + r * 0.3);
    ctx.lineTo(x, y + r * 0.16); ctx.lineTo(x - r * 0.2, y + r * 0.3);
    ctx.closePath(); ctx.fill();
  }

  gaugeVsi(x, y, r, fpm) {
    // Zero at nine o'clock, climb sweeps up, sink sweeps down.
    const frac = 0.5 + clamp(fpm, -2000, 2000) / 4000;
    this.gaugeDial(x, y, r, frac, fpm >= 0 ? '#8affbe' : '#ffb0a0', 8,
                   (i) => String(Math.abs(i - 4) * 5));
  }

  drawWarnings(state) {
    const { ctx } = this;
    const plane = state.plane;
    const warnings = [];
    if (plane.stalled) warnings.push(['⚠ STALL — nose down, add power', '#ff5e4b']);
    if (plane.fuel < 18 && plane.fuel > 0) warnings.push(['⛽ LOW FUEL', '#ffb347']);
    if (plane.fuel <= 0) warnings.push(['⛽ FUEL EMPTY — glide to the deck', '#ff5e4b']);
    const ground = Math.max(0, terrainHeight(plane.x, plane.z));
    if (plane.y - ground < 55 && plane.vy < -6) warnings.push(['⚠ PULL UP', '#ff5e4b']);
    if (state.nextRing >= state.rings.length && !plane.gear && plane.y < 190) {
      warnings.push(['🛬 GEAR UP — press G before landing', '#ffd98a']);
    }
    warnings.slice(0, 2).forEach(([text, colour], i) => {
      if (Math.floor(state.time * 2.4) % 2 === 1 && colour === '#ff5e4b') return;
      ctx.font = '900 24px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      const w = ctx.measureText(text).width + 40;
      const y = 196 + i * 48;
      ctx.fillStyle = 'rgba(40,8,10,0.72)';
      roundRect(ctx, VIEW_W / 2 - w / 2, y, w, 40, 12); ctx.fill();
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.8;
      roundRect(ctx, VIEW_W / 2 - w / 2, y, w, 40, 12); ctx.stroke();
      ctx.fillStyle = colour;
      ctx.fillText(text, VIEW_W / 2, y + 28);
    });
  }

  // ---- overlays ------------------------------------------------------------
  drawTitle(state) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(6,8,26,0.34)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.font = '900 76px "Trebuchet MS", sans-serif';
    ctx.shadowColor = 'rgba(64,255,190,0.65)';
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#fdf3d8';
    ctx.fillText('AURORA ARCHIPELAGO', VIEW_W / 2, 128);
    ctx.shadowBlur = 0;
    ctx.font = '800 34px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText('🏮  L A N T E R N   R U N  🏮', VIEW_W / 2, 178);
    ctx.font = '600 19px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#eaf2ff';
    ctx.fillText('Fly the lanterns through every golden ring, then land on the floating deck at Lantern Port.',
                 VIEW_W / 2, 216);

    const bx = VIEW_W / 2 - 330, by = 486, bw = 660, bh = 196;
    ctx.fillStyle = 'rgba(8,12,32,0.78)';
    roundRect(ctx, bx, by, bw, bh, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,138,0.6)';
    ctx.lineWidth = 1.6;
    roundRect(ctx, bx, by, bw, bh, 18); ctx.stroke();
    ctx.font = '700 17.5px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#dbe7ff';
    const lines = [
      'W / S or ↑ ↓ — pitch        A / D or ← → — roll into turns',
      'Shift / Ctrl — throttle      Space — boost (drinks fuel)',
      'G — landing gear      F — flaps      Mouse — gentle steering',
      'Watch the stall: slow + nose-high = falling. Mind fuel and wind.',
    ];
    lines.forEach((line, i) => ctx.fillText(line, VIEW_W / 2, by + 42 + i * 31));
    const pulse = 0.72 + 0.28 * Math.sin(state.time * 3.4);
    ctx.font = '900 25px "Trebuchet MS", sans-serif';
    ctx.fillStyle = `rgba(255,217,138,${pulse})`;
    ctx.fillText('▶  PRESS ENTER TO FLY  ◀', VIEW_W / 2, by + bh - 22);
  }

  drawVerdict(state) {
    const { ctx } = this;
    const v = state.verdict;
    ctx.fillStyle = 'rgba(6,8,26,0.42)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const bw = 620, bh = 372, bx = VIEW_W / 2 - bw / 2, by = 150;
    ctx.fillStyle = 'rgba(8,12,32,0.88)';
    roundRect(ctx, bx, by, bw, bh, 22); ctx.fill();
    ctx.strokeStyle = v.outcome === 'crash' ? 'rgba(255,110,90,0.8)' : 'rgba(255,217,138,0.8)';
    ctx.lineWidth = 2.2;
    roundRect(ctx, bx, by, bw, bh, 22); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '900 46px "Trebuchet MS", sans-serif';
    ctx.fillStyle = v.outcome === 'crash' ? '#ff9a86' : '#ffd98a';
    ctx.fillText(v.outcome === 'crash' ? '💥 ' + v.grade : '🏮 ' + v.grade, VIEW_W / 2, by + 66);
    ctx.font = '600 18px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#dbe7ff';
    ctx.fillText(v.note, VIEW_W / 2, by + 100);
    const rows = [
      ['Lantern rings', `${state.rings.filter((r) => r.passed).length} / ${state.rings.length}`],
      ['Ring score', String(state.ringScore)],
      ['Landing score', String(v.score)],
      ['Fuel remaining', `${Math.round(state.plane.fuel)}%`],
      ['Flight time', `${Math.floor(state.elapsed / 60)}:${String(Math.floor(state.elapsed % 60)).padStart(2, '0')}`],
      ['TOTAL', String(state.score)],
    ];
    rows.forEach(([label, value], i) => {
      const y = by + 148 + i * 34;
      ctx.font = label === 'TOTAL' ? '900 24px "Trebuchet MS", sans-serif'
                                   : '700 18px "Trebuchet MS", sans-serif';
      ctx.fillStyle = label === 'TOTAL' ? '#ffd98a' : '#aebfe0';
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 90, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = label === 'TOTAL' ? '#ffd98a' : '#ffffff';
      ctx.fillText(value, bx + bw - 90, y);
    });
    ctx.textAlign = 'center';
    ctx.font = '800 20px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#8affbe';
    ctx.fillText(v.outcome === 'crash'
      ? 'Press Enter to fly the run again'
      : `Press Enter for Lantern Run ${state.run + 1} — tighter rings, stronger wind`,
      VIEW_W / 2, by + bh - 24);
  }

  drawPaused() {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(6,8,26,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.font = '900 54px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#fdf3d8';
    ctx.fillText('⏸ PAUSED', VIEW_W / 2, 330);
    ctx.font = '700 20px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#dbe7ff';
    ctx.fillText('P or Esc to resume · R to restart the run · M to mute', VIEW_W / 2, 376);
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}
