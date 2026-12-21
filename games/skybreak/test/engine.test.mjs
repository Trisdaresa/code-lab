import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

const DT = E.FIXED_DT;
const EPS = 1e-6;

function syncDistance(run) {
  const d = Math.max(0, run.player.x - E.START_X);
  run.maxX = run.player.x;
  run.distance = d;
  run.meters = Math.floor(d / E.TILE);
  run.distanceScore = Math.floor(d / E.DISTANCE_STEP);
  run.score = 0;
}

function isolatedRun(seed = 123) {
  const run = E.createRun(seed);
  run.enemies = [];
  run.pickups = [];
  run.projectiles = [];
  run.hazards = [];
  run.decorations = [];
  run.platforms = [{ x: 0, y: E.FLOOR_Y, w: 4000, h: E.GROUND_H, kind: 'ground' }];
  run.nextChunkIndex = 1000;
  run.events = [];
  const p = run.player;
  p.x = 96;
  p.y = E.FLOOR_Y - E.PLAYER_H;
  p.vx = 0;
  p.vy = 0;
  p.grounded = true;
  p.lastSafeX = p.x;
  p.lastSafeY = p.y;
  p.prevBottom = E.FLOOR_Y;
  p.jumpsLeft = E.MAX_JUMPS;
  p.dashes = E.MAX_AIR_DASHES;
  p.dashTimer = 0;
  p.dashCooldown = 0;
  p.coyoteTimer = E.COYOTE_TIME;
  p.jumpBuffer = 0;
  p.invulnTimer = 0;
  p.facing = 1;
  p.wasJumpHeld = false;
  p.wasDashHeld = false;
  p.jumpCut = false;
  syncDistance(run);
  return run;
}

function stepN(run, n, input = {}) {
  for (let i = 0; i < n; i++) {
    E.step(run, typeof input === 'function' ? input(i) : input, DT);
  }
  return E.snapshot(run);
}

// ---------------------------------------------------------------------------
test('1. RNG determinism + range', () => {
  const a = E.mulberry32(123456);
  const b = E.mulberry32(123456);
  const c = E.mulberry32(999999);
  const seqA = [];
  const seqB = [];
  const seqC = [];
  for (let i = 0; i < 64; i++) {
    seqA.push(a());
    seqB.push(b());
    seqC.push(c());
  }
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  for (const v of seqA) {
    assert.ok(v >= 0 && v < 1, `rng out of range: ${v}`);
    assert.ok(Number.isFinite(v));
  }
  assert.ok(seqA.some((v, i) => i > 0 && v !== seqA[i - 1]));

  const h1 = E.hashString('skybreak');
  const h2 = E.hashString('skybreak');
  const h3 = E.hashString('skybreak!');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.ok(Number.isInteger(h1) && h1 >= 0 && h1 <= 0xffffffff);
  assert.equal(E.hashString(''), E.hashString(''));
});

// ---------------------------------------------------------------------------
test('2. generateChunk determinism + gap feasibility (200 seeds x 60 chunks)', () => {
  assert.deepEqual(E.generateChunk(42, 5), E.generateChunk(42, 5));
  assert.deepEqual(
    E.generateChunk('alpha-seed', 17, 0.6),
    E.generateChunk('alpha-seed', 17, 0.6)
  );
  assert.notDeepEqual(E.generateChunk(42, 5), E.generateChunk(43, 5));

  assert.ok(E.MAX_GAP_PX > 0);
  assert.ok(
    E.MAX_GAP_PX <= E.MAX_DOUBLE_JUMP_DISTANCE - E.GAP_SAFETY_MARGIN,
    'max gap must fit within double-jump reach minus safety margin'
  );
  const doubleJumpAirtime =
    (2 * E.JUMP_VELOCITY) / E.GRAVITY + (2 * E.DOUBLE_JUMP_VELOCITY) / E.GRAVITY;
  const doubleJumpReach = E.MOVE_SPEED * doubleJumpAirtime;
  assert.ok(
    E.MAX_GAP_PX <= doubleJumpReach - E.GAP_SAFETY_MARGIN,
    `gap ${E.MAX_GAP_PX}px vs reach ${doubleJumpReach}px minus margin`
  );

  let gapCount = 0;
  let maxGapSeen = 0;
  for (let s = 0; s < 200; s++) {
    const seed = 1000 + s * 7919;
    let prevGroundEnd = null;
    for (let c = 0; c < 60; c++) {
      const chunk = E.generateChunk(seed, c);
      assert.ok(Array.isArray(chunk.platforms));
      assert.ok(Array.isArray(chunk.enemies));
      assert.ok(Array.isArray(chunk.pickups));
      assert.ok(Array.isArray(chunk.hazards));
      assert.ok(Array.isArray(chunk.decorations));

      const grounds = chunk.platforms
        .filter((p) => p.kind === 'ground')
        .sort((a, b) => a.x - b.x);
      assert.ok(grounds.length >= 1, 'every chunk must contain ground');
      for (const g of grounds) {
        assert.equal(g.y, E.FLOOR_Y);
        assert.ok(g.w > 0);
        assert.ok(g.x % E.TILE === 0, 'ground must be tile-aligned');
        assert.ok(g.w % E.TILE === 0);
        if (prevGroundEnd !== null) {
          const gap = g.x - prevGroundEnd;
          assert.ok(gap >= 0, `overlapping ground chunks at seed ${seed} chunk ${c}`);
          assert.ok(
            gap <= E.MAX_GAP_PX,
            `gap ${gap}px exceeds MAX_GAP_PX ${E.MAX_GAP_PX} at seed ${seed} chunk ${c}`
          );
          if (gap > 0) {
            gapCount++;
            maxGapSeen = Math.max(maxGapSeen, gap);
          }
        }
        prevGroundEnd = g.x + g.w;
      }
    }
  }
  assert.ok(gapCount > 100, 'generator should produce gaps over 60 chunks');
  assert.ok(maxGapSeen <= E.MAX_GAP_PX);
  assert.ok(maxGapSeen >= E.TILE * 2, 'gaps should reach at least 2 tiles');
});

