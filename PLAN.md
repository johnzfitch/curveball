# Curveball WebGPU — build plan

Target: https://curveball.ns2.sh (static site). Source: this folder
(`Curveball.swf`, `decompiled/`, `swf-assets/`).

Goal: same game, same feel, 2026 graphics. Physics, paddle contact, ball arc and
enemy behaviour are ported 1:1 first. Difficulty and mechanics changes are
discussed last (Phase 6) and nothing in Phases 1-5 changes a gameplay number.

## 0. Status (2026-12-09)

**v1 is tagged `v1.0.0` on `main`** (2026-12-09): the game restored, with the
original physics, opponent and difficulty untouched. It is what
curveball.ns2.sh serves. Work after v1 (difficulty, opponent, visuals) is
beta and happens on the `beta` branch; `main` stays at v1 until a beta is
accepted.

**Phase 1 is done and passed the author's feel check.**

Built:
- Sim core (`web/src/sim`), a port of the decompiled scripts at a fixed 30 Hz.
- Classic Canvas2D renderer, mouse and touch input, HUD, title / game over /
  pause, local personal best, the five sounds with their padding trimmed, the
  licensed BankGothic web font. Run with `npm run dev` in `web/`.

Checked against the original SWF running in Ruffle 0.8.0, using a copy with
`trace()` injected (`web/test/ruffle.test.ts`, fixture alongside):
- Ball position and enemy position match tick for tick over a full flight out
  and back (75 ticks, four wall bounces, the enemy's chase and its return with
  spin) to within 1e-12.
- Clip order is newest-first: ball, ring, enemy, player.
- A new clip does not run its per-frame script on the frame it appears.
- The enemy paddle is loaded once per level and keeps its position between
  serves.
- `bounds` reports 301 x 201 at (25,25): court x 25..326, y 25..226, centre
  (175.5, 125.5). Paddles 60x40, ball 30, ring 301x201.
- Miss-to-next-ball timing (19 stopped frames, then the serve rewind).

Ruffle is an emulator, so this is "matches Ruffle", which is as close to Flash
Player as is practical now.

Not covered by the trace:
- Player-paddle contact and spin (the traced run had no mouse). The code path
  is the mirror of the enemy's, and the feel check covers it by hand.
- Whether the player paddle survives the rewind to "Level" (assumed yes).
- A serve click being handled before that frame's scripts (assumed yes).
- Flash stores clip positions in twips (1/20 px); the trace shows the ball clip
  truncated to that grid. The sim's hit boxes are not quantized, a difference
  of under 0.05 px at the edge of a paddle.

Exercised in a browser so far: title, start, mouse serve, rally, enemy return,
player miss, HUD. Written but not yet exercised by me: touch input, portrait
layout, pause, game over and personal best, level-clear flow, sound output.

Simulation result on the top levels: 18 hard-curving bots, both clip orders,
about 30,000 enemy returns per level: the enemy never missed at level 9 or 10
(it did at level 8). Bots are not exhaustive; Phase 6 decides what to do.

**Phase 3a has a first pass** (`web/src/render/gpu`): the whole scene is ray
cast in one fragment shader in the warped space described in section 1, so
every object lands on the original's screen position. Walls are lit by the
ball and both paddles, the ball is mirrored in the glossy walls, paddles are
glass with the original hit-zone flashes, HDR with bloom, tone map and a
little chromatic aberration. `C` switches between WebGPU and classic; without
WebGPU, or if setup fails, the classic renderer is used. Checked in desktop
Chrome only. Differences from the plan: edges are anti-aliased analytically in
the shader, so there is no MSAA; HDR canvas output is not done yet.

The look has since been tuned with the author (ball and light levels, hit
quadrant flash, haze removed, paddle reflections, ball power-up on serve).

Since added: a settings screen (start level 1-10, unlimited lives, sound,
graphics), a pause button for touch, "main menu" from pause, and a watchdog
that lowers drawing resolution if the WebGPU renderer runs below about 45 fps.
A game started above level 1 or with unlimited lives is a practice game and
does not count toward the personal best. Touch drag and tap-to-serve were
checked with synthetic touch events in desktop Chrome, not on a phone.

**Live at https://curveball.ns2.sh since 2026-12-09** (Phase 5 done). Checked
on the live site in desktop Chrome: WebGPU renderer in use, font and sounds
load, no Content-Security-Policy violations. A full game through to game over
and a saved personal best was checked on the production build. HDR output is
a settings toggle, off by default; it has not been seen on an HDR display.

