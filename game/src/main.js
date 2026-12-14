// Stillwater Catch — one quiet morning, twelve casts, and whatever the lake
// decides to give up. Cast from the dock, watch the bobber, strike on the
// bite, then keep the line in the green while the fish argues about it.
//
// States: start -> aim -> casting -> wait -> bite -> reel -> catch -> aim...
// after the last cast: end. Screenshot modes (?shot=...) freeze a staged
// version of each screen so the entry can show itself honestly.

import { makeRng, clamp, lerp } from './rng.js';
import { SPECIES, RARITY_COLORS, rollSpecies, rollCatch } from './species.js';
import { LakeAudio } from './audio.js';

const W = 1280, H = 720;
const HORIZON = 408;               // where sky meets water
const DOCK_X = 238;                // angler stands here
const TOTAL_CASTS = 12;

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 7;
const shot = params.get('shot');
const rng = makeRng(seed);
const audio = new LakeAudio();

const canvas = document.getElementById('lake');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
canvas.width = W;
canvas.height = H;

function fitCanvas() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
  canvas.style.left = `${Math.floor((innerWidth - W * scale) / 2)}px`;
  canvas.style.top = `${Math.floor((innerHeight - H * scale) / 2)}px`;
  canvas.style.position = 'fixed';
}
addEventListener('resize', fitCanvas);
fitCanvas();

// ---------------------------------------------------------------- scenery
// Everything decorative is rolled once from the seed, so a given seed is
// always the same morning.
const scenery = (() => {
  const r = makeRng(seed * 31 + 5);
  const clouds = Array.from({ length: 7 }, () => ({
    x: r.range(-80, W), y: r.range(36, 210), s: r.range(0.6, 1.7), v: r.range(2, 7),
  }));
  const stars = Array.from({ length: 70 }, () => ({
    x: r.range(0, W), y: r.range(0, 240), r: r.range(0.6, 1.8), tw: r.range(0, 6.28),
  }));
  const reeds = [];
  for (let x = 6; x < 190; x += r.range(7, 15)) reeds.push({ x, h: r.range(46, 104), lean: r.range(-9, 9), head: r.chance(0.5) });
  for (let x = 1130; x < W - 4; x += r.range(8, 16)) reeds.push({ x, h: r.range(40, 92), lean: r.range(-9, 9), head: r.chance(0.45) });
  const pads = Array.from({ length: 9 }, () => ({
    x: r.range(430, 1210), y: r.range(HORIZON + 46, H - 44), s: r.range(15, 34), flower: r.chance(0.35),
  }));
  const sparkles = Array.from({ length: 90 }, () => ({
    x: r.range(0, W), y: r.range(HORIZON + 8, H - 10), p: r.range(0, 6.28),
  }));
  const pines = [];
  for (let x = -10; x < W; x += r.range(16, 34)) pines.push({ x, h: r.range(26, 58) });
  return { clouds, stars, reeds, pads, sparkles, pines };
})();

// ------------------------------------------------------------------- game
const game = {
  state: 'start',
  time: 0,
  paused: false,
  castsLeft: TOTAL_CASTS,
  score: 0,
  combo: 0,
  bestCombo: 0,
  caught: [],                    // rollCatch results, in order
  log: Object.fromEntries(SPECIES.map((s) => [s.id, 0])),
  message: '',
  messageT: 0,
  wind: 0,                       // -1..1, pushes the cast
  best: Number(localStorage.getItem('stillwater-best') || 0),
  // cast / bobber
  charge: 0, charging: false, aimX: 820,
  bobber: null,                  // {x, y, vx, vy, landed}
  ripples: [],
  splashes: [],
  shadows: [],                   // ambient fish silhouettes under water
  biteAt: 0, biteWindow: 0, nibbleAt: 0,
  hooked: null,                  // {catch, x, y, dir, dist, tension, danger, slack, jumpT, runT}
  lastCatch: null,
  rodBend: 0,
  shake: 0,
};

function say(text) {
  game.message = text;
  game.messageT = 3.2;
  statusEl.textContent = text;
}

function newShadows() {
  game.shadows = Array.from({ length: 6 }, () => ({
    x: rng.range(420, 1220),
    y: rng.range(HORIZON + 60, H - 70),
    dir: rng.chance(0.5) ? 1 : -1,
    speed: rng.range(14, 34),
    size: rng.range(16, 34),
    phase: rng.range(0, 6.28),
    curious: false,
  }));
}
newShadows();

function resetDay() {
  game.castsLeft = TOTAL_CASTS;
  game.score = 0;
  game.combo = 0;
  game.bestCombo = 0;
  game.caught = [];
  game.log = Object.fromEntries(SPECIES.map((s) => [s.id, 0]));
  game.bobber = null;
  game.hooked = null;
  game.lastCatch = null;
  game.wind = rng.range(-0.6, 0.6);
  game.state = 'aim';
  say('Hold to charge your cast, release to let it fly.');
}

// -------------------------------------------------------------- mechanics
function rodTip() {
  const bend = game.rodBend;
  return { x: DOCK_X + 118 - bend * 34, y: HORIZON - 176 + bend * 46 };
}

function beginCharge() {
  if (game.state !== 'aim' || game.paused) return;
  game.charging = true;
  game.charge = 0;
}

function releaseCast() {
  if (!game.charging) return;
  game.charging = false;
  const power = 0.25 + game.charge * 0.75;
  const tip = rodTip();
  const targetX = clamp(430 + power * 760 + game.wind * 90, 400, 1240);
  const flight = 0.75 + power * 0.45;
  game.bobber = {
    x: tip.x, y: tip.y,
    vx: (targetX - tip.x) / flight,
    vy: (HORIZON + 96 - tip.y) / flight - 0.5 * 620 * flight,
    landed: false, restY: HORIZON + 84 + power * 130,
  };
  game.state = 'casting';
  game.rodBend = -0.7;
  audio.cast();
}

function landBobber() {
  const b = game.bobber;
  b.landed = true;
  b.y = b.restY;
  game.state = 'wait';
  const luck = 1 - game.castsLeft / TOTAL_CASTS;
  game.biteAt = game.time + rng.range(2.2, 6.5) - luck * 1.2;
  game.nibbleAt = game.time + rng.range(0.9, 2.0);
  addRipple(b.x, b.y, 26);
  addSplash(b.x, b.y, 12);
  audio.splash(false);
  // The nearest shadow turns toward the bait.
  let nearest = null, bestD = 1e9;
  for (const s of game.shadows) {
    const d = Math.abs(s.x - b.x);
    if (d < bestD) { bestD = d; nearest = s; }
  }
  if (nearest) nearest.curious = true;
  say('Wait for the dip… strike the moment it goes under.');
}

