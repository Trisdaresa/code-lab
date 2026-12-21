// SKYBREAK - pure simulation engine (no DOM, no window/document, no Math.random)
// Importable in Node and in the browser as a plain ES module.

export const FIXED_DT = 1 / 120;

// ---------------------------------------------------------------------------
// Seeded RNG helpers
// ---------------------------------------------------------------------------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  const s = String(str);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function chunkRng(seed, chunkIndex) {
  return mulberry32(hashString(`skybreak:${seed}:${chunkIndex}`));
}

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------

export const TILE = 32;
export const VIEW_W = 1280;
export const VIEW_H = 720;

export const CHUNK_TILES = 24;
export const CHUNK_WIDTH = CHUNK_TILES * TILE; // 768 px
export const CHUNK_AHEAD_PX = 2200;

export const FLOOR_Y = 560; // top surface of the ground band
export const GROUND_H = 64;
export const FLOAT_H = 16;
export const PIT_DEPTH = 400; // pit when player.y > FLOOR_Y + PIT_DEPTH
export const PIT_Y = FLOOR_Y + PIT_DEPTH;

export const START_X = 96;
export const SPAWN_SAFE_X = 400;
export const ENEMY_CULL_BEHIND = 800;
export const CAMERA_ANCHOR_X = 380;

// Player
export const PLAYER_W = 24;
export const PLAYER_H = 40;
export const GRAVITY = 2200;
export const MAX_FALL_SPEED = 1400;
export const MOVE_SPEED = 340;
export const GROUND_ACCEL = 3400;
export const GROUND_DECEL = 3800;
export const AIR_ACCEL = 2500;
export const AIR_DECEL = 900;
export const JUMP_VELOCITY = 760;
export const DOUBLE_JUMP_VELOCITY = 700;
export const JUMP_CUT_VELOCITY = 300;
export const MAX_JUMPS = 2;
export const COYOTE_TIME = 0.09;
export const JUMP_BUFFER = 0.12;
export const DASH_SPEED = 980;
export const DASH_DURATION = 0.16;
export const DASH_COOLDOWN = 0.45;
export const MAX_AIR_DASHES = 1;
export const IFRAMES = 1.2;
export const KNOCKBACK_X = 300;
export const KNOCKBACK_Y = -360;
export const STOMP_BOUNCE = 540;

// Physics feasibility
// Max horizontal reach of a double jump: full single-jump airtime plus a full
// second-jump airtime at max run speed (second jump fired just before landing).
export const MAX_DOUBLE_JUMP_DISTANCE =
  MOVE_SPEED * ((2 * JUMP_VELOCITY) / GRAVITY + (2 * DOUBLE_JUMP_VELOCITY) / GRAVITY);
export const GAP_SAFETY_MARGIN = 120;
export const MAX_GAP_TILES = 5;
export const MAX_GAP_PX = Math.min(
  MAX_GAP_TILES * TILE,
  Math.floor(MAX_DOUBLE_JUMP_DISTANCE - GAP_SAFETY_MARGIN)
);

// Enemies
export const CRAWLER_W = 28;
export const CRAWLER_H = 24;
export const CRAWLER_SPEED = 90;
export const CRAWLER_HP = 1;

export const FLYER_W = 26;
export const FLYER_H = 22;
export const FLYER_AGGRO_RANGE = 320;
export const FLYER_SPEED = 320;
export const FLYER_RETURN_SPEED = 280;
export const FLYER_DIVE_TIME = 1.2;
export const FLYER_COOLDOWN = 2.0;
export const FLYER_HP = 1;

export const TURRET_W = 28;
export const TURRET_H = 32;
export const TURRET_HP = 2;
export const TURRET_RANGE = 700;
export const TURRET_FIRE_INTERVAL = 2.2;
export const TURRET_MIN_FIRE_INTERVAL = 1.1;

export const PROJECTILE_SPEED = 420;
export const PROJECTILE_LIFE = 4.0;
export const PROJECTILE_RADIUS = 5;

// Pickups / scoring
export const ORB_SCORE = 50;
export const KILL_SCORE = 150;
export const STOMP_SCORE = 250;
export const ORB_DROP_CHANCE = 0.4;
export const COMBO_MAX = 8;
export const COMBO_TIMER = 3.0;
export const DISTANCE_STEP = 10;
export const SCORE_PER_DISTANCE_STEP = 1;
export const START_HEALTH = 3;
export const MAX_HEALTH = 3;
export const HEALTH_PICKUP_CHANCE = 0.06;

// ---------------------------------------------------------------------------
// Small math helpers
// ---------------------------------------------------------------------------

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function approach(value, target, maxDelta) {
  if (value < target) return Math.min(target, value + maxDelta);
  if (value > target) return Math.max(target, value - maxDelta);
  return target;
}

export function aabbOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function cameraXFor(run) {
  return Math.max(0, run.player.x - CAMERA_ANCHOR_X);
}

export function difficultyForChunk(chunkIndex) {
  if (chunkIndex <= 0) return 0;
  return clamp(chunkIndex / 30, 0, 1);
}

// ---------------------------------------------------------------------------
// Procedural chunk generation
// ---------------------------------------------------------------------------