Still open: real phones (touch, portrait, iPhone audio, frame rate), desktop
Firefox, and the HDR look. Then Phase 6, the difficulty and mechanics review
with the author, using the original numbers until then. Measurements for it,
from a bot that follows the ball and swipes at a set paddle speed as it
arrives (opponent misses per player hit, serves included; 300,000 ticks per
cell). The bot itself missed up to 3% of balls at levels 7-10 when swiping:

| Level | no swipe | 4 px/tick | 8 px/tick | 16 px/tick |
|---|---|---|---|---|
| 1 | 0% | 24.5% | 36.8% | 32.2% |
| 2 | 0% | 13.5% | 33.0% | 30.7% |
| 3 | 0% | 12.0% | 35.9% | 29.7% |
| 4 | 0% | 11.7% | 30.5% | 28.5% |
| 5 | 0% | 10.9% | 21.2% | 28.0% |
| 6 | 0% | 8.9% | 13.9% | 22.1% |
| 7 | 9.1% | 7.7% | 9.9% | 17.4% |
| 8 | 1.2% | 2.6% | 1.8% | 6.7% |
| 9 | 0% | 0% | 0% | 0% |
| 10 | 0% | 0% | 0% | 0% |

The bot is one fixed style of play, so these show the shape of the ramp, not
what a person can do: a steady decline to level 8, then a wall at 9 and 10
where the opponent never missed. After go-live: the server leaderboard.

## 1. What "the feel" is, and how the port keeps it

These five decisions carry the feel. Each one is a place where an obvious
modern implementation would quietly change the game.

1. **Fixed 30 Hz simulation, interpolated rendering.** Every constant in the
   scripts is per-frame at 30 fps: the paddle's 1/1.5 chase, spin taken from the
   paddle's per-frame delta, the 1.004 curve decay, Z speed per frame, the
   11-frame bonus tick. The sim runs in whole 30 Hz ticks from an accumulator;
   the renderer draws at display rate (60/120 Hz) by interpolating between the
   last two sim states. Stepping the sim at display rate would change spin and
   arc on every monitor.
2. **Sim stays in original stage units.** Court 300x200 at (25,25), depth 75,
   paddles 60x40, ball 30 (shape bounds read from the SWF). The court the
   scripts see is taken as 301x201 (x 25..326, y 25..226), because Flash's
   `_width` counts the 1 px stroke; a runtime reading in Phase 0 confirms it. Pointer and touch input are converted to 350x250 stage coordinates
   *before* the paddle chase, so spin (`paddleSpeed / curveAmount`) does not
   depend on screen size or DPI.
3. **The arctangent projection is kept.** `scale(z) = (90 - atan(z/31.066017) in
   degrees) / 90` is not a pinhole camera, so a normal perspective camera would
   make the ball appear to accelerate differently in depth. The sim keeps z
   linear. The renderer places everything at a warped depth
   `z' = f * (1/scale(z) - 1)`, which under a real perspective camera with focal
   length `f` lands every object on exactly the original screen position and
   size, while the scene is still true 3D for lighting, reflections and
   reflections. The tunnel rings are placed through the same warp.
4. **Collision is ported literally.** The original uses Flash's bounding-box
   `hitTest` between the *projected* ball and paddle clips, evaluated before the
   ball's clip is updated for the current frame (so against the ball's
   previous-frame screen box). That is a box-vs-box test, more generous than a
   circle, and one frame late. Both are part of how hits feel at the edge of
   the paddle, so both are reproduced, then listed in Phase 6 as things to keep
   or change deliberately.
5. **Order of operations inside a tick is ported exactly** from `ball.as`:
   `speed += curve` -> move (`y` is inverted: `pos.y -= speed.y`) -> decay curve
   -> wall bounce (curve on that axis / 1.2) -> paddle test. Details that are easy
   to lose: lateral velocity is never reset on a paddle hit (only the curve is
   replaced); the serve injects +/-0.01 curve toward court centre; player spin is
   `(-pSpeedX, +pSpeedY)/curveAmount`, enemy spin is `(+eSpeedX, -eSpeedY)/curveAmount`;
   the AI chases with `1/skillFactor` while `ballDirZ > 0` and returns to centre
   with 1/15 otherwise.