// ---------------------------------------------------------------------------
test('3. Spawn safety near origin + flat safe chunk 0', () => {
  const seeds = [1, 42, 'neon', 777777, 31337];
  for (const seed of seeds) {
    for (let c = 0; c < 60; c++) {
      const chunk = E.generateChunk(seed, c);
      for (const e of chunk.enemies) {
        assert.ok(
          e.x >= E.SPAWN_SAFE_X,
          `enemy ${e.type} spawned within 400px of origin (${e.x})`
        );
        if (e.type === 'crawler') assert.ok(e.minX >= E.SPAWN_SAFE_X);
      }
      for (const h of chunk.hazards) {
        assert.ok(h.x >= E.SPAWN_SAFE_X, `hazard within 400px of origin (${h.x})`);
      }
      for (const pk of chunk.pickups) {
        assert.ok(pk.x >= E.SPAWN_SAFE_X, `pickup within 400px of origin (${pk.x})`);
      }
    }
    const c0 = E.generateChunk(seed, 0);
    assert.equal(c0.enemies.length, 0, 'chunk 0 must have no enemies');
    assert.equal(c0.hazards.length, 0, 'chunk 0 must have no hazards');
    assert.equal(c0.platforms.length, 1, 'chunk 0 should be one flat ground slab');
    const g = c0.platforms[0];
    assert.equal(g.kind, 'ground');
    assert.equal(g.x, 0);
    assert.equal(g.y, E.FLOOR_Y);
    assert.equal(g.w, E.CHUNK_WIDTH);
    assert.equal(g.h, E.GROUND_H);
    for (const pk of c0.pickups) {
      assert.ok(pk.x >= 400);
      assert.equal(pk.type, 'orb');
    }
  }
  // Fresh run spawns player safely on chunk 0 ground
  const run = E.createRun(5);
  assert.equal(run.player.grounded, true);
  assert.equal(run.player.y, E.FLOOR_Y - E.PLAYER_H);
  assert.equal(run.health, E.START_HEALTH);
  assert.equal(run.state, 'playing');
});

// ---------------------------------------------------------------------------
test('4. Physics: landing on platform top, no tunneling, X wall resolution', () => {
  // (a) falls and lands exactly on platform top
  const run = isolatedRun(4);
  run.player.x = 200;
  run.player.y = 300;
  run.player.vy = 0;
  run.player.grounded = false;
  stepN(run, 300, {});
  const p = run.player;
  assert.equal(p.y, E.FLOOR_Y - E.PLAYER_H);
  assert.equal(p.grounded, true);
  assert.equal(p.vy, 0);
  assert.equal(p.x, 200);

  // (b) high-speed horizontal approach into a wall must not tunnel
  const run2 = isolatedRun(4);
  const wall = { x: 600, y: 400, w: E.TILE, h: 200, kind: 'float' };
  run2.platforms.push(wall);
  const p2 = run2.player;
  p2.x = 480;
  p2.y = 400;
  p2.vx = 1200;
  p2.vy = 0;
  p2.grounded = false;
  let maxX = p2.x;
  for (let i = 0; i < 12; i++) {
    E.step(run2, {}, DT);
    maxX = Math.max(maxX, p2.x);
    assert.ok(p2.x + p2.w <= wall.x + EPS, `tunneled into wall: x=${p2.x}`);
  }
  assert.equal(p2.x, wall.x - E.PLAYER_W);
  assert.equal(p2.vx, 0);
  assert.ok(maxX <= wall.x - E.PLAYER_W + EPS);

  // (c) vertical high-speed landing on a thin floating platform does not tunnel
  const run3 = isolatedRun(4);
  run3.platforms = [{ x: 0, y: E.FLOOR_Y, w: 4000, h: E.GROUND_H, kind: 'ground' }];
  const thin = { x: 500, y: 500, w: 96, h: 16, kind: 'float' };
  run3.platforms.push(thin);
  const p3 = run3.player;
  p3.x = 540;
  p3.y = 100;
  p3.vx = 0;
  p3.vy = E.MAX_FALL_SPEED;
  p3.grounded = false;
  for (let i = 0; i < 60; i++) E.step(run3, {}, DT);
  assert.equal(p3.y, thin.y - E.PLAYER_H);
  assert.equal(p3.grounded, true);

  // (d) X resolution stops at wall (low-speed walk)
  const run4 = isolatedRun(4);
  run4.platforms.push({ x: 300, y: 300, w: 32, h: 260, kind: 'float' });
  run4.player.x = 250;
  run4.player.y = E.FLOOR_Y - E.PLAYER_H;
  for (let i = 0; i < 60; i++) E.step(run4, { right: true }, DT);
  assert.equal(run4.player.x, 300 - E.PLAYER_W);
  assert.ok(run4.player.vx === 0 || run4.player.vx <= 1);
});