export function generateChunk(seed, chunkIndex, difficulty) {
  const diff = clamp(
    difficulty === undefined ? difficultyForChunk(chunkIndex) : difficulty,
    0,
    1
  );
  const rng = chunkRng(seed, chunkIndex);
  const baseX = chunkIndex * CHUNK_WIDTH;

  const platforms = [];
  const enemies = [];
  const pickups = [];
  const hazards = [];
  const decorations = [];

  // Purely visual decorations (world-aligned near-background silhouettes).
  const decoCount = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < decoCount; i++) {
    const kindRoll = rng();
    const kind = kindRoll < 0.45 ? 'tower' : kindRoll < 0.75 ? 'arch' : 'antenna';
    let w;
    let h;
    if (kind === 'tower') {
      w = 36 + rng() * 44;
      h = 130 + rng() * 210;
    } else if (kind === 'arch') {
      w = 96 + rng() * 56;
      h = 100 + rng() * 95;
    } else {
      w = 10 + rng() * 12;
      h = 170 + rng() * 130;
    }
    const x = baseX + rng() * (CHUNK_WIDTH - w);
    decorations.push({
      id: `c${chunkIndex}:d${i}`,
      kind,
      x,
      y: FLOOR_Y,
      w,
      h,
      variant: Math.floor(rng() * 100000),
    });
  }

  // Chunk 0: flat, enemy-free starting platform.
  if (chunkIndex === 0) {
    platforms.push({
      x: baseX,
      y: FLOOR_Y,
      w: CHUNK_WIDTH,
      h: GROUND_H,
      kind: 'ground',
    });
    pickups.push({
      id: 'c0:p0',
      type: 'orb',
      x: 492,
      y: FLOOR_Y - 104,
      r: 11,
      phase: rng() * Math.PI * 2,
    });
    pickups.push({
      id: 'c0:p1',
      type: 'orb',
      x: 652,
      y: FLOOR_Y - 128,
      r: 11,
      phase: rng() * Math.PI * 2,
    });
    return { platforms, enemies, pickups, hazards, decorations };
  }

  // ---- Ground tiles with gap carving -------------------------------------
  const tiles = new Array(CHUNK_TILES).fill(true);
  const maxGapTiles = Math.min(MAX_GAP_TILES, Math.floor(MAX_GAP_PX / TILE));
  const gapChance = 0.22 + 0.38 * diff;
  const diffGapCap = Math.max(2, Math.min(maxGapTiles, 2 + Math.floor(diff * 3)));
  const gaps = [];

  let cursor = 2; // keep first two tiles solid so chunks always connect
  while (cursor < CHUNK_TILES - 3) {
    if (rng() < gapChance) {
      const room = CHUNK_TILES - 2 - cursor; // keep last two tiles solid
      const maxG = Math.min(diffGapCap, room);
      if (maxG >= 2) {
        const g = 2 + Math.floor(rng() * (maxG - 1));
        for (let i = 0; i < g; i++) tiles[cursor + i] = false;
        gaps.push({ startTile: cursor, widthTiles: g });
        cursor += g + 2 + Math.floor(rng() * 3);
      } else {
        cursor++;
      }
    } else {
      cursor++;
    }
  }

  const groundSegs = [];
  let segmentStart = -1;
  for (let i = 0; i <= CHUNK_TILES; i++) {
    const isGround = i < CHUNK_TILES && tiles[i];
    if (isGround && segmentStart === -1) {
      segmentStart = i;
    } else if (!isGround && segmentStart !== -1) {
      groundSegs.push({ startTile: segmentStart, lenTiles: i - segmentStart });
      segmentStart = -1;
    }
  }

  for (const seg of groundSegs) {
    platforms.push({
      x: baseX + seg.startTile * TILE,
      y: FLOOR_Y,
      w: seg.lenTiles * TILE,
      h: GROUND_H,
      kind: 'ground',
    });
  }

  // ---- Floating platforms ------------------------------------------------
  const floats = [];
  const nFloatRoll = rng();
  const wantFloats = nFloatRoll < 0.35 + 0.4 * diff ? (rng() < 0.25 + 0.3 * diff ? 2 : 1) : 0;
  for (let i = 0; i < wantFloats; i++) {
    const wTiles = 3 + Math.floor(rng() * 4);
    const xTileMin = 3 + i * 8;
    const xTileMax = CHUNK_TILES - 3 - wTiles;
    if (xTileMax < xTileMin) continue;
    const xTile = xTileMin + Math.floor(rng() * (xTileMax - xTileMin + 1));
    const tier = rng() < (diff >= 0.3 ? 0.45 : 0.15) ? 1 : 0;
    const y = FLOOR_Y - (tier === 0 ? 96 : 192);
    const x = baseX + xTile * TILE;
    const w = wTiles * TILE;
    const overlaps = floats.some(
      (f) => x < f.x + f.w + TILE && x + w + TILE > f.x && y === f.y
    );
    if (overlaps) continue;
    const plat = { x, y, w, h: FLOAT_H, kind: 'float' };
    floats.push(plat);
    platforms.push(plat);
  }

  // ---- Pickups -----------------------------------------------------------
  let pickupIndex = 0;
  const addPickup = (type, px, py, r) => {
    if (px < SPAWN_SAFE_X) return;
    // Do not bury pickups inside solid platforms.
    for (const plat of platforms) {
      if (px > plat.x - 8 && px < plat.x + plat.w + 8 && py > plat.y - 8 && py < plat.y + plat.h + 8) {
        return;
      }
    }
    pickups.push({
      id: `c${chunkIndex}:p${pickupIndex++}`,
      type,
      x: px,
      y: py,
      r,
      phase: rng() * Math.PI * 2,
    });
  };

  // Floating orbs over gap arcs.
  for (const gap of gaps) {
    const gapX = baseX + gap.startTile * TILE;
    const gapW = gap.widthTiles * TILE;
    if (gapX + gapW / 2 < SPAWN_SAFE_X) continue;
    if (rng() < 0.8) {
      addPickup('orb', gapX + gapW / 2, FLOOR_Y - 104 - rng() * 34, 11);
    }
  }

  // Extra orbs on jump arcs above ground / platforms.
  const extraOrbs = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < extraOrbs; i++) {
    const ox = baseX + TILE * 3 + rng() * (CHUNK_WIDTH - TILE * 6);
    const oy = FLOOR_Y - 92 - rng() * 80;
    addPickup('orb', ox, oy, 11);
  }
  // Orb above each floating platform.
  for (const fl of floats) {
    if (rng() < 0.5) {
      addPickup('orb', fl.x + fl.w / 2, fl.y - 52, 11);
    }
  }

  // Rare health pickup, high on a jump arc.
  if (chunkIndex >= 2 && rng() < HEALTH_PICKUP_CHANCE) {
    const hx = baseX + TILE * 4 + rng() * (CHUNK_WIDTH - TILE * 8);
    const hy = FLOOR_Y - 132 - rng() * 52;
    const before = pickups.length;
    addPickup('health', hx, hy, 12);
    if (pickups.length === before) {
      // fall back to a guaranteed open spot if the roll landed inside geometry
      addPickup('health', baseX + CHUNK_WIDTH / 2, FLOOR_Y - 150, 12);
    }
  }

  // ---- Enemies -----------------------------------------------------------
  let enemyIndex = 0;
  const nextEnemyId = () => `c${chunkIndex}:e${enemyIndex++}`;

  // Crawlers on ground segments and floating platforms.
  const crawlerSpots = [...platforms];
  let crawlerCount = 0;
  for (const plat of crawlerSpots) {
    if (crawlerCount >= 3) break;
    if (plat.w < 2 * TILE + CRAWLER_W) continue;
    if (rng() > 0.16 + 0.4 * diff) continue;
    const minX = plat.x + 4;
    const maxX = plat.x + plat.w - CRAWLER_W - 4;
    if (maxX - minX < 24) continue;
    const x = minX + rng() * (maxX - minX);
    if (x < SPAWN_SAFE_X) continue;
    enemies.push({
      id: nextEnemyId(),
      type: 'crawler',
      x,
      y: plat.y - CRAWLER_H,
      w: CRAWLER_W,
      h: CRAWLER_H,
      dir: rng() < 0.5 ? -1 : 1,
      minX,
      maxX,
      hp: CRAWLER_HP,
    });
    crawlerCount++;
  }

  // Flyers.
  let flyerCount = rng() < 0.24 + 0.34 * diff ? 1 : 0;
  if (diff > 0.5 && rng() < 0.25) flyerCount++;
  for (let i = 0; i < flyerCount; i++) {
    const ax = baseX + TILE * 2 + rng() * (CHUNK_WIDTH - TILE * 4);
    if (ax < SPAWN_SAFE_X) continue;
    const ay = FLOOR_Y - 150 - rng() * 130;
    enemies.push({
      id: nextEnemyId(),
      type: 'flyer',
      x: ax - FLYER_W / 2,
      y: ay - FLYER_H / 2,
      w: FLYER_W,
      h: FLYER_H,
      anchorX: ax,
      anchorY: ay,
      phase: rng() * Math.PI * 2,
      hoverT: rng() * 10,
      state: 'hover',
      cooldown: 0,
      diveVX: 0,
      diveVY: 0,
      diveTimer: 0,
      hp: FLYER_HP,
    });
  }

  // Turrets on wide ground segments.
  let turretBudget = 1 + (diff > 0.6 ? 1 : 0);
  for (const seg of groundSegs) {
    if (turretBudget <= 0) break;
    const segW = seg.lenTiles * TILE;
    if (segW < 5 * TILE) continue;
    if (rng() > 0.16 + 0.38 * diff) continue;
    const minX = baseX + seg.startTile * TILE + TILE;
    const maxX = baseX + (seg.startTile + seg.lenTiles) * TILE - TILE - TURRET_W;
    if (maxX < minX) continue;
    const x = minX + rng() * (maxX - minX);
    if (x < SPAWN_SAFE_X) continue;
    enemies.push({
      id: nextEnemyId(),
      type: 'turret',
      x,
      y: FLOOR_Y - TURRET_H,
      w: TURRET_W,
      h: TURRET_H,
      hp: TURRET_HP,
      fireTimer: 0,
      fireInterval: clamp(
        TURRET_FIRE_INTERVAL + (TURRET_MIN_FIRE_INTERVAL - TURRET_FIRE_INTERVAL) * diff,
        TURRET_MIN_FIRE_INTERVAL,
        TURRET_FIRE_INTERVAL
      ),
    });
    turretBudget--;
  }

  // ---- Hazards (spikes) --------------------------------------------------
  let hazardIndex = 0;
  for (const seg of groundSegs) {
    const segW = seg.lenTiles * TILE;
    if (segW < 4 * TILE) continue;
    if (rng() > 0.1 + 0.26 * diff) continue;
    const w = TILE * (1 + Math.floor(rng() * 2));
    const minX = baseX + seg.startTile * TILE + TILE;
    const maxX = baseX + (seg.startTile + seg.lenTiles) * TILE - TILE - w;
    if (maxX < minX) continue;
    const x = minX + rng() * (maxX - minX);
    if (x < SPAWN_SAFE_X) continue;
    hazards.push({
      id: `c${chunkIndex}:h${hazardIndex++}`,
      type: 'spikes',
      x,
      y: FLOOR_Y - 16,
      w,
      h: 16,
    });
  }

  return { platforms, enemies, pickups, hazards, decorations };
}