**One thing I could not settle from the files:** the order in which the four
clips run `enterFrame` each frame (ball depth 20, enemy paddle 13, ring 11,
player paddle 43). It decides whether the ball reads this frame's or last
frame's paddle speed and position. Phase 0 settles it by observation, not by
guessing: the SWF has no trace calls, so a copy gets traces injected with a
decompiler (JPEXS) and is run in Ruffle. (It does not decide whether level 10
is beatable: in simulation the enemy never misses there under either order.
See Status.)

## 2. Architecture

```
web/
  src/sim/        pure TypeScript, no DOM. State + step(state, input) at 30 Hz.
                  Level tables are data, not code.
  src/input/      mouse, touch, keyboard -> stage-unit target + serve events
  src/render/gpu/ WebGPU renderer (WGSL)
  src/render/classic/  Canvas2D renderer that draws the original vector look
  src/audio/      Web Audio, the five original samples
  src/ui/         menus, HUD, state machine (Start, Level, Serve, GameOver...)
  test/           sim unit tests + recorded-input replay tests
```

- **TypeScript + Vite, raw WebGPU, no engine.** The scene is one tunnel, two
  paddles and one ball. A library (three.js WebGPU, Babylon) would
  add megabytes and hide the parts worth showing off. Recommendation: raw.
- **Classic Canvas2D renderer** does three jobs: it is the fallback where WebGPU
  is unavailable, it is the check that the sim matches the original (compare
  against `swf-assets/frames/*.png` and against Ruffle side by side), and it is
  a nice "2002 mode" toggle.
- **Deterministic input recording.** The sim takes only (target x, target y,
  serve pressed) per tick, so a game is a short replayable log. Used for tests
  now; usable later for a cheat-resistant leaderboard (server re-runs the log).
  `Math.atan` is not guaranteed bit-identical across JS engines and the hit
  test depends on it, so the sim uses its own fixed `atan` and inputs are
  quantized. Cheap now, painful to retrofit.

## 3. Phases

### Phase 0 — Reference and setup
- `git init` this folder; original files stay untouched under their current paths.
- Run `Curveball.swf` in Ruffle locally as the reference. Using a
  trace-instrumented copy, settle the clip `enterFrame` order and read the
  runtime bounds of `bounds`, both paddles and the ball.
- Check on serve #2 whether the enemy paddle's `load` fires again. It is placed
  on frame 91 and the ball and ring on frame 92, so the rewind to "Serve" may
  keep the enemy paddle (and its position) while re-creating the ball. This
  decides whether the enemy starts each serve centred.
- Tunnel rings need no measuring: `shapes/6.svg` has 9 rectangles at even depths
  `z = k*75/8` (widths 300, 244, 196.3, 159.5, ... 75, matching `300*scale(z)`).
  The court *art* is 300x200; the court the scripts compute with is 301x201.
- The exported `swf-assets/frames/*.png` are not a visual reference: the
  exporter does not run the sprites' `stop()` calls, so they show paddles
  mid-flash and the ball in its miss colour. Ruffle recordings are the reference. Record a few reference clips (straight serve, hard curve,
  wall bounce, AI miss at level 1) for side-by-side comparison.
- Extract the vector art from `swf-assets/shapes/*.svg` for the classic renderer
  and as the design basis for the 3D versions.

### Phase 1 — Sim core, 1:1
- Port `main_timeline.as`, `ball.as`, `user_paddle.as`, `enemy_paddle.as`,
  `depth_ring.as` into `src/sim` with the original constants and the original
  level arrays (`levelSpeed`, `levelSkillFactor`, `levelCurve`).
- Scoring exactly as original: hit 100 (-10), accuracy 100 (-10), super curve
  150 (-15), curve 50 (-5), all reset on a player miss or new level; speed bonus
  3000, -25 every 11 moving frames; 5 player lives, 3 enemy lives per level.
- Pacing, which is also feel: the Level banner (frames 45-90), the serve lead-in
  (91-96), the 20-frame miss flash before the next serve, the 60-frame bonus
  banner. And the clip lifecycle: the ball is re-created on every serve and
  reads speed and curve then; the player paddle persists through a level; the
  enemy paddle's lifecycle is whatever Phase 0 finds.
- Serve details from `ball.as` `mouseDown`: it uses the paddle position and
  speed cached by the ball's last `enterFrame`; it awards accuracy and curve
  bonuses but no hit score; the ball is live from the frame it appears, not
  from the timeline's `stop()`. It also does not check `ballStop`, so clicking
  on the stopped ball during the 20-frame miss animation pays serve bonuses.
  Phase 1 reproduces that; Phase 6 lists it as a bug to fix.