// ---------------------------------------------------------------------------
test('5. Jump: variable height, double jump, coyote, buffer, no triple jump', () => {
  const make = () => {
    const r = isolatedRun(5);
    r.player.x = 500;
    r.player.lastSafeX = 500;
    syncDistance(r);
    return r;
  };

  // full jump apex
  const fullRun = make();
  const startY = fullRun.player.y;
  E.step(fullRun, { jump: true, jumpPressed: true }, DT);
  let minFull = fullRun.player.y;
  for (let i = 0; i < 200; i++) {
    E.step(fullRun, { jump: true }, DT);
    minFull = Math.min(minFull, fullRun.player.y);
  }
  const apexFull = startY - minFull;
  assert.ok(apexFull > 100, `full jump apex too low: ${apexFull}`);

  // short hop (release early)
  const shortRun = make();
  E.step(shortRun, { jump: true, jumpPressed: true }, DT);
  let minShort = shortRun.player.y;
  for (let i = 0; i < 200; i++) {
    E.step(shortRun, { jump: false }, DT);
    minShort = Math.min(minShort, shortRun.player.y);
  }
  const apexShort = startY - minShort;
  assert.ok(apexShort > 0);
  assert.ok(
    apexShort < apexFull - 50,
    `short hop ${apexShort} should be far below full jump ${apexFull}`
  );

  // double jump adds height
  const dblRun = make();
  E.step(dblRun, { jump: true, jumpPressed: true }, DT);
  let minDbl = dblRun.player.y;
  for (let i = 0; i < 38; i++) {
    E.step(dblRun, { jump: true }, DT);
    minDbl = Math.min(minDbl, dblRun.player.y);
  }
  assert.equal(dblRun.player.jumpsLeft, 1);
  E.step(dblRun, { jump: true, jumpPressed: true }, DT);
  assert.equal(dblRun.player.jumpsLeft, 0);
  for (let i = 0; i < 160; i++) {
    E.step(dblRun, { jump: true }, DT);
    minDbl = Math.min(minDbl, dblRun.player.y);
  }
  const apexDbl = startY - minDbl;
  assert.ok(
    apexDbl > apexFull + 40,
    `double jump apex ${apexDbl} should exceed full apex ${apexFull}`
  );

  // coyote time allows late jump after walking off an edge
  const coyoteRun = isolatedRun(5);
  coyoteRun.platforms = [{ x: 0, y: E.FLOOR_Y, w: 300, h: E.GROUND_H, kind: 'ground' }];
  coyoteRun.player.x = 200;
  coyoteRun.player.lastSafeX = 200;
  syncDistance(coyoteRun);
  let fellStep = -1;
  for (let i = 0; i < 120; i++) {
    E.step(coyoteRun, { right: true }, DT);
    if (!coyoteRun.player.grounded) {
      fellStep = i;
      break;
    }
  }
  assert.ok(fellStep >= 0, 'player should walk off the platform edge');
  for (let i = 0; i < 4; i++) E.step(coyoteRun, { right: true }, DT);
  assert.equal(coyoteRun.player.grounded, false);
  E.step(coyoteRun, { right: true, jump: true, jumpPressed: true }, DT);
  assert.ok(
    coyoteRun.player.vy < -600,
    `coyote jump should use full ground velocity, vy=${coyoteRun.player.vy}`
  );
  assert.equal(coyoteRun.player.jumpsLeft, 1);

  // jump buffer fires on landing
  const bufRun = make();
  E.step(bufRun, { jump: true, jumpPressed: true }, DT);
  for (let i = 0; i < 20; i++) E.step(bufRun, { jump: true }, DT);
  E.step(bufRun, { jump: true, jumpPressed: true }, DT);
  assert.equal(bufRun.player.jumpsLeft, 0);
  let pressed = false;
  let bufferedJump = false;
  let landedOnce = false;
  for (let i = 0; i < 200; i++) {
    if (!pressed && bufRun.player.vy > 0 && bufRun.player.y + bufRun.player.h > E.FLOOR_Y - 45) {
      E.step(bufRun, { jump: true, jumpPressed: true }, DT);
      pressed = true;
      continue;
    }
    E.step(bufRun, { jump: true }, DT);
    if (bufRun.player.grounded) landedOnce = true;
    if (pressed && !bufRun.player.grounded && bufRun.player.vy < -500) {
      bufferedJump = true;
      break;
    }
  }
  assert.ok(pressed, 'should press jump shortly before landing');
  assert.ok(bufferedJump, 'buffered jump should fire on landing');
  assert.ok(landedOnce || bufferedJump);

  // cannot triple jump
  const tripleRun = make();
  E.step(tripleRun, { jump: true, jumpPressed: true }, DT);
  for (let i = 0; i < 10; i++) E.step(tripleRun, { jump: true }, DT);
  E.step(tripleRun, { jump: true, jumpPressed: true }, DT);
  assert.equal(tripleRun.player.jumpsLeft, 0);
  E.step(tripleRun, { jump: true }, DT);
  const vyBefore = tripleRun.player.vy;
  E.step(tripleRun, { jump: true, jumpPressed: true }, DT);
  assert.equal(tripleRun.player.jumpsLeft, 0);
  assert.ok(tripleRun.player.vy > vyBefore, 'third jump press must not add upward velocity');
  assert.ok(!tripleRun.player.grounded);
});

// ---------------------------------------------------------------------------
test('6. Dash: air dash speed/distance, one per airtime, refills, cooldown', () => {
  const run = isolatedRun(6);
  const p = run.player;
  p.x = 1200;
  p.y = 120;
  p.vy = 0;
  p.vx = 0;
  p.grounded = false;
  p.dashes = 1;
  p.dashCooldown = 0;
  p.facing = 1;
  syncDistance(run);
  const x0 = p.x;
  const y0 = p.y;
  E.step(run, { dash: true, dashPressed: true }, DT);
  assert.ok(Math.abs(p.vx - E.DASH_SPEED) < 1, `dash vx should be ${E.DASH_SPEED}, got ${p.vx}`);
  assert.equal(p.vy, 0);
  assert.equal(p.dashes, 0);
  assert.ok(p.dashTimer > 0);
  for (let i = 0; i < 9; i++) {
    E.step(run, { dash: true }, DT);
    assert.equal(p.vy, 0, 'dash must stay horizontal (no gravity/vy)');
    assert.equal(p.y, y0, 'dash must not move vertically');
  }
  for (let i = 0; i < 10; i++) E.step(run, {}, DT);
  const dist = p.x - x0;
  const expected = E.DASH_SPEED * E.DASH_DURATION;
  assert.ok(
    Math.abs(dist - expected) < 20,
    `dash distance ${dist} should be ~${expected}`
  );
  assert.equal(p.dashTimer, 0);
  assert.equal(p.grounded, false);
  assert.equal(p.dashes, 0);

  // cannot dash again in air without a refill even after cooldown
  p.dashCooldown = 0;
  const beforeVx = p.vx;
  E.step(run, { dash: true, dashPressed: true }, DT);
  assert.equal(p.dashTimer, 0);
  assert.equal(p.dashes, 0);
  assert.ok(p.vx <= beforeVx + 1, 'no second air dash without charge');

  // landing refills the air dash
  p.x = 300;
  p.y = E.FLOOR_Y - E.PLAYER_H - 80;
  p.vy = 300;
  p.vx = 0;
  p.grounded = false;
  p.jumpBuffer = 0;
  let landed = false;
  for (let i = 0; i < 120; i++) {
    E.step(run, {}, DT);
    if (p.grounded) {
      landed = true;
      break;
    }
  }
  assert.ok(landed);
  assert.equal(p.dashes, 1);

  // orb pickup refills air dash (airborne)
  p.x = 1500;
  p.y = 120;
  p.vy = 0;
  p.vx = 0;
  p.grounded = false;
  p.dashes = 0;
  p.dashCooldown = 0;
  p.dashTimer = 0;
  syncDistance(run);
  run.pickups = [{ id: 'o', type: 'orb', x: p.x + p.w / 2, y: p.y + p.h / 2, r: 11, phase: 0 }];
  E.step(run, {}, DT);
  assert.equal(p.dashes, 1, 'orb pickup should refill air dash');
  assert.equal(run.pickups.length, 0);
  E.step(run, { dash: true, dashPressed: true }, DT);
  assert.ok(p.dashTimer > 0, 'dash usable after orb refill');
  assert.equal(p.dashes, 0);

  // cooldown blocks reuse even if a charge is available
  const run2 = isolatedRun(6);
  const p2 = run2.player;
  p2.x = 1500;
  p2.y = 100;
  p2.vy = 0;
  p2.vx = 0;
  p2.grounded = false;
  p2.dashes = 1;
  p2.dashCooldown = 0;
  syncDistance(run2);
  E.step(run2, { dash: true, dashPressed: true }, DT);
  assert.equal(p2.dashes, 0);
  for (let i = 0; i < 25; i++) E.step(run2, {}, DT);
  assert.equal(p2.dashTimer, 0);
  assert.ok(p2.dashCooldown > 0);
  p2.dashes = 1; // simulate a refill during cooldown
  E.step(run2, { dash: true, dashPressed: true }, DT);
  assert.equal(p2.dashTimer, 0, 'dash cooldown must block reuse');
  assert.equal(p2.dashes, 1, 'blocked dash must not consume charge');
  let waited = 0;
  while (p2.dashCooldown > 0 && waited < 120) {
    E.step(run2, {}, DT);
    waited++;
  }
  assert.equal(p2.dashCooldown, 0);
  E.step(run2, { dash: true, dashPressed: true }, DT);
  assert.ok(p2.dashTimer > 0, 'dash works once cooldown expires');
  assert.equal(p2.dashes, 0);
});

