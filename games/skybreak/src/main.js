// SKYBREAK - canvas renderer, input, fixed-timestep loop, camera, FX, HUD, menus.
// Wires the pure simulation engine (src/engine.js) and WebAudio SFX (src/audio.js).

import * as E from './engine.js';
import { createAudio } from './audio.js';

const W = E.VIEW_W;
const H = E.VIEW_H;
const FIXED = E.FIXED_DT;
const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

const COL = {
  cyan: '#45f3ff',
  cyanBright: '#9ff8ff',
  magenta: '#ff3bd4',
  pink: '#ff5b9e',
  orange: '#ffab3d',
  mint: '#5dffb0',
  white: '#eafcff',
  navy: '#050816',
  panel: 'rgba(6, 12, 30, 0.66)',
};

// ---------------------------------------------------------------------------
// Canvas / viewport
// ---------------------------------------------------------------------------

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

let dpr = 1;
let viewScale = 1;
let viewOffX = 0;
let viewOffY = 0;

function resizeCanvas() {
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const cssW = Math.max(1, window.innerWidth);
  const cssH = Math.max(1, window.innerHeight);
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  viewScale = Math.min(cssW / W, cssH / H);
  viewOffX = (cssW - W * viewScale) / 2;
  viewOffY = (cssH - H * viewScale) / 2;
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function mod(n, m) {
  return ((n % m) + m) % m;
}

function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rr);
  c.lineTo(x + w, y + h - rr);
  c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  c.lineTo(x + rr, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rr);
  c.lineTo(x, y + rr);
  c.quadraticCurveTo(x, y, x + rr, y);
  c.closePath();
}

function drawHeartShape(c, cx, cy, s) {
  c.beginPath();
  c.moveTo(cx, cy + s * 0.58);
  c.bezierCurveTo(cx - s * 1.15, cy - s * 0.25, cx - s * 0.6, cy - s * 0.98, cx, cy - s * 0.36);
  c.bezierCurveTo(cx + s * 0.6, cy - s * 0.98, cx + s * 1.15, cy - s * 0.25, cx, cy + s * 0.58);
  c.closePath();
}

function textGlow(c, text, x, y, font, color, glow, align = 'center') {
  c.save();
  c.font = font;
  c.textAlign = align;
  c.textBaseline = 'middle';
  if (glow) {
    c.shadowColor = color;
    c.shadowBlur = glow;
  }
  c.fillStyle = color;
  c.fillText(text, x, y);
  c.restore();
}

// ---------------------------------------------------------------------------
// Visual layer generation (purely cosmetic, seeded)
// ---------------------------------------------------------------------------

const LAYER_MOUNTAIN_W = 1600;
const LAYER_SKYLINE_W = 1400;
const LAYER_PILLAR_W = 1100;

function buildVisualLayers(seed) {
  const rng = E.mulberry32(E.hashString(`skybreak-visual:${seed}`));

  const stars = [];
  for (let i = 0; i < 190; i++) {
    stars.push({
      x: rng() * W,
      y: rng() * 480,
      size: 0.6 + rng() * 2.2,
      phase: rng() * Math.PI * 2,
      speed: 0.5 + rng() * 2.2,
      bright: 0.35 + rng() * 0.65,
      tint: rng() < 0.16 ? 'pink' : rng() < 0.34 ? 'warm' : 'cyan',
    });
  }

  const skyline = [];
  let bx = 0;
  while (bx < LAYER_SKYLINE_W - 24) {
    const bw = 26 + rng() * 68;
    if (bx + bw > LAYER_SKYLINE_W) break;
    const bh = 60 + rng() * 230;
    const windows = [];
    const cols = Math.max(1, Math.floor((bw - 8) / 15));
    const rows = Math.max(1, Math.floor((bh - 14) / 24));
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      for (let r = 0; r < rows; r++) {
        if (rng() < 0.26) {
          const roll = rng();
          windows.push({
            u: 6 + cIdx * 15,
            v: 12 + r * 24,
            color: roll < 0.42 ? COL.cyan : roll < 0.7 ? COL.magenta : COL.orange,
            phase: rng() * Math.PI * 2,
          });
        }
      }
    }
    skyline.push({
      x: bx,
      w: bw,
      h: bh,
      windows,
      antenna: rng() < 0.3,
      antennaH: 18 + rng() * 46,
      tilt: rng() < 0.3 ? rng() * 8 - 4 : 0,
    });
    bx += bw + 5 + rng() * 26;
  }

  const pillars = [];
  let px = 0;
  while (px < LAYER_PILLAR_W - 20) {
    const pw = 16 + rng() * 46;
    if (px + pw > LAYER_PILLAR_W) break;
    const ph = 120 + rng() * 300;
    pillars.push({
      x: px,
      w: pw,
      h: ph,
      kind: rng() < 0.24 ? 'arch' : rng() < 0.3 ? 'mast' : 'spire',
      accent: rng() < 0.5 ? COL.cyan : COL.magenta,
      phase: rng() * Math.PI * 2,
    });
    px += pw + 28 + rng() * 78;
  }

  const mountainParams = {
    far: [
      { a: 62, k: 2, p: rng() * Math.PI * 2 },
      { a: 34, k: 5, p: rng() * Math.PI * 2 },
      { a: 15, k: 11, p: rng() * Math.PI * 2 },
    ],
    mid: [
      { a: 74, k: 3, p: rng() * Math.PI * 2 },
      { a: 30, k: 7, p: rng() * Math.PI * 2 },
      { a: 12, k: 13, p: rng() * Math.PI * 2 },
    ],
  };

  const motes = [];
  for (let i = 0; i < 70; i++) {
    motes.push({
      x: rng() * W,
      y: rng() * H,
      vx: (rng() - 0.5) * 22,
      vy: -8 - rng() * 20,
      size: 0.8 + rng() * 2.2,
      phase: rng() * Math.PI * 2,
      alpha: 0.12 + rng() * 0.28,
    });
  }

  return { stars, skyline, pillars, mountainParams, motes };
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

const audio = createAudio();

let run = null;
let screen = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
let muted = false;
let testMode = false;
let defaultSeed = 1337;
let querySeed = null;

let camera = { x: 0, y: 0 };
let camShake = 0;
let hitFlash = 0;
let landSquash = 0;
let comboPop = 0;
let scorePop = 0;
let lastCombo = 1;
let lastScore = 0;
let playerRunPhase = 0;
let globalTime = 0;
let accumulator = 0;
let lastFrame = 0;
let bestScore = 0;
let newBest = false;
let banner = null;

let particles = [];
let popups = [];
let afterimages = [];
let visualLayers = null;

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