- The only deviation allowed in this phase: level 11+ must not read `undefined`
  (the original goes NaN there). Temporary rule: clamp to level 10's
  row. The real answer is a Phase 6 decision.
- Tests: hand-computed traces for serve, curve decay, wall bounce, both paddle
  contacts, all bonus thresholds, bonus countdown; replay tests from recorded
  input.
- Classic renderer + mouse input, enough to play it and compare with Ruffle.
- **Exit check:** played side by side with the SWF, the same mouse motion gives
  the same arc. You judge this one; it is the point of the project.

### Phase 2 — Input, layout, UI, audio
- **Desktop:** absolute mouse, as original. Click to serve (paddle must overlap
  the ball, as original).
- **Touch:** recommended scheme is *relative drag anywhere on screen*
  (trackpad style): the paddle target moves by the finger's delta, scaled so the
  court is crossed in about 60% of the screen width. Reasons: an absolute
  touch teleports the target on touch-down, which hands out a huge paddle delta
  and a free Super Curve; and a finger on the paddle hides the paddle and the
  ball. Tap (touch without movement) serves, and so does a second-finger tap
  while the first finger is dragging. The second is needed because serve spin
  comes from paddle speed on the serve frame; with tap-only, touch players
  could never curve a serve. The spin pipeline is unchanged
  because the delta still goes through the same stage-unit paddle chase.
  Alternative to try in Phase 6 if relative feels wrong: absolute with the
  paddle offset above the finger and the touch-down jump excluded from spin.
- **Layout:** court keeps its 3:2 aspect, letterboxed, HUD in the margins.
  Landscape is the natural fit on phones; portrait is supported with the court
  across the top and the lower part of the screen as the drag area.
  `touch-action: none`, no pull-to-refresh, no double-tap zoom, safe-area
  insets, fullscreen button, pause on tab hide / orientation change.
- **Latency:** plain interpolation draws one tick (33 ms) behind, which Flash
  did not. The player paddle is therefore judged in the Phase 1 feel check, not
  left to Phase 6: if it feels floaty, the *drawn* paddle follows the pointer
  ahead of the sim while the sim's paddle is unchanged. Interpolation snaps on
  serve resets and level changes so the ball never streaks back to centre.
- **Keyboard / gamepad:** not in the original; optional, low priority.
- **UI flow** as original: Start -> Level banner -> Serve -> rally -> Game Over,
  plus pause and settings (quality, sound, classic mode).
- **Audio:** the five original samples through Web Audio, unlocked on first
  gesture. Each MP3 carries 1661 samples (151 ms at 11025 Hz) of encoder
  padding that Flash skipped (`seek_samples` in `metadata.json`); they are
  decoded and trimmed at build time, otherwise every bounce sounds late. Then
  panned by ball x and slightly pitched by ball speed. New music or
  ambience is optional and off by default.

### Phase 3 — WebGPU renderer
**Rule for every visual (author, 2026-12-09):** nothing that pulls the eye
off the ball. No curve trail, no particles or sparks, no ripples, no screen
shake, no sudden flashes, no separate bonus effects: a jolt anywhere on
screen, especially in peripheral vision, breaks the player's tracking of the
ball. Only subtle, steady effects. The effects in the current build (hit-zone
flashes, the ball powering up on the serve, soft wall light and reflections)
have been play-tested by the author and stay as they are. The former Phase 3b
(particles, wall ripples, curve trail) is dropped.

Keep the identity: black void, green wire tunnel, translucent blue and red
paddles with the white hit-zone flashes, the depth ring tracking the ball.

- **HDR pipeline:** render to `rgba16float`, thresholded bloom (only the neon
  glows, so a large lit area cannot fog the frame), filmic tone map; HDR
  canvas output (`toneMapping: extended`) on displays that have it.
- **The ball as a light source:** it softly lights the walls and is mirrored
  in them as it travels, which also makes depth easier to read than the
  original. It waits at 75% and powers up to full on the serve.
- **Glass paddles:** refraction of the scene behind, fresnel rim, the original
  five hit zones as light flashes at the contact point.
- **Finish:** edges anti-aliased in the shader, slight chromatic aberration.
  No screen shake. Optional,
  small, toggleable parallax from pointer/gyro, done as an off-axis frustum
  anchored at the player plane so the paddle stays locked to the pointer and
  only deeper geometry shifts.
- **HDR output is feature-detected.** Where the HDR canvas configuration is
  refused, output is the preferred SDR format with the internal HDR target and
  tone map unchanged.