// ---------------------------------------------------------------------------
test('7. Crawler reverses at platform edge and wall, stays on platform', () => {
  const run = isolatedRun(7);
  run.platforms = [
    { x: 100, y: E.FLOOR_Y, w: 300, h: E.GROUND_H, kind: 'ground' },
    { x: 280, y: E.FLOOR_Y - 60, w: 32, h: 60, kind: 'float' },
    { x: 760, y: E.FLOOR_Y, w: 300, h: E.GROUND_H, kind: 'ground' },
  ];
  run.player.x = 880;
  run.player.y = E.FLOOR_Y - E.PLAYER_H;
  run.player.grounded = true;
  run.player.lastSafeX = 880;
  run.player.lastSafeY = run.player.y;
  syncDistance(run);
  const crawler = {
    id: 'crawler-test',
    type: 'crawler',
    x: 150,
    y: E.FLOOR_Y - E.CRAWLER_H,
    w: E.CRAWLER_W,
    h: E.CRAWLER_H,
    dir: 1,
    minX: 100,
    maxX: 372,
    hp: 1,
  };
  run.enemies = [crawler];
  const startY = crawler.y;
  let maxSeen = crawler.x;
  let minSeen = crawler.x;
  let dirFlipped = false;
  let lastDir = crawler.dir;
  for (let i = 0; i < 700; i++) {
    E.step(run, {}, DT);
    maxSeen = Math.max(maxSeen, crawler.x);
    minSeen = Math.min(minSeen, crawler.x);
    assert.equal(crawler.y, startY, 'crawler must stay on its platform row');
    assert.ok(crawler.x >= crawler.minX - EPS);
    assert.ok(crawler.x <= crawler.maxX + EPS);
    if (crawler.dir !== lastDir) {
      dirFlipped = true;
      lastDir = crawler.dir;
    }
  }
  assert.ok(dirFlipped, 'crawler should reverse direction');
  assert.ok(maxSeen >= 251 && maxSeen <= 260, `crawler should reverse at wall, max=${maxSeen}`);
  assert.ok(minSeen <= 100 + EPS, `crawler should reach left platform edge, min=${minSeen}`);
  assert.equal(crawler.y, startY);

  // Edge reversal without a wall
  const run2 = isolatedRun(7);
  run2.platforms = [
    { x: 100, y: E.FLOOR_Y, w: 260, h: E.GROUND_H, kind: 'ground' },
    { x: 760, y: E.FLOOR_Y, w: 300, h: E.GROUND_H, kind: 'ground' },
  ];
  run2.player.x = 880;
  run2.player.y = E.FLOOR_Y - E.PLAYER_H;
  run2.player.grounded = true;
  run2.player.lastSafeX = 880;
  syncDistance(run2);
  const c2 = {
    id: 'c2',
    type: 'crawler',
    x: 130,
    y: E.FLOOR_Y - E.CRAWLER_H,
    w: E.CRAWLER_W,
    h: E.CRAWLER_H,
    dir: 1,
    minX: 100,
    maxX: 360 - E.CRAWLER_W,
    hp: 1,
  };
  run2.enemies = [c2];
  let sawRightEdge = false;
  let sawLeftEdge = false;
  for (let i = 0; i < 1000; i++) {
    E.step(run2, {}, DT);
    if (Math.abs(c2.x - c2.maxX) < 0.01) sawRightEdge = true;
    if (Math.abs(c2.x - c2.minX) < 0.01) sawLeftEdge = true;
    assert.ok(c2.x >= c2.minX - EPS && c2.x <= c2.maxX + EPS);
    assert.equal(c2.y, E.FLOOR_Y - E.CRAWLER_H);
  }
  assert.ok(sawRightEdge, 'crawler reverses at right platform edge');
  assert.ok(sawLeftEdge, 'crawler reverses at left platform edge');
});

