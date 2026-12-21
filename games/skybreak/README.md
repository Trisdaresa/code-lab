# SKYBREAK

A self-contained, neon side-scrolling action runner-platformer built with vanilla HTML5 Canvas 2D and ES modules. No third-party libraries, no external assets, no network requests, no build step.

Run forever to the right across procedurally generated skyway chunks, double-jump and air-dash over gaps, stomp crawlers, dodge diving flyers and turret fire, and chain energy orbs and kills into an x8 combo multiplier.

## How to run

Recommended (serves ES modules over HTTP):

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

You can also open `index.html` directly via `file://` (e.g. `xdg-open index.html`), though most modern browsers block `<script type="module">` imports from `file://` because of CORS. If your browser refuses `file://`, use the local HTTP server above.

### Automation / query parameters

- `?seed=123` — deterministic world seed (numeric or string)
- `?autostart=1` — skip the title screen and start immediately
- `?mute=1` — start muted
- `?test=1` — skip the `requestAnimationFrame` loop so automated checks can step manually

When bootstrapped, `window.__ready` is `true` and the test hook is exposed:

```js
window.__game = {
  start(seed, { autostart: true, mute: true }), // also accepts start({ seed, autostart, mute })
  step(dt, { left, right, jump, jumpPressed, dash, dashPressed }), // fixed 1/120s steps, returns snapshot
  snapshot(), // JSON-serializable run snapshot
  engine,     // the entire src/engine.js module namespace
};
```

`snapshot()` returns `{ seed, state, elapsed, score, distance, meters, health, maxHealth, combo, comboTimer, player: { x, y, vx, vy, grounded, dashes, facing, jumpsLeft, dashTimer, dashCooldown, invulnTimer, coyoteTimer, jumpBuffer }, enemies, pickups, projectiles, hazards }`. `distance` is best-ever horizontal pixels travelled from the spawn point; `meters = floor(distance / 32)`.

## Controls

| Action | Keys |
| --- | --- |
| Move left / right | `A` / `D` or `←` / `→` |
| Jump / double jump (hold for height, release early to cut) | `Space`, `W`, `↑`, `Enter` |
| Air dash (also works on ground; horizontal only) | `Shift`, `X`, `K` |
| Pause / resume | `P` or `Esc` |
| Restart run | `R` (on pause / game over) |
| Mute / unmute | `M` |
| Start game | `Enter` or `Space` on the title screen |

Game keys call `preventDefault()` to stop page scrolling. Losing window focus or hiding the tab auto-pauses a running game.

## Mechanics

### Player

- Body 24×40 px, gravity 2200 px/s², run speed 340 px/s with quick ground acceleration/deceleration.
- Variable-height jump: releasing the jump key while rising cuts upward velocity from 760 to 300 px/s.
- Two jumps per airtime (ground jump + one air jump; double-jump velocity 700 px/s). Landing resets jumps.
- Coyote time 0.09 s (a jump pressed just after walking off a ledge uses the full ground jump) and jump buffer 0.12 s (a jump pressed shortly before landing fires on touchdown).
- Air dash: 0.16 s at 980 px/s, horizontal only (gravity suspended during the dash), 0.45 s cooldown starting at dash start. One air dash charge, reset on landing and on energy-orb pickup. Dashing on the ground is allowed and the charge resets each grounded step.
- Solid AABB collision against platform rectangles, resolving X then Y with sub-stepping (never tunnels even at high speed).
- 3 hearts (max 3), 1.2 s of invulnerability frames after damage, and knockback. Contact with enemies, hazards, and turret projectiles costs 1 heart. Invulnerability blocks further damage (and a visible shield ring blinks while active).
- Falling below `FLOOR_Y + 400` is a pit fall: costs 1 heart, respawns at the last grounded safe position with i-frames, and plays the hit sound. At 0 hearts the run ends.
- Stomping (falling onto an enemy) deals damage without hurting the player and bounces the player upward. A crawler or flyer dies to one stomp; a turret has 2 HP and needs two stomps.

### Enemies

- **Crawler** (1 HP): patrols its platform at 90 px/s, reversing at the platform's patrol bounds (edges) and at walls/other platforms.
- **Flyer** (1 HP): hovers in a sine wave around an anchor; when the player is within 320 px and its cooldown is clear, dives toward the player at 320 px/s. After a dive it returns to its anchor and waits 2 s before it can dive again.
- **Turret** (2 HP): stationary; fires an aimed projectile (420 px/s, 4 s lifetime) toward the player whenever the player is within 700 px and its fire timer is ready. Fires every 2.2 s at low difficulty, ramping down to 1.1 s at high difficulty.
- Contact or projectile damage: 1 heart, i-frames, knockback.
- Enemies far behind the action (`x < camera.x - 800`) are culled.

### Pickups, scoring, and combo