- **Ball vs. flat planes.** A real sphere of radius 15 pokes through the paddle
  planes at contact and through the warped depth unevenly (the warp stretches
  about 2.3x more at the back than the front). The paddles are drawn slightly
  offset with compensating scale, the focal length is chosen to keep the sphere
  from bulging at z = 0, and light falloff is computed in
  sim depth, not warped depth.

Nothing in the renderer feeds back into the sim.

### Phase 4 — Performance, tiers, fallback
- Quality tiers (bloom resolution, render
  scale): initial tier from adapter limits, DPR and a mobile heuristic, then
  adjusted from rolling frame times. No startup benchmark; phone GPUs are
  clocked down for the first frames and get misjudged. Adjustable in settings.
- Capability handling: `navigator.gpu` missing, adapter request failing,
  shader or pipeline creation failing (checked with error scopes), or device
  lost -> classic Canvas2D renderer with a one-line notice. Support as
  looked up today: Chrome/Edge desktop, Chrome for Android (Android 12+),
  Safari on iOS/iPadOS/macOS 26, Firefox on Windows and Apple Silicon Macs are
  on; Firefox for Android is still off by default. To be re-checked at build
  time on real devices rather than trusted from a table.
- Test matrix: desktop Chrome and Firefox, an iPhone, an Android phone, at 60 and
  120 Hz. Battery and thermal check on phones.

### Phase 5 — Deploy to curveball.ns2.sh
- DNS already resolves; the host needs a static vhost, TLS, security headers
  and a Content-Security-Policy (self only; no third-party requests at all),
  `encode zstd gzip`, long cache for hashed assets.
- Site deploy: `vite build` locally; upload the new hashed assets first, then
  `index.html` (uncached), then prune old assets, so no visitor gets a 404
  mid-deploy. Shaders are inlined at build time so the CSP needs no exceptions.
- Server-side steps are kept in a local, untracked note.

### Phase 6 — Mechanics and difficulty review (last, together)
A discussion, not a done deal. I bring measurements and proposals; you decide.
Level tables are data, so trying a curve is a one-line change and a reload.

Things to bring to that discussion:

- **The ramp.** Original: speed 2.00 -> 4.66 in steps of 0.33 then a jump to
  6.00; AI lag divisor 17 -> 1; curve divisor 25 -> 10 by level 7. You want it
  slower. Candidate shapes: stretch the same curve over more levels (e.g. 15-20),
  or keep 10 levels with gentler slopes, or separate the three ramps so speed
  rises early and AI skill late. I will simulate AI miss probability per level
  for each candidate so the choice is made on numbers plus play-testing.
- **Level 10 looks unwinnable** (my reading of the code, to be confirmed by
  simulation). `skillFactor = 1` makes the enemy paddle sit exactly on the ball
  every frame. Keep it as the wall, or give the
  last level a divisor slightly above 1?
- **After the last level.** The original runs off the end of the arrays. Options:
  a win screen, or an endless mode with an asymptotic formula.
- **Quirks, keep or fix, one by one:** previous-frame hit test; box (not
  circle) collision; lateral velocity carrying through paddle hits; curve bonus
  thresholds being much easier at high levels because `curveAmount` shrinks;
  player lives not refilling between levels; bonus values and decay; serve
  bonuses payable by clicking during the miss animation.
- **Touch tuning:** relative-drag gain, whether touch needs its own curve
  scaling to be fair against mouse.

## 4. Decisions (settled 2026-12-09)

| # | Question | Decision |
|---|---|---|
| 1 | High scores | Local personal best first. Then a simple server leaderboard as its own step (after go-live), verified by replaying the input log server-side. |
| 2 | Font | BankGothic BT Medium, self-hosted; the author holds a web licence. |
| 3 | Engine | Raw WebGPU + WGSL. |
| 4 | No-WebGPU browsers | Classic Canvas2D mode. |
| 5 | Touch scheme | Relative drag; tap or second-finger tap serves. |
| 6 | Music | None. Original five sounds only. |
| 7 | Sound effects | The author's own work; the originals are used (padding trimmed). |

## 5. Order of work

Phase 0 -> 1 (playable classic port, feel check with you) -> 2 -> 3 -> 4 -> 5
(live) -> 6 (difficulty and mechanics, then redeploy). The site can go live
after Phase 2 in classic mode if you want it up early; the WebGPU renderer
then lands as an update.