// ---------------------------------------------------------------------------
test('8. Flyer dives in range, returns to anchor, respects cooldown', () => {
  const run = isolatedRun(8);
  run.platforms = [{ x: 0, y: E.FLOOR_Y, w: 1400, h: E.GROUND_H, kind: 'ground' }];
  run.player.x = 780;
  run.player.y = E.FLOOR_Y - E.PLAYER_H;
  run.player.grounded = true;
  run.player.lastSafeX = 780;
  run.player.invulnTimer = 999;
  syncDistance(run);
  const flyer = {
    id: 'flyer-test',
    type: 'flyer',
    x: 900 - E.FLYER_W / 2,
    y: 300 - E.FLYER_H / 2,
    w: E.FLYER_W,
    h: E.FLYER_H,
    anchorX: 900,
    anchorY: 300,
    phase: 0,
    hoverT: 0,
    state: 'hover',
    cooldown: 0,
    diveVX: 0,
    diveVY: 0,
    diveTimer: 0,
    hp: 1,
  };
  run.enemies = [flyer];
  const distToPlayer = () =>
    Math.hypot(
      flyer.x + flyer.w / 2 - (run.player.x + run.player.w / 2),
      flyer.y + flyer.h / 2 - (run.player.y + run.player.h / 2)
    );
  const d0 = distToPlayer();
  assert.ok(d0 <= E.FLYER_AGGRO_RANGE, `expected in range, d=${d0}`);
  E.step(run, {}, DT);
  assert.equal(flyer.state, 'dive', 'flyer should dive when player is within 320px');
  assert.ok(flyer.diveVX < 0, 'dive should head toward player (negative x)');
  assert.ok(flyer.diveVY > 0, 'dive should head toward player (positive y)');
  let d1 = distToPlayer();
  for (let i = 0; i < 12; i++) E.step(run, {}, DT);
  let d2 = distToPlayer();
  assert.ok(d2 < d1, `flyer should approach player while diving (${d1} -> ${d2})`);

  // continue until it returns
  let sawReturn = false;
  for (let i = 0; i < 400 && flyer.state !== 'hover'; i++) {
    E.step(run, {}, DT);
    if (flyer.state === 'return') sawReturn = true;
    if (flyer.state === 'hover') break;
  }
  assert.ok(sawReturn, 'flyer should enter return state after dive');
  assert.equal(flyer.state, 'hover');
  const axDist = Math.hypot(
    flyer.x + flyer.w / 2 - flyer.anchorX,
    flyer.y + flyer.h / 2 - flyer.anchorY
  );
  assert.ok(axDist < 2, `flyer should return to anchor, dist=${axDist}`);
  assert.ok(flyer.cooldown > 1.9, `cooldown should be set at anchor, got ${flyer.cooldown}`);

  // player remains within range, but flyer must not re-dive during cooldown
  for (let i = 0; i < 220; i++) {
    E.step(run, {}, DT);
    assert.equal(flyer.state, 'hover', 'flyer must respect cooldown before re-diving');
  }
  // after cooldown elapses it should dive again
  let divedAgain = false;
  for (let i = 0; i < 40; i++) {
    E.step(run, {}, DT);
    if (flyer.state === 'dive') {
      divedAgain = true;
      break;
    }
  }
  assert.ok(divedAgain, 'flyer should dive again once cooldown expires');

  // out of range: does not dive
  const run2 = isolatedRun(8);
  run2.platforms = [{ x: 0, y: E.FLOOR_Y, w: 1400, h: E.GROUND_H, kind: 'ground' }];
  run2.player.x = 100;
  run2.player.y = E.FLOOR_Y - E.PLAYER_H;
  run2.player.grounded = true;
  run2.player.invulnTimer = 999;
  syncDistance(run2);
  const farFlyer = { ...flyer, x: 900 - E.FLYER_W / 2, y: 200, anchorX: 900, anchorY: 200, state: 'hover', cooldown: 0, hoverT: 0 };
  run2.enemies = [farFlyer];
  for (let i = 0; i < 60; i++) {
    E.step(run2, {}, DT);
    assert.equal(farFlyer.state, 'hover', 'flyer out of range should keep hovering');
  }
});

// ---------------------------------------------------------------------------
test('9. Turret fires at interval in range; projectile damage + i-frames', () => {
  const makeTurretRun = () => {
    const run = isolatedRun(9);
    run.platforms = [{ x: 0, y: E.FLOOR_Y, w: 2400, h: E.GROUND_H, kind: 'ground' }];
    run.player.x = 100;
    run.player.y = E.FLOOR_Y - E.PLAYER_H;
    run.player.grounded = true;
    run.player.lastSafeX = 100;
    syncDistance(run);
    const turret = {
      id: 'turret-test',
      type: 'turret',
      x: 900,
      y: E.FLOOR_Y - E.TURRET_H,
      w: E.TURRET_W,
      h: E.TURRET_H,
      hp: E.TURRET_HP,
      fireTimer: 0,
      fireInterval: E.TURRET_FIRE_INTERVAL,
    };
    run.enemies = [turret];
    return { run, turret };
  };

  // Out of range (>700px): does not fire
  const a = makeTurretRun();
  const d0 = Math.hypot(
    a.turret.x + a.turret.w / 2 - (a.run.player.x + a.run.player.w / 2),
    a.turret.y + a.turret.h / 2 - (a.run.player.y + a.run.player.h / 2)
  );
  assert.ok(d0 > E.TURRET_RANGE, `expected out of range, d=${d0}`);
  for (let i = 0; i < 30; i++) E.step(a.run, {}, DT);
  assert.equal(a.run.projectiles.length, 0, 'turret must not fire beyond 700px');

  // In range: fires one aimed shot
  a.run.player.x = 400;
  a.run.player.lastSafeX = 400;
  syncDistance(a.run);
  E.step(a.run, {}, DT);
  assert.equal(a.run.projectiles.length, 1, 'turret should fire when player enters range');
  const shot = a.run.projectiles[0];
  const speed = Math.hypot(shot.vx, shot.vy);
  assert.ok(Math.abs(speed - E.PROJECTILE_SPEED) < 1e-6, `projectile speed ${speed}`);
  assert.equal(shot.life, E.PROJECTILE_LIFE - DT);
  const aimX = a.run.player.x + a.run.player.w / 2 - (a.turret.x + a.turret.w / 2);
  const aimY = a.run.player.y + a.run.player.h / 2 - (a.turret.y + a.turret.h / 2);
  const aimLen = Math.hypot(aimX, aimY);
  assert.ok(Math.abs(shot.vx - (aimX / aimLen) * E.PROJECTILE_SPEED) < 1e-6);
  assert.ok(Math.abs(shot.vy - (aimY / aimLen) * E.PROJECTILE_SPEED) < 1e-6);
  assert.ok(a.turret.fireTimer > 2.1, 'fire timer should reset to interval');

  // Fires again only after interval (~2.2s at difficulty 0)
  a.run.projectiles = [];
  let shots = 0;
  let firstRefire = -1;
  for (let i = 0; i < 300; i++) {
    E.step(a.run, {}, DT);
    if (a.run.projectiles.length > 0) {
      shots += a.run.projectiles.length;
      if (firstRefire < 0) firstRefire = i + 1;
      a.run.projectiles = []; // clear so we only count newly fired shots
    }
    if (a.run.state !== 'playing') break;
    if (a.run.player.invulnTimer > 0) a.run.player.invulnTimer = 0; // ignore contact
  }
  assert.ok(shots >= 1, 'turret should fire again after interval');
  assert.ok(firstRefire > 240, `second shot too early at step ${firstRefire}`);
  assert.ok(firstRefire <= 270, `second shot too late at step ${firstRefire}`);

  // Projectile hits player: 1 damage, i-frames block a second hit
  const run = isolatedRun(9);
  run.platforms = [{ x: 0, y: E.FLOOR_Y, w: 1600, h: E.GROUND_H, kind: 'ground' }];
  run.player.x = 500;
  run.player.y = E.FLOOR_Y - E.PLAYER_H;
  run.player.grounded = true;
  run.player.invulnTimer = 0;
  run.health = 3;
  syncDistance(run);
  const cx = run.player.x + run.player.w / 2;
  const cy = run.player.y + run.player.h / 2;
  run.projectiles = [
    { x: cx, y: cy, vx: 0, vy: 0, r: E.PROJECTILE_RADIUS, life: 4, from: 'turret' },
  ];
  E.step(run, {}, DT);
  assert.equal(run.health, 2, 'projectile overlap should deal 1 damage');
  assert.ok(run.player.invulnTimer > 1.0, 'i-frames should start on hit');
  assert.ok(run.projectiles.length === 0, 'projectile consumed on hit');
  // second projectile during i-frames
  run.projectiles = [
    { x: cx, y: cy, vx: 0, vy: 0, r: E.PROJECTILE_RADIUS, life: 4, from: 'turret' },
  ];
  E.step(run, {}, DT);
  assert.equal(run.health, 2, 'i-frames must block the second hit');
  assert.ok(run.player.invulnTimer > 0.9);

  // Projectile expires after ~4s
  const lifeRun = isolatedRun(9);
  lifeRun.platforms = [{ x: 0, y: E.FLOOR_Y, w: 1600, h: E.GROUND_H, kind: 'ground' }];
  lifeRun.projectiles = [
    { x: 1200, y: 150, vx: 0, vy: 0, r: E.PROJECTILE_RADIUS, life: E.PROJECTILE_LIFE, from: 'turret' },
  ];
  for (let i = 0; i < 470; i++) E.step(lifeRun, {}, DT);
  assert.equal(lifeRun.projectiles.length, 1, 'projectile should still live just under 4s');
  for (let i = 0; i < 15; i++) E.step(lifeRun, {}, DT);
  assert.equal(lifeRun.projectiles.length, 0, 'projectile should expire after 4s');

  // Generated turrets respect interval bounds and difficulty ramps to min 1.1s
  assert.equal(E.TURRET_FIRE_INTERVAL, 2.2);
  assert.equal(E.TURRET_MIN_FIRE_INTERVAL, 1.1);
  assert.equal(E.TURRET_HP, 2);
  assert.equal(E.TURRET_RANGE, 700);
  let turretCount = 0;
  let minInterval = Infinity;
  let maxInterval = -Infinity;
  for (let s = 0; s < 40; s++) {
    for (let c = 1; c < 60; c++) {
      const chunk = E.generateChunk(7000 + s, c);
      for (const e of chunk.enemies) {
        if (e.type !== 'turret') continue;
        turretCount++;
        minInterval = Math.min(minInterval, e.fireInterval);
        maxInterval = Math.max(maxInterval, e.fireInterval);
        assert.ok(e.fireInterval >= E.TURRET_MIN_FIRE_INTERVAL - 1e-9);
        assert.ok(e.fireInterval <= E.TURRET_FIRE_INTERVAL + 1e-9);
      }
    }
  }
  assert.ok(turretCount > 20, 'should generate turrets across many chunks');
  assert.ok(minInterval <= E.TURRET_MIN_FIRE_INTERVAL + 0.05, `min interval ${minInterval}`);
  assert.ok(maxInterval >= 2.0, `max interval ${maxInterval}`);
});