// ---------------------------------------------------------------------------
// Run state
// ---------------------------------------------------------------------------

export function createRun(seed = 1) {
  const s = seed === undefined || seed === null ? 1 : seed;
  const run = {
    seed: s,
    rng: mulberry32(hashString(`skybreak-run:${s}`)),
    state: 'playing',
    elapsed: 0,
    player: {
      x: START_X,
      y: FLOOR_Y - PLAYER_H,
      w: PLAYER_W,
      h: PLAYER_H,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: true,
      jumpsLeft: MAX_JUMPS,
      dashes: MAX_AIR_DASHES,
      dashTimer: 0,
      dashCooldown: 0,
      coyoteTimer: COYOTE_TIME,
      jumpBuffer: 0,
      invulnTimer: 0,
      lastSafeX: START_X,
      lastSafeY: FLOOR_Y - PLAYER_H,
      prevBottom: FLOOR_Y,
      wasJumpHeld: false,
      wasDashHeld: false,
      jumpCut: false,
    },
    health: START_HEALTH,
    maxHealth: MAX_HEALTH,
    score: 0,
    distance: 0,
    meters: 0,
    maxX: START_X,
    distanceScore: 0,
    combo: 1,
    comboTimer: 0,
    enemies: [],
    projectiles: [],
    pickups: [],
    hazards: [],
    platforms: [],
    decorations: [],
    nextChunkIndex: 0,
    pickupSeq: 0,
    events: [],
  };
  ensureChunks(run, START_X + CHUNK_AHEAD_PX);
  return run;
}