function startBite() {
  game.state = 'bite';
  game.biteWindow = 0.85;
  addRipple(game.bobber.x, game.bobber.y, 40);
  addSplash(game.bobber.x, game.bobber.y, 16);
  audio.bite();
  say('NOW! Strike!');
}

function strike() {
  if (game.state === 'wait') {
    // Struck at a nibble: the fish spooks and the cast is spent.
    finishCast('Too eager — you struck at a nibble and spooked it.');
    audio.escape();
    return;
  }
  if (game.state !== 'bite') return;
  const luck = clamp(1 - game.castsLeft / TOTAL_CASTS + game.combo * 0.05, 0, 1);
  const species = rollSpecies(rng, luck);
  const result = rollCatch(rng, species);
  game.hooked = {
    result,
    x: game.bobber.x, y: game.bobber.y + 26,
    dir: rng.chance(0.5) ? 1 : -1,
    dist: clamp((game.bobber.x - DOCK_X) / 900, 0.25, 1),  // 0 = at the dock
    tension: 0.45, danger: 0, slack: 0,
    runT: rng.range(0.6, 1.6), jumpT: rng.range(1.2, 3.2), airT: 0,
    phase: rng.range(0, 6.28),
  };
  game.state = 'reel';
  audio.hook();
  say('Hooked! Hold to reel — keep the needle in the green.');
}

function landFish() {
  const h = game.hooked;
  const { result } = h;
  game.combo += 1;
  game.bestCombo = Math.max(game.bestCombo, game.combo);
  const comboBonus = (game.combo - 1) * 25;
  result.totalPoints = result.points + comboBonus;
  game.score += result.totalPoints;
  game.caught.push(result);
  game.log[result.species.id] += 1;
  game.lastCatch = result;
  game.hooked = null;
  game.bobber = null;
  game.castsLeft -= 1;
  game.state = 'catch';
  addSplash(DOCK_X + 130, HORIZON + 92, 26);
  audio.caught(result.species.rarity === 'Legendary' || result.species.rarity === 'Rare');
  say(`A ${result.species.name}! ${result.kg.toFixed(2)} kg, +${result.totalPoints} points.`);
}

function loseFish(reason, sound) {
  game.combo = 0;
  game.hooked = null;
  if (sound) sound();
  finishCast(reason);
}

function finishCast(reason) {
  game.bobber = null;
  game.castsLeft -= 1;
  for (const s of game.shadows) s.curious = false;
  if (game.castsLeft <= 0) {
    endDay();
  } else {
    game.state = 'aim';
    game.wind = rng.range(-0.9, 0.9);
    say(`${reason} ${game.castsLeft} casts left.`);
  }
}

function endDay() {
  game.state = 'end';
  if (game.score > game.best) {
    game.best = game.score;
    localStorage.setItem('stillwater-best', String(game.best));
  }
  say(`The light is up and the lake goes quiet. Final score ${game.score}.`);
}

function addRipple(x, y, maxR) {
  game.ripples.push({ x, y, r: 4, maxR, alpha: 0.55 });
}
function addSplash(x, y, n) {
  for (let i = 0; i < n; i++) {
    game.splashes.push({
      x: x + rng.range(-8, 8), y,
      vx: rng.range(-70, 70), vy: rng.range(-190, -60),
      life: rng.range(0.35, 0.7),
    });
  }
}

// ----------------------------------------------------------------- update
const keys = new Set();
let holding = false;   // mouse or space held (charge / reel)

function update(dt) {
  game.time += dt;
  if (game.messageT > 0) game.messageT -= dt;
  game.shake = Math.max(0, game.shake - dt * 2.2);
  game.rodBend = lerp(game.rodBend, game.state === 'reel' ? game.hooked.tension : 0, dt * 6);

  for (const c of scenery.clouds) {
    c.x += c.v * dt * (1 + game.wind * 0.6);
    if (c.x > W + 180) c.x = -180;
  }
  game.ripples = game.ripples.filter((r) => (r.r += dt * 46) < r.maxR);
  for (const r of game.ripples) r.alpha = 0.55 * (1 - r.r / r.maxR);
  game.splashes = game.splashes.filter((p) => (p.life -= dt) > 0);
  for (const p of game.splashes) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 640 * dt; }

  // Ambient shadows cruise; a curious one circles the bobber.
  for (const s of game.shadows) {
    s.phase += dt * 3;
    if (s.curious && game.bobber && game.state === 'wait') {
      const tx = game.bobber.x + Math.sin(game.time * 0.9 + s.phase) * 64;
      s.dir = tx > s.x ? 1 : -1;
      s.x += clamp(tx - s.x, -1, 1) * 46 * dt;
      s.y += clamp(game.bobber.y + 34 - s.y, -1, 1) * 22 * dt;
    } else {
      s.x += s.dir * s.speed * dt;
      if (s.x > 1250) s.dir = -1;
      if (s.x < 400) s.dir = 1;
    }
  }

  if (game.state === 'aim' && game.charging) {
    game.charge = clamp(game.charge + dt * 0.85, 0, 1);
  }

  if (game.state === 'casting' && game.bobber) {
    const b = game.bobber;
    b.vy += 620 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.y >= b.restY && b.vy > 0) landBobber();
  }

  if (game.state === 'wait') {
    if (game.time >= game.nibbleAt && game.time < game.biteAt) {
      game.nibbleAt = game.time + rng.range(0.8, 1.8);
      addRipple(game.bobber.x, game.bobber.y, 20);
      audio.tone(980, { type: 'triangle', dur: 0.08, vol: 0.05 });
    }
    if (game.time >= game.biteAt) startBite();
  }

  if (game.state === 'bite') {
    game.biteWindow -= dt;
    if (game.biteWindow <= 0) {
      audio.escape();
      finishCast('Too slow — it took the bait and left.');
    }
  }

  if (game.state === 'reel' && game.hooked) updateReel(dt);
}