// ---------------------------------------------------------------------------
test('10. Stomp kills crawler with bounce/no damage; side contact damages player', () => {
  // Stomp
  const run = isolatedRun(10);
  run.platforms = [{ x: 0, y: E.FLOOR_Y, w: 2000, h: E.GROUND_H, kind: 'ground' }];
  const p = run.player;
  p.x = 500;
  p.y = E.FLOOR_Y - E.PLAYER_H - 40;
  p.vx = 0;
  p.vy = 150;
  p.grounded = false;
  p.lastSafeX = 500;
  syncDistance(run);
  const crawler = {
    id: 'stomp-target',
    type: 'crawler',
    x: 500,
    y: E.FLOOR_Y - E.CRAWLER_H,
    w: E.CRAWLER_W,
    h: E.CRAWLER_H,
    dir: 1,
    minX: 480,
    maxX: 700,
    hp: 1,
  };
  run.enemies = [crawler];
  const scoreBefore = run.score;
  let stompedStep = -1;
  for (let i = 0; i < 60; i++) {
    E.step(run, {}, DT);
    if (crawler.dead || crawler.hp <= 0) {
      stompedStep = i;
      break;
    }
  }
  assert.ok(stompedStep >= 0, 'stomp should kill the crawler');
  assert.equal(run.enemies.length, 0);
  assert.equal(run.health, 3, 'stomp must not damage the player');
  assert.ok(p.vy < 0, `player should bounce upward after stomp, vy=${p.vy}`);
  assert.ok(run.score - scoreBefore >= E.STOMP_SCORE, 'stomp kill should award score');
  assert.ok(run.combo >= 2, 'kill should increment combo');

  // Side contact
  const run2 = isolatedRun(10);
  run2.platforms = [{ x: 0, y: E.FLOOR_Y, w: 2000, h: E.GROUND_H, kind: 'ground' }];
  const p2 = run2.player;
  p2.x = 500;
  p2.y = E.FLOOR_Y - E.PLAYER_H;
  p2.grounded = true;
  p2.lastSafeX = 500;
  syncDistance(run2);
  const c2 = {
    id: 'side-target',
    type: 'crawler',
    x: 500 + E.PLAYER_W - 8,
    y: E.FLOOR_Y - E.CRAWLER_H,
    w: E.CRAWLER_W,
    h: E.CRAWLER_H,
    dir: 1,
    minX: 480,
    maxX: 800,
    hp: 1,
  };
  run2.enemies = [c2];
  E.step(run2, {}, DT);
  assert.equal(run2.health, 2, 'side contact should damage player by 1 heart');
  assert.ok(run2.player.invulnTimer > 1.0, 'contact should grant i-frames');
  assert.ok(run2.player.vx < 0, 'knockback pushes player away from enemy');
  assert.equal(c2.dead, undefined);
  assert.ok(!c2.dead, 'crawler should survive side contact');
  // second contact during i-frames does nothing extra
  E.step(run2, {}, DT);
  assert.equal(run2.health, 2);
});