function emit(run, ev) {
  if (!run.events) run.events = [];
  if (run.events.length >= 256) run.events.shift();
  run.events.push(ev);
}

export function drainEvents(run) {
  const evs = run.events || [];
  run.events = [];
  return evs;
}

export function ensureChunks(run, aheadX) {
  const target = aheadX === undefined ? run.player.x + CHUNK_AHEAD_PX : aheadX;
  while (run.nextChunkIndex * CHUNK_WIDTH < target) {
    const idx = run.nextChunkIndex++;
    const chunk = generateChunk(run.seed, idx, difficultyForChunk(idx));
    for (const plat of chunk.platforms) run.platforms.push(plat);
    for (const e of chunk.enemies) run.enemies.push(e);
    for (const pk of chunk.pickups) run.pickups.push(pk);
    for (const h of chunk.hazards) run.hazards.push(h);
    for (const d of chunk.decorations) run.decorations.push(d);
    if (idx > 0 && idx % 10 === 0) emit(run, { type: 'levelUp', level: idx / 10 });
  }
}

// ---------------------------------------------------------------------------
// Player physics + controller
// ---------------------------------------------------------------------------

const MAX_SUBSTEP = 6;

function movePlayerX(p, dx, platforms) {
  if (dx === 0) return;
  const steps = Math.max(1, Math.ceil(Math.abs(dx) / MAX_SUBSTEP));
  const stepDx = dx / steps;
  for (let s = 0; s < steps; s++) {
    p.x += stepDx;
    for (let i = 0; i < platforms.length; i++) {
      const plat = platforms[i];
      if (!aabbOverlap(p, plat)) continue;
      if (stepDx > 0) p.x = plat.x - p.w;
      else p.x = plat.x + plat.w;
      p.vx = 0;
      return;
    }
  }
}

function movePlayerY(p, dy, platforms) {
  if (dy === 0) return { landed: false, ceiling: false };
  const steps = Math.max(1, Math.ceil(Math.abs(dy) / MAX_SUBSTEP));
  const stepDy = dy / steps;
  for (let s = 0; s < steps; s++) {
    p.y += stepDy;
    for (let i = 0; i < platforms.length; i++) {
      const plat = platforms[i];
      if (!aabbOverlap(p, plat)) continue;
      if (stepDy > 0) {
        p.y = plat.y - p.h;
        p.vy = 0;
        return { landed: true, ceiling: false };
      }
      p.y = plat.y + plat.h;
      p.vy = 0;
      return { landed: false, ceiling: true };
    }
  }
  return { landed: false, ceiling: false };
}

function hasSupport(p, platforms) {
  for (let i = 0; i < platforms.length; i++) {
    const plat = platforms[i];
    if (p.x + p.w <= plat.x || p.x >= plat.x + plat.w) continue;
    if (Math.abs(p.y + p.h - plat.y) <= 0.75) return true;
  }
  return false;
}