let reelTickT = 0;
function updateReel(dt) {
  const h = game.hooked;
  const sp = h.result.species;
  h.phase += dt * (4 + sp.speed * 3);

  // The fish runs, rests, and occasionally throws itself into the air.
  h.runT -= dt;
  if (h.runT <= 0) {
    h.dir = rng.chance(0.55) ? -h.dir : h.dir;
    h.runT = rng.range(0.5, 1.5) / sp.speed;
  }
  h.jumpT -= dt;
  if (h.jumpT <= 0 && h.airT <= 0) {
    h.airT = 0.62;
    h.jumpT = rng.range(1.6, 3.6) / sp.speed;
    addSplash(h.x, HORIZON + 70 + h.dist * 120, 14);
    audio.splash(false);
  }
  if (h.airT > 0) h.airT -= dt;

  const running = h.dir > 0;   // running away from the dock strains the line
  const pull = sp.strength * (running ? 0.34 : 0.1) * (h.airT > 0 ? 1.5 : 1);
  if (holding) {
    h.tension += (0.42 + pull) * dt;
    h.dist -= dt * (0.16 - sp.strength * 0.035);
    reelTickT -= dt;
    if (reelTickT <= 0) { reelTickT = 0.07; audio.reelTick(); }
  } else {
    h.tension -= 0.5 * dt;
    h.tension += pull * 0.55 * dt;
    h.dist += dt * 0.045 * sp.strength;   // it takes line back
  }
  h.tension = clamp(h.tension, 0, 1.15);
  h.dist = clamp(h.dist, 0, 1.05);
  h.x = DOCK_X + 120 + h.dist * 800 + Math.sin(h.phase * 0.7) * 26;
  h.y = HORIZON + 66 + h.dist * 128;

  if (h.tension > 0.92) {
    h.danger += dt;
    if (rng.chance(dt * 6)) audio.strain();
    if (h.danger > 0.55) {
      game.shake = 1;
      audio.snap();
      loseFish('The line sang, then snapped. It keeps the lure.');
      return;
    }
  } else h.danger = Math.max(0, h.danger - dt * 1.6);

  if (h.tension < 0.14) {
    h.slack += dt;
    if (h.slack > 1.1) {
      loseFish('Too much slack — it shook the hook free.', () => audio.escape());
      return;
    }
  } else h.slack = Math.max(0, h.slack - dt * 1.6);

  if (h.dist <= 0.02) landFish();
  else if (h.dist >= 1.04) loseFish('It ran the spool empty and was gone.', () => audio.escape());
}

// ----------------------------------------------------------------- render
// The light follows the day: deep blue before the first cast, gold by the
// last. `dayT` is 0 at dawn, 1 when the casts run out.
function dayT() {
  return clamp(1 - game.castsLeft / TOTAL_CASTS, 0, 1);
}
function mixColor(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(lerp(v, pb[i], t))).join(',')})`;
}

function drawSky() {
  const t = dayT();
  const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
  sky.addColorStop(0, mixColor('#1d2f4a', '#5f93b8', t));
  sky.addColorStop(0.55, mixColor('#4a5a7d', '#c9a37e', t));
  sky.addColorStop(1, mixColor('#d98a5e', '#ffd9a0', t));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, HORIZON + 2);

  // Fading stars.
  ctx.fillStyle = '#ffffff';
  for (const s of scenery.stars) {
    ctx.globalAlpha = (1 - t) * (0.35 + 0.3 * Math.sin(game.time * 1.7 + s.tw));
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The sun climbs as casts are spent.
  const sunX = 880, sunY = lerp(HORIZON - 6, 150, t);
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 210);
  glow.addColorStop(0, 'rgba(255,214,140,0.85)');
  glow.addColorStop(0.25, 'rgba(255,178,102,0.35)');
  glow.addColorStop(1, 'rgba(255,178,102,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 220, sunY - 220, 440, 440);
  ctx.fillStyle = '#ffe9b8';
  ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#fff6d8';
  ctx.beginPath(); ctx.arc(sunX, sunY, 27, 0, 6.29); ctx.fill();

  // Clouds, warm underneath.
  for (const c of scenery.clouds) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.s, c.s * 0.55);
    ctx.fillStyle = 'rgba(255,226,196,0.34)';
    for (const [ox, oy, r] of [[0, 0, 46], [42, 6, 34], [-44, 8, 32], [14, -14, 30]]) {
      ctx.beginPath(); ctx.arc(ox, oy, r, 0, 6.29); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,244,226,0.45)';
    for (const [ox, oy, r] of [[-6, -8, 38], [36, -2, 28]]) {
      ctx.beginPath(); ctx.arc(ox, oy, r, 0, 6.29); ctx.fill();
    }
    ctx.restore();
  }

  // Birds crossing, in no hurry.
  ctx.strokeStyle = 'rgba(30,42,58,0.75)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const bx = ((game.time * 26 + i * 190 + seed * 40) % (W + 240)) - 120;
    const by = 92 + i * 26 + Math.sin(game.time * 0.8 + i * 2.1) * 9;
    const flap = Math.sin(game.time * 7 + i * 1.7) * 6;
    ctx.beginPath();
    ctx.moveTo(bx - 13, by + flap);
    ctx.quadraticCurveTo(bx - 4, by - 4, bx, by);
    ctx.quadraticCurveTo(bx + 4, by - 4, bx + 13, by + flap);
    ctx.stroke();
  }

  // Layered hills with a pine fringe.
  hillLayer(HORIZON - 118, 34, mixColor('#33465e', '#5d7d8c', t), 0.004, 1.3);
  hillLayer(HORIZON - 64, 26, mixColor('#26384a', '#476a68', t), 0.006, 4.1);
  ctx.fillStyle = mixColor('#1b2c3a', '#33524e', t);
  ctx.beginPath();
  ctx.moveTo(0, HORIZON);
  for (let x = 0; x <= W; x += 16) ctx.lineTo(x, HORIZON - 16 - Math.sin(x * 0.008 + 2) * 9);
  ctx.lineTo(W, HORIZON);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = mixColor('#16242f', '#2a4742', t);
  for (const p of scenery.pines) {
    const base = HORIZON - 12 - Math.sin(p.x * 0.008 + 2) * 9;
    ctx.beginPath();
    ctx.moveTo(p.x - p.h * 0.24, base);
    ctx.lineTo(p.x, base - p.h);
    ctx.lineTo(p.x + p.h * 0.24, base);
    ctx.closePath(); ctx.fill();
  }
}

function hillLayer(baseY, amp, color, freq, phase) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, HORIZON + 2);
  for (let x = 0; x <= W; x += 14) {
    ctx.lineTo(x, baseY + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 2.7 + phase * 2) * amp * 0.35);
  }
  ctx.lineTo(W, HORIZON + 2);
  ctx.closePath(); ctx.fill();
}

function drawWater() {
  const t = dayT();
  const water = ctx.createLinearGradient(0, HORIZON, 0, H);
  water.addColorStop(0, mixColor('#7a6a72', '#c9a37e', t));
  water.addColorStop(0.18, mixColor('#3d5a6e', '#5d8a96', t));
  water.addColorStop(1, mixColor('#16283a', '#274b5c', t));
  ctx.fillStyle = water;
  ctx.fillRect(0, HORIZON, W, H - HORIZON);

  // Sun glitter path.
  for (let i = 0; i < 46; i++) {
    const y = HORIZON + 10 + i * 6.4;
    const spread = 26 + i * 3.4;
    const wob = Math.sin(game.time * 2.1 + i * 1.37) * spread * 0.5;
    ctx.fillStyle = `rgba(255,${196 + (i % 3) * 14},130,${0.34 - i * 0.005})`;
    const w = spread * (0.5 + 0.5 * Math.abs(Math.sin(i * 2.3 + game.time)));
    ctx.fillRect(880 + wob - w / 2, y, w, 2.6);
  }
  // Sparkles elsewhere.
  ctx.fillStyle = 'rgba(255,240,210,0.5)';
  for (const s of scenery.sparkles) {
    const a = 0.12 + 0.3 * Math.max(0, Math.sin(game.time * 1.9 + s.p));
    ctx.globalAlpha = a;
    ctx.fillRect(s.x, s.y, 7 + 5 * Math.sin(s.p), 1.8);
  }
  ctx.globalAlpha = 1;

  // Lily pads.
  for (const pad of scenery.pads) {
    ctx.fillStyle = 'rgba(52,96,64,0.9)';
    ctx.beginPath();
    ctx.ellipse(pad.x, pad.y, pad.s, pad.s * 0.42, 0, 0.35, 5.9);
    ctx.lineTo(pad.x, pad.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(96,150,92,0.85)';
    ctx.beginPath();
    ctx.ellipse(pad.x - pad.s * 0.18, pad.y - 2, pad.s * 0.72, pad.s * 0.3, 0, 0.35, 5.9);
    ctx.lineTo(pad.x - pad.s * 0.18, pad.y - 2);
    ctx.closePath(); ctx.fill();
    if (pad.flower) {
      ctx.fillStyle = '#f2b8c6';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * 6.28;
        ctx.beginPath();
        ctx.ellipse(pad.x + Math.cos(a) * 5, pad.y - 4 + Math.sin(a) * 2.4, 5.5, 3.4, a, 0, 6.29);
        ctx.fill();
      }
      ctx.fillStyle = '#ffd95e';
      ctx.beginPath(); ctx.arc(pad.x, pad.y - 4, 3, 0, 6.29); ctx.fill();
    }
  }

  // Ripples.
  for (const r of game.ripples) {
    ctx.strokeStyle = `rgba(255,246,224,${r.alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r, r.r * 0.32, 0, 0, 6.29);
    ctx.stroke();
  }
}