function loadBestScore() {
  try {
    const v = Number(window.localStorage.getItem('skybreak.best'));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value) {
  try {
    window.localStorage.setItem('skybreak.best', String(Math.floor(value)));
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// FX helpers
// ---------------------------------------------------------------------------

function capParticles() {
  if (particles.length > 420) particles.splice(0, particles.length - 420);
}

function spawnDust(x, y, count, color) {
  for (let i = 0; i < count; i++) {
    particles.push({
      kind: 'dust',
      x: x + (Math.random() - 0.5) * 18,
      y: y + (Math.random() - 0.5) * 4,
      vx: (Math.random() - 0.5) * 110,
      vy: -10 - Math.random() * 70,
      gravity: -25,
      drag: 2.8,
      life: 0.35 + Math.random() * 0.35,
      maxLife: 0.7,
      size: 2 + Math.random() * 3.5,
      color,
    });
  }
  capParticles();
}

function spawnSparkBurst(x, y, color, count, speed = 160) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const sp = speed * (0.35 + Math.random() * 0.75);
    particles.push({
      kind: 'spark',
      x,
      y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      gravity: 260,
      drag: 1.8,
      life: 0.28 + Math.random() * 0.4,
      maxLife: 0.68,
      size: 1.4 + Math.random() * 1.8,
      color,
    });
  }
  capParticles();
}

function spawnExplosion(x, y, color, count = 22) {
  spawnSparkBurst(x, y, color, count, 260);
  spawnSparkBurst(x, y, COL.orange, Math.floor(count * 0.45), 180);
  particles.push({
    kind: 'ring',
    x,
    y,
    vx: 0,
    vy: 0,
    gravity: 0,
    drag: 0,
    life: 0.32,
    maxLife: 0.32,
    size: 10,
    color,
  });
  capParticles();
}

function spawnRing(x, y, color) {
  particles.push({
    kind: 'ring',
    x,
    y,
    vx: 0,
    vy: 0,
    gravity: 0,
    drag: 0,
    life: 0.28,
    maxLife: 0.28,
    size: 8,
    color,
  });
}

function addPopup(x, y, text, color) {
  popups.push({
    x,
    y,
    text,
    color,
    life: 0.95,
    maxLife: 0.95,
    vy: -52,
  });
}

function addAfterimage(p) {
  afterimages.push({
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    facing: p.facing,
    life: 0.22,
    maxLife: 0.22,
  });
  if (afterimages.length > 40) afterimages.shift();
}

function addShake(amount) {
  camShake = Math.max(camShake, amount);
}

function showBanner(text) {
  banner = { text, life: 2.4 };
}

function updateFx(dt) {
  camShake *= Math.exp(-dt * 8);
  if (camShake < 0.06) camShake = 0;
  hitFlash = Math.max(0, hitFlash - dt * 3.2);
  landSquash = Math.max(0, landSquash - dt);
  comboPop = Math.max(0, comboPop - dt * 3.2);
  scorePop = Math.max(0, scorePop - dt * 4);
  if (banner) {
    banner.life -= dt;
    if (banner.life <= 0) banner = null;
  }

  if (run && screen === 'playing') {
    const p = run.player;
    if (p.grounded && Math.abs(p.vx) > 24) {
      playerRunPhase += dt * (4 + Math.abs(p.vx) * 0.05);
    }
    if (p.dashTimer > 0 && Math.random() < 0.5) addAfterimage(p);
    if (run.combo !== lastCombo) {
      lastCombo = run.combo;
      comboPop = 1;
    }
    if (run.score !== lastScore) {
      lastScore = run.score;
      scorePop = 1;
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    pt.vy += pt.gravity * dt;
    if (pt.drag > 0) {
      const f = 1 / (1 + pt.drag * dt);
      pt.vx *= f;
      pt.vy *= f;
    }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
  }
  for (let i = popups.length - 1; i >= 0; i--) {
    const pp = popups[i];
    pp.life -= dt;
    if (pp.life <= 0) {
      popups.splice(i, 1);
      continue;
    }
    pp.y += pp.vy * dt;
    pp.vy *= 1 / (1 + 2.2 * dt);
  }
  for (let i = afterimages.length - 1; i >= 0; i--) {
    afterimages[i].life -= dt;
    if (afterimages[i].life <= 0) afterimages.splice(i, 1);
  }
}

// ---------------------------------------------------------------------------
// Event -> audio + FX
// ---------------------------------------------------------------------------

function onEvent(ev) {
  const { type, x, y } = ev;
  switch (type) {
    case 'jump':
      audio.jump();
      landSquash = 0;
      spawnDust(x, y, 6, COL.cyanBright);
      break;
    case 'doubleJump':
      audio.doubleJump();
      spawnRing(x, y - 12, COL.magenta);
      spawnSparkBurst(x, y - 12, COL.cyan, 10, 150);
      break;
    case 'dash':
      audio.dash();
      if (run) addAfterimage(run.player);
      spawnSparkBurst(x, y, COL.magenta, 8, 130);
      break;
    case 'land':
      landSquash = 0.16;
      if (ev.speed > 180) {
        spawnDust(x, y, Math.min(14, 4 + ev.speed / 130), COL.cyanBright);
        addShake(Math.min(4, ev.speed / 320));
      }
      break;
    case 'orb':
      audio.orb();
      spawnSparkBurst(x, y, COL.cyan, 14, 170);
      addPopup(x, y - 16, `+${ev.value}`, COL.cyanBright);
      addShake(2);
      comboPop = 1;
      break;
    case 'health':
      audio.orb();
      spawnSparkBurst(x, y, COL.mint, 16, 160);
      addPopup(x, y - 16, '+1 HP', COL.mint);
      break;
    case 'hit':
      audio.hit();
      hitFlash = 1;
      addShake(ev.source === 'pit' ? 5 : 13);
      spawnSparkBurst(x, y, COL.magenta, 18, 230);
      break;
    case 'pit':
      break;
    case 'stompBounce':
      audio.stomp();
      break;
    case 'enemyKill': {
      audio.explosion();
      if (ev.method === 'stomp') audio.stomp();
      const col =
        ev.enemyType === 'flyer'
          ? COL.magenta
          : ev.enemyType === 'turret'
            ? COL.orange
            : COL.pink;
      spawnExplosion(x, y, col, 22);
      addPopup(x, y - 18, `+${ev.value}`, ev.method === 'stomp' ? COL.orange : COL.cyanBright);
      addShake(ev.method === 'stomp' ? 8 : 11);
      comboPop = 1;
      break;
    }
    case 'turretFire':
      spawnSparkBurst(x, y, COL.orange, 5, 90);
      break;
    case 'projectileHit':
      spawnSparkBurst(x, y, COL.orange, 8, 130);
      break;
    case 'comboDecay':
      break;
    case 'levelUp':
      audio.levelUp();
      showBanner(`SECTOR ${ev.level + 1}`);
      break;
    case 'gameover':
      audio.gameOver();
      addShake(22);
      if (run) spawnExplosion(run.player.x + 12, run.player.y + 20, COL.magenta, 30);
      break;
    default:
      break;
  }
}

function handleEvents() {
  if (!run) return;
  const evs = E.drainEvents(run);
  for (const ev of evs) onEvent(ev);
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

function updateCamera(dt) {
  if (!run) return;
  const p = run.player;
  if (screen === 'gameover') {
    camera.x += (Math.max(0, p.x - E.CAMERA_ANCHOR_X) - camera.x) * (1 - Math.exp(-dt * 2));
    return;
  }
  const lookAhead = p.facing * 70 + E.clamp(p.vx * 0.16, -80, 80);
  const targetX = Math.max(0, p.x - E.CAMERA_ANCHOR_X + lookAhead);
  const targetY = E.clamp((p.y - (E.FLOOR_Y - E.PLAYER_H)) * 0.34, -150, 90);
  const k = 1 - Math.exp(-dt * 7.5);
  camera.x += (targetX - camera.x) * k;
  camera.y += (targetY - camera.y) * k;
  if (camera.x < 0) camera.x = 0;
}

function updateTitleCamera() {
  camera.x = Math.max(0, 10 + Math.sin(globalTime * 0.12) * 55);
  camera.y = 0;
}

// ---------------------------------------------------------------------------
// Background & parallax rendering
// ---------------------------------------------------------------------------

function drawBackground(c) {
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#020414');
  sky.addColorStop(0.36, '#071132');
  sky.addColorStop(0.6, '#141545');
  sky.addColorStop(0.74, '#2a1456');
  sky.addColorStop(0.86, '#0c0d2b');
  sky.addColorStop(1, '#040612');
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);

  // Horizon glow
  const glow = c.createRadialGradient(W * 0.5, 540, 40, W * 0.5, 540, 600);
  glow.addColorStop(0, 'rgba(255, 59, 212, 0.18)');
  glow.addColorStop(0.4, 'rgba(120, 70, 230, 0.12)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  c.fillStyle = glow;
  c.fillRect(0, 120, W, H - 120);

  // Nebula wash left
  const neb = c.createRadialGradient(240, 220, 20, 240, 220, 360);
  neb.addColorStop(0, 'rgba(69, 243, 255, 0.10)');
  neb.addColorStop(1, 'rgba(69, 243, 255, 0)');
  c.fillStyle = neb;
  c.fillRect(0, 0, 640, 520);
}

function drawStars(c, layers) {
  if (!layers) return;
  const camX = camera.x;
  const camY = camera.y;
  c.save();
  for (const s of layers.stars) {
    const sx = mod(s.x - camX * 0.035, W);
    const sy = s.y - camY * 0.02;
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(globalTime * s.speed + s.phase));
    const a = s.bright * tw;
    let col = '210, 245, 255';
    if (s.tint === 'pink') col = '255, 130, 220';
    else if (s.tint === 'warm') col = '255, 210, 160';
    c.fillStyle = `rgba(${col}, ${a * 0.85})`;
    if (s.size > 1.7) {
      c.beginPath();
      c.arc(sx, sy, s.size * 0.7, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = `rgba(${col}, ${a * 0.16})`;
      c.beginPath();
      c.arc(sx, sy, s.size * 2.4, 0, Math.PI * 2);
      c.fill();
    } else {
      c.fillRect(sx, sy, s.size, s.size);
    }
  }
  // neon moon
  const mx = 1035 - camX * 0.012;
  const my = 150 - camY * 0.02;
  const moonGlow = c.createRadialGradient(mx, my, 20, mx, my, 140);
  moonGlow.addColorStop(0, 'rgba(160, 220, 255, 0.22)');
  moonGlow.addColorStop(1, 'rgba(160, 220, 255, 0)');
  c.fillStyle = moonGlow;
  c.beginPath();
  c.arc(mx, my, 140, 0, Math.PI * 2);
  c.fill();
  const moonFill = c.createLinearGradient(mx - 46, my - 46, mx + 46, my + 46);
  moonFill.addColorStop(0, '#f7efff');
  moonFill.addColorStop(0.45, '#ff9fe6');
  moonFill.addColorStop(1, '#6d7dff');
  c.fillStyle = moonFill;
  c.beginPath();
  c.arc(mx, my, 46, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(10, 14, 40, 0.34)';
  c.beginPath();
  c.arc(mx + 16, my - 10, 40, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function ridgeHeight(x, params, width) {
  let h = 0;
  for (const p of params) {
    h += p.a * Math.sin((p.k * Math.PI * 2 * x) / width + p.p);
  }
  return h;
}

function drawParallax(c, layers) {
  if (!layers) return;
  const camX = camera.x;
  const camY = camera.y;

  // Far mountains (0.1)
  const mW = LAYER_MOUNTAIN_W;
  const offM = -mod(camX * 0.1, mW);
  c.save();
  for (let k = 0; k < 2; k++) {
    const ox = offM + k * mW;
    if (ox > W || ox + mW < 0) continue;
    c.beginPath();
    c.moveTo(ox, H);
    for (let x = 0; x <= mW; x += 32) {
      const h = 150 + ridgeHeight(x, layers.mountainParams.far, mW);
      c.lineTo(ox + x, 510 - h - camY * 0.05);
    }
    c.lineTo(ox + mW, H);
    c.closePath();
    const g = c.createLinearGradient(0, 240, 0, 580);
    g.addColorStop(0, '#1c2460');
    g.addColorStop(0.55, '#121840');
    g.addColorStop(1, '#070a20');
    c.fillStyle = g;
    c.fill();
    // ridge highlight line
    c.strokeStyle = 'rgba(120, 110, 255, 0.22)';
    c.lineWidth = 1.2;
    c.stroke();
  }

  // Closer mountain ridge (0.16)
  const offM2 = -mod(camX * 0.16, mW);
  for (let k = 0; k < 2; k++) {
    const ox = offM2 + k * mW;
    if (ox > W || ox + mW < 0) continue;
    c.beginPath();
    c.moveTo(ox, H);
    for (let x = 0; x <= mW; x += 32) {
      const h = 105 + ridgeHeight(x, layers.mountainParams.mid, mW);
      c.lineTo(ox + x, 560 - h - camY * 0.08);
    }
    c.lineTo(ox + mW, H);
    c.closePath();
    const g = c.createLinearGradient(0, 340, 0, 620);
    g.addColorStop(0, '#151a48');
    g.addColorStop(0.6, '#0d1131');
    g.addColorStop(1, '#050817');
    c.fillStyle = g;
    c.fill();
  }

  // Mid skyline (0.3)
  const sW = LAYER_SKYLINE_W;
  const offS = -mod(camX * 0.3, sW);
  for (let k = 0; k < 3; k++) {
    const ox = offS + k * sW;
    if (ox > W || ox + sW < 0) continue;
    for (const b of layers.skyline) {
      const x = ox + b.x;
      if (x + b.w < 0 || x > W) continue;
      const baseY = 585 - camY * 0.12;
      const topY = baseY - b.h;
      const grad = c.createLinearGradient(0, topY, 0, baseY);
      grad.addColorStop(0, '#111940');
      grad.addColorStop(1, '#070b21');
      c.fillStyle = grad;
      c.fillRect(x, topY, b.w, b.h + 200);
      // roof edge light
      c.fillStyle = 'rgba(110, 150, 255, 0.28)';
      c.fillRect(x, topY, b.w, 1.4);
      if (b.antenna) {
        c.strokeStyle = 'rgba(110, 160, 255, 0.35)';
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(x + b.w * 0.5, topY);
        c.lineTo(x + b.w * 0.5, topY - b.antennaH);
        c.stroke();
        c.fillStyle = `rgba(255, 80, 170, ${0.55 + 0.45 * Math.sin(globalTime * 3 + b.x)})`;
        c.beginPath();
        c.arc(x + b.w * 0.5, topY - b.antennaH, 1.8, 0, Math.PI * 2);
        c.fill();
      }
      // lit windows
      for (const wdw of b.windows) {
        const flick = 0.35 + 0.35 * Math.sin(globalTime * 1.6 + wdw.phase);
        c.fillStyle = wdw.color;
        c.globalAlpha = 0.16 + flick * 0.34;
        c.fillRect(x + wdw.u, topY + wdw.v, 6, 9);
      }
      c.globalAlpha = 1;
    }
  }

  // Near pillars silhouette layer (0.6)
  const pW = LAYER_PILLAR_W;
  const offP = -mod(camX * 0.6, pW);
  for (let k = 0; k < 3; k++) {
    const ox = offP + k * pW;
    if (ox > W || ox + pW < 0) continue;
    for (const p of layers.pillars) {
      const x = ox + p.x;
      if (x + p.w < -20 || x > W + 20) continue;
      const baseY = 640 - camY * 0.28;
      const topY = baseY - p.h;
      c.save();
      if (p.kind === 'arch') {
        c.strokeStyle = '#070b1e';
        c.lineWidth = Math.max(8, p.w * 0.32);
        c.beginPath();
        c.moveTo(x + p.w * 0.2, baseY);
        c.lineTo(x + p.w * 0.2, topY + p.w * 0.5);
        c.quadraticCurveTo(x + p.w * 0.5, topY, x + p.w * 0.8, topY + p.w * 0.5);
        c.lineTo(x + p.w * 0.8, baseY);
        c.stroke();
        c.strokeStyle = p.accent;
        c.globalAlpha = 0.28;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(x + p.w * 0.2, topY + p.w * 0.5);
        c.quadraticCurveTo(x + p.w * 0.5, topY, x + p.w * 0.8, topY + p.w * 0.5);
        c.stroke();
      } else if (p.kind === 'mast') {
        c.strokeStyle = '#070b1e';
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(x + p.w * 0.5, baseY);
        c.lineTo(x + p.w * 0.5, topY);
        c.stroke();
        c.lineWidth = 2;
        for (let yy = topY + 16; yy < topY + 70; yy += 18) {
          c.beginPath();
          c.moveTo(x + p.w * 0.5 - 9, yy);
          c.lineTo(x + p.w * 0.5 + 9, yy);
          c.stroke();
        }
        c.fillStyle = p.accent;
        c.globalAlpha = 0.6 + 0.4 * Math.sin(globalTime * 2.4 + p.phase);
        c.beginPath();
        c.arc(x + p.w * 0.5, topY, 2.4, 0, Math.PI * 2);
        c.fill();
      } else {
        const taper = 0.68;
        c.fillStyle = '#070b1e';
        c.beginPath();
        c.moveTo(x, baseY);
        c.lineTo(x + p.w * (1 - taper) * 0.5, topY);
        c.lineTo(x + p.w * (1 + taper) * 0.5, topY);
        c.lineTo(x + p.w, baseY);
        c.closePath();
        c.fill();
        c.strokeStyle = p.accent;
        c.globalAlpha = 0.22;
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(x + p.w * 1.5 - p.w * (1 + taper) * 0.5, topY);
        c.lineTo(x + p.w, baseY);
        c.stroke();
        // slit lights
        c.globalAlpha = 0.35 + 0.25 * Math.sin(globalTime * 1.8 + p.phase);
        c.fillStyle = p.accent;
        for (let s = 0; s < 4; s++) {
          const yy = topY + 28 + s * 34;
          if (yy < baseY - 18) {
            c.fillRect(x + p.w * 0.42, yy, Math.max(2, p.w * 0.16), 8);
          }
        }
      }
      c.restore();
    }
  }
  c.restore();
}

function drawDustMotes(c, layers) {
  if (!layers) return;
  const camX = camera.x;
  const camY = camera.y;
  c.save();
  for (const m of layers.motes) {
    const x = mod(m.x + m.vx * globalTime - camX * 0.42, W + 120) - 60;
    const y = mod(
      m.y + m.vy * globalTime - camY * 0.22 + Math.sin(globalTime * 0.7 + m.phase) * 14,
      H + 120
    ) - 60;
    const a = m.alpha * (0.55 + 0.45 * Math.sin(globalTime * 1.3 + m.phase));
    c.fillStyle = `rgba(160, 240, 255, ${Math.max(0, a)})`;
    c.beginPath();
    c.arc(x, y, m.size, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

// ---------------------------------------------------------------------------
// World rendering (called inside world-space transform)
// ---------------------------------------------------------------------------

function drawDecoration(c, d) {
  const x = d.x;
  const baseY = d.y + 24;
  const topY = baseY - d.h;
  c.save();
  if (d.kind === 'arch') {
    const legW = Math.max(8, d.w * 0.2);
    c.fillStyle = 'rgba(8, 13, 36, 0.92)';
    c.fillRect(x, topY + 24, legW, baseY - topY - 24);
    c.fillRect(x + d.w - legW, topY + 24, legW, baseY - topY - 24);
    c.beginPath();
    c.arc(x + d.w / 2, topY + 34, d.w / 2, Math.PI, 0);
    c.lineTo(x + d.w, topY + 34);
    c.lineTo(x + d.w - legW, topY + 34);
    c.arc(x + d.w / 2, topY + 34, d.w / 2 - legW, 0, Math.PI, true);
    c.lineTo(x + legW, topY + 34);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(255, 59, 212, 0.25)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(x + d.w / 2, topY + 34, d.w / 2 - 2, Math.PI, 0);
    c.stroke();
  } else if (d.kind === 'antenna') {
    c.strokeStyle = 'rgba(8, 13, 36, 0.92)';
    c.lineWidth = Math.max(3, d.w * 0.4);
    c.beginPath();
    c.moveTo(x + d.w / 2, baseY);
    c.lineTo(x + d.w / 2, topY);
    c.stroke();
    c.lineWidth = 1.6;
    for (let yy = topY + 20; yy < topY + 80; yy += 20) {
      c.beginPath();
      c.moveTo(x - 4, yy);
      c.lineTo(x + d.w + 4, yy);
      c.stroke();
    }
    c.fillStyle = 'rgba(255, 80, 180, 0.55)';
    c.beginPath();
    c.arc(x + d.w / 2, topY, 2.2, 0, Math.PI * 2);
    c.fill();
  } else {
    const taper = 0.22;
    c.fillStyle = 'rgba(8, 13, 36, 0.92)';
    c.beginPath();
    c.moveTo(x, baseY);
    c.lineTo(x + d.w * taper, topY);
    c.lineTo(x + d.w * (1 - taper), topY);
    c.lineTo(x + d.w, baseY);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(69, 243, 255, 0.18)';
    c.fillRect(x + d.w * 0.44, topY + 18, Math.max(2, d.w * 0.12), Math.min(70, d.h * 0.4));
  }
  c.restore();
}

function drawGroundPlatform(c, plat) {
  const bottom = Math.max(plat.y + plat.h, camera.y + H + 220);
  const depth = bottom - plat.y;
  const grad = c.createLinearGradient(0, plat.y, 0, plat.y + Math.min(220, depth));
  grad.addColorStop(0, '#182654');
  grad.addColorStop(0.22, '#0d1737');
  grad.addColorStop(0.65, '#070c21');
  grad.addColorStop(1, '#040713');
  c.fillStyle = grad;
  c.fillRect(plat.x, plat.y, plat.w, depth);

  // top edge neon line
  c.save();
  c.shadowColor = COL.cyan;
  c.shadowBlur = 12;
  const edge = c.createLinearGradient(plat.x, 0, plat.x + plat.w, 0);
  edge.addColorStop(0, 'rgba(69, 243, 255, 0.5)');
  edge.addColorStop(0.5, '#9ff8ff');
  edge.addColorStop(1, 'rgba(255, 59, 212, 0.7)');
  c.fillStyle = edge;
  c.fillRect(plat.x, plat.y, plat.w, 3);
  c.restore();

  // tile seams + panels
  c.strokeStyle = 'rgba(120, 175, 255, 0.12)';
  c.lineWidth = 1;
  c.beginPath();
  for (let x = plat.x + E.TILE; x < plat.x + plat.w; x += E.TILE) {
    c.moveTo(x, plat.y + 5);
    c.lineTo(x, Math.min(plat.y + 86, bottom));
  }
  c.moveTo(plat.x, plat.y + 26);
  c.lineTo(plat.x + plat.w, plat.y + 26);
  c.moveTo(plat.x, plat.y + 58);
  c.lineTo(plat.x + plat.w, plat.y + 58);
  c.stroke();

  // little beacons
  for (let i = 0; i < plat.w; i += 64) {
    const lx = plat.x + i + 16;
    const pulse = 0.45 + 0.35 * Math.sin(globalTime * 2.2 + lx * 0.01);
    c.fillStyle = `rgba(69, 243, 255, ${pulse})`;
    c.beginPath();
    c.arc(lx, plat.y + 12, 1.8, 0, Math.PI * 2);
    c.fill();
  }
  // side edge glow
  c.fillStyle = 'rgba(69, 243, 255, 0.2)';
  c.fillRect(plat.x, plat.y, 2, Math.min(90, depth));
  c.fillStyle = 'rgba(255, 59, 212, 0.2)';
  c.fillRect(plat.x + plat.w - 2, plat.y, 2, Math.min(90, depth));
}

function drawFloatPlatform(c, plat) {
  const x = plat.x;
  const y = plat.y;
  const w = plat.w;
  const h = plat.h;

  // underside glow
  const ug = c.createLinearGradient(0, y + h, 0, y + h + 28);
  ug.addColorStop(0, 'rgba(255, 59, 212, 0.22)');
  ug.addColorStop(1, 'rgba(255, 59, 212, 0)');
  c.fillStyle = ug;
  c.fillRect(x + 6, y + h, w - 12, 28);

  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#1d2c63');
  g.addColorStop(0.5, '#101b42');
  g.addColorStop(1, '#080f2a');
  c.fillStyle = g;
  roundRectPath(c, x, y, w, h, 5);
  c.fill();

  // top neon edge
  c.save();
  c.shadowColor = COL.magenta;
  c.shadowBlur = 9;
  const edge = c.createLinearGradient(x, 0, x + w, 0);
  edge.addColorStop(0, 'rgba(69, 243, 255, 0.75)');
  edge.addColorStop(0.55, '#ff8ae6');
  edge.addColorStop(1, 'rgba(255, 59, 212, 0.6)');
  c.fillStyle = edge;
  roundRectPath(c, x + 2, y, w - 4, 3, 1.5);
  c.fill();
  c.restore();

  // panel notches
  c.strokeStyle = 'rgba(140, 190, 255, 0.16)';
  c.lineWidth = 1;
  for (let sx = x + 24; sx < x + w - 12; sx += 32) {
    c.beginPath();
    c.moveTo(sx, y + 5);
    c.lineTo(sx, y + h - 3);
    c.stroke();
  }
  // side lights
  const lc = 0.55 + 0.4 * Math.sin(globalTime * 3.2 + x * 0.02);
  c.fillStyle = `rgba(69, 243, 255, ${lc})`;
  c.beginPath();
  c.arc(x + 8, y + h / 2, 2, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = `rgba(255, 120, 220, ${lc})`;
  c.beginPath();
  c.arc(x + w - 8, y + h / 2, 2, 0, Math.PI * 2);
  c.fill();
}

function drawHazard(c, h) {
  const spikeW = 16;
  const count = Math.max(1, Math.round(h.w / spikeW));
  const sw = h.w / count;
  c.save();
  for (let i = 0; i < count; i++) {
    const x0 = h.x + i * sw;
    const g = c.createLinearGradient(0, h.y, 0, h.y + h.h);
    g.addColorStop(0, '#ffd08a');
    g.addColorStop(0.45, COL.orange);
    g.addColorStop(1, COL.magenta);
    c.fillStyle = g;
    c.shadowColor = COL.orange;
    c.shadowBlur = 7;
    c.beginPath();
    c.moveTo(x0 + 1, h.y + h.h);
    c.lineTo(x0 + sw / 2, h.y + 1);
    c.lineTo(x0 + sw - 1, h.y + h.h);
    c.closePath();
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255, 240, 220, 0.65)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x0 + sw / 2, h.y + 2);
    c.lineTo(x0 + sw * 0.72, h.y + h.h - 2);
    c.stroke();
  }
  c.restore();
}

function drawPickup(c, pk) {
  const bob = Math.sin(globalTime * 3 + (pk.phase || 0)) * 4;
  const x = pk.x;
  const y = pk.y + bob;

  if (pk.type === 'health') {
    const pulse = 1 + 0.08 * Math.sin(globalTime * 5 + (pk.phase || 0));
    const gl = c.createRadialGradient(x, y, 3, x, y, 32 * pulse);
    gl.addColorStop(0, 'rgba(93, 255, 176, 0.42)');
    gl.addColorStop(1, 'rgba(93, 255, 176, 0)');
    c.fillStyle = gl;
    c.beginPath();
    c.arc(x, y, 32 * pulse, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.translate(x, y);
    c.scale(1.05 * pulse, 1.05 * pulse);
    drawHeartShape(c, 0, 0, 11);
    const g = c.createLinearGradient(0, -11, 0, 11);
    g.addColorStop(0, '#c9ffe6');
    g.addColorStop(0.5, COL.mint);
    g.addColorStop(1, '#1dbd8c');
    c.fillStyle = g;
    c.shadowColor = COL.mint;
    c.shadowBlur = 10;
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(235, 255, 250, 0.9)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-4.5, 0);
    c.lineTo(4.5, 0);
    c.moveTo(0, -4.5);
    c.lineTo(0, 4.5);
    c.stroke();
    c.restore();
    return;
  }

  const pulse = 0.85 + 0.15 * Math.sin(globalTime * 4.4 + (pk.phase || 0));
  const glow = c.createRadialGradient(x, y, 2, x, y, 26 * pulse);
  glow.addColorStop(0, 'rgba(126, 249, 255, 0.55)');
  glow.addColorStop(0.45, 'rgba(69, 243, 255, 0.22)');
  glow.addColorStop(1, 'rgba(69, 243, 255, 0)');
  c.fillStyle = glow;
  c.beginPath();
  c.arc(x, y, 26 * pulse, 0, Math.PI * 2);
  c.fill();

  c.save();
  c.translate(x, y);
  c.rotate(globalTime * 1.5 + (pk.phase || 0));
  c.strokeStyle = COL.magenta;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 0, 12.5, 0.15, 1.45);
  c.stroke();
  c.beginPath();
  c.arc(0, 0, 12.5, Math.PI + 0.15, Math.PI + 1.45);
  c.stroke();
  c.restore();

  c.save();
  c.shadowColor = COL.cyan;
  c.shadowBlur = 10;
  c.fillStyle = 'rgba(69, 243, 255, 0.35)';
  c.beginPath();
  c.arc(x, y, 8.5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#f2feff';
  c.beginPath();
  c.arc(x, y, 4.2, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function drawAfterimage(c, a) {
  const alpha = (a.life / a.maxLife) * 0.5;
  c.save();
  c.globalAlpha = alpha;
  const grad = c.createLinearGradient(a.x, a.y, a.x + a.w, a.y + a.h);
  grad.addColorStop(0, COL.cyanBright);
  grad.addColorStop(1, COL.magenta);
  c.fillStyle = grad;
  roundRectPath(c, a.x + 2, a.y + 3, a.w - 4, a.h - 6, 8);
  c.fill();
  c.restore();
}

function drawProjectile(c, pr) {
  const len = Math.hypot(pr.vx, pr.vy) || 1;
  const ux = pr.vx / len;
  const uy = pr.vy / len;
  c.save();
  const g = c.createRadialGradient(pr.x, pr.y, 1, pr.x, pr.y, 17);
  g.addColorStop(0, 'rgba(255, 236, 190, 0.95)');
  g.addColorStop(0.35, 'rgba(255, 171, 61, 0.65)');
  g.addColorStop(1, 'rgba(255, 59, 212, 0)');
  c.fillStyle = g;
  c.beginPath();
  c.arc(pr.x, pr.y, 17, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = 'rgba(255, 171, 61, 0.85)';
  c.lineWidth = 3;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(pr.x - ux * 16, pr.y - uy * 16);
  c.lineTo(pr.x, pr.y);
  c.stroke();
  c.fillStyle = '#fff6df';
  c.beginPath();
  c.arc(pr.x, pr.y, 3.4, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function drawEnemy(c, e) {
  const t = globalTime;
  if (e.type === 'crawler') {
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    const bob = Math.sin(t * 10 + e.x * 0.03) * 1.4;
    // legs
    c.save();
    c.strokeStyle = COL.pink;
    c.lineWidth = 2.2;
    c.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const off = -11 + i * 7.3;
      const ph = t * 13 + i * 1.7 + e.x * 0.02;
      c.beginPath();
      c.moveTo(cx + off, e.y + e.h - 5 + bob);
      c.lineTo(cx + off + Math.sin(ph) * 3.4, e.y + e.h + 4);
      c.stroke();
    }
    // aura
    const aura = c.createRadialGradient(cx, cy + bob, 3, cx, cy + bob, 26);
    aura.addColorStop(0, 'rgba(255, 59, 110, 0.24)');
    aura.addColorStop(1, 'rgba(255, 59, 110, 0)');
    c.fillStyle = aura;
    c.beginPath();
    c.arc(cx, cy + bob, 26, 0, Math.PI * 2);
    c.fill();
    // shell
    const bg = c.createLinearGradient(cx - 14, cy - 10, cx + 14, cy + 12);
    bg.addColorStop(0, '#5a1447');
    bg.addColorStop(0.55, '#2a0f32');
    bg.addColorStop(1, '#140b22');
    c.fillStyle = bg;
    roundRectPath(c, e.x + 1, e.y + 2 + bob, e.w - 2, e.h - 4, 8);
    c.fill();
    c.strokeStyle = 'rgba(255, 91, 158, 0.75)';
    c.lineWidth = 1.4;
    c.stroke();
    // top spikes
    c.fillStyle = COL.magenta;
    for (let i = 0; i < 3; i++) {
      const sx = cx - 8 + i * 8;
      c.beginPath();
      c.moveTo(sx - 3, e.y + 3 + bob);
      c.lineTo(sx, e.y - 3 + bob);
      c.lineTo(sx + 3, e.y + 3 + bob);
      c.closePath();
      c.fill();
    }
    // eye
    const ex = cx + (e.dir >= 0 ? 6 : -6);
    c.save();
    c.shadowColor = COL.orange;
    c.shadowBlur = 8;
    c.fillStyle = COL.orange;
    c.beginPath();
    c.ellipse(ex, cy - 1 + bob, 4.2, 3, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
    c.fillStyle = '#fff6df';
    c.beginPath();
    c.arc(ex + (e.dir >= 0 ? 1 : -1), cy - 1.4 + bob, 1.3, 0, Math.PI * 2);
    c.fill();
    c.restore();
    return;
  }

  if (e.type === 'flyer') {
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    const flap = Math.sin(t * 22 + e.x * 0.02) * 5;
    // tether while hovering
    if (e.state === 'hover') {
      c.save();
      c.strokeStyle = 'rgba(69, 243, 255, 0.12)';
      c.lineWidth = 1;
      c.setLineDash([4, 8]);
      c.beginPath();
      c.moveTo(e.anchorX, e.anchorY);
      c.lineTo(cx, cy);
      c.stroke();
      c.restore();
    }
    if (e.state === 'dive') {
      const len = Math.hypot(e.diveVX, e.diveVY) || 1;
      c.save();
      c.strokeStyle = 'rgba(255, 59, 212, 0.45)';
      c.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.moveTo(cx - (e.diveVX / len) * (10 + i * 8), cy - (e.diveVY / len) * (10 + i * 8));
        c.lineTo(cx - (e.diveVX / len) * (26 + i * 10), cy - (e.diveVY / len) * (26 + i * 10));
        c.stroke();
      }
      c.restore();
    }
    // wings
    c.save();
    c.fillStyle = 'rgba(255, 59, 212, 0.55)';
    c.beginPath();
    c.moveTo(cx - 6, cy - 2);
    c.lineTo(cx - 22, cy - 10 + flap);
    c.lineTo(cx - 18, cy + 7 + flap * 0.4);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(cx + 6, cy - 2);
    c.lineTo(cx + 22, cy - 10 - flap);
    c.lineTo(cx + 18, cy + 7 - flap * 0.4);
    c.closePath();
    c.fill();
    c.restore();
    // body diamond
    const bg = c.createLinearGradient(cx - 12, cy - 11, cx + 12, cy + 11);
    bg.addColorStop(0, '#7ef9ff');
    bg.addColorStop(0.45, '#2a7bd4');
    bg.addColorStop(1, '#251a5c');
    c.fillStyle = bg;
    c.beginPath();
    c.moveTo(cx, e.y);
    c.lineTo(e.x + e.w, cy);
    c.lineTo(cx, e.y + e.h);
    c.lineTo(e.x, cy);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(190, 245, 255, 0.75)';
    c.lineWidth = 1.3;
    c.stroke();
    // eye
    const pcx = run ? run.player.x + run.player.w / 2 : cx;
    const pcy = run ? run.player.y + run.player.h / 2 : cy + 100;
    const ang = Math.atan2(pcy - cy, pcx - cx);
    c.save();
    c.shadowColor = COL.orange;
    c.shadowBlur = 7;
    c.fillStyle = COL.orange;
    c.beginPath();
    c.arc(cx + Math.cos(ang) * 3, cy + Math.sin(ang) * 3, 3.2, 0, Math.PI * 2);
    c.fill();
    c.restore();
    return;
  }

  // turret
  const cx = e.x + e.w / 2;
  const baseY = e.y + e.h;
  const p = run ? run.player : null;
  const targetX = p ? p.x + p.w / 2 : cx + 100;
  const targetY = p ? p.y + p.h / 2 : baseY;
  const ang = Math.atan2(targetY - (e.y + 10), targetX - cx);

  // base
  const bg = c.createLinearGradient(0, e.y, 0, baseY);
  bg.addColorStop(0, '#253563');
  bg.addColorStop(0.55, '#131d42');
  bg.addColorStop(1, '#080e25');
  c.fillStyle = bg;
  c.beginPath();
  c.moveTo(e.x + 2, baseY);
  c.lineTo(e.x + 5, e.y + 14);
  c.lineTo(e.x + e.w - 5, e.y + 14);
  c.lineTo(e.x + e.w - 2, baseY);
  c.closePath();
  c.fill();
  c.strokeStyle = 'rgba(255, 171, 61, 0.55)';
  c.lineWidth = 1.3;
  c.stroke();
  // base stripes
  c.fillStyle = COL.orange;
  c.globalAlpha = 0.8;
  c.fillRect(e.x + 6, e.y + 22, e.w - 12, 2);
  c.globalAlpha = 0.4;
  c.fillRect(e.x + 4, baseY - 5, e.w - 8, 2);
  c.globalAlpha = 1;

  // barrel
  c.save();
  c.translate(cx, e.y + 11);
  c.rotate(ang);
  const barrelG = c.createLinearGradient(0, -4, 0, 4);
  barrelG.addColorStop(0, '#ffd28a');
  barrelG.addColorStop(1, '#a4521d');
  c.fillStyle = barrelG;
  roundRectPath(c, 0, -4, 24, 8, 3);
  c.fill();
  c.fillStyle = 'rgba(255, 240, 210, 0.85)';
  c.fillRect(20, -3, 4, 6);
  c.restore();

  // core
  const charge = e.fireTimer <= 0 ? 1 : 1 - Math.min(1, e.fireTimer / (e.fireInterval || E.TURRET_FIRE_INTERVAL));
  const pulse = 0.65 + 0.35 * Math.sin(t * 6 + e.x * 0.05);
  const cg = c.createRadialGradient(cx, e.y + 13, 1, cx, e.y + 13, 14);
  cg.addColorStop(0, `rgba(255, 190, 110, ${0.6 + charge * 0.35})`);
  cg.addColorStop(0.5, `rgba(255, 80, 190, ${0.28 + pulse * 0.2})`);
  cg.addColorStop(1, 'rgba(255, 80, 190, 0)');
  c.fillStyle = cg;
  c.beginPath();
  c.arc(cx, e.y + 13, 14, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#fff1d6';
  c.beginPath();
  c.arc(cx, e.y + 13, 2.4, 0, Math.PI * 2);
  c.fill();

  // hp pips
  for (let i = 0; i < E.TURRET_HP; i++) {
    c.fillStyle = i < e.hp ? COL.orange : 'rgba(255, 255, 255, 0.14)';
    c.fillRect(e.x + e.w / 2 - 7 + i * 8, e.y - 7, 5, 2.4);
  }
}

function drawPlayer(c) {
  if (!run) return;
  const p = run.player;
  const cx = p.x + p.w / 2;
  const cy = p.y + p.h / 2;

  // ground shadow
  c.save();
  c.fillStyle = 'rgba(2, 5, 18, 0.32)';
  c.beginPath();
  c.ellipse(cx, p.y + p.h + 2, 12, 3.2, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();

  // dash speed streaks
  if (p.dashTimer > 0) {
    c.save();
    c.globalAlpha = 0.55;
    c.strokeStyle = COL.cyanBright;
    c.lineWidth = 2;
    c.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const sy = p.y + 7 + i * 9;
      const len = 26 + i * 7;
      c.beginPath();
      c.moveTo(cx - p.facing * (12 + i * 2), sy);
      c.lineTo(cx - p.facing * (len + 18), sy);
      c.stroke();
    }
    c.restore();
  }

  c.save();
  c.translate(cx, cy);
  const facing = p.facing || 1;
  let sx = 1;
  let sy = 1;
  const lk = landSquash > 0 ? landSquash / 0.16 : 0;
  if (lk > 0) {
    sx = 1 + 0.24 * lk;
    sy = 1 - 0.26 * lk;
  } else if (!p.grounded) {
    const k = E.clamp(p.vy / 1900, -0.16, 0.2);
    sy = 1 + k;
    sx = 1 - k * 0.55;
  }
  if (p.dashTimer > 0) {
    sx = 1.1;
    sy = 0.88;
  }
  c.scale(facing * sx, sy);
  if (p.invulnTimer > 0) {
    c.globalAlpha = Math.sin(globalTime * 38) > 0 ? 0.4 : 1;
  }

  // scarf / trail
  const speed = Math.abs(p.vx) / E.MOVE_SPEED;
  const wave = Math.sin(globalTime * 9 + (p.grounded ? playerRunPhase : globalTime * 5)) * 4;
  const back = 15 + speed * 9 + (p.dashTimer > 0 ? 12 : 0);
  c.save();
  c.strokeStyle = COL.magenta;
  c.lineWidth = 4.2;
  c.lineCap = 'round';
  c.shadowColor = COL.magenta;
  c.shadowBlur = 7;
  c.beginPath();
  c.moveTo(-5, -7);
  c.quadraticCurveTo(-10 - back * 0.35, -4 + wave, -8 - back * 0.78, wave * 1.5);
  c.stroke();
  c.strokeStyle = 'rgba(255, 171, 61, 0.85)';
  c.lineWidth = 1.6;
  c.shadowBlur = 0;
  c.beginPath();
  c.moveTo(-5, -7);
  c.quadraticCurveTo(-9 - back * 0.3, -4 - wave * 0.7, -8 - back * 0.62, -wave * 1.2);
  c.stroke();
  c.restore();

  // legs
  const moving = p.grounded && Math.abs(p.vx) > 20;
  const swing = moving ? Math.sin(playerRunPhase) * 5 : 0;
  const air = !p.grounded ? 3 : 0;
  c.lineCap = 'round';
  c.strokeStyle = '#16407a';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(-3, 11);
  c.lineTo(-4 - swing, 19 - air);
  c.stroke();
  c.strokeStyle = COL.orange;
  c.lineWidth = 2.2;
  c.beginPath();
  c.moveTo(-4 - swing, 19 - air);
  c.lineTo(-0.5 - swing, 19 - air);
  c.stroke();
  c.strokeStyle = '#1d4f8e';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(3, 11);
  c.lineTo(4 + swing, 19 - air);
  c.stroke();
  c.strokeStyle = COL.orange;
  c.lineWidth = 2.2;
  c.beginPath();
  c.moveTo(4 + swing, 19 - air);
  c.lineTo(7.5 + swing, 19 - air);
  c.stroke();

  // torso
  const bodyGrad = c.createLinearGradient(-9, -11, 9, 14);
  bodyGrad.addColorStop(0, '#b6fdff');
  bodyGrad.addColorStop(0.42, '#35dcff');
  bodyGrad.addColorStop(1, '#135fca');
  c.fillStyle = bodyGrad;
  roundRectPath(c, -9, -11, 18, 24, 6);
  c.fill();
  c.strokeStyle = 'rgba(234, 252, 255, 0.7)';
  c.lineWidth = 1.2;
  c.stroke();
  // chest emitter
  c.fillStyle = COL.magenta;
  c.shadowColor = COL.magenta;
  c.shadowBlur = 6;
  c.beginPath();
  c.arc(1.5, -1, 2.6, 0, Math.PI * 2);
  c.fill();
  c.shadowBlur = 0;
  // torso seam
  c.strokeStyle = 'rgba(5, 16, 42, 0.42)';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(-6, 5);
  c.lineTo(6, 5);
  c.stroke();

  // head
  const headGrad = c.createLinearGradient(-10, -21, 10, -8);
  headGrad.addColorStop(0, '#2a3f7c');
  headGrad.addColorStop(1, '#0a1332');
  c.fillStyle = headGrad;
  roundRectPath(c, -10, -21, 20, 13, 5);
  c.fill();
  c.strokeStyle = 'rgba(126, 249, 255, 0.55)';
  c.lineWidth = 1;
  c.stroke();
  // visor
  c.save();
  c.shadowColor = COL.cyan;
  c.shadowBlur = 8;
  c.fillStyle = '#d6feff';
  roundRectPath(c, 0.5, -18.4, 8.6, 4.8, 2);
  c.fill();
  c.restore();
  // head fin
  c.fillStyle = COL.orange;
  c.beginPath();
  c.moveTo(-8, -21);
  c.lineTo(-4.5, -26.5);
  c.lineTo(-2, -21);
  c.closePath();
  c.fill();

  // arm
  const armSwing = moving ? -swing * 0.8 : p.grounded ? 2 : -4;
  c.strokeStyle = '#36d4ff';
  c.lineWidth = 3.4;
  c.beginPath();
  c.moveTo(5, -4);
  c.lineTo(9 + armSwing * 0.4, 4 + armSwing);
  c.stroke();
  c.fillStyle = COL.orange;
  c.beginPath();
  c.arc(9 + armSwing * 0.4, 4 + armSwing, 2, 0, Math.PI * 2);
  c.fill();

  c.restore();

  // invulnerability shield ring
  if (p.invulnTimer > 0) {
    c.save();
    c.globalAlpha = 0.34 + 0.22 * Math.sin(globalTime * 20);
    c.strokeStyle = COL.cyan;
    c.lineWidth = 2;
    c.setLineDash([7, 5]);
    c.beginPath();
    c.arc(cx, cy, 27, globalTime * 3, globalTime * 3 + Math.PI * 2);
    c.stroke();
    c.restore();
  }
}

function drawEffects(c) {
  // particles
  c.save();
  for (const pt of particles) {
    const a = Math.max(0, pt.life / pt.maxLife);
    if (pt.kind === 'spark') {
      c.globalAlpha = a;
      c.strokeStyle = pt.color;
      c.lineWidth = pt.size;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(pt.x, pt.y);
      c.lineTo(pt.x - pt.vx * 0.025, pt.y - pt.vy * 0.025);
      c.stroke();
    } else if (pt.kind === 'dust') {
      c.globalAlpha = a * 0.55;
      c.fillStyle = pt.color;
      c.beginPath();
      c.arc(pt.x, pt.y, pt.size * (0.6 + 0.4 * a), 0, Math.PI * 2);
      c.fill();
    } else if (pt.kind === 'ring') {
      const progress = 1 - a;
      c.globalAlpha = a * 0.85;
      c.strokeStyle = pt.color;
      c.lineWidth = 2.4 * a + 0.6;
      c.beginPath();
      c.arc(pt.x, pt.y, pt.size + progress * 36, 0, Math.PI * 2);
      c.stroke();
    }
  }
  c.restore();

  // score / pickup popups
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const pp of popups) {
    const a = Math.min(1, pp.life / (pp.maxLife * 0.5));
    c.globalAlpha = a;
    c.font = `800 17px ${FONT}`;
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(4, 8, 22, 0.75)';
    c.strokeText(pp.text, pp.x, pp.y);
    c.fillStyle = pp.color;
    c.fillText(pp.text, pp.x, pp.y);
  }
  c.restore();
}

function drawWorld(c, shakeX, shakeY) {
  if (!run) return;
  c.save();
  c.translate(-camera.x + shakeX, -camera.y + shakeY);
  const viewL = camera.x - 160;
  const viewR = camera.x + W + 160;

  for (const d of run.decorations) {
    if (d.x + d.w < viewL || d.x > viewR) continue;
    drawDecoration(c, d);
  }
  for (const plat of run.platforms) {
    if (plat.x + plat.w < viewL || plat.x > viewR) continue;
    if (plat.kind === 'ground') drawGroundPlatform(c, plat);
    else drawFloatPlatform(c, plat);
  }
  for (const h of run.hazards) {
    if (h.x + h.w < viewL || h.x > viewR) continue;
    drawHazard(c, h);
  }
  for (const pk of run.pickups) {
    if (pk.x < viewL - 40 || pk.x > viewR + 40) continue;
    drawPickup(c, pk);
  }
  for (const a of afterimages) {
    drawAfterimage(c, a);
  }
  for (const e of run.enemies) {
    if (e.x + e.w < viewL || e.x > viewR) continue;
    drawEnemy(c, e);
  }
  for (const pr of run.projectiles) {
    drawProjectile(c, pr);
  }
  drawPlayer(c);
  drawEffects(c);
  c.restore();
}

function drawVignette(c) {
  const g = c.createRadialGradient(W / 2, H / 2, 250, W / 2, H / 2, 780);
  g.addColorStop(0, 'rgba(2, 4, 14, 0)');
  g.addColorStop(0.7, 'rgba(2, 4, 14, 0.2)');
  g.addColorStop(1, 'rgba(2, 4, 14, 0.72)');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);

  const top = c.createLinearGradient(0, 0, 0, 92);
  top.addColorStop(0, 'rgba(2, 4, 14, 0.42)');
  top.addColorStop(1, 'rgba(2, 4, 14, 0)');
  c.fillStyle = top;
  c.fillRect(0, 0, W, 92);

  const bot = c.createLinearGradient(0, H - 80, 0, H);
  bot.addColorStop(0, 'rgba(2, 4, 14, 0)');
  bot.addColorStop(1, 'rgba(2, 4, 14, 0.4)');
  c.fillStyle = bot;
  c.fillRect(0, H - 80, W, 80);
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

function drawHUD(c) {
  if (!run) return;
  const p = run.player;
  const t = globalTime;

  // Hearts
  for (let i = 0; i < run.maxHealth; i++) {
    const cx = 40 + i * 36;
    const cy = 38;
    const filled = i < run.health;
    c.save();
    c.translate(cx, cy);
    const pulse = filled && run.health === 1 ? 1 + 0.08 * Math.sin(t * 9) : 1;
    c.scale(pulse, pulse);
    drawHeartShape(c, 0, 0, 14);
    if (filled) {
      const g = c.createLinearGradient(0, -14, 0, 14);
      g.addColorStop(0, '#ff9bea');
      g.addColorStop(0.5, COL.magenta);
      g.addColorStop(1, '#ff4d7e');
      c.fillStyle = g;
      c.shadowColor = COL.magenta;
      c.shadowBlur = 10;
      c.fill();
      c.shadowBlur = 0;
      c.fillStyle = 'rgba(255, 255, 255, 0.55)';
      c.beginPath();
      c.arc(-4.5, -5.2, 2.5, 0, Math.PI * 2);
      c.fill();
    } else {
      c.fillStyle = 'rgba(18, 26, 58, 0.8)';
      c.fill();
      c.strokeStyle = 'rgba(150, 190, 230, 0.35)';
      c.lineWidth = 1.5;
      c.stroke();
    }
    c.restore();
  }

  // Score
  c.save();
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.font = `700 12px ${FONT}`;
  c.fillStyle = 'rgba(126, 249, 255, 0.72)';
  c.fillText('SCORE', 28, 82);
  const sc = 1 + scorePop * 0.14;
  c.translate(28, 114);
  c.scale(sc, sc);
  c.font = `900 30px ${FONT}`;
  c.fillStyle = COL.white;
  c.shadowColor = COL.cyan;
  c.shadowBlur = 11;
  c.fillText(String(run.score).padStart(6, '0'), 0, 0);
  c.restore();

  // Distance
  c.save();
  c.textAlign = 'right';
  c.textBaseline = 'alphabetic';
  c.font = `700 12px ${FONT}`;
  c.fillStyle = 'rgba(255, 171, 61, 0.85)';
  c.fillText('DISTANCE', W - 28, 30);
  c.font = `900 28px ${FONT}`;
  c.fillStyle = '#fff3d6';
  c.shadowColor = COL.orange;
  c.shadowBlur = 10;
  c.fillText(`${run.meters} m`, W - 28, 60);
  c.shadowBlur = 0;
  c.font = `600 13px ${FONT}`;
  c.fillStyle = 'rgba(190, 225, 250, 0.68)';
  c.fillText(`BEST ${bestScore}`, W - 28, 82);
  c.font = `600 12px ${FONT}`;
  c.fillStyle = muted ? 'rgba(255, 120, 170, 0.9)' : 'rgba(150, 210, 240, 0.62)';
  c.fillText(muted ? 'SOUND OFF [M]' : 'SOUND ON [M]', W - 28, 104);
  c.restore();

  // Combo panel
  const comboW = 220;
  const comboH = 56;
  const comboScreenX = (W - comboW) / 2;
  const comboScreenY = 14;
  c.save();
  c.fillStyle = 'rgba(6, 12, 30, 0.62)';
  c.strokeStyle = run.combo > 1 ? 'rgba(255, 59, 212, 0.55)' : 'rgba(69, 243, 255, 0.18)';
  c.lineWidth = 1.2;
  roundRectPath(c, comboScreenX, comboScreenY, comboW, comboH, 10);
  c.fill();
  c.stroke();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const cs = 1 + comboPop * 0.14;
  c.save();
  c.translate(W / 2, comboScreenY + 21);
  c.scale(cs, cs);
  c.font = `900 23px ${FONT}`;
  c.fillStyle = run.combo > 1 ? '#ff8ae6' : 'rgba(180, 225, 250, 0.55)';
  if (run.combo > 1) {
    c.shadowColor = COL.magenta;
    c.shadowBlur = 12;
  }
  c.fillText(`COMBO x${run.combo}`, 0, 0);
  c.restore();
  const barX = comboScreenX + 24;
  const barY = comboScreenY + 41;
  const barW = comboW - 48;
  const barH = 7;
  c.fillStyle = 'rgba(255, 255, 255, 0.12)';
  roundRectPath(c, barX, barY, barW, barH, 3.5);
  c.fill();
  const frac = run.combo > 1 ? E.clamp(run.comboTimer / E.COMBO_TIMER, 0, 1) : 0;
  if (frac > 0) {
    const g = c.createLinearGradient(barX, 0, barX + barW, 0);
    g.addColorStop(0, COL.cyan);
    g.addColorStop(0.55, COL.magenta);
    g.addColorStop(1, COL.orange);
    c.fillStyle = g;
    roundRectPath(c, barX, barY, Math.max(4, barW * frac), barH, 3.5);
    c.fill();
  }
  c.restore();

  // Dash indicator
  const dx = 24;
  const dy = H - 74;
  const dw = 238;
  const dh = 54;
  c.save();
  c.fillStyle = 'rgba(6, 12, 30, 0.62)';
  c.strokeStyle = 'rgba(69, 243, 255, 0.28)';
  c.lineWidth = 1.2;
  roundRectPath(c, dx, dy, dw, dh, 10);
  c.fill();
  c.stroke();
  const ready = p.dashes > 0 && p.dashCooldown <= 0;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.font = `700 12px ${FONT}`;
  c.fillStyle = ready ? COL.cyan : 'rgba(190, 220, 245, 0.6)';
  c.fillText('DASH', dx + 16, dy + 18);
  c.textAlign = 'right';
  c.font = `600 11px ${FONT}`;
  c.fillStyle = 'rgba(190, 220, 245, 0.55)';
  c.fillText(
    ready ? 'READY' : p.dashes <= 0 ? 'EMPTY' : 'CHARGING',
    dx + dw - 16,
    dy + 18
  );
  const dbX = dx + 16;
  const dbY = dy + 32;
  const dbW = dw - 32;
  const dbH = 8;
  c.fillStyle = 'rgba(255, 255, 255, 0.12)';
  roundRectPath(c, dbX, dbY, dbW, dbH, 4);
  c.fill();
  let dashFrac = 0;
  if (p.dashes > 0) {
    dashFrac = p.dashCooldown > 0 ? 1 - p.dashCooldown / E.DASH_COOLDOWN : 1;
  }
  if (dashFrac > 0) {
    c.fillStyle = ready ? COL.cyan : COL.orange;
    if (ready) {
      c.shadowColor = COL.cyan;
      c.shadowBlur = 8;
    }
    roundRectPath(c, dbX, dbY, Math.max(4, dbW * dashFrac), dbH, 4);
    c.fill();
  }
  c.restore();

  // Banner
  if (banner) {
    const tIn = E.clamp((2.4 - banner.life) / 0.25, 0, 1);
    const tOut = E.clamp(banner.life / 0.5, 0, 1);
    c.save();
    c.globalAlpha = Math.min(tIn, tOut);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `900 40px ${FONT}`;
    c.fillStyle = '#ffdf9a';
    c.shadowColor = COL.orange;
    c.shadowBlur = 18;
    c.fillText(banner.text, W / 2, 172 - (2.4 - banner.life) * 8);
    c.restore();
  }
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

function drawTitle(c) {
  const t = globalTime;
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(3, 5, 16, 0.72)');
  g.addColorStop(0.5, 'rgba(3, 5, 18, 0.5)');
  g.addColorStop(1, 'rgba(3, 5, 16, 0.84)');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);

  const cx = W / 2;
  const ty = 210;

  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `900 112px ${FONT}`;
  const jitter = Math.sin(t * 7.3) * 2.4;
  c.globalCompositeOperation = 'lighter';
  c.fillStyle = 'rgba(255, 59, 212, 0.7)';
  c.fillText('SKYBREAK', cx - 4 + jitter, ty + 2);
  c.fillStyle = 'rgba(69, 243, 255, 0.7)';
  c.fillText('SKYBREAK', cx + 4 - jitter, ty - 2);
  c.globalCompositeOperation = 'source-over';
  const tg = c.createLinearGradient(0, ty - 62, 0, ty + 56);
  tg.addColorStop(0, '#ffffff');
  tg.addColorStop(0.45, '#9ff8ff');
  tg.addColorStop(1, '#45a8ff');
  c.fillStyle = tg;
  c.shadowColor = COL.cyan;
  c.shadowBlur = 28;
  c.fillText('SKYBREAK', cx, ty);
  c.shadowBlur = 0;
  c.shadowColor = 'transparent';

  c.fillStyle = COL.magenta;
  c.fillRect(cx - 212, ty + 62, 424, 2);
  c.fillStyle = 'rgba(69, 243, 255, 0.78)';
  c.fillRect(cx - 150, ty + 67, 300, 1);

  c.font = `600 17px ${FONT}`;
  c.fillStyle = 'rgba(190, 240, 255, 0.82)';
  c.fillText('N E O N   R U N N E R   P R O T O C O L', cx, ty + 94);
  c.restore();

  // controls panel
  const pw = 780;
  const ph = 214;
  const px = cx - pw / 2;
  const py = 352;
  c.save();
  c.fillStyle = 'rgba(7, 13, 32, 0.74)';
  c.strokeStyle = 'rgba(69, 243, 255, 0.32)';
  c.lineWidth = 1.5;
  roundRectPath(c, px, py, pw, ph, 14);
  c.fill();
  c.stroke();
  // corner accents
  c.strokeStyle = COL.magenta;
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(px, py + 26);
  c.lineTo(px, py + 14);
  c.quadraticCurveTo(px, py, px + 14, py);
  c.lineTo(px + 28, py);
  c.moveTo(px + pw, py + ph - 26);
  c.lineTo(px + pw, py + ph - 14);
  c.quadraticCurveTo(px + pw, py + ph, px + pw - 14, py + ph);
  c.lineTo(px + pw - 28, py + ph);
  c.stroke();

  const rows = [
    ['MOVE', 'A / D   or   \u2190 / \u2192'],
    ['JUMP / DOUBLE JUMP', 'SPACE \u00b7 W \u00b7 \u2191  /  ENTER'],
    ['AIR DASH', 'SHIFT \u00b7 X \u00b7 K'],
    ['PAUSE / MUTE / RESTART', 'P / ESC   \u00b7   M   \u00b7   R'],
  ];
  c.textBaseline = 'middle';
  rows.forEach((row, i) => {
    const ry = py + 42 + i * 44;
    c.textAlign = 'left';
    c.font = `700 14px ${FONT}`;
    c.fillStyle = 'rgba(255, 171, 61, 0.95)';
    c.fillText(row[0], px + 44, ry);
    c.textAlign = 'right';
    c.font = `600 16px ${FONT}`;
    c.fillStyle = '#d7fbff';
    c.fillText(row[1], px + pw - 44, ry);
    if (i < rows.length - 1) {
      c.strokeStyle = 'rgba(120, 170, 255, 0.13)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(px + 36, ry + 22);
      c.lineTo(px + pw - 36, ry + 22);
      c.stroke();
    }
  });
  c.restore();

  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `500 14px ${FONT}`;
  c.fillStyle = 'rgba(160, 215, 245, 0.82)';
  c.fillText(
    'Stomp enemies from above  \u2022  Chain orbs & kills for x8 combo  \u2022  Dash resets on ground or orb pickup',
    cx,
    594
  );

  const pulse = 0.66 + 0.34 * Math.sin(t * 4.2);
  c.font = `800 24px ${FONT}`;
  c.fillStyle = `rgba(126, 249, 255, ${pulse})`;
  c.shadowColor = COL.cyan;
  c.shadowBlur = 16;
  c.fillText('PRESS ENTER OR SPACE TO START', cx, 644);
  c.shadowBlur = 0;

  c.font = `600 15px ${FONT}`;
  c.fillStyle = 'rgba(205, 232, 255, 0.75)';
  c.fillText(
    bestScore > 0
      ? `BEST SCORE  ${String(bestScore).padStart(7, '0')}`
      : 'NO RECORD YET  \u2022  RUN TO SET ONE',
    cx,
    684
  );

  c.textAlign = 'right';
  c.font = `600 13px ${FONT}`;
  c.fillStyle = muted ? 'rgba(255, 120, 170, 0.9)' : 'rgba(160, 220, 245, 0.65)';
  c.fillText(muted ? 'SOUND OFF [M]' : 'SOUND ON [M]', W - 24, 30);
  c.restore();
}

function drawPause(c) {
  c.save();
  c.fillStyle = 'rgba(3, 6, 20, 0.68)';
  c.fillRect(0, 0, W, H);
  const cx = W / 2;
  c.fillStyle = 'rgba(8, 14, 34, 0.88)';
  c.strokeStyle = 'rgba(69, 243, 255, 0.45)';
  c.lineWidth = 2;
  roundRectPath(c, cx - 280, 205, 560, 310, 16);
  c.fill();
  c.stroke();

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `900 56px ${FONT}`;
  c.fillStyle = COL.cyanBright;
  c.shadowColor = COL.cyan;
  c.shadowBlur = 20;
  c.fillText('PAUSED', cx, 276);
  c.shadowBlur = 0;

  c.font = `600 15px ${FONT}`;
  c.fillStyle = 'rgba(150, 220, 250, 0.75)';
  c.fillText('SIMULATION HALTED', cx, 320);

  c.font = `700 18px ${FONT}`;
  c.fillStyle = '#e6fbff';
  c.fillText('P / ESC  \u2014  RESUME', cx, 384);
  c.fillStyle = 'rgba(200, 235, 255, 0.88)';
  c.fillText('R  \u2014  RESTART RUN', cx, 422);
  c.fillText('M  \u2014  TOGGLE SOUND', cx, 460);
  c.restore();
}

function drawGameOver(c) {
  c.save();
  c.fillStyle = 'rgba(4, 4, 16, 0.72)';
  c.fillRect(0, 0, W, H);
  const cx = W / 2;
  c.fillStyle = 'rgba(10, 10, 30, 0.88)';
  c.strokeStyle = 'rgba(255, 59, 212, 0.55)';
  c.lineWidth = 2;
  roundRectPath(c, cx - 305, 142, 610, 436, 18);
  c.fill();
  c.stroke();

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `900 62px ${FONT}`;
  c.fillStyle = '#ff6bd6';
  c.shadowColor = COL.magenta;
  c.shadowBlur = 24;
  c.fillText('GAME OVER', cx, 216);
  c.shadowBlur = 0;
  c.shadowColor = 'transparent';

  const snap = run ? E.snapshot(run) : null;
  const score = snap ? snap.score : 0;
  const dist = snap ? snap.meters : 0;

  c.font = `700 15px ${FONT}`;
  c.fillStyle = 'rgba(160, 220, 245, 0.8)';
  c.fillText('FINAL SCORE', cx, 288);
  c.font = `900 54px ${FONT}`;
  c.fillStyle = COL.cyanBright;
  c.shadowColor = COL.cyan;
  c.shadowBlur = 14;
  c.fillText(String(score).padStart(6, '0'), cx, 336);
  c.shadowBlur = 0;

  c.font = `600 18px ${FONT}`;
  c.fillStyle = '#dff7ff';
  c.fillText(`DISTANCE  ${dist} m`, cx, 396);
  c.fillStyle = newBest ? COL.orange : 'rgba(190, 230, 255, 0.85)';
  c.font = `700 18px ${FONT}`;
  c.fillText(newBest ? `NEW BEST!  ${bestScore}` : `BEST SCORE  ${bestScore}`, cx, 438);

  const pulse = 0.65 + 0.35 * Math.sin(globalTime * 4);
  c.font = `800 23px ${FONT}`;
  c.fillStyle = `rgba(255, 171, 61, ${pulse})`;
  c.shadowColor = COL.orange;
  c.shadowBlur = 12;
  c.fillText('PRESS R TO RESTART', cx, 512);
  c.restore();
}

// ---------------------------------------------------------------------------
// Main render
// ---------------------------------------------------------------------------

function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#03040d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const scale = dpr * viewScale;
  ctx.setTransform(scale, 0, 0, scale, viewOffX * dpr, viewOffY * dpr);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  drawBackground(ctx);
  if (!visualLayers) visualLayers = buildVisualLayers(defaultSeed);
  drawStars(ctx, visualLayers);
  drawParallax(ctx, visualLayers);

  if (run) {
    let shX = 0;
    let shY = 0;
    if (camShake > 0) {
      shX = (Math.sin(globalTime * 91.3) * 0.6 + Math.sin(globalTime * 47.7) * 0.4) * camShake;
      shY = (Math.cos(globalTime * 83.1) * 0.6 + Math.sin(globalTime * 39.3) * 0.4) * camShake;
    }
    drawWorld(ctx, shX, shY);
  }

  drawDustMotes(ctx, visualLayers);
  drawVignette(ctx);

  if (screen === 'title') {
    drawTitle(ctx);
  } else {
    if (run) drawHUD(ctx);
    if (screen === 'paused') drawPause(ctx);
    else if (screen === 'gameover') drawGameOver(ctx);
  }

  if (hitFlash > 0) {
    ctx.fillStyle = `rgba(255, 70, 140, ${hitFlash * 0.16})`;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const keys = new Set();
let pendingJump = false;
let pendingDash = false;

const JUMP_CODES = new Set(['Space', 'Enter', 'KeyW', 'ArrowUp']);
const DASH_CODES = new Set(['ShiftLeft', 'ShiftRight', 'KeyX', 'KeyK']);
const LEFT_CODES = new Set(['KeyA', 'ArrowLeft']);
const RIGHT_CODES = new Set(['KeyD', 'ArrowRight']);
const PREVENT_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Enter',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyX',
  'KeyK',
  'ShiftLeft',
  'ShiftRight',
  'KeyP',
  'Escape',
  'KeyM',
  'KeyR',
]);

function anyKeyIn(set) {
  for (const code of set) {
    if (keys.has(code)) return true;
  }
  return false;
}

function randomSeed() {
  if (querySeed !== null) return querySeed;
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

function startRun(arg1, arg2) {
  let seed;
  let opts;
  if (arg1 && typeof arg1 === 'object') {
    opts = arg1;
    seed = opts.seed;
  } else {
    seed = arg1;
    opts = arg2 || {};
  }
  if (seed === undefined || seed === null) seed = defaultSeed;
  const runSeed =
    typeof seed === 'number' && Number.isFinite(seed) ? Math.floor(seed) : seed;

  run = E.createRun(runSeed);
  screen = opts.autostart === false ? 'title' : 'playing';
  if (opts.mute !== undefined) {
    muted = !!opts.mute;
    audio.setMuted(muted);
  }

  camera.x = 0;
  camera.y = 0;
  camShake = 0;
  hitFlash = 0;
  landSquash = 0;
  comboPop = 0;
  scorePop = 0;
  playerRunPhase = 0;
  accumulator = 0;
  lastFrame = 0;
  newBest = false;
  banner = null;
  particles = [];
  popups = [];
  afterimages = [];
  lastCombo = run.combo;
  lastScore = run.score;
  visualLayers = buildVisualLayers(run.seed);
  E.drainEvents(run);
  return E.snapshot(run);
}

function triggerGameOver() {
  if (screen === 'gameover') return;
  screen = 'gameover';
  if (run) {
    if (run.score > bestScore) {
      bestScore = run.score;
      newBest = true;
      saveBestScore(bestScore);
    } else {
      newBest = false;
    }
  }
  keys.clear();
  pendingJump = false;
  pendingDash = false;
  addShake(18);
}

function consumeInput() {
  const input = {
    left: anyKeyIn(LEFT_CODES),
    right: anyKeyIn(RIGHT_CODES),
    jump: anyKeyIn(JUMP_CODES) || pendingJump,
    jumpPressed: pendingJump,
    dash: anyKeyIn(DASH_CODES) || pendingDash,
    dashPressed: pendingDash,
  };
  pendingJump = false;
  pendingDash = false;
  return input;
}

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (PREVENT_CODES.has(code)) e.preventDefault();
  if (e.repeat) return;

  audio.unlock();

  if (code === 'KeyM') {
    muted = !muted;
    audio.setMuted(muted);
    return;
  }
  if (code === 'KeyP' || code === 'Escape') {
    if (screen === 'playing') {
      screen = 'paused';
      keys.clear();
      pendingJump = false;
      pendingDash = false;
    } else if (screen === 'paused') {
      screen = 'playing';
      keys.clear();
      pendingJump = false;
      pendingDash = false;
      accumulator = 0;
      lastFrame = performance.now();
    }
    return;
  }
  if (screen === 'title') {
    if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') {
      startRun(randomSeed(), { autostart: true });
    }
    return;
  }
  if (screen === 'gameover') {
    if (code === 'KeyR') {
      startRun(randomSeed(), { autostart: true });
    }
    return;
  }
  if (screen === 'paused') {
    if (code === 'KeyR') {
      startRun(randomSeed(), { autostart: true });
    }
    return;
  }
  if (screen === 'playing') {
    keys.add(code);
    if (JUMP_CODES.has(code)) pendingJump = true;
    if (DASH_CODES.has(code)) pendingDash = true;
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  pendingJump = false;
  pendingDash = false;
  if (screen === 'playing') screen = 'paused';
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    keys.clear();
    pendingJump = false;
    pendingDash = false;
    if (screen === 'playing') screen = 'paused';
  }
});

// ---------------------------------------------------------------------------
// Fixed-timestep loop
// ---------------------------------------------------------------------------

function frame(now) {
  requestAnimationFrame(frame);
  const raw = lastFrame ? (now - lastFrame) / 1000 : 0;
  lastFrame = now;
  const dt = Math.min(Math.max(raw, 0), 0.1);
  globalTime += dt;

  if (screen === 'playing' && run && run.state === 'playing') {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= FIXED && steps < 5) {
      accumulator -= FIXED;
      steps++;
      const inp = consumeInput();
      E.step(run, inp, FIXED);
      handleEvents();
      updateFx(FIXED);
      if (run.state !== 'playing') {
        triggerGameOver();
        break;
      }
    }
    if (steps >= 5 && accumulator > FIXED) accumulator = 0;
    if (screen === 'playing') updateCamera(dt);
  } else {
    accumulator = 0;
    if (screen !== 'paused') updateFx(dt);
    if (screen === 'title') updateTitleCamera();
    else if (run && screen === 'gameover') updateCamera(dt);
  }

  render();
}

// ---------------------------------------------------------------------------
// Test / automation hook + bootstrap
// ---------------------------------------------------------------------------

function parseSeed(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return Math.floor(n);
  return raw;
}

function buildGameApi() {
  return {
    engine: E,
    start(arg1, arg2) {
      return startRun(arg1, arg2);
    },
    step(dt, input = {}) {
      if (!run) startRun(defaultSeed, { autostart: true, mute: muted });
      if (!(dt > 0)) return E.snapshot(run);
      const steps = Math.max(1, Math.round(dt / FIXED));
      for (let i = 0; i < steps; i++) {
        const inp = { ...(input || {}) };
        if (i > 0) {
          if (inp.jumpPressed !== undefined) inp.jumpPressed = false;
          if (inp.dashPressed !== undefined) inp.dashPressed = false;
          if (inp.jumpPressed === undefined && inp.jump !== undefined) {
            // Let engine derive edges from held state across substeps.
          }
        }
        E.step(run, inp, FIXED);
        if (run.state !== 'playing') break;
      }
      return E.snapshot(run);
    },
    snapshot() {
      return run ? E.snapshot(run) : null;
    },
  };
}

const params = new URLSearchParams(window.location.search);
querySeed = parseSeed(params.get('seed'));
const queryAutostart = params.get('autostart') === '1';
const queryMute = params.get('mute') === '1';
testMode = params.get('test') === '1';
defaultSeed = querySeed !== null ? querySeed : 1337;
muted = queryMute;
bestScore = loadBestScore();
audio.setMuted(muted);

resizeCanvas();
window.addEventListener('resize', resizeCanvas);

visualLayers = buildVisualLayers(defaultSeed);
run = E.createRun(defaultSeed);
screen = 'title';
camera.x = 0;
camera.y = 0;

window.__game = buildGameApi();

if (queryAutostart) {
  startRun(querySeed !== null ? querySeed : defaultSeed, {
    autostart: true,
    mute: queryMute,
  });
}

window.__ready = true;

if (testMode) {
  render();
} else {
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}