export function updatePlayer(run, input, dt) {
  const p = run.player;
  const plats = run.platforms;
  const inp = input || {};

  // Timers
  if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  if (p.jumpBuffer > 0) p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
  if (p.grounded) p.coyoteTimer = COYOTE_TIME;
  else if (p.coyoteTimer > 0) p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);

  const left = !!inp.left;
  const right = !!inp.right;
  const jumpHeld = !!inp.jump;
  const jumpPressed =
    inp.jumpPressed !== undefined ? !!inp.jumpPressed : jumpHeld && !p.wasJumpHeld;
  const dashHeld = !!inp.dash;
  const dashPressed =
    inp.dashPressed !== undefined ? !!inp.dashPressed : dashHeld && !p.wasDashHeld;
  p.wasJumpHeld = jumpHeld;
  p.wasDashHeld = dashHeld;

  if (jumpPressed) p.jumpBuffer = JUMP_BUFFER;

  if (left && !right) p.facing = -1;
  else if (right && !left) p.facing = 1;

  p.prevBottom = p.y + p.h;
  const wasGrounded = p.grounded;

  // Start dash
  if (
    dashPressed &&
    p.dashTimer <= 0 &&
    p.dashCooldown <= 0 &&
    p.dashes > 0
  ) {
    p.dashes -= 1;
    p.dashTimer = DASH_DURATION;
    p.dashCooldown = DASH_COOLDOWN;
    p.vx = p.facing * DASH_SPEED;
    p.vy = 0;
    p.grounded = false;
    p.coyoteTimer = 0;
    p.jumpCut = false;
    emit(run, { type: 'dash', x: p.x + p.w / 2, y: p.y + p.h / 2, dir: p.facing });
  }

  let landed = false;
  let landSpeed = 0;
  let startedJump = false;

  if (p.dashTimer > 0) {
    // Dash: horizontal only, no gravity.
    p.vx = p.facing * DASH_SPEED;
    p.vy = 0;
    movePlayerX(p, p.vx * dt, plats);
    p.dashTimer -= dt;
    if (p.dashTimer <= 0) {
      p.dashTimer = 0;
      p.vx = p.facing * MOVE_SPEED;
    }
    landed = hasSupport(p, plats);
    p.grounded = landed;
  } else {
    // Horizontal control
    const dir = (right ? 1 : 0) - (left ? 1 : 0);
    if (dir !== 0) {
      const accel = p.grounded ? GROUND_ACCEL : AIR_ACCEL;
      p.vx = approach(p.vx, dir * MOVE_SPEED, accel * dt);
    } else {
      const decel = p.grounded ? GROUND_DECEL : AIR_DECEL;
      p.vx = approach(p.vx, 0, decel * dt);
    }

    // Jump / double jump
    if (p.jumpBuffer > 0 && p.jumpsLeft > 0) {
      if (p.grounded || p.coyoteTimer > 0) {
        p.vy = -JUMP_VELOCITY;
        p.jumpsLeft -= 1;
        p.grounded = false;
        p.coyoteTimer = 0;
        p.jumpBuffer = 0;
        p.jumpCut = true;
        startedJump = true;
        emit(run, { type: 'jump', x: p.x + p.w / 2, y: p.y + p.h });
      } else if (!p.grounded) {
        p.vy = -DOUBLE_JUMP_VELOCITY;
        p.jumpsLeft -= 1;
        p.coyoteTimer = 0;
        p.jumpBuffer = 0;
        p.jumpCut = true;
        startedJump = true;
        emit(run, { type: 'doubleJump', x: p.x + p.w / 2, y: p.y + p.h });
      }
    }

    // Gravity
    p.vy += GRAVITY * dt;
    if (p.vy > MAX_FALL_SPEED) p.vy = MAX_FALL_SPEED;

    // Variable jump height: releasing early cuts upward velocity.
    if (!jumpHeld && !startedJump && p.jumpCut && p.vy < -JUMP_CUT_VELOCITY) {
      p.vy = -JUMP_CUT_VELOCITY;
      p.jumpCut = false;
    }
    if (p.vy >= 0) p.jumpCut = false;

    // Move X then Y against platform AABBs.
    movePlayerX(p, p.vx * dt, plats);
    landSpeed = p.vy;
    const yRes = movePlayerY(p, p.vy * dt, plats);
    landed = yRes.landed;
    p.grounded = landed;
  }

  // Landing / grounded housekeeping
  if (p.grounded) {
    p.coyoteTimer = COYOTE_TIME;
    p.jumpsLeft = MAX_JUMPS;
    p.dashes = MAX_AIR_DASHES;
    p.jumpCut = false;
    if (!wasGrounded && landed) {
      emit(run, { type: 'land', x: p.x + p.w / 2, y: p.y + p.h, speed: landSpeed });
      if (p.jumpBuffer > 0 && p.jumpsLeft > 0) {
        // Buffered jump fires immediately on touchdown.
        p.vy = -JUMP_VELOCITY;
        p.grounded = false;
        p.jumpsLeft -= 1;
        p.coyoteTimer = 0;
        p.jumpBuffer = 0;
        p.jumpCut = true;
        emit(run, { type: 'jump', x: p.x + p.w / 2, y: p.y + p.h });
      }
    }
    if (p.grounded) {
      p.lastSafeX = p.x;
      p.lastSafeY = p.y;
    }
  }

  // Pit fall
  if (run.state === 'playing' && p.y > PIT_Y) {
    run.health -= 1;
    p.invulnTimer = IFRAMES;
    p.dashTimer = 0;
    p.jumpBuffer = 0;
    emit(run, { type: 'pit', x: p.x, y: p.y });
    emit(run, { type: 'hit', x: p.x + p.w / 2, y: p.y + p.h / 2, dir: 0, source: 'pit' });
    if (run.health <= 0) {
      run.health = 0;
      run.state = 'gameover';
      emit(run, { type: 'gameover' });
    } else {
      p.x = p.lastSafeX;
      p.y = p.lastSafeY;
      p.vx = 0;
      p.vy = 0;
      p.grounded = true;
      p.jumpsLeft = MAX_JUMPS;
      p.dashes = MAX_AIR_DASHES;
      p.dashCooldown = 0;
      p.coyoteTimer = COYOTE_TIME;
      p.jumpBuffer = 0;
      p.prevBottom = p.y + p.h;
    }
  }
}

