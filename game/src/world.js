// world.js — the Aurora Archipelago itself: a volcanic island chain at dusk,
// built from analytic height bumps so terrain, collision and the minimap all
// read the same ground. No assets: every island, the harbour town, the
// lighthouse and the floating runway are numbers in this file.

export const SEA_LEVEL = 0;

// Islands: x/z in metres (x east, z north), r = radius, h = peak height.
// kind drives colour and props: volcano, harbour, lighthouse, jungle, rock.
export const ISLANDS = [
  { name: 'Emberpeak',    x: -1500, z: 2600, r: 1150, h: 430, kind: 'volcano' },
  { name: 'Lantern Port', x:  900,  z: 3400, r: 980,  h: 150, kind: 'harbour' },
  { name: 'Widow Light',  x: -2600, z: 900,  r: 620,  h: 210, kind: 'lighthouse' },
  { name: 'Moth Island',  x:  2400, z: 1500, r: 820,  h: 190, kind: 'jungle' },
  { name: 'Twin Sisters', x:  300,  z: 5200, r: 900,  h: 260, kind: 'jungle' },
  { name: 'Gull Rock',    x: -900,  z: -600, r: 520,  h: 95,  kind: 'rock' },
  { name: 'Salt Cay',     x:  1900, z: -900, r: 640,  h: 70,  kind: 'rock' },
  { name: 'Far Aurora',   x: -3400, z: 4200, r: 1050, h: 300, kind: 'jungle' },
  { name: 'Home Cay',     x:  0,    z: -2400, r: 760, h: 110, kind: 'jungle' },
];

// The floating runway off Lantern Port: a lantern-lit deck on pontoons.
// heading is radians, 0 = north (+z), growing clockwise seen from above.
export const RUNWAY = {
  x: 900, z: 4550, heading: 0, length: 980, width: 64, deckAlt: 14,
  name: 'Lantern Port RWY 36',
};

// Deterministic hash noise so the coast wrinkles the same way every run.
function hashNoise(x, z) {
  const s = Math.sin(x * 0.0113 + z * 0.0171) * 43758.5453;
  return s - Math.floor(s);
}

// Ground height in metres at (x, z). Negative is open sea.
export function terrainHeight(x, z) {
  let h = -26;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = (dx * dx + dz * dz) / (isl.r * isl.r);
    if (d2 > 2.6) continue;
    // Smooth cone with a flattened shore shelf, plus coast wrinkles.
    const cone = Math.exp(-d2 * 1.55);
    const wrinkle = 1 + 0.16 * Math.sin(Math.atan2(dz, dx) * 5 + isl.x * 0.001)
                      + 0.10 * (hashNoise(Math.round(x / 90), Math.round(z / 90)) - 0.5);
    h = Math.max(h, -18 + (isl.h + 18) * cone * wrinkle);
  }
  // Gentle sea floor undulation so shallow water reads as sandbars.
  if (h < 2) h += 3.5 * Math.sin(x * 0.0016) * Math.cos(z * 0.0013);
  return h;
}

// Colour ramp for a terrain height: dusk sea, sand, jungle, rock, ash, snow.
export function terrainColour(h, slope, dist) {
  let r, g, b;
  if (h < -14)      { r = 16;  g = 52;  b = 86; }    // deep dusk sea
  else if (h < -3)  { r = 22;  g = 84;  b = 110; }   // open water
  else if (h < 1.5) { r = 38;  g = 128; b = 132; }   // lagoon shallows
  else if (h < 7)   { r = 214; g = 178; b = 118; }   // wet sand
  else if (h < 60)  { r = 52;  g = 116; b = 66; }    // jungle lowland
  else if (h < 150) { r = 44;  g = 96;  b = 62; }    // high jungle
  else if (h < 260) { r = 96;  g = 88;  b = 84; }    // volcanic rock
  else if (h < 398) { r = 70;  g = 62;  b = 70; }    // ash slopes
  else              { r = 226; g = 220; b = 232; }   // aurora-lit summit snow
  // Slope shading: steep faces darken toward basalt.
  const shade = 1 - Math.min(0.45, slope * 0.55);
  // Dusk fog: far ground melts into violet haze.
  const fog = Math.min(0.72, Math.max(0, (dist - 900) / 5200));
  r = r * shade * (1 - fog) + 84 * fog;
  g = g * shade * (1 - fog) + 66 * fog;
  b = b * shade * (1 - fog) + 112 * fog;
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

// The lantern-ring course for a run. Rings thread the islands in a story:
// out of Home Cay, past the lighthouse, around Emberpeak, home to the port.
// Later runs add rings, tighten them and lift the wind.
export function buildCourse(run) {
  const base = [
    { x: -350,  z: -900,  alt: 210, r: 62 },
    { x: -1400, z: 250,   alt: 260, r: 58 },
    { x: -2350, z: 1050,  alt: 330, r: 56 },  // past Widow Light
    { x: -1900, z: 2050,  alt: 430, r: 54 },
    { x: -700,  z: 2850,  alt: 470, r: 52 },  // across Emberpeak's shoulder
    { x: 350,   z: 3000,  alt: 360, r: 52 },
    { x: 1250,  z: 2650,  alt: 280, r: 50 },  // over Lantern Port harbour
    { x: 900,   z: 3600,  alt: 190, r: 50 },  // final gate before the deck
  ];
  const extra = [
    { x: 2100,  z: 1750,  alt: 300, r: 48 },  // Moth Island detour
    { x: 250,   z: 4750,  alt: 330, r: 46 },  // Twin Sisters loop
  ];
  const rings = run >= 2 ? [...base.slice(0, 6), extra[0], ...base.slice(6)] : base.slice();
  if (run >= 3) rings.splice(7, 0, extra[1]);
  const shrink = Math.max(0.72, 1 - (run - 1) * 0.07);
  return rings.map((ring, i) => ({
    ...ring,
    r: ring.r * shrink,
    // Each ring faces the previous point so the pilot flies through its face.
    heading: 0,
    index: i,
    passed: false,
  })).map((ring, i, all) => {
    const prev = i === 0 ? { x: 0, z: -2100 } : all[i - 1];
    ring.heading = Math.atan2(ring.x - prev.x, ring.z - prev.z);
    return ring;
  });
}

// Harbour town lights and houses, pre-scattered on Lantern Port's shore.
export function buildTown() {
  const houses = [];
  let seed = 1234567;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2;
    const rad = 240 + rand() * 520;
    const x = 900 + Math.cos(a) * rad;
    const z = 3400 + Math.sin(a) * rad * 0.82;
    const h = terrainHeight(x, z);
    if (h < 4 || h > 95) continue;
    houses.push({ x, z, h, warm: 0.55 + rand() * 0.45, size: 14 + rand() * 16 });
  }
  return houses;
}

// Moored lantern boats bobbing in the harbour and around Home Cay.
export function buildBoats() {
  const boats = [];
  let seed = 987654;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = 0; i < 46; i++) {
    const nearPort = i < 30;
    const cx = nearPort ? 900 : 0, cz = nearPort ? 3400 : -2400;
    const a = rand() * Math.PI * 2, rad = 620 + rand() * 700;
    const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
    if (terrainHeight(x, z) > -2) continue;
    boats.push({ x, z, phase: rand() * Math.PI * 2 });
  }
  return boats;
}

export const LIGHTHOUSE = { x: -2600, z: 900 };
export const VOLCANO = { x: -1500, z: 2600 };