// ---------------------------------------------------------------------------
test('11. Orb pickup scoring/combo/dash refill; combo decay; health pickup cap', () => {
  const run = isolatedRun(11);
  const p = run.player;
  p.x = 400;
  p.y = 200;
  p.vx = 0;
  p.vy = 0;
  p.grounded = false;
  p.dashes = 0;
  p.dashCooldown = 0;
  p.lastSafeX = 400;
  syncDistance(run);
  run.combo = 1;
  run.comboTimer = 0;
  run.score = 0;

  run.pickups = [
    { id: 'o1', type: 'orb', x: p.x + p.w / 2, y: p.y + p.h / 2, r: 11, phase: 0 },
  ];
  E.step(run, {}, DT);
  assert.equal(run.score, E.ORB_SCORE * 1, 'first orb awards 50 * combo(1)');
  assert.equal(run.combo, 2, 'orb increments combo');
  assert.ok(Math.abs(run.comboTimer - E.COMBO_TIMER) < 1e-9);
  assert.equal(p.dashes, 1, 'orb pickup refills air dash');
  assert.equal(run.pickups.length, 0);

  // second orb uses combo 2x
  run.pickups = [
    { id: 'o2', type: 'orb', x: p.x + p.w / 2, y: p.y + p.h / 2, r: 11, phase: 0 },
  ];
  E.step(run, {}, DT);
  assert.equal(run.score, E.ORB_SCORE * 1 + E.ORB_SCORE * 2, 'second orb awards 50 * combo(2)');
  assert.equal(run.combo, 3);

  // combo caps at x8
  run.combo = E.COMBO_MAX;
  run.pickups = [
    { id: 'o3', type: 'orb', x: p.x + p.w / 2, y: p.y + p.h / 2, r: 11, phase: 0 },
  ];
  const beforeCap = run.score;
  E.step(run, {}, DT);
  assert.equal(run.score, beforeCap + E.ORB_SCORE * E.COMBO_MAX);
  assert.equal(run.combo, E.COMBO_MAX, 'combo must not exceed x8');

  // decay: set combo 3 and timer 3, on ground so we do not fall
  p.x = 100;
  p.y = E.FLOOR_Y - E.PLAYER_H;
  p.vx = 0;
  p.vy = 0;
  p.grounded = true;
  p.invulnTimer = 99;
  run.combo = 3;
  run.comboTimer = E.COMBO_TIMER;
  for (let i = 0; i < 350; i++) E.step(run, {}, DT);
  assert.equal(run.combo, 3, 'combo should persist before timer expires');
  assert.ok(run.comboTimer > 0);
  for (let i = 0; i < 20; i++) E.step(run, {}, DT);
  assert.equal(run.combo, 1, 'combo decays to 1 after comboTimer');
  assert.equal(run.comboTimer, 0);

  // health pickup restores +1 up to cap 3
  run.health = 2;
  run.combo = 1;
  run.pickups = [
    { id: 'h1', type: 'health', x: p.x + p.w / 2, y: p.y + p.h / 2, r: 12, phase: 0 },
  ];
  E.step(run, {}, DT);
  assert.equal(run.health, 3);
  assert.equal(run.pickups.length, 0);
  run.health = 3;
  p.invulnTimer = 99;
  run.pickups = [
    { id: 'h2', type: 'health', x: p.x + p.w / 2, y: p.y + p.h / 2, r: 12, phase: 0 },
  ];
  E.step(run, {}, DT);
  assert.equal(run.health, 3, 'health pickup must not exceed max hearts');
});

// ---------------------------------------------------------------------------
test('12. Pit costs heart + respawns at last safe x; third fall -> game over', () => {
  const run = isolatedRun(12);
  run.platforms = [{ x: 0, y: E.FLOOR_Y, w: 400, h: E.GROUND_H, kind: 'ground' }];
  const p = run.player;
  p.x = 250;
  p.y = E.FLOOR_Y - E.PLAYER_H;
  p.lastSafeX = 250;
  p.lastSafeY = p.y;
  syncDistance(run);
  run.health = 3;

  // walk off the edge into the pit
  let respawned = false;
  for (let i = 0; i < 400; i++) {
    E.step(run, { right: true }, DT);
    if (run.health === 2) {
      respawned = true;
      break;
    }
  }
  assert.ok(respawned, 'falling into a pit must cost 1 heart');
  assert.equal(run.health, 2);
  assert.equal(run.state, 'playing');
  assert.equal(p.x, p.lastSafeX, 'respawn x should equal last safe grounded x');
  assert.equal(p.y, p.lastSafeY, 'respawn y should equal last safe grounded y');
  assert.ok(p.x < 400, `respawn should be on the platform (x=${p.x})`);
  assert.ok(p.y === E.FLOOR_Y - E.PLAYER_H);
  assert.ok(p.invulnTimer > 1.0, 'respawn grants i-frames');
  const evs = E.drainEvents(run);
  assert.ok(evs.some((e) => e.type === 'pit'), 'pit event emitted');
  assert.ok(evs.some((e) => e.type === 'hit'), 'hit event emitted for pit');

  // second fall (even while i-frames from respawn are active)
  p.x = 450;
  p.y = E.PIT_Y + 5;
  p.vy = 0;
  E.step(run, {}, DT);
  assert.equal(run.health, 1);
  assert.equal(run.state, 'playing');
  assert.equal(p.x, p.lastSafeX);
  assert.equal(p.y, p.lastSafeY);

  // third fall with 1 heart -> game over
  p.x = 450;
  p.y = E.PIT_Y + 5;
  p.vy = 0;
  E.step(run, {}, DT);
  assert.equal(run.health, 0);
  assert.equal(run.state, 'gameover');
  const snap = E.snapshot(run);
  assert.equal(snap.state, 'gameover');
  assert.equal(snap.health, 0);
  // simulation is frozen after game over
  const frozen = E.snapshot(run);
  E.step(run, { right: true, jump: true, jumpPressed: true }, DT);
  const after = E.snapshot(run);
  assert.equal(after.elapsed, frozen.elapsed);
  assert.equal(after.score, frozen.score);
});