// ---------------------------------------------------------------------------
// Damage / scoring
// ---------------------------------------------------------------------------

export function damagePlayer(run, source = 'hit', knockDir = 0, opts = {}) {
  const p = run.player;
  if (run.state !== 'playing') return false;
  if (!opts.ignoreIFrames && p.invulnTimer > 0) return false;
  run.health -= 1;
  p.invulnTimer = IFRAMES;
  const dir = knockDir === 0 ? -p.facing || -1 : knockDir;
  p.vx = dir * KNOCKBACK_X;
  p.vy = KNOCKBACK_Y;
  p.grounded = false;
  p.dashTimer = 0;
  p.jumpBuffer = 0;
  p.jumpCut = false;
  emit(run, {
    type: 'hit',
    x: p.x + p.w / 2,
    y: p.y + p.h / 2,
    dir,
    source,
  });
  if (run.health <= 0) {
    run.health = 0;
    run.state = 'gameover';
    emit(run, { type: 'gameover' });
  }
  return true;
}

export function spawnOrbPickup(run, x, y) {
  const n = run.pickupSeq++;
  run.pickups.push({
    id: `d${n}`,
    type: 'orb',
    x,
    y,
    r: 11,
    phase: (n * 1.7) % (Math.PI * 2),
  });
}

export function killEnemy(run, enemy, method = 'kill') {
  if (!enemy || enemy.dead) return 0;
  enemy.dead = true;
  enemy.hp = 0;
  const base = method === 'stomp' ? STOMP_SCORE : KILL_SCORE;
  const value = base * run.combo;
  run.score += value;
  run.combo = Math.min(COMBO_MAX, run.combo + 1);
  run.comboTimer = COMBO_TIMER;
  const ex = enemy.x + enemy.w / 2;
  const ey = enemy.y + enemy.h / 2;
  emit(run, {
    type: 'enemyKill',
    x: ex,
    y: ey,
    enemyType: enemy.type,
    method,
    value,
    combo: run.combo,
  });
  if (run.rng() < ORB_DROP_CHANCE) {
    spawnOrbPickup(run, ex, ey);
  }
  return value;
}

function updateCombo(run, dt) {
  if (run.comboTimer > 0) {
    run.comboTimer -= dt;
    if (run.comboTimer <= 1e-9) {
      run.comboTimer = 0;
      if (run.combo > 1) {
        run.combo = 1;
        emit(run, { type: 'comboDecay' });
      }
    }
  }
}