- **Energy orb**: awards `50 × current combo`, then increments combo by 1 (capped at ×8) and restarts the 3 s combo timer. Refills the air dash.
- **Combo**: multiplicative x1 → x2 → … → x8 steps. The current combo multiplies the award for the pickup/kill that triggers it, then combo increases. When `comboTimer` (3 s) expires, combo decays back to ×1. The HUD shows the current multiplier and the decaying timer bar.
- **Stomp kill**: awards `250 × current combo` (the scoring section's `stomp +250 * combo` rule). A small upward bounce, no player damage.
- **Non-stomp kill**: awards `150 × current combo`.
- Kills have a 40% chance to drop an energy orb.
- **Distance score**: +1 point per 10 px of best-ever distance travelled from the spawn point. HUD distance is displayed in meters (1 m = 32 px).
- **Health pickup** (rare): +1 heart, capped at 3.
- Score is deterministic for a given seed and input sequence (only the cosmetic renderer uses non-seeded randomness).

### World generation

- 32 px tiles; 24-tile (768 px) chunks generated ahead of the camera as needed by `generateChunk(seed, chunkIndex, difficulty)`.
- Returns `{ platforms, enemies, pickups, hazards, decorations }`; plain JSON-like data and deterministic for the same seed + index (+ difficulty).
- Chunk 0 is a flat, enemy-free, hazard-free starting platform. Nothing spawns before world `x = 400`; pickups float on jump arcs.
- Difficulty (`difficultyForChunk(index) = clamp(index / 30, 0, 1)`) ramps gap frequency/width, enemy density, and turret fire rate (2.2 s → 1.1 s), capped at sane limits.
- Gaps are at most 5 tiles (160 px). The theoretical max double-jump reach at run speed is ≈451 px; `MAX_GAP_PX = min(160, floor(451 - 120 safety margin)) = 160`. Every generated gap is verified against this across 200 seeds × 60 chunks in the test suite.
- Decorations are purely visual: seeded parallax silhouette layers (far mountains at 0.1, mid skyline at 0.3, near pillars at 0.6), stars, dust motes, plus world-aligned decorative towers/arches/antennas.

### Presentation

- 1280×720 logical canvas, letterboxed and DPR-scaled to any window size.
- Smooth follow camera with facing/velocity look-ahead, clamped vertical drift, and screen shake on hits, stomps, kills, and game over.
- Procedural visuals: gradient sky, neon moon, stars, parallax ridges/skyline/pillars, tile slabs with neon edges, floating platforms, glowing pickups and projectiles, three distinct geometric enemy designs, and a geometric player character with visor, animated scarf, run cycle, squash/stretch, dash afterimages, dust/spark/ring/explosion particles, score popups, hit flash, and a vignette.
- HUD: hearts, score, distance in meters + best score, combo multiplier with decay bar, dash cooldown/readiness bar, mute indicator.
- Screens: animated title with controls, pause overlay, game-over overlay with final score, distance, and best score persisted in `localStorage` (`skybreak.best`).
- WebAudio SFX synthesized entirely with oscillators and noise buffers: jump, double jump, dash, orb, stomp, hit, explosion, game over, level-up (sector banners every 10 chunks). All audio methods are safe no-ops without an AudioContext and when muted.
- Fixed-timestep simulation: 1/120 s physics accumulator, clamped to at most 5 steps per animation frame.

## Architecture map

```
index.html              Full-window canvas + module entry (zero external assets)
style.css               Dark neon page shell, no scrollbars, full-window canvas
package.json            { "type": "module", "private": true } + npm test script
src/
  engine.js             Pure, DOM-free simulation (importable in Node):
                        seeded RNG (mulberry32 + hashString), all tuning constants,
                        procedural chunk generator, AABB physics + collision,
                        player controller, enemy AI, projectiles, pickups,
                        damage/i-frames, combo/score, snapshot
  audio.js              WebAudio synthesized SFX (no files, never throws)
  main.js               Canvas 2D renderer, parallax/particles/camera/HUD/menus,
                        keyboard input, fixed-timestep rAF loop, window.__game hook
test/
  engine.test.mjs       node:test suite for the pure engine + audio safety
README.md               This file
```

## Tests

```bash
node --test test/engine.test.mjs
```

(Also available as `npm test`.) Syntax-check the modules with:

```bash
for f in src/*.js; do node --check "$f"; done
```

The suite covers RNG determinism/range; chunk determinism and gap feasibility over 200 seeds × 60 chunks; spawn safety and flat chunk 0; landing/tunneling/wall resolution; jump mechanics (variable height, double jump, coyote, buffer, no triple jump); dash speed/distance/refills/cooldown; crawler patrol reversal at edges and walls; flyer dive/return/cooldown; turret range/interval/projectile/i-frames; stomp vs side contact; orb scoring, combo decay, dash refill, health cap; pit cost/respawn/game over; 600-step determinism; NaN/Infinity sanity; enemy culling/difficulty ramp/non-stomp kill score; and AudioContext-free audio safety.

## Spec resolutions / notes

- The spec lists a stomp value of `+150` in the player-controller section and `stomp +250 * combo` in the scoring section. SKYBREAK implements the scoring section: stomps award `250 × combo`, other kills award `150 × combo`.
- Combo awards multiply by the current combo first, then increment the combo (so the first orb is worth 50 × 1 = 50 and leaves combo at ×2); the multiplier caps at ×8 and decays to ×1 after 3 s. This order is covered by tests.
- Because ES modules are used with no build step, `file://` support depends on the browser's module CORS policy; `python3 -m http.server 8000` is the recommended way to play.