// ---------------------------------------------------------------------------
test('13. Determinism: same seed + same 600-step input -> identical snapshot hash', () => {
  function scriptedInput(i) {
    const inp = {};
    inp.right = i < 360;
    inp.left = i >= 360 && i < 400;
    const mod = i % 90;
    if (mod === 10 || mod === 34) {
      inp.jump = true;
      inp.jumpPressed = true;
    } else if (mod > 10 && mod < 52) {
      inp.jump = true;
    }
    const dmod = i % 73;
    if (dmod === 25) {
      inp.dash = true;
      inp.dashPressed = true;
    } else if (dmod >= 25 && dmod < 29) {
      inp.dash = true;
    }
    return inp;
  }
  const runA = E.createRun(12345);
  const runB = E.createRun(12345);
  for (let i = 0; i < 600; i++) {
    const inp = scriptedInput(i);
    E.step(runA, inp, DT);
    E.step(runB, { ...inp }, DT);
  }
  const snapA = E.snapshot(runA);
  const snapB = E.snapshot(runB);
  assert.deepEqual(snapA, snapB);
  const jsonA = JSON.stringify(snapA);
  const jsonB = JSON.stringify(snapB);
  assert.equal(jsonA, jsonB);
  assert.equal(E.hashString(jsonA), E.hashString(jsonB));
  assert.ok(snapA.elapsed > 4.99, 'elapsed should track 600 fixed steps');
  assert.ok(snapA.player.x > E.START_X, 'scripted run should make progress');

  // A different seed produces a different world / snapshot
  const runC = E.createRun(54321);
  for (let i = 0; i < 600; i++) E.step(runC, scriptedInput(i), DT);
  const snapC = E.snapshot(runC);
  assert.notEqual(E.hashString(JSON.stringify(snapC)), E.hashString(jsonA));
});

// ---------------------------------------------------------------------------
test('14. Sanity: 600 steps produce no NaN/Infinity anywhere in snapshot', () => {
  const run = E.createRun(777);
  for (let i = 0; i < 600; i++) {
    const inp = {};
    inp.right = i < 500;
    if (i % 80 === 15 || i % 80 === 30) {
      inp.jump = true;
      inp.jumpPressed = true;
    } else if (i % 80 > 15 && i % 80 < 50) {
      inp.jump = true;
    }
    if (i % 97 === 40) {
      inp.dash = true;
      inp.dashPressed = true;
    }
    E.step(run, inp, DT);
  }
  const snap = E.snapshot(run);
  const seen = new Set();
  function walk(value, path) {
    if (typeof value === 'number') {
      assert.ok(Number.isFinite(value), `non-finite number at ${path}: ${value}`);
      return;
    }
    if (value && typeof value === 'object') {
      if (seen.has(value)) return;
      seen.add(value);
      for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
    }
  }
  walk(snap, 'snapshot');
  // JSON-serializable round trip
  const round = JSON.parse(JSON.stringify(snap));
  assert.deepEqual(round, snap);
  assert.ok(snap.player && typeof snap.player.x === 'number');
  assert.ok(Array.isArray(snap.enemies));
  assert.ok(Array.isArray(snap.pickups));
});

// ---------------------------------------------------------------------------
test('16. Enemy cleanup behind camera, difficulty ramp, non-stomp kill score', () => {
  const run = isolatedRun(16);
  run.platforms = [{ x: 0, y: E.FLOOR_Y, w: 6000, h: E.GROUND_H, kind: 'ground' }];
  run.nextChunkIndex = 1000;
  run.player.x = 3000;
  run.player.y = E.FLOOR_Y - E.PLAYER_H;
  run.player.grounded = true;
  run.player.lastSafeX = 3000;
  syncDistance(run);
  const camX = E.cameraXFor(run);
  assert.equal(camX, 3000 - E.CAMERA_ANCHOR_X);
  const behind = camX - E.ENEMY_CULL_BEHIND;
  const a = {
    id: 'behind',
    type: 'turret',
    x: behind - 5,
    y: E.FLOOR_Y - E.TURRET_H,
    w: E.TURRET_W,
    h: E.TURRET_H,
    hp: 1,
    fireTimer: 999,
    fireInterval: 2.2,
  };
  const b = {
    id: 'ahead',
    type: 'turret',
    x: behind + 40,
    y: E.FLOOR_Y - E.TURRET_H,
    w: E.TURRET_W,
    h: E.TURRET_H,
    hp: 1,
    fireTimer: 999,
    fireInterval: 2.2,
  };
  run.enemies = [a, b];
  E.step(run, {}, DT);
  assert.equal(run.enemies.some((e) => e.id === 'behind'), false, 'enemy behind camera-800 removed');
  assert.equal(run.enemies.some((e) => e.id === 'ahead'), true, 'enemy ahead kept');

  // non-stomp kill awards KILL_SCORE * combo and bumps combo
  const run2 = isolatedRun(16);
  run2.combo = 3;
  run2.score = 0;
  const dummy = {
    id: 'd',
    type: 'crawler',
    x: 900,
    y: 500,
    w: E.CRAWLER_W,
    h: E.CRAWLER_H,
    dir: 1,
    minX: 900,
    maxX: 1000,
    hp: 1,
  };
  const gain = E.killEnemy(run2, dummy, 'kill');
  assert.equal(gain, E.KILL_SCORE * 3);
  assert.equal(run2.score, E.KILL_SCORE * 3);
  assert.equal(run2.combo, 4);

  // difficulty ramps monotonically with chunk index and clamps to [0, 1]
  assert.equal(E.difficultyForChunk(0), 0);
  let prev = 0;
  for (let c = 1; c <= 60; c++) {
    const d = E.difficultyForChunk(c);
    assert.ok(d >= prev);
    assert.ok(d >= 0 && d <= 1);
    prev = d;
  }
  assert.equal(E.difficultyForChunk(60), 1);
});

// ---------------------------------------------------------------------------
test('15. Audio module imports cleanly and never throws without AudioContext', async () => {
  const audioMod = await import('../src/audio.js');
  const audio = audioMod.createAudio();
  const names = ['jump', 'doubleJump', 'dash', 'orb', 'stomp', 'hit', 'explosion', 'gameOver', 'levelUp'];
  for (const n of names) {
    assert.doesNotThrow(() => audio[n]());
    assert.doesNotThrow(() => audioMod.playSfx(audio, n));
  }
  assert.doesNotThrow(() => audio.unlock());
  assert.doesNotThrow(() => audio.setMuted(true));
  assert.equal(audio.isMuted(), true);
  assert.doesNotThrow(() => audio.jump());
  assert.doesNotThrow(() => audio.toggleMute());
  assert.equal(audio.isMuted(), false);
});