// A painted fish: body, tail, fins, stripes, eye. `flip` faces it left.
function drawFish(x, y, size, species, flip, wiggle, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale((flip ? -1 : 1) * size / 60, size / 60);
  ctx.globalAlpha = alpha;
  const tailSwing = Math.sin(wiggle) * 0.35;
  // Tail.
  ctx.fillStyle = species.fin;
  ctx.save();
  ctx.translate(-34, 0);
  ctx.rotate(tailSwing);
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(-30, -20); ctx.lineTo(-24, 0); ctx.lineTo(-30, 20);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // Body.
  const bodyGrad = ctx.createLinearGradient(0, -24, 0, 24);
  bodyGrad.addColorStop(0, species.body);
  bodyGrad.addColorStop(0.62, species.body);
  bodyGrad.addColorStop(1, species.belly);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(44, 0);
  ctx.quadraticCurveTo(18, -27, -18, -17);
  ctx.quadraticCurveTo(-38, -8, -38, 0);
  ctx.quadraticCurveTo(-38, 8, -18, 17);
  ctx.quadraticCurveTo(18, 27, 44, 0);
  ctx.fill();
  // Stripes, clipped to the body.
  ctx.save();
  ctx.clip();
  ctx.fillStyle = species.stripe;
  ctx.globalAlpha = alpha * 0.55;
  for (const sx of [-20, -4, 12]) {
    ctx.beginPath();
    ctx.ellipse(sx, 0, 6.5, 26, 0.24, 0, 6.29);
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
  // Sheen.
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.ellipse(8, -13, 30, 7, -0.12, 0, 6.29);
  ctx.fill();
  ctx.restore();
  // Dorsal + pectoral fins.
  ctx.fillStyle = species.fin;
  ctx.beginPath();
  ctx.moveTo(-14, -16); ctx.quadraticCurveTo(2, -34, 18, -18); ctx.quadraticCurveTo(2, -13, -14, -16);
  ctx.fill();
  ctx.save();
  ctx.translate(14, 8);
  ctx.rotate(0.5 + Math.sin(wiggle * 1.4) * 0.3);
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(-18, 13); ctx.lineTo(-3, 16);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // Gill + eye + mouth.
  ctx.strokeStyle = 'rgba(30,30,30,0.35)';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(22, 0, 15, -1.1, 1.1); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(31, -6, 5.4, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#1c2430';
  ctx.beginPath(); ctx.arc(32.6, -6, 3, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(33.6, -7.4, 1.1, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(30,30,30,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(42, 3, 4.5, 0.4, 2.2); ctx.stroke();
  ctx.restore();
}

function drawShadows() {
  for (const s of game.shadows) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(s.dir * s.size / 60, s.size / 60);
    ctx.fillStyle = 'rgba(10,26,38,0.42)';
    const swing = Math.sin(s.phase) * 7;
    ctx.beginPath();
    ctx.moveTo(40, 0);
    ctx.quadraticCurveTo(10, -16, -26, -8);
    ctx.lineTo(-44, -14 + swing);
    ctx.lineTo(-38, 0);
    ctx.lineTo(-44, 14 + swing);
    ctx.lineTo(-26, 8);
    ctx.quadraticCurveTo(10, 16, 40, 0);
    ctx.fill();
    ctx.restore();
  }
}

function drawDockAndAngler() {
  const deckY = HORIZON + 74;
  // Posts into the water.
  ctx.fillStyle = '#4a3423';
  for (const px of [36, 150, 264, 356]) ctx.fillRect(px, deckY, 15, 128);
  ctx.fillStyle = 'rgba(20,36,48,0.35)';
  for (const px of [36, 150, 264, 356]) ctx.fillRect(px - 4, deckY + 66, 23, 62);
  // Planks.
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i % 2 ? '#7d5a38' : '#8a653f';
    ctx.fillRect(8 + i * 44, deckY - 12, 42, 14);
    ctx.fillStyle = 'rgba(60,40,22,0.55)';
    ctx.fillRect(8 + i * 44, deckY + 1, 42, 2);
  }
  ctx.fillStyle = '#5d4128';
  ctx.fillRect(4, deckY + 2, 398, 9);
  // Bucket + tackle box.
  ctx.fillStyle = '#3f6b7a';
  ctx.beginPath();
  ctx.moveTo(120, deckY - 12); ctx.lineTo(126, deckY - 44); ctx.lineTo(158, deckY - 44); ctx.lineTo(164, deckY - 12);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5d8a96';
  ctx.fillRect(124, deckY - 48, 36, 6);
  ctx.fillStyle = '#a34a3a';
  ctx.fillRect(292, deckY - 34, 52, 22);
  ctx.fillStyle = '#7d3628';
  ctx.fillRect(292, deckY - 40, 52, 8);
  ctx.fillStyle = '#e8d9b0';
  ctx.fillRect(312, deckY - 31, 12, 6);

  // The angler, silhouetted against the light.
  const ax = DOCK_X, ay = deckY - 12;
  const lean = game.state === 'reel' ? -0.1 - game.hooked.tension * 0.14 : (game.charging ? -game.charge * 0.16 : 0.02);
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(lean);
  ctx.fillStyle = '#22303e';
  // Legs + boots.
  ctx.fillRect(-13, -58, 11, 58);
  ctx.fillRect(4, -58, 11, 58);
  ctx.fillRect(-16, -6, 17, 7);
  ctx.fillRect(2, -6, 17, 7);
  // Coat.
  ctx.beginPath();
  ctx.moveTo(-17, -58);
  ctx.quadraticCurveTo(-21, -118, -9, -132);
  ctx.lineTo(13, -132);
  ctx.quadraticCurveTo(21, -112, 17, -58);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c96f3b';   // scarf, the one warm note
  ctx.fillRect(-11, -136, 25, 9);
  ctx.beginPath();
  ctx.moveTo(-11, -128); ctx.lineTo(-22, -96 + Math.sin(game.time * 2.2) * 3); ctx.lineTo(-12, -94); ctx.lineTo(-4, -127);
  ctx.closePath(); ctx.fill();
  // Head + hat.
  ctx.fillStyle = '#22303e';
  ctx.beginPath(); ctx.arc(2, -148, 14, 0, 6.29); ctx.fill();
  ctx.fillRect(-19, -158, 42, 5);
  ctx.beginPath(); ctx.arc(2, -158, 13, 3.14, 6.29); ctx.fill();
  // Arms reaching to the rod grip.
  ctx.strokeStyle = '#22303e';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(8, -122); ctx.lineTo(38, -104); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, -112); ctx.lineTo(30, -92); ctx.stroke();
  ctx.restore();

  // Rod, bent by whatever is on the other end.
  const grip = { x: ax + 34, y: ay - 100 };
  const tip = rodTip();
  ctx.strokeStyle = '#2c2118';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(grip.x - 16, grip.y + 12);
  ctx.quadraticCurveTo(ax + 84, ay - 168 + game.rodBend * 30, tip.x, tip.y);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(232,217,176,0.8)';
  ctx.lineWidth = 1.6;
  for (const t of [0.3, 0.55, 0.8]) {
    const px = lerp(grip.x, tip.x, t), py = lerp(grip.y, tip.y, t) - Math.sin(t * 3.14) * 16;
    ctx.beginPath(); ctx.arc(px, py + 4, 3.4, 0, 6.29); ctx.stroke();
  }
  // Reel.
  ctx.fillStyle = '#8a653f';
  ctx.beginPath(); ctx.arc(grip.x + 2, grip.y + 9, 8, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#22303e';
  ctx.beginPath(); ctx.arc(grip.x + 2, grip.y + 9, 3.6, 0, 6.29); ctx.fill();
}

function drawReeds() {
  for (const reed of scenery.reeds) {
    const sway = Math.sin(game.time * 1.3 + reed.x * 0.05) * 4 + game.wind * 7;
    const baseY = H - 6;
    ctx.strokeStyle = 'rgba(38,66,48,0.92)';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(reed.x, baseY);
    ctx.quadraticCurveTo(reed.x + reed.lean * 0.4, baseY - reed.h * 0.6, reed.x + reed.lean + sway, baseY - reed.h);
    ctx.stroke();
    if (reed.head) {
      ctx.fillStyle = '#6b4a2a';
      ctx.save();
      ctx.translate(reed.x + reed.lean + sway, baseY - reed.h);
      ctx.rotate(0.12);
      ctx.beginPath(); ctx.ellipse(0, -12, 4.6, 15, 0, 0, 6.29); ctx.fill();
      ctx.restore();
    }
  }
}

function drawLineAndBobber() {
  const tip = rodTip();
  ctx.strokeStyle = 'rgba(250,246,230,0.75)';
  ctx.lineWidth = 1.5;
  if (game.state === 'reel' && game.hooked) {
    const h = game.hooked;
    const fy = h.airT > 0 ? h.y - Math.sin((0.62 - h.airT) / 0.62 * 3.14) * 120 : h.y;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    const sag = (1 - h.tension) * 60;
    const mouthX = h.x + (h.dir > 0 ? 52 : -52);
    ctx.quadraticCurveTo((tip.x + mouthX) / 2, Math.max(tip.y, fy) + sag, mouthX, fy + 4);
    ctx.stroke();
    return;
  }
  if (!game.bobber) return;
  const b = game.bobber;
  const bobY = b.landed
    ? b.y + Math.sin(game.time * 2.4) * 2.6 - (game.state === 'bite' ? 13 : 0)
    : b.y;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.quadraticCurveTo((tip.x + b.x) / 2, Math.min(tip.y, bobY) + (b.landed ? 46 : 10), b.x, bobY - 8);
  ctx.stroke();
  // Bobber: red over white, with a little antenna.
  ctx.save();
  ctx.translate(b.x, bobY);
  ctx.rotate(Math.sin(game.time * 2.4) * 0.14);
  ctx.fillStyle = '#f4efe2';
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#d94f3d';
  ctx.beginPath(); ctx.arc(0, 0, 9, 3.14, 6.29); ctx.fill();
  ctx.fillRect(-1.6, -19, 3.2, 11);
  ctx.beginPath(); ctx.arc(0, -20, 3.6, 0, 6.29); ctx.fill();
  ctx.restore();
  if (game.state === 'bite') {
    const pulse = 1 + Math.sin(game.time * 16) * 0.12;
    ctx.save();
    ctx.translate(b.x, bobY - 58);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#ffd95e';
    ctx.strokeStyle = '#7d5a24';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 19, 0, 6.29); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5d4128';
    ctx.font = '900 27px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, 1);
    ctx.restore();
  }
}

function drawHookedFish() {
  if (game.state !== 'reel' || !game.hooked) return;
  const h = game.hooked;
  const size = 74 + h.result.sizeT * 66;
  if (h.airT > 0) {
    const p = (0.62 - h.airT) / 0.62;
    const fy = h.y - Math.sin(p * 3.14) * 120;
    ctx.save();
    ctx.translate(h.x, fy);
    ctx.rotate(lerp(-0.7, 0.8, p) * (h.dir > 0 ? 1 : -1));
    ctx.translate(-h.x, -fy);
    drawFish(h.x, fy, size, h.result.species, h.dir < 0, h.phase * 2);
    ctx.restore();
    // Droplets trailing the leap.
    ctx.fillStyle = 'rgba(230,244,250,0.8)';
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.arc(h.x + Math.sin(i * 2.4 + game.time * 9) * 30, fy + 18 + (i % 4) * 13, 2.6, 0, 6.29);
      ctx.fill();
    }
  } else {
    // Just under the surface: a coloured shape with a wake.
    drawFish(h.x, h.y + 12, size, h.result.species, h.dir < 0, h.phase, 0.72);
    ctx.strokeStyle = 'rgba(255,246,224,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(h.x, h.y - 4, size * 0.62, size * 0.17, 0, 0, 6.29);
    ctx.stroke();
    if (rng.chance(0.24)) addRipple(h.x, h.y - 2, 30);
  }
}

function drawSplashes() {
  ctx.fillStyle = 'rgba(235,247,252,0.9)';
  for (const p of game.splashes) {
    ctx.globalAlpha = clamp(p.life * 1.8, 0, 1);
    ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// --------------------------------------------------------------------- HUD
function panel(x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(16,28,40,${alpha})`;
  ctx.strokeStyle = 'rgba(255,226,178,0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill(); ctx.stroke();
}

function drawHud() {
  if (game.state === 'start') return;
  panel(18, 16, 300, 86);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 15px Georgia, serif';
  ctx.fillText('STILLWATER CATCH', 36, 42);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 34px Georgia, serif';
  ctx.fillText(String(game.score), 36, 80);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(`best ${game.best}`, 150, 80);
  if (game.combo > 1) {
    ctx.fillStyle = '#ffd95e';
    ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillText(`combo ×${game.combo}`, 228, 52);
  }

  // Casts remaining as little bobbers.
  panel(W - 318, 16, 300, 86);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 15px Georgia, serif';
  ctx.fillText('CASTS LEFT', W - 300, 42);
  for (let i = 0; i < TOTAL_CASTS; i++) {
    const x = W - 292 + i * 23, y = 68;
    ctx.globalAlpha = i < game.castsLeft ? 1 : 0.22;
    ctx.fillStyle = '#f4efe2';
    ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#d94f3d';
    ctx.beginPath(); ctx.arc(x, y, 8, 3.14, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Wind.
  const windLabel = Math.abs(game.wind) < 0.18 ? 'calm air'
    : game.wind > 0 ? `wind → ${Math.round(game.wind * 10)}` : `wind ← ${Math.round(-game.wind * 10)}`;
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(windLabel, W - 36, 42);
  ctx.textAlign = 'left';

  // Collection log, bottom right.
  const logW = 252, logH = 40 + SPECIES.length * 23;
  const logY = H - logH - 16;
  panel(W - logW - 18, logY, logW, logH, 0.55);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 14px Georgia, serif';
  ctx.fillText('MORNING LOG', W - logW, logY + 24);
  SPECIES.forEach((s, i) => {
    const y = logY + 50 + i * 23;
    const n = game.log[s.id];
    ctx.globalAlpha = n > 0 ? 1 : 0.38;
    drawFish(W - logW + 22, y - 5, 34, s, false, game.time * 2 + i);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(n > 0 ? s.name : '· · ·', W - logW + 52, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = RARITY_COLORS[s.rarity];
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillText(n > 0 ? `× ${n}` : s.rarity, W - 36, y);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  });

  // Message ribbon.
  if (game.message && game.messageT > 0 && game.state !== 'catch') {
    ctx.font = '700 21px Georgia, serif';
    const w = ctx.measureText(game.message).width + 52;
    panel((W - w) / 2, H - 66, w, 46, 0.66);
    ctx.fillStyle = '#fff6d8';
    ctx.textAlign = 'center';
    ctx.fillText(game.message, W / 2, H - 36);
    ctx.textAlign = 'left';
  }

  if (game.state === 'aim') drawCharge();
  if (game.state === 'reel') drawTension();
  if (audio.muted) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('muted (M)', 22, H - 22);
  }
}

function drawCharge() {
  const x = DOCK_X - 60, y = HORIZON - 252, w = 260, h = 20;
  ctx.fillStyle = 'rgba(16,28,40,0.6)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  grad.addColorStop(0, '#7ec3e8');
  grad.addColorStop(0.65, '#9fd08a');
  grad.addColorStop(1, '#ffd95e');
  ctx.fillStyle = grad;
  if (game.charge > 0) {
    ctx.beginPath(); ctx.roundRect(x + 3, y + 3, (w - 6) * game.charge, h - 6, 7); ctx.fill();
  }
  ctx.fillStyle = '#fff6d8';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(game.charging ? 'release to cast!' : 'hold SPACE or mouse to cast', x + w / 2, y - 10);
  ctx.textAlign = 'left';
  // Landing preview arc.
  if (game.charging) {
    const power = 0.25 + game.charge * 0.75;
    const targetX = clamp(430 + power * 760 + game.wind * 90, 400, 1240);
    ctx.strokeStyle = 'rgba(255,246,216,0.55)';
    ctx.setLineDash([5, 8]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rodTip().x, rodTip().y);
    ctx.quadraticCurveTo((rodTip().x + targetX) / 2, 120, targetX, HORIZON + 84 + power * 130);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,217,94,0.9)';
    ctx.beginPath();
    ctx.ellipse(targetX, HORIZON + 84 + power * 130, 20, 7, 0, 0, 6.29);
    ctx.stroke();
  }
}

function drawTension() {
  const h = game.hooked;
  const x = W / 2 - 270, y = 118, w = 540, hh = 30;
  panel(x - 18, y - 44, w + 36, 118, 0.66);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 15px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`LINE TENSION — ${h.result.species.name} on!`, W / 2, y - 18);
  // Zones: slack | green | danger.
  const zones = [[0, 0.14, '#7ec3e8'], [0.14, 0.78, '#9fd08a'], [0.78, 1, '#e86a5e']];
  for (const [a, b, color] of zones) {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(x + a * w, y, (b - a) * w, hh);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.strokeRect(x, y, w, hh);
  const nx = x + clamp(h.tension, 0, 1) * w;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(nx, y - 8); ctx.lineTo(nx - 9, y - 22); ctx.lineTo(nx + 9, y - 22);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(nx - 2.5, y - 4, 5, hh + 8);
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillStyle = h.tension > 0.92 ? '#ff9d8a' : h.tension < 0.14 ? '#a8d8f0' : 'rgba(255,255,255,0.85)';
  const hint = h.tension > 0.92 ? 'EASE OFF — the line is about to snap!'
    : h.tension < 0.14 ? 'REEL — too much slack and it shakes free!'
    : holding ? 'reeling…' : 'hold SPACE / mouse to reel, release to ease';
  ctx.fillText(hint, W / 2, y + hh + 24);
  // Distance bar.
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(x, y + hh + 34, w, 5);
  ctx.fillStyle = '#ffd95e';
  ctx.fillRect(x, y + hh + 34, w * (1 - clamp(h.dist, 0, 1)), 5);
  ctx.textAlign = 'left';
}

// ------------------------------------------------------------------ screens
function drawStart() {
  const grad = ctx.createLinearGradient(0, 0, H * 0.2, H);
  grad.addColorStop(0, 'rgba(10,20,34,0.25)');
  grad.addColorStop(1, 'rgba(10,20,34,0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,233,184,0.95)';
  ctx.font = '600 19px Georgia, serif';
  ctx.fillText('·  O N E   Q U I E T   M O R N I N G  ·', W / 2, 118);
  ctx.fillStyle = '#fff6d8';
  ctx.font = '900 92px Georgia, serif';
  ctx.shadowColor = 'rgba(20,30,50,0.65)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillText('Stillwater Catch', W / 2, 208);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#ffd95e';
  ctx.fillRect(W / 2 - 190, 232, 380, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.font = 'italic 400 22px Georgia, serif';
  ctx.fillText('Twelve casts before the light is fully up.', W / 2, 272);
  ctx.fillText('Somewhere out there, the Sunscale is awake.', W / 2, 304);

  panel(W / 2 - 330, 336, 660, 196, 0.58);
  ctx.textAlign = 'left';
  ctx.font = '600 19px system-ui, sans-serif';
  const rows = [
    ['CAST', 'hold SPACE / mouse, release to throw'],
    ['STRIKE', 'press the instant the bobber dives'],
    ['REEL', 'hold to reel, ease off in the red, never go slack'],
    ['PAUSE · MUTE · RESTART', 'P · M · R'],
  ];
  rows.forEach(([k, v], i) => {
    const y = 380 + i * 40;
    ctx.fillStyle = '#ffd95e';
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText(k, W / 2 - 296, y);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = '500 18px system-ui, sans-serif';
    ctx.fillText(v, W / 2 - 40, y);
  });
  const pulse = 0.75 + Math.sin(game.time * 3.2) * 0.25;
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 27px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('Press SPACE or click to begin', W / 2, 592);
  ctx.globalAlpha = 1;
  if (game.best > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText(`best morning so far: ${game.best}`, W / 2, 628);
  }
  ctx.textAlign = 'left';
}

function drawCatchCard() {
  const result = game.lastCatch;
  if (!result) return;
  const s = result.species;
  ctx.fillStyle = 'rgba(10,20,34,0.34)';
  ctx.fillRect(0, 0, W, H);
  const cw = 560, ch = 400, x = (W - cw) / 2, y = 128;
  ctx.fillStyle = 'rgba(250,244,226,0.97)';
  ctx.strokeStyle = RARITY_COLORS[s.rarity];
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(x, y, cw, ch, 22); ctx.fill(); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8a653f';
  ctx.font = '700 16px Georgia, serif';
  ctx.fillText(`·  ${s.rarity.toUpperCase()} CATCH  ·`, W / 2, y + 44);
  // The fish, presented.
  const bob = Math.sin(game.time * 2.4) * 5;
  drawFish(W / 2, y + 142 + bob, 138 + result.sizeT * 52, s, false, game.time * 5);
  ctx.fillStyle = '#2c2118';
  ctx.font = '900 44px Georgia, serif';
  ctx.fillText(s.name, W / 2, y + 252);
  ctx.fillStyle = '#5d4a33';
  ctx.font = 'italic 400 19px Georgia, serif';
  ctx.fillText(s.blurb, W / 2, y + 284);
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillStyle = '#2c5a6e';
  ctx.fillText(`${result.kg.toFixed(2)} kg`, W / 2 - 130, y + 330);
  ctx.fillStyle = '#b97a1e';
  ctx.fillText(`+${result.totalPoints} pts`, W / 2 + 130, y + 330);
  if (game.combo > 1) {
    ctx.fillStyle = '#c94f36';
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText(`combo ×${game.combo} — keep the streak alive`, W / 2, y + 358);
  }
  ctx.fillStyle = 'rgba(44,33,24,0.65)';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText(game.castsLeft > 0 ? 'SPACE / click to cast again' : 'SPACE / click for the morning tally', W / 2, y + ch - 18);
  ctx.textAlign = 'left';
}

function drawEnd() {
  ctx.fillStyle = 'rgba(10,20,34,0.45)';
  ctx.fillRect(0, 0, W, H);
  const cw = 680, ch = 540, x = (W - cw) / 2, y = 84;
  panel(x, y, cw, ch, 0.82);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 17px Georgia, serif';
  ctx.fillText('·  THE MORNING TALLY  ·', W / 2, y + 48);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 76px Georgia, serif';
  ctx.fillText(String(game.score), W / 2, y + 128);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '600 17px system-ui, sans-serif';
  const verdict = game.score >= 2600 ? 'A morning the dock will talk about all summer.'
    : game.score >= 1600 ? 'A fine morning’s work. The lake approves.'
    : game.score >= 800 ? 'Not bad. The Sunscale is still out there.'
    : 'The fish won today. Dawn comes again tomorrow.';
  ctx.fillText(verdict, W / 2, y + 162);
  const landed = Object.values(game.log).reduce((a, b) => a + b, 0);
  ctx.fillText(`${landed} fish landed · best combo ×${Math.max(1, game.bestCombo)} · best morning ${game.best}`, W / 2, y + 190);

  // Every species, counted.
  ctx.textAlign = 'left';
  SPECIES.forEach((s, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const cx = x + 56 + col * 330, cy = y + 238 + row * 62;
    const n = game.log[s.id];
    ctx.globalAlpha = n > 0 ? 1 : 0.35;
    drawFish(cx + 34, cy, 58, s, false, game.time * 2 + i * 1.3);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(n > 0 ? s.name : 'never seen', cx + 94, cy - 2);
    ctx.fillStyle = RARITY_COLORS[s.rarity];
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(n > 0 ? `${s.rarity} · × ${n}` : s.rarity, cx + 94, cy + 20);
    ctx.globalAlpha = 1;
  });

  // The day's biggest.
  if (game.caught.length) {
    const biggest = [...game.caught].sort((a, b) => b.kg - a.kg)[0];
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd95e';
    ctx.font = 'italic 600 18px Georgia, serif';
    ctx.fillText(`biggest of the morning: a ${biggest.kg.toFixed(2)} kg ${biggest.species.name}`, W / 2, y + ch - 66);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 23px Georgia, serif';
  ctx.fillText('Press R or click for another dawn', W / 2, y + ch - 26);
  ctx.textAlign = 'left';
}

function drawPause() {
  ctx.fillStyle = 'rgba(10,20,34,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff6d8';
  ctx.font = '900 54px Georgia, serif';
  ctx.fillText('Paused', W / 2, H / 2 - 10);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText('P to return to the water', W / 2, H / 2 + 34);
  ctx.textAlign = 'left';
}

function render() {
  ctx.save();
  if (game.shake > 0) {
    ctx.translate((rng.next() - 0.5) * game.shake * 12, (rng.next() - 0.5) * game.shake * 9);
  }
  drawSky();
  drawWater();
  drawShadows();
  drawDockAndAngler();
  drawHookedFish();
  drawLineAndBobber();
  drawSplashes();
  drawReeds();
  ctx.restore();
  drawHud();
  if (game.state === 'start') drawStart();
  if (game.state === 'catch') drawCatchCard();
  if (game.state === 'end') drawEnd();
  if (game.paused) drawPause();
}

// ------------------------------------------------------------------- input
function press() {
  audio.wake();
  if (game.paused) return;
  holding = true;
  if (game.state === 'start') { resetDay(); holding = false; return; }
  if (game.state === 'end') { resetDay(); holding = false; return; }
  if (game.state === 'catch') {
    holding = false;
    if (game.castsLeft <= 0) endDay();
    else {
      game.state = 'aim';
      game.wind = rng.range(-0.9, 0.9);
      say(`${game.castsLeft} casts left. Hold to charge.`);
    }
    return;
  }
  if (game.state === 'aim') beginCharge();
  else if (game.state === 'wait' || game.state === 'bite') strike();
}

function release() {
  holding = false;
  if (game.state === 'aim') releaseCast();
}

canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
addEventListener('pointerup', release);
canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  game.aimX = (e.clientX - rect.left) / rect.width * W;
});

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const key = e.key.toLowerCase();
  keys.add(key);
  if (key === ' ' || key === 'enter') { e.preventDefault(); press(); }
  else if (key === 'p') { if (game.state !== 'start') game.paused = !game.paused; }
  else if (key === 'm') { audio.wake(); say(audio.toggleMute() ? 'Sound off.' : 'Sound on.'); }
  else if (key === 'r') { audio.wake(); game.paused = false; resetDay(); }
});
addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  keys.delete(key);
  if (key === ' ' || key === 'enter') release();
});

// A dawn chorus, now and then, once audio is awake.
setInterval(() => {
  if (audio.ctx && !audio.muted && !game.paused && rng.chance(0.4)) audio.bird();
}, 4200);

// ------------------------------------------------------- screenshot staging
// ?shot=start|play|catch|end freezes a representative, honest scene: the
// same renderer, the same state shapes, just posed. Deterministic per seed.
function stageShot(name) {
  game.time = 14.6;
  if (name === 'start') {
    game.state = 'start';
    game.best = 1840;
  } else if (name === 'play') {
    game.state = 'reel';
    game.castsLeft = 7;
    game.score = 1245;
    game.best = 1840;
    game.combo = 2;
    game.log = { perch: 2, trout: 1, bream: 1, koi: 0, pike: 0, golden: 0 };
    game.wind = 0.4;
    const species = SPECIES.find((s) => s.id === 'koi');
    game.hooked = {
      result: { species, kg: 2.84, points: 390, sizeT: 0.62 },
      x: 838, y: HORIZON + 150, dir: 1, dist: 0.58,
      tension: 0.66, danger: 0, slack: 0,
      runT: 1, jumpT: 2, airT: 0.34, phase: 2.2,
    };
    game.rodBend = 0.66;
    game.message = '';
    addRipple(838, HORIZON + 146, 58);
    addRipple(812, HORIZON + 158, 34);
    addSplash(838, HORIZON + 148, 18);
    holding = true;
  } else if (name === 'catch') {
    game.state = 'catch';
    game.castsLeft = 5;
    game.score = 2130;
    game.best = 2130;
    game.combo = 3;
    game.log = { perch: 2, trout: 2, bream: 1, koi: 1, pike: 0, golden: 0 };
    const species = SPECIES.find((s) => s.id === 'koi');
    game.lastCatch = { species, kg: 3.41, points: 470, totalPoints: 520, sizeT: 0.78 };
    game.wind = -0.3;
  } else if (name === 'end') {
    game.state = 'end';
    game.castsLeft = 0;
    game.score = 2785;
    game.best = 2785;
    game.bestCombo = 4;
    game.log = { perch: 3, trout: 2, bream: 2, koi: 1, pike: 1, golden: 1 };
    game.caught = [
      { species: SPECIES[5], kg: 3.92, points: 1000, sizeT: 0.8 },
      { species: SPECIES[4], kg: 4.61, points: 460, sizeT: 0.7 },
      { species: SPECIES[3], kg: 2.2, points: 320, sizeT: 0.5 },
    ];
  }
  render();
}

if (shot) {
  stageShot(shot);
} else {
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!game.paused) update(dt);
    render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