function updateDistanceAndScore(run) {
  const p = run.player;
  if (p.x > run.maxX) run.maxX = p.x;
  const dist = Math.max(0, run.maxX - START_X);
  run.distance = dist;
  run.meters = Math.floor(dist / TILE);
  const points = Math.floor(dist / DISTANCE_STEP);
  if (points > run.distanceScore) {
    run.score += (points - run.distanceScore) * SCORE_PER_DISTANCE_STEP;
    run.distanceScore = points;
  }
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

export function updateCrawler(run, e, dt) {
  const nextX = e.x + e.dir * CRAWLER_SPEED * dt;
  let reverse = false;
  if (nextX <= e.minX) {
    e.x = e.minX;
    reverse = true;
  } else if (nextX >= e.maxX) {
    e.x = e.maxX;
    reverse = true;
  } else {
    const box = { x: nextX, y: e.y, w: e.w, h: e.h };
    for (const plat of run.platforms) {
      if (Math.abs(plat.y - (e.y + e.h)) < 0.001) continue;
      if (aabbOverlap(box, plat)) {
        reverse = true;
        break;
      }
    }
    e.x = nextX;
  }
  if (reverse) e.dir *= -1;
}

export function updateFlyer(run, e, dt) {
  const p = run.player;
  if (e.cooldown === undefined || e.cooldown === null) e.cooldown = 0;
  if (e.cooldown > 0) e.cooldown = Math.max(0, e.cooldown - dt);
  e.hoverT = (e.hoverT || 0) + dt;

  const centerX = e.x + e.w / 2;
  const centerY = e.y + e.h / 2;
  const pcx = p.x + p.w / 2;
  const pcy = p.y + p.h / 2;
  const dist = Math.hypot(pcx - centerX, pcy - centerY);

  if (e.state === 'dive') {
    e.diveTimer = (e.diveTimer || 0) + dt;
    e.x += e.diveVX * dt;
    e.y += e.diveVY * dt;
    const ndx = pcx - (e.x + e.w / 2);
    const ndy = pcy - (e.y + e.h / 2);
    const nearPlayer = ndx * ndx + ndy * ndy <= 20 * 20;
    if (e.diveTimer >= FLYER_DIVE_TIME || nearPlayer) {
      e.state = 'return';
      e.diveTimer = 0;
    }
  } else if (e.state === 'return') {
    const tx = e.anchorX - e.w / 2;
    const ty = e.anchorY - e.h / 2;
    const dx = tx - e.x;
    const dy = ty - e.y;
    const d = Math.hypot(dx, dy);
    const step = FLYER_RETURN_SPEED * dt;
    if (d <= step || d < 0.001) {
      e.x = tx;
      e.y = ty;
      e.state = 'hover';
      e.cooldown = FLYER_COOLDOWN;
    } else {
      e.x += (dx / d) * step;
      e.y += (dy / d) * step;
    }
  } else {
    const cx = e.anchorX + Math.sin(e.hoverT * 1.8 + (e.phase || 0)) * 24;
    const cy = e.anchorY + Math.sin(e.hoverT * 2.6 + (e.phase || 0) * 1.3) * 12;
    e.x = cx - e.w / 2;
    e.y = cy - e.h / 2;
    if (
      run.state === 'playing' &&
      e.cooldown <= 0 &&
      dist <= FLYER_AGGRO_RANGE
    ) {
      const dx = pcx - cx;
      const dy = pcy - cy;
      const len = Math.hypot(dx, dy) || 1;
      e.diveVX = (dx / len) * FLYER_SPEED;
      e.diveVY = (dy / len) * FLYER_SPEED;
      e.state = 'dive';
      e.diveTimer = 0;
    }
  }
}

export function updateTurret(run, e, dt) {
  if (e.fireTimer === undefined || e.fireTimer === null) e.fireTimer = 0;
  if (e.fireInterval === undefined || e.fireInterval === null) {
    e.fireInterval = TURRET_FIRE_INTERVAL;
  }
  if (e.fireTimer > 0) e.fireTimer = Math.max(0, e.fireTimer - dt);
  const p = run.player;
  const tx = e.x + e.w / 2;
  const ty = e.y + e.h / 2;
  const px = p.x + p.w / 2;
  const py = p.y + p.h / 2;
  const dx = px - tx;
  const dy = py - ty;
  const dist = Math.hypot(dx, dy);
  if (run.state === 'playing' && dist <= TURRET_RANGE && e.fireTimer <= 0) {
    const len = dist > 0.0001 ? dist : 1;
    run.projectiles.push({
      x: tx,
      y: ty,
      vx: (dx / len) * PROJECTILE_SPEED,
      vy: (dy / len) * PROJECTILE_SPEED,
      r: PROJECTILE_RADIUS,
      life: PROJECTILE_LIFE,
      from: 'turret',
    });
    e.fireTimer = e.fireInterval || TURRET_FIRE_INTERVAL;
    emit(run, { type: 'turretFire', x: tx, y: ty });
  }
}

export function updateEnemies(run, dt) {
  const p = run.player;
  const camX = cameraXFor(run);
  const alive = [];

  for (const e of run.enemies) {
    if (e.x < camX - ENEMY_CULL_BEHIND) continue;
    if (e.dead || e.hp <= 0) continue;

    if (e.type === 'crawler') updateCrawler(run, e, dt);
    else if (e.type === 'flyer') updateFlyer(run, e, dt);
    else if (e.type === 'turret') updateTurret(run, e, dt);

    if (e.dead || e.hp <= 0) continue;

    if (run.state === 'playing' && aabbOverlap(p, e)) {
      const stomping =
        p.vy > 0 &&
        p.prevBottom <= e.y + 14 &&
        p.y + p.h <= e.y + e.h * 0.75;
      if (stomping) {
        e.hp -= 1;
        p.vy = -STOMP_BOUNCE;
        p.grounded = false;
        p.jumpCut = false;
        p.y = Math.min(p.y, e.y - p.h - 0.01);
        if (e.hp <= 0) {
          killEnemy(run, e, 'stomp');
          continue;
        }
        emit(run, { type: 'stompBounce', x: e.x + e.w / 2, y: e.y });
      } else {
        const dir = p.x + p.w / 2 < e.x + e.w / 2 ? -1 : 1;
        damagePlayer(run, e.type, dir);
      }
    }

    if (run.state !== 'playing') {
      // keep the remaining enemies around for snapshot but stop interactions
    }
    alive.push(e);
  }

  // Preserve enemies not yet iterated if game over happened (still deterministic)
  run.enemies = alive;
}

export function updateProjectiles(run, dt) {
  const p = run.player;
  const camX = cameraXFor(run);
  const out = [];
  for (const pr of run.projectiles) {
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    pr.life -= dt;
    if (pr.life <= 0 || pr.x < camX - 800 || pr.x > camX + VIEW_W + 2400) continue;
    if (run.state === 'playing') {
      const nearestX = Math.max(p.x, Math.min(pr.x, p.x + p.w));
      const nearestY = Math.max(p.y, Math.min(pr.y, p.y + p.h));
      const dx = pr.x - nearestX;
      const dy = pr.y - nearestY;
      const rr = (pr.r || PROJECTILE_RADIUS) + 1;
      if (dx * dx + dy * dy <= rr * rr) {
        if (p.invulnTimer <= 0) {
          const dir = pr.vx >= 0 ? 1 : -1;
          damagePlayer(run, 'projectile', dir);
        }
        emit(run, { type: 'projectileHit', x: pr.x, y: pr.y });
        continue;
      }
    }
    out.push(pr);
  }
  run.projectiles = out;
}

export function updatePickups(run, dt) {
  const p = run.player;
  const camX = cameraXFor(run);
  const out = [];
  for (const pk of run.pickups) {
    pk.phase = ((pk.phase || 0) + dt * 2.4) % (Math.PI * 2);
    if (pk.x + 40 < camX - 800) continue;
    let collected = false;
    if (run.state === 'playing') {
      const nearestX = Math.max(p.x, Math.min(pk.x, p.x + p.w));
      const nearestY = Math.max(p.y, Math.min(pk.y, p.y + p.h));
      const dx = pk.x - nearestX;
      const dy = pk.y - nearestY;
      const r = (pk.r || 10) + 2;
      if (dx * dx + dy * dy <= r * r) collected = true;
    }
    if (collected) {
      if (pk.type === 'health') {
        run.health = Math.min(run.maxHealth, run.health + 1);
        emit(run, { type: 'health', x: pk.x, y: pk.y });
      } else {
        const value = ORB_SCORE * run.combo;
        run.score += value;
        run.combo = Math.min(COMBO_MAX, run.combo + 1);
        run.comboTimer = COMBO_TIMER;
        p.dashes = MAX_AIR_DASHES;
        emit(run, { type: 'orb', x: pk.x, y: pk.y, value, combo: run.combo });
      }
      continue;
    }
    out.push(pk);
  }
  run.pickups = out;
}

export function updateHazards(run, dt) {
  if (run.state !== 'playing') return;
  const p = run.player;
  const camX = cameraXFor(run);
  for (const h of run.hazards) {
    if (h.x + h.w < camX - 800) continue;
    if (aabbOverlap(p, h)) {
      const dir = p.x + p.w / 2 < h.x + h.w / 2 ? -1 : 1;
      damagePlayer(run, 'hazard', dir);
      break;
    }
  }
}

function cullWorld(run) {
  const camX = cameraXFor(run);
  const farBehind = camX - 1600;
  if (run.platforms.some((p) => p.x + p.w < farBehind)) {
    run.platforms = run.platforms.filter((p) => p.x + p.w >= farBehind);
  }
  if (run.hazards.some((h) => h.x + h.w < farBehind)) {
    run.hazards = run.hazards.filter((h) => h.x + h.w >= farBehind);
  }
  if (run.decorations.some((d) => d.x + d.w < farBehind)) {
    run.decorations = run.decorations.filter((d) => d.x + d.w >= farBehind);
  }
  if (run.pickups.some((pk) => pk.x < farBehind)) {
    run.pickups = run.pickups.filter((pk) => pk.x >= farBehind);
  }
}

// ---------------------------------------------------------------------------
// Main simulation step
// ---------------------------------------------------------------------------

export function step(run, input = {}, dt = FIXED_DT) {
  if (typeof input === 'number') {
    const swap = input;
    input = dt && typeof dt === 'object' ? dt : {};
    dt = swap;
  }
  if (!run || run.state !== 'playing') return run;
  run.elapsed += dt;

  updateCombo(run, dt);
  updatePlayer(run, input, dt);
  updateDistanceAndScore(run);

  if (run.state !== 'playing') return run;

  ensureChunks(run);
  updateEnemies(run, dt);
  if (run.state !== 'playing') return run;
  updateProjectiles(run, dt);
  if (run.state !== 'playing') return run;
  updatePickups(run, dt);
  updateHazards(run, dt);
  cullWorld(run);

  if (run.health <= 0 && run.state === 'playing') {
    run.health = 0;
    run.state = 'gameover';
    emit(run, { type: 'gameover' });
  }
  return run;
}

export const update = step;

// ---------------------------------------------------------------------------
// Snapshot (JSON-serializable)
// ---------------------------------------------------------------------------

export function snapshot(run) {
  const p = run.player;
  return {
    seed: run.seed,
    state: run.state,
    elapsed: run.elapsed,
    score: run.score,
    distance: run.distance,
    meters: run.meters,
    health: run.health,
    maxHealth: run.maxHealth,
    combo: run.combo,
    comboTimer: run.comboTimer,
    player: {
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      grounded: p.grounded,
      dashes: p.dashes,
      facing: p.facing,
      jumpsLeft: p.jumpsLeft,
      dashTimer: p.dashTimer,
      dashCooldown: p.dashCooldown,
      invulnTimer: p.invulnTimer,
      coyoteTimer: p.coyoteTimer,
      jumpBuffer: p.jumpBuffer,
    },
    enemies: run.enemies.map((e) => ({ ...e })),
    pickups: run.pickups.map((pk) => ({ ...pk })),
    projectiles: run.projectiles.map((pr) => ({ ...pr })),
    hazards: run.hazards.map((h) => ({ ...h })),
  };
}
