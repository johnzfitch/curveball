# Curveball WebGPU — build plan

Target: https://curveball.ns2.sh (static site). Source: this folder
(`Curveball.swf`, `decompiled/`, `swf-assets/`).

Goal: same game, same feel, 2026 graphics. Physics, paddle contact, ball arc and
enemy behaviour are ported 1:1 first. Difficulty and mechanics changes are
discussed last (Phase 6) and nothing in Phases 1-5 changes a gameplay number.

## 0. Status (2026-12-09)

**v1 is tagged on `main`** (`v1.0.0` on 2026-12-09, then `v1.0.1`, which adds
only the paddle's glass rim): the game restored, with the
original physics, opponent and difficulty untouched. It is what
curveball.ns2.sh serves. Work after v1 (difficulty, opponent, visuals) is
beta and happens on the `beta` branch; `main` stays at v1 until a beta is
accepted. Section 6 has the timeline and the reasons.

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

The author has since played it on a phone and reported that it feels good
(touch drag gain then raised 20%, to 1.68), and has seen the HDR look and
found it unimpressive (see section 6).

Still open: desktop Firefox, and on phones the things the author did not
report on (portrait layout, iPhone audio, frame rate). Then Phase 6, the difficulty and mechanics review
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

## 6. Timeline and reasoning: v1 and what follows

Everything below happened on 2026-12-09 unless a later entry says otherwise.

### What v1 is

`v1.0.0` (commit `a21cbc6`, on `main`) is the game restored: the 1:1 sim port,
the WebGPU renderer with the look the author tuned by play, the classic
fallback, settings and practice options, touch input, and the site live. No
gameplay number differs from the original. The author called it "the game
restored without any changes to the AI/Difficulty" and asked for it to be
marked as the end of v1 before any of that is touched.

Why mark it: Phase 6 changes how the game plays. A fixed, tagged, deployed
original means a beta can always be compared against it, and the live site
can be put back to it by rebuilding the tag.

### Branch rule

- `main` stays at v1 until the author accepts a beta.
- All new work is beta/testing work and goes on `beta`.
- The live site serves the v1 build. Nothing from `beta` is deployed to
  curveball.ns2.sh unless the author says so.

### Order of events

1. Sim port, verified against Ruffle; classic renderer; author's feel check.
2. WebGPU renderer, then several rounds of tuning with the author: ball and
   light levels, haze removed, hit-quadrant flash, paddle reflections.
3. Ball power-up on serve: the waiting ball sits at 75% lit and the first hit
   brings it to full. Full dark before the serve was tried first and felt out
   of place. The ball's own surface brightness was put back to its original
   value at the author's request.
4. Effects rule set by the author: no curve trail, no sparks, flashes, shake
   or ripples. A sudden event in peripheral vision breaks ball tracking. Only
   subtle effects that do not pull the eye are allowed; the existing ones are
   play-tested and stay. The planned effects phase (3b) was dropped for this
   reason.
5. Settings: start level, unlimited lives (both make a practice game that
   does not count for the personal best), sound, graphics, HDR toggle.
6. Deployed to curveball.ns2.sh.
7. Author's phone test: feels good. Touch drag gain raised 20% (1.4 to 1.68),
   "like turning up the mouse DPI".
8. Author's verdict on HDR: it raises brightness and adds nothing to the
   atmosphere. The toggle is still in v1; removing it was offered and is
   undecided.
9. Author asked for a real WebGPU showcase that keeps the essence of the
   game. Two attempts, neither in v1:
   - Ray-traced reflections of the tunnel in the walls. Sharp, they read as
     extra grid lines; blurred, they became a flat green wash, the kind of
     brightness the author had already rejected. Reverted.
   - A bevelled, refracting glass rim on the player's paddle. My own view
     was that it is barely visible at normal size and that lines running
     along the rim make small hooked shapes; the author later saw it and
     liked it (entry 14).
10. v1 tagged, `beta` branched from it, both pushed.
11. Tried and abandoned: vibration when the ball meets the player's paddle
    (the author's idea for the showcase). All of its code has been removed.
    - Android (Chromium) has the Vibration API and that path worked in a
      stubbed browser test.
    - iPhone has no vibration API. The workarounds found online (the tick of
      a hidden switch control, fired by script, by a tap, or by a finger
      dragged across it) were built and put on the beta.
    - The author tested the beta on their phone (which phone was not
      recorded) and it did not vibrate; they judged the online tips
      outdated and dropped the idea.
    - WebGPU is no route: it reaches the graphics chip only.
    - The only way to real haptics on an iPhone is a native app wrapper,
      which is a separate project and not planned.
    - Learned on the way: the original has one mouse-press handler
      (`ball.as`, `mouseDown`) and it only acts while the ball is waiting
      (`mySpeed.z == 0`). A tap during a rally does nothing to the ball, in
      the original or in the port.
    Do not reopen this without a new, verified way to vibrate an iPhone from
    a web page.
12. Beta gets its own address: `curveball.ns2.sh/beta/`, built with
    `vite build --base=/beta/` (in Git Bash prefix `MSYS_NO_PATHCONV=1`).
    A "beta version" row in settings, in the beta build only, leads back to
    the stable site. Beta keeps its own personal best
    (`curveball.beta.best`). With vibration removed, the beta build is v1
    plus this row and nothing else.
13. Author's decision: the stable site stays tied to `main` and does not get
    the "beta version" row; beta is reached by typing `/beta/`. Reason: the
    stable site is the reference for a later feel test, in which the author
    plays the normal game on stable and on beta to confirm they play
    identically, in case new beta code affects it in some subtle way. So
    `main` and the root site must not change while beta work goes on.
    The author also gave a standing OK to commit to `beta` as work lands,
    and then for pushes to follow automatically.
14. Glass rim accepted. The author saw the bevelled, refracting rim on the
    player's paddle, liked it, and asked for it in both builds. It went to
    `beta` and, as the one exception to entry 13, to `main` as `v1.0.1`
    (the only difference from `v1.0.0` is `scene.wgsl`; no gameplay code).
    Both sites were rebuilt and uploaded. The stable reference for the feel
    test is now `v1.0.1`.
15. Working rule from the author: don't get bogged down asking about small
    decisions like these; make them and report.

### Open after v1 (all on `beta`)

- **Showcase direction, undecided.** What WebGPU does that nothing else does
  well is large moving simulation (particles, fluid), which the effects rule
  excludes during a rally. The proposal put to the author: keep play exactly
  as clean as v1 and put the showcase where there is no ball to track (title
  screen, level intro, game over). No answer yet.
- **Phase 6, difficulty and opponent.** The author chose to settle the
  visuals question before starting it. Decisions that are the author's: the
  ramp shape, the opponent never missing at levels 9 and 10, and what happens
  after the last level. The measurement table in section 0 is the starting
  data.
- HDR toggle: keep or remove.
- Leaderboard (decision 1 in section 4), not started.
- Dependabot PR #1 on GitHub bumps the test tooling (vitest and its
  dependencies); the alerts concern development packages only, nothing that
  ships to the site.

## 7. Difficulty review (Phase 6), started 2026-12-09

### What the author wants
- Twelve levels, plus a secret level reached by score (to be designed later).
- The original gets hard too quickly after level 7: 8 is barely possible, 9
  and 10 are impossible because the opponent never misses.
- The author brought an analysis done with Gemini. Its claims were checked on
  the sim; its numbers were not taken on trust.

### Gemini's four claims, checked
`web/tools/difficulty.ts` runs one bot over every level row on the real sim
(`npx vite-node tools/report.ts`). The bot tracks perfectly and sweeps the
paddle through the ball at a set speed in a random direction; its numbers
compare rows with each other and are not a person's win chances.

1. *The opponent's tracking ramps hyperbolically.* True by arithmetic: it
   closes 1/skillFactor of the gap per tick, and 17, 14, 11, 9, 7, 5, 3.5,
   2.75, 2, 1 gives small steps early and large ones late.
2. *The opponent's lag drops under the paddle's reach at levels 7-8.*
   Confirmed in effect: opponent misses per player contact at a 16 px/tick
   swipe go 21% (level 6), 10% (7), 0.5% (8), 0% (9, 10).
3. *The player's curve stops scaling at level 7.* Confirmed. curveAmount x
   speed^2 sets how far a given swipe bends the ball over a flight: 100, 122,
   142, 158, 166, 167, 160 for levels 1-7, then 187, 217, 360. The same swipe
   bends the ball about half as far at level 10 as at level 7.
4. *The opponent's own return curve explodes.* Confirmed: mean return curve
   0.49 (level 6), 0.99 (7), 1.16 (8), 1.28 (9), 1.61 (10).

Not reproduced: Gemini's miss rates (67% at level 1, 40% at level 6) and its
proposed 15-level ramp. On this sim its ramp's last level is about as tight
as the original's 7-8, and the opponent's return curve reaches 2.35, nearly
double the original level 8's. Its ramp also speeds up the early levels,
which nobody asked for.

### What was taken from it
The three levers are right and are used to make the rows:
- pace: ball speed v;
- bend: curveAmount x v^2 (held constant, the swipe-to-arc mapping never
  changes);
- opponent lag: skillFactor x v (how far down the tunnel it trails).

### Beta table, first try (candidate C): too soft
Rows 7-12 eased the opponent's lag from 18.3 to 14.5 with speed up to 4.6,
putting level 12 a little above the original level 7 (opponent misses 7% of
contacts at swipe 16). The author played it to level 19 (past 12 the last
row repeats), so the top was far too easy. Lesson for reading the bot: a row
where it scores 7-10% is comfortable for the author; 0.5% (original level 8)
is "barely possible"; 0% is impossible. The useful range is narrow.

### Author's target for level 12
"Level 12 should feel like if the original level 9 were beatable only 5% of
the time."

### Beta table now (candidate E), on /beta/
`BETA_LEVELS` in `web/src/sim/config.ts`, as literal rows. Rows 1-6 are the
original's. Level 12 has the original level 9's ball speed (4.66) and its
opponent return curve (1.28 measured on both), with the opponent about as
tight as the original level 8 (found with `tools/scan12.ts`). Rows 7-11 ease
from level 6 to that: speed 3.66 -> 4.66, bend (curveAmount x speed^2) held
at 165, lag (skillFactor x speed) 18.3 -> 12, opponent's return curve on the
original's divisor of 10 (a new optional per-row `enemyCurveAmount`; without
it the sim does exactly what the original does).

Opponent misses per player contact at swipe 16, original vs beta:

| Level | Original | Beta |
|---|---|---|
| 6 | 21.4% | 21.4% |
| 7 | 9.9% | 19.8% |
| 8 | 0.5% | 17.3% |
| 9 | 0% | 9.0% |
| 10 | 0% | 6.1% |
| 11 | - | 3.7% |
| 12 | - | 0.4% |

So beta 9 is about the original 7, and beta 12 is about the original 8's
opponent at the original 9's pace. Whether that is "5% beatable" for the
author is for the feel test; the lever to turn is level 12's lag (12; lower
is harder, 11.5 measured 0.1%, 12.5 measured 0.7%).

### Author's targets for levels 9-12 (same day)
After candidate E the author set the opponent's miss rate (bot, swipe 16)
directly: level 9 13.5%, level 10 7.5%, level 11 4.5%, level 12 2%.
`tools/solve.ts` found each skillFactor by bisection over 1,000,000-tick
runs: 3.86, 3.29, 2.94, 2.84 (speeds and bend unchanged). Measured after:
13.5%, 7.5%, 4.6%, 2.0%. Levels 7 and 8 stay at 19.8% and 17.3%. This
supersedes the table above for levels 9-12. The author is now steering by
these percentages; to move a level, change its target in `solve.ts` and
rerun.

Settings in beta: "levels: new (12) / original (10)". Each has its own
personal best. With "original" selected the beta plays the original table
through the same sim code, which is what the author's stable-vs-beta feel
test compares.

### Held back, not built
From the Gemini notes: per-level oscillation or "spiral" in the levers,
an opponent that tracks one axis better than the other, an endless mode,
colour shifts per level, a level-up "matrix". None was asked for; the spiral
and the lopsided opponent make difficulty non-monotonic and need feel
testing of their own. The matrix framing is the same thing as easing each
lever toward an end value, which is what the generator does.

### Open
- The author's feel test of beta levels 7-12 (start level in settings).
- After the last level the last row repeats (the port's existing behaviour).
- The secret level and its score gate.
- Lives: decided by the author on 2026-12-09 after the feel test of levels
  7-12 ("the difficulty feels good"). With the new table the player's lives
  are set back to five on reaching levels 4, 8 and 12 (`refillLivesEvery: 4`,
  a reset, not extra lives). It is off with the original table, so that game
  still matches stable, and it does not repeat past level 12. The refill
  shows "Second Wind!" where the bonus messages go, each letter blown in
  from the left and carried off to the right (sim event `secondWind`).
- HDR: the author reported on 2026-12-09 that HDR no longer comes on although
  Windows and the monitor have it enabled. Not reproduced: the HDR code is the
  same in v1 and beta, and the extended-range path works under `?forcehdr`.
  Hardened on beta only: the HDR row toggles from the state on screen, and a
  change in the display's `dynamic-range` re-applies the saved setting. Which
  browser, and what the settings row and note read, are still to be learned.

### Paddle flex: tried and abandoned (2026-12-10)
The author asked for the paddles to feel like a thick clear plastic
backboard: a hit sending a damped bending wave through the plate, barely
visible. Two versions were built on beta and all of the code was then removed
at the author's request ("too difficult to implement"); commits 33fec01 to
881e655 hold it.
- First version: a fine fast ripple plus a slower swell, shifting only the
  view through the paddle. At the default it could not be seen (the 0.3 s hit
  flash outlasts it); turned up it looked "jagged and unnatural".
- Second version: one broad swell, then the plate ringing in its lowest modes
  for about a second, with the paddle's own markings moving. The author's
  verdict: "like a jelly effect. We don't want a jelly effect."
- Lesson: anything slow or large enough to see past the flash reads as soft;
  anything stiff enough is hidden by the flash. Do not reopen without a new
  idea for that conflict. The earlier "no ripples" rule stands again.

### Firefox: WebGPU device lost, page frozen (2026-12-10)
The author plays in Firefox Nightly 164 on Windows. They reported "something
in webgpu crashed, now the window is frozen" on beta and sent a profiler
capture; Chrome was fine. The capture starts after the first crash. It shows
two reloads: on the first, WebGPU set-up raised an error and the game ran in
classic; on the second, WebGPU drew for 2.6 s, then the device was lost about
0.7 s after a click and the page got no more animation frames. The capture
holds no error text. Not reproduced: a clean Nightly profile starts, serves
and rallies on WebGPU without trouble. Cause unknown. The paddle flex shader
was live at the time and has since been removed; whether it was involved is
unproven either way.
- Added on beta: device loss and uncaptured errors are logged to the console;
  a 500 ms timer (animation frames may have stopped) drops to classic when
  the device is lost or WebGPU has drawn nothing for 2 s while the page is in
  view and focused; the settings note says why. Checked in Nightly by
  destroying the device by hand.
- HDR: Firefox does not report `(dynamic-range: high)` on this machine, so
  the HDR row is unavailable there. This is the earlier "HDR no longer
  works" report; HDR needs Chrome or Edge.
- Tool: the scratchpad `ffx.mjs` drives Nightly over WebDriver BiDi (not kept
  in the repo). Headless Nightly has no WebGPU; it must run windowed.

### HDR in Firefox (2026-12-10)
The author believed HDR had worked in Firefox on an earlier build. Measured in
Nightly 164: `configure()` throws "Canvas texture format `rgba16float` is not
yet supported" (Mozilla bug 1834395), so no build of this game has shown HDR
in Firefox. Kept anyway: the HDR row is no longer gated on
`(dynamic-range: high)` (the user's switch decides; Firefox reports false for
it and true for `video-dynamic-range`), a missing `toneMapping` in
`getConfiguration()` no longer counts as a refusal, and the note reads "this
browser cannot show hdr on a webgpu canvas yet".

### Soft shadows: tried and removed (2026-12-10)

Asked for soft shadows from the ball and paddles. Measured with stills at
fixed ball positions, shadow off and on:

- The ball cannot shadow its own light, and its light is nearly all the light
  the walls get.
- The ball blocking the two paddle lights: at most 4/255 difference. Invisible.
- The player's paddle sits on the tunnel mouth: nothing behind it to shadow.
- The far paddle on the back wall in the ball's light: up to 20/255, only
  while the ball is deep. Shipped briefly, judged not worth having, removed.
- A wide steady fill from each paddle turned the walls blue and the ball's
  shadow still did not read.

Lesson: this scene is lit by the thing you would want to cast the shadow.
Shadows are not a fit. Commits c3fa797 and dae8a04 hold the code.

### Hit flash confined to the paddle (2026-12-10)

The owner saw a strobe in fast rallies and was worried for players with
photosensitive epilepsy. Cause: on a hit the paddle's light on the walls
rose from 1.2 to 10.2 for a frame and faded over nine ticks, so the whole
tunnel pulsed blue; the serve surge more than doubled the ball's light on
the walls as well.

Now the flash stays on the paddle (constants at the top of `scene.wgsl`):
wall light from a flash 9.0 -> 0.6, its mirror in the walls 0.8 -> 0.2,
the glow outside the paddle's edge 1.2 -> 0.45, white on the struck face
0.7 -> 0.42, and only 15% of the serve surge reaches the walls. The struck
quadrant still lights up clearly.

Measured with `__cb.flashes()` at 1400x1000, hit frame against the same
frame without the flash. "Mean" is the rise in mean relative luminance of
the whole picture; "area" is the share of it that changes by 0.1 or more,
the size of change WCAG 2.3.1 counts.

| | mean before | mean after | area before | area after |
| --- | --- | --- | --- | --- |
| serve (centre hit) | 0.027 | 0.016 | 4.3% | 3.5% |
| player's return | 0.012 | 0.005 | 3.1% | 2.2% |
| opponent's return | 0.0045 | 0.0014 | 1.0% | 0.2% |

What remains is the paddle face itself, a few percent of the picture. At
the fastest ball (original level 10) the player hits about 1.2 times a
second and the opponent as often. This is a reduction measured against
the published thresholds, not a certificate of safety. Rule for section
8: no effect may add a change that covers the walls on a hit; check with
`__cb.flashes()`.

### Strobe in fast rallies: the cause was in time, not brightness (2026-12-10)

Dimming the flash (above) did not cure it: the owner still saw a
split-second flash, worse as the ball got faster. Stills cannot show
that, so the harness gained `__cb.trace()`: the picture's mean luminance
on every frame of a bot rally. At original level 10 it showed three
things, all one frame long:

1. The depth ring (the light-blue ring at the ball's depth) drawn on top
   of a fixed ring adds up past the bloom threshold. At the tunnel mouth,
   where the ball is on every hit, the whole picture changed by 6 to 13%
   for one frame; the same happened at each ring the ball crossed.
2. The hit flash went from nothing to full in one frame.
3. The serve surge did the same: +27% in one frame.

Fixes, all in the default look:

- Fixed rings hand over to the depth ring: each dims as the depth ring
  nears it and returns as it leaves (`handover` in `scene.wgsl`). The
  weights of neighbouring rings sum to one, shaped (`HANDOVER_SHAPE`) so
  the total is even after tone mapping. `__cb.depthScan()` measures the
  ripple left as the ball moves: 0.36% rms, 0.85% at most.
- The depth ring's outer glow is drawn outside the tunnel mouth too, so it
  is not cut in half when the ball reaches the paddle.
- The flash and the serve surge swell over two ticks (67 ms) before they
  fade (`FLASH_SWELL_TICKS` in `uniforms.ts`, `ViewTracker`).

Level 10 rally, 240 frames, change in whole-picture luminance from one
frame to the next:

| | before | after |
| --- | --- | --- |
| largest step | 26.6% | 9.0% (the serve, spread over three frames) |
| largest step, flashes removed | 7.3% | 3.1% |
| largest reversal (up then down in successive frames) | 26.4% | 5.8% |
| mean reversal | 2.56% | 0.95% |

Lesson: judge anything that moves by a per-frame trace, not by stills.
Any brightness that varies with ball depth on the scale of the ring
spacing becomes flicker at speed. Section 8 effects must pass
`__cb.trace()` and `__cb.depthScan()` as well as `__cb.flashes()`.

### Phase 0 audit: misses, new balls and level changes (2026-12-10)

The owner saw a bright band round the frame when the opponent scored. The
strobe work had only traced rallies the bot returned, so three cases in the
"Steady" rule had never been run: a miss, a new ball, a level change.
`__cb.trace()` now takes `dodgeFrom` / `dodgeTo` (the bot steps aside) and
records every sim event.

Found and fixed, WebGPU renderer only:

- **Miss, bright band.** A missed ball carries on past the mouth; the depth
  ring followed it to a scale above 1 and the glow outside the mouth went
  negative, which reads as full brightness. The ring now stops at the mouth.
- **Miss, colour.** The ball turned red in one frame: -9% over the whole
  picture. It now turns over 3 ticks (`ballStop`): worst frame -2%.
- **New ball.** The stopped ball vanished in one frame (-15%), the court
  stood empty for one tick, then the new ball arrived in one frame (+23%):
  a dark blink 33 ms long after every point. The ball now eases out over
  the last 4 ticks of the miss animation and in over 4 ticks (`ballFade`),
  and every part of its light follows that value. A level start went from
  +22% to +4%.

Largest one-frame change now, over levels 1, 5 and 10 with misses on both
sides and five level changes: 13%, when the serve comes within two ticks of
the new ball appearing, as the bot's does: the serve surge then lands on top
of the ball easing in. A later serve was not traced on this build; before
the easing it measured 9%.

Phase 0 gates re-run on this build: 24 sim tests pass; the production
bundle has no harness code; headless Chrome and windowed Firefox Nightly
both stay on WebGPU through a bot rally with timing on (Firefox GPU total
0.083 ms, as before). The standard-view hashes changed, as intended; the
reference for Phase 1's on/off comparisons is the hashes of this commit.

A screenshot from the owner shows a window of about 1158x824, inside the
sizes already measured.

## 8. WebGPU showcase: bounce light, dust, stillness, self-tuning (planned 2026-12-10)

Four effects the owner chose on 2026-12-10, to be built in phases on `beta`:

1. **Bounce light**: light from the ball, the paddles and the neon spreads
   from wall to wall.
2. **Dust motes**: slow dust in the tunnel air, seen only in the ball's own
   light, stirred by the ball and its spin.
3. **Stillness sharpens**: when nothing moves, the picture keeps refining.
4. **Self-tuning quality**: the game measures its own GPU cost and scales the
   three above to the machine.

The owner singled out bounce light and the dust as the two they most want.
Nothing in this section touches the sim, `main` or the root site.

### 8.1 Rules for every phase

These come from the paddle flex and the soft shadows, both built and removed
on 2026-12-10.

- **Look test before real code.** Each effect starts as the cheapest mock-up
  that shows the look, judged by the owner, with a stated stop condition.
  Both removed effects failed on how they looked, not on their code.
- **Visible or gone.** Measure the on/off pixel difference at fixed views. An
  effect nobody can see is removed just like one that distracts. Working
  band for wall effects: clearly above 8/255 over a real area, and never
  bright enough to reach the bloom.
- **Steady.** Nothing may step, pop or lag. Check the hit frames at both
  paddles, the serve, a miss and a level change, and sweep the ball's depth
  in small steps looking for jumps.
- **No trail.** Light must not lag behind the ball. Anything that follows the
  ball is recomputed from the current frame, not blended over time.
- **Easy to remove.** Each effect has its own files, one switch, one call
  site in the renderer, and one settings row on beta. Taking it out is one
  commit.
- **Sim untouched.** Renderers only read the `View`. The 24 sim tests pass
  unchanged at the end of every phase.
- **Both browsers.** Every phase ends with a rally in headless Chrome and in
  windowed Firefox Nightly, watching for the fall back to classic graphics.
  The Firefox device loss of 2026-12-10 is still unexplained.
- **Classic graphics get none of this.**

### 8.2 Facts measured on 2026-12-10

Probed in Chrome (headless, real GPU) and Firefox Nightly 164. The first
four rows ran a real pipeline. The last two are weaker: the `rgba32float`
row only created the texture, and the timestamp row timed an empty pass.

| Needed for | Capability | Chrome | Firefox Nightly |
|---|---|---|---|
| bounce | compute writing an `rgba16float` 2D-array storage texture | ok | ok |
| bounce | `r32float` read-write storage texture | ok | ok |
| motes | compute updating a storage buffer of 16,384 particles | ok | ok |
| motes | storage buffer read in the vertex stage, additive `rg16float` target | ok | ok |
| stillness | `rgba32float` render target | ok | ok |
| tuning | `timestamp-query` | ok | ok |

- Chrome reported 0 ns for an empty pass: its timestamps are coarse (steps of
  about 0.1 ms) and arrive a few frames late. Readings must be averaged.
- Ball speed down the tunnel is constant per level: 2 units per tick at
  level 1 (60 per second, 1.25 s per length) and 4.66 at level 12 of the new
  table (140 per second, 0.54 s per length). The fastest ball in the game is
  level 10 of the original table, which beta players can still choose: 6
  units per tick (180 per second, 0.42 s per length).
- The tunnel is a convex box, so any wall point sees any other. Bounce light
  needs no visibility tests.
- Wall albedo is about 0.05. True bounce at that value is as invisible as the
  shadows were.
- Which screens hold the view still: title and settings (empty tunnel),
  paused, game over. "Level N" does not: the game is running and the paddle
  follows the mouse.
- The paused and game-over screens lay 60% black over the picture, settings
  82%. The title screen lays nothing over it.
- No shader term depends on time, so a frozen `View` gives a repeatable
  frame. `render()` still writes the time into the uniform block every
  frame, although nothing reads it.
- The game already has a watchdog that lowers resolution below 45 fps and
  never raises it again.

### 8.3 Corrections to the pitch

- Bounce light was pitched as "accumulates over many frames". That would
  leave an afterglow behind a fast ball, which is a trail. It will be
  recomputed in full every frame as a pure function of the current view.
- Bounce light needs its own strength, separate from the wall albedo, or it
  cannot be seen. That makes the walls brighter: a change to the base look,
  including the title screen, that only the owner can approve.
- Stillness was pitched as covering "Level N" and as a compute pass. It
  cannot cover "Level N", and it does not need compute: it is the existing
  fragment shader averaged over many frames. On pause and game over it sits
  behind the 60% black overlay, so the title screen is where it shows most.
- The dust stands still while the ball flies past, so each mote is lit only
  while the ball is near. With a lit zone of 10 to 20 units either side of
  the ball, that is 0.33 to 0.67 s at level 1, 0.14 to 0.29 s at level 12,
  and 0.11 to 0.22 s at the original table's level 10. The short end of that
  could read as sparks, which are ruled out. The dust is the riskiest of the
  four and is judged in motion, not in stills.
- Bounce light also has a motion risk the pitch missed. The near walls fill
  the edges of the screen, and they would brighten and dim each time the
  ball comes and goes. "Nothing at the screen edges" is one of the owner's
  rules, so bounce light is judged in motion too.

### 8.4 Shape of the renderer when all four exist

```
compute  bounce.wgsl   view -> light map of the five surfaces         Phase 2
compute  motes.wgsl    mote buffer + ball motion -> mote buffer       Phase 3
render   scene.wgsl    tunnel, ball, paddles; reads the light map     exists
render   motes.wgsl    motes added onto the scene texture             Phase 3
render   still         still frames averaged into one texture        Phase 4
render   post.wgsl     bloom and composite                            exists
timing   every pass above wrapped in timestamp queries                Phase 0
```

New files, all under `web/src/render/gpu/` unless noted:

- `common.wgsl`: the constants and projection functions that `scene.wgsl`
  now holds alone and the new shaders also need.
- `timing.ts`, `bounce.ts` + `bounce.wgsl`, `motes.ts` + `motes.wgsl`,
  `still.ts`, `governor.ts`: one module per effect, each owning its
  pipelines, textures and buffers.
- `web/src/dev/harness.ts`: development only, never in the production
  bundle.
- `web/tools/visual/`: the headless Chrome and Firefox drivers, moved out of
  the temporary folder they live in now.

`View` gains the ball's velocity and its curve (`speedX/Y/Z`, `curveX/Y`,
already in the sim's ball state), copied in `snapshot()`. Only the motes use
them.

### Phase 0: measuring and test rig (size: medium)

The measuring half of self-tuning, and the rig every later gate depends on.
No visual change.

1. `timing.ts`: request `timestamp-query` when the adapter has it, wrap each
   pass, average over about 60 frames, expose milliseconds per pass. Without
   the feature it reports nothing and callers fall back to frame intervals.
2. Development harness, loaded only under `import.meta.env.DEV`:
   - freeze the view at named standard positions: title, waiting to serve,
     ball near, middle and far, the player's hit frame, the opponent's hit
     frame, a miss, game over;
   - a bot that plays real rallies at any level, for frame sequences and
     long soak runs;
   - frame sequences rendered one sim step at a time, not in real time, so
     a slow mock-up still gives a true-speed result, and turned into
     something the owner can watch at full speed (a short video, or a page
     that plays the frames);
   - switches for each effect and its strength;
   - on/off pixel statistics computed in the page, and read-back of the
     scene texture and the light map;
   - a small overlay with the pass timings.
3. Move `shot.mjs` and `ffx.mjs` into `web/tools/visual/`.
4. Split `renderer.ts` into passes and move shared WGSL into `common.wgsl`,
   with no change in output.
5. Record baseline pass timings in both browsers, at the canvas size the
   owner plays at. The GPU budget for later phases is set from these.

Done when:
- every standard view is pixel-identical before and after the split;
- a search of the production bundle finds no harness code;
- a ten-minute bot rally in Firefox Nightly stays on WebGPU with the timing
  feature requested;
- baseline numbers are written here (without naming the hardware: this
  repository is public).

#### Phase 0 result (2026-12-10): done

What exists now:

- `web/src/render/gpu/`: `renderer.ts` owns the device, the canvas and the
  order of the passes; `scenePass.ts`, `bloom.ts`, `composite.ts` are the
  passes; `uniforms.ts` packs a View into the shared uniform block;
  `pass.ts` holds what full-screen passes share; `common.wgsl` goes in
  front of every shader; `timing.ts` measures.
- `web/src/view.ts`: `ViewTracker` builds Views from sim events, for the
  game loop and the harness alike, so a harness frame is a frame the game
  can show.
- `web/src/dev/`: the harness (`window.__cb`, and a panel with `?harness`),
  the bot, pixel read-back. `web/tools/visual/`: `shot.mjs`, `ffx.mjs`,
  `film.mjs`, with a README listing the harness calls.
- Timing costs nothing until something switches it on. The feature is
  requested on every device that offers it, so the browsers are exercised
  the way Phase 5 will need.

Gates:

- Pixel-identical: all nine standard views, hashed in the HDR scene texture
  and on the canvas, at 1400x1000 and 700x500, match before and after the
  split, and again with timing in.
- The production bundle has no harness code (searched for the harness
  marker, `__cb` and the harness function names: none).
- Firefox Nightly, in a window: ten minutes of bot rally through the real
  game loop, 18,005 ticks in 600 s, still on WebGPU with the device alive,
  timing on throughout (56,021 frames measured). The bot climbed from
  level 1 to level 9 and stayed there.
- 24 sim tests pass.
- Also checked, beyond the gates: HDR switched on and off with `?forcehdr`
  after the split, no WebGPU errors, standard views identical afterwards;
  the built `/beta/` bundle loaded in Chrome and in Firefox Nightly, on
  WebGPU in both.

Baseline GPU time per frame on the development machine, in milliseconds
(mean; p95 in brackets). Bot rally unless marked. The Chrome rows are from
headless Chrome started with `--enable-unsafe-webgpu`, which gives
unrounded timestamps.

| browser | canvas | scene | bloom | composite | total |
| --- | --- | --- | --- | --- | --- |
| Chrome | 1400x1000, title | 0.020 | 0.034 | 0.008 | 0.062 (0.065) |
| Chrome | 1400x1000 | 0.039 | 0.033 | 0.008 | 0.080 (0.084) |
| Chrome | 2016x1440 | 0.075 | 0.042 | 0.014 | 0.130 (0.137) |
| Chrome | 3024x2160 | 0.158 | 0.062 | 0.031 | 0.252 (0.262) |
| Firefox Nightly | 1281x915, title | 0.023 | 0.041 | 0.013 | 0.077 (0.084) |
| Firefox Nightly | 1281x915 | 0.038 | 0.041 | 0.013 | 0.091 (0.097) |

Reading them:

- The scene pass scales with pixel count, as a per-pixel ray cast should;
  ball speed makes no difference (level 1 and level 10 agree to 0.001 ms).
- Headless Chrome delivered a frame every 6.6 ms, so the whole renderer
  uses about 1 to 4% of a frame. Firefox's worst single frame in ten
  minutes was 2.0 ms.
- Ordinary Chrome rounds timestamps: every pass read either 0 or 0.066 ms.
  The timer keeps the zeros, and the mean then agrees with the unrounded
  run (scene 0.032, bloom 0.030, composite 0.006). Medians and single
  readings mean nothing there; only averages over many frames do.
- Firefox frame pacing is unexplained and is not the GPU: the median gap
  between frames was 5.5 ms on the title screen and 15.1 ms during the
  rally, while GPU time stayed near 0.09 ms. Phase 5 must not read frame
  interval as GPU load in Firefox.
- This machine is therefore no guide to the budget: it would hide a
  hundredfold cost. Later phases must state their cost as a multiple of
  the scene pass at the same canvas size, and Phase 5 still needs a weak
  device or the software adapter to set tiers.
- The owner's own play size is not known; these three sizes bracket a
  window, a 1440p screen and a 4K screen.

Left for the phases that need them: the effect switches (the panel has the
place for them, nothing to switch yet), light-map read-back (the float
read-back takes any `rgba16float` texture and layer), and the ball's
velocity and curve in `View`.

### Phase 1: look tests for bounce light and dust (size: small)

Both of the owner's favourites get their kill test first, before any compute
code exists. Mock-ups only. Motion is tested at three ball speeds: level 1,
level 12 of the new table, and level 10 of the original table (the fastest).

**1A. Bounce light.**
- Write the bounce as plain TypeScript: a pure function from a view to a
  light map (five layers: four walls and the back wall, about 32 by 24
  texels each). This is the reference the GPU version is later checked
  against, so it is not thrown away.
- Add the light-map lookup to `scene.wgsl`: final code, one texture fetch
  per wall pixel.
- The neon rings and edges are emitters. Their light on the walls never
  changes, so it is computed once at start-up.
- The hit flash does not feed the bounce. The walls already flash directly,
  and a flash spread round the whole tunnel would be a sudden event.
- Deliver a sheet of stills: every standard view at strength off, low,
  medium and high, with the measured wall difference and the brightest wall
  value for each.
- Deliver full rallies in motion at the three speeds, bounce on and off, and
  measure how much the walls at the screen edges change from frame to frame.
- The TypeScript version does millions of evaluations per frame. Time it
  first. If it cannot hold the frame rate, the watchdog would lower the
  resolution, so 1A is then judged from rendered stills and sequences only
  and goes on beta in Phase 2. If it can, it goes on beta behind a switch
  that defaults to off.
- Checks: walls stay under the bloom knee (0.5 linear); the picture in HDR
  mode (`?forcehdr`) gets no extra boost on the walls; a depth sweep shows no
  step.
- **Owner decides:** a strength, or stop.
- **Stop if** no strength both looks right to the owner and measures above
  8/255 on the walls, or if the walls at the screen edges pulse with the
  rally in a way the owner finds distracting. Then the lookup comes out and the result is recorded.

**1B. Dust.**
- Mock-up in the fragment shader: motes that never move, placed by a hash in
  a jittered grid, lit only by the ball, drawn only in the slices of depth
  near the ball. No simulation.
- Lit by the ball's steady power, not its serve surge, so the dust never
  flashes.
- Each mote is at least a pixel and a half wide with a soft edge, and dimmer
  to compensate, so it cannot twinkle as it crosses pixel centres.
- Deliver full rallies in motion at the three speeds, and the same on beta
  behind a switch that defaults to off, so the owner can play with it.
- Things to vary: how many, how bright, how far from the ball they stay lit,
  and whether the lit zone is stretched along the tunnel to lengthen the lit
  time at speed.
- **Owner decides:** go, go with changes, or stop.
- **Stop if** at the faster speeds it reads as sparks, a trail or noise
  around the ball. One fallback to try first: fade the dust out as the level's ball
  speed rises, so it shows on the early levels and while waiting to serve.

#### Phase 1 result (2026-12-10): mock-ups built, waiting for the owner

Both look tests exist and are measured. Neither has been judged: that is
the owner's call, from the stills and the films.

What was built:

- `web/src/render/gpu/bounce.ts`: the reference bounce, a pure function
  from a View to a light map of five layers, 32 by 24. Sources are the
  ball and the two paddles (no flash, no serve surge), gathered on a 16 by
  12 grid per wall and spread by a form-factor table built once. The neon
  rings and long edges are added from a map computed once.
- `web/src/render/gpu/effects.ts`: one settings object on the renderer
  (`bounce`, `dust`, `dustRange`, `dustDensity`, `dustStretch`), packed
  into two new uniform slots. All zero draws the old picture: the
  standard-view hashes match the Phase 0 audit baseline exactly.
- `scene.wgsl`: one light-map fetch per wall pixel, and `dust()`, a
  fragment-shader mock-up of fixed motes on a jittered grid in layers of
  depth, lit by the ball's steady power inside an ellipsoid round it.
- Harness: `__cb.effects()`, `__cb.bounceInfo()`, an `edge` series in
  `__cb.trace()` (the strips just inside the left and right of the court),
  and `effects` in `film.mjs`.
- Beta settings row "dust (test)": off, light, heavy. Default off. The
  values can also be set from the address (`?dust=1.5&dustrange=14
  &dustdensity=0.5&duststretch=2`).

**1A, bounce light, measured** (700x500, change against bounce off, on the
8-bit canvas; "peak" is the brightest wall value in linear light):

| view | strength 2: mean, share over 8/255 | strength 4 | strength 8 | peak at 8 |
| --- | --- | --- | --- | --- |
| title | 2.3, 1% | 4.3, 15% | 7.8, 50% | 0.016 |
| waiting | 5.3, 25% | 10.0, 62% | 18.7, 67% | 0.048 |
| near | 6.1, 40% | 11.6, 63% | 21.6, 65% | 0.050 |
| middle | 7.3, 51% | 13.8, 67% | 25.5, 68% | 0.069 |
| far | 6.5, 43% | 12.2, 66% | 22.5, 68% | 0.113 |
| player hit | 6.0, 38% | 11.4, 64% | 21.3, 67% | 0.055 |
| opponent hit | 4.9, 13% | 9.2, 61% | 17.1, 68% | 0.076 |
| miss | 4.7, 7% | 8.9, 62% | 16.6, 67% | 0.079 |

- Visible: strength 4 clears 8/255 over about 60% of the picture in every
  view with a ball; strength 2 does not, reliably.
- Under the bloom knee (0.5) with a wide margin at every strength tried.
  Walls stay far below 1.0, so HDR output adds nothing to them (reasoned
  from the composite pass, not separately captured).
- Depth sweep, ball moved in steps of 0.25: largest step 0.98% with bounce,
  1.12% without. No step added.
- It is a change to the base look: mean picture brightness rises 18% at
  strength 4 and 40% at 8, and the empty title court gains a faint green
  fill from the rings.
- **The motion risk is real in the numbers.** Light added to the strips at
  the left and right edges of the court swings between about 0.4 and 1.6
  times its own mean on every rally, at all three speeds (level 1: 4.4 to
  18.1 thousandths of full luminance at strength 4; original level 10: 4.9
  to 18.4). It rises and falls smoothly, largest change in one frame 2 to
  3 thousandths, so it is a slow breathing of the near walls in time with
  the ball, not a flicker. Whether that is "something at the screen
  edges" is for the owner to say from the films.
- Whole-picture flicker rises a little: the largest up-then-down change at
  level 1 goes from 2.0% to 3.5% at strength 4 and 4.8% at strength 8. A
  trace with misses on both sides shows no new jump (largest step 13.8%
  against 13.2%, the quick serve in both).
- Cost of the TypeScript version: 6 to 7.5 ms per map on the development
  machine. That cannot be spent every frame, so, as planned, bounce is
  judged from stills and films only and is not on beta. If it goes ahead
  it reaches beta in Phase 2 as a compute pass.

**1B, dust, measured:**

- Whole-picture brightness is unchanged to within 0.2%, at every speed and
  both presets: dust cannot pulse the picture.
- The motes never move on screen (the camera is fixed and so are they), so
  there is nothing to twinkle; each one brightens and fades as the ball
  passes. At the fastest ball that takes about a fifth of a second, which
  is the "sparks" risk named in 8.3. Films at three speeds are the test.
- Visible: a lit mote differs from the plain picture by 58 to 195 of 255
  near the ball (11 to 66 with the ball at the far wall), over 0.05% of
  the picture on the light preset and 0.2 to 0.3% on the heavy one. Points,
  not an area, as intended.
- No jump added: the trace with misses and the depth sweep read the same
  with dust as without.
- Cost of the mock-up, heavy preset, original level 10: the scene pass
  goes from 0.036 to 0.123 ms in Chrome at 1189x849 (3.4 times) and reads
  0.129 ms in Firefox Nightly at 1281x915. It loops over up to 26 layers
  per pixel and is not the final form (Phase 3 is).
- Both browsers ran a bot rally through the real game loop with dust
  heavy and then bounce at 4, and stayed on WebGPU.

Not done in Phase 1: dust fading out with ball speed (the stated fallback,
to try only if the owner finds the fast levels read as sparks).

#### Dust, second design (2026-12-11): a wake shaken off the ball

The owner rejected the fixed motes of 1B: they read as sparkles or glitter.
What they want instead, in their words: dust in a sunbeam. A nearly
invisible layer shaken off the ball when it is struck, carried along by
its momentum, dispersing loosely behind it, seen only in the ball's own
light. No defined trail, ribbon, spark, streak or smoke.

This replaces the earlier "no trail" reading for dust: the motes are
things in the world that the ball leaves behind, which the owner has asked
for. The light on them still has no memory: it is the ball's light as it
is this frame.

Built (the fixed-mote mock-up is removed):

- `web/src/render/gpu/dust.ts`: up to 512 motes stepped on the CPU from
  the Views. Each impact (serve, paddle, wall at about a third strength)
  sheds motes from random points on the ball's surface over two ticks.
  A mote leaves with 36 to 80% of the ball's velocity plus a small outward
  puff, loses speed to drag (63% in 26 ticks), is stirred by a slow
  flow, turns back gently at the walls, and lives 50 to 110 ticks, easing
  in and out. Its brightness is the ball's power times a falloff with
  distance from the ball, zero beyond `dustReach`. Seeded, so the same
  rally sheds the same dust.
- `dustPass.ts` and `dust.wgsl`: one soft dot per mote added to the scene
  texture before the bloom, never thinner than about a pixel and a half,
  hidden where the ball is in front of it.
- `View` gained `simTime`, `ballVel`, `impacts`, `impactPower`.
- Beta row "dust (test)": off, faint, more. While it is on, the address
  can override: `?dust=0.3&dustamount=36&dustcarry=0.8&dustreach=60`.

Measured: with dust off the standard views match the audit baseline
exactly. With the "more" preset, per-frame whole-picture brightness is
unchanged at level 1 and original level 10, misses included; up to 140
motes are lit at once; GPU time per frame is unchanged within measurement
(0.070 to 0.072 ms). Chrome and Firefox Nightly both ran a bot rally with
it through the real game loop on WebGPU. Not judged by the owner yet.

Styles (2026-12-11, after the owner saw it on beta and sent three
reference photographs: out-of-focus coloured discs in a sunbeam, fine gold
specks in window light, a pale haze). The row now cycles off, soft green,
golden, pale haze, bokeh, bokeh gold. A mote has a shape (soft dot or
out-of-focus disc), a colour (the ball's, gold, pale, or a soft hue of its
own) and a size; the address takes `dustshape`, `dustcolor`, `dustsize`
as well. Up to 2048 motes. `film.mjs` pads odd frame sizes: three films
at 1158x827 had come out empty because the encoder refuses an odd height.

### Phase 2: bounce light in compute (size: medium)

Only if 1A passed.

1. `bounce.wgsl`: each frame, a pass writes the direct light of the ball and
   the two paddles onto the light map, then a gather pass sums what every
   texel receives from every other surface. Two bounces, both computed from
   scratch each frame: no history, so no lag and no afterglow.
2. The form factor between two patches is closed form and bounded near
   corners (`cos cos A / (pi r^2 + A)`), so corners cannot blow up.
3. Sources are gathered at half resolution: about 3,840 receiving texels
   times 960 sources, 3.7 million evaluations per bounce. This is the
   starting point, to be measured.
4. The static neon light from 1A is added as a constant layer.
5. Lower tiers reduce the map's resolution. They never update it less often.

Done when:
- the GPU light map matches the TypeScript reference within a small
  tolerance at every standard view;
- stills match the approved 1A stills;
- the player's and the opponent's hit frames differ from the bounce-off
  frames only by the steady bounce term;
- the cost is inside the Phase 0 budget in both browsers;
- the owner has play-tested it on beta with the switch.

Out of scope: the ball or paddles blocking bounce light. That is shadows
again.

### Phase 3: dust simulation (size: medium)

Only if 1B passed. The mock-up's static motes become a simulated cloud.

1. A storage buffer of motes (8,000 to 32,000) in the tunnel's box, updated
   by a compute pass each frame. Time steps are clamped, the motion does not
   depend on frame rate, and it freezes when the game is paused.
2. What moves a mote, all closed form, no fluid grid:
   - a slow drift that never bunches the dust up (curl noise);
   - the air parting round the moving ball (flow round a sphere);
   - **the spin**: the sim's curve is a sideways push on the ball, and the
     spin that would cause it lies across both the push and the direction of
     travel. Motes near the ball are carried round that axis, faster the
     harder the curve. This is the air motion that makes the ball curve,
     made visible;
   - a little drag along behind the ball, kept weak;
   - damping back to the slow drift.
3. Stirred air stays stirred after the ball has gone, unseen in the dark,
   and is found still turning when the ball next comes back.
4. Drawing: instanced soft points added onto the scene texture after the
   scene pass. Hidden behind the ball and dimmed behind the glass paddle,
   both worked out in closed form, so `scene.wgsl` does not change.
5. When the ball is placed, not moved (serve reset, miss, new level), no
   push is given to the air.

Done when:
- sequences at the three speeds match the approved look of 1B, plus the
  swirl;
- the brightness of dust behind the ball is within a few percent of the dust
  ahead of it (no tail);
- a ten-minute bot rally in each browser shows no drift of the mote count or
  energy, and no fall back;
- the owner has play-tested it.

### Phase 4: stillness sharpens (size: medium)

1. `still.ts` watches the uniform block, leaving out the time slot (or the
   renderer stops writing it). When the rest is unchanged from the last
   frame and the screen is title, paused or game over, it starts counting.
2. Each still frame is drawn with a different sub-pixel offset and averaged
   into one texture. Up to about 256 frames, then drawing stops altogether
   until something changes, which also saves power on the title screen.
3. Terms that are too noisy or too dear for live play are switched on only
   for these frames:
   - smooth edges on every line, from the sub-pixel offsets alone;
   - the neon rings and the lit walls mirrored in the glossy walls, by
     reflecting each ray and intersecting the box a second time. Secondary
     rays are traced in the one space where the camera is a true pinhole
     (the `F` space the ball's reflection already uses), and the point they
     hit is shaded by the same wall function as a direct hit;
   - the glass paddle's colour fringes sampled across the whole spectrum
     where live play takes three taps.
4. The refined picture is faded in over the first 60 or so frames, so early
   noise never shows.
5. Starts with its own look test: live frame against converged frame for
   title, paused and game over, before the reflection code is finished.

Done when:
- the converged picture lines up with the live one everywhere (the same
  lines in the same places);
- pausing and resuming twenty times in play shows no jolt the owner objects
  to;
- drawing stops once converged (checked with the pass timings).

**Stop or shrink if** the return to live play is jarring: then stillness is
kept for the title and game-over screens only.

### Phase 5: self-tuning and wrap-up (size: small to medium)

1. `governor.ts` takes over from the resolution watchdog. Inputs: the pass
   timings, and the frame interval where timings are missing.
2. The budget is a share of the display's own frame interval, so a fast
   display is given less GPU time per frame, not the same.
3. What it turns down, in order: still frames per second, light-map
   resolution, mote count (if it measures as worth it), render resolution,
   then the effects off one by one.
4. It may step back up, which the current watchdog cannot, but tiers change
   only while the ball is out of play. The one exception is the existing
   emergency drop when the frame rate collapses.
5. Touch devices start on the lowest tier.
6. A way to force each tier (`?tier=`), because the development machine is
   fast. A run on the browser's software adapter stands in for the weakest
   machine: it must degrade or fall back to classic, never freeze.
7. Wrap-up: decide which settings rows stay, write up the measured costs,
   and ask the owner whether any of this goes to `main`.

### 8.5 Decisions that are the owner's

| When | Decision | Default if not told otherwise |
|---|---|---|
| 1A | Bounce strength, or stop | none: needs the stills |
| 1A | Does the lit title screen look right | part of the same sign-off |
| 1B | Dust: go, change or stop | none: needs the motion test |
| 1B | Dust lit by the paddles too | no, ball only |
| 4 | Lighten the 60% overlay on pause so the refined picture shows | leave it |
| 4 | Resume from pause: instant return to the live picture, or a short fade | instant |
| 5 | Which switches stay in settings | one "effects" row |
| 5 | Promote to `main` | no |

### 8.6 Risks

- **Dust reads as sparks at speed.** Tested first, in motion, with a
  fallback and a stop condition (1B).
- **Bounce light changes the base look.** Stills at three strengths before
  any compute work (1A).
- **Bounce light pulses at the screen edges.** The near walls brighten and
  dim with every pass of the ball. Judged in motion at three speeds, with a
  stop condition (1A).
- **Firefox device loss.** Compute passes are new ground there. Soak runs
  each phase; the fall back to classic graphics stays as it is.
- **A fast development machine hides cost.** Forced tiers and the software
  adapter in Phase 5; real numbers from Phase 0 onward.
- **Stillness is the least WebGPU-specific** of the four and shows mostly on
  the title screen. If time is short it is the one to drop.

Dust, settled 2026-12-11: the owner chose the pale haze with the light reaching 94 units. The beta settings row is now a plain on/off (on by default); the other styles are gone from the menu, and the address overrides remain for tuning.

## 9. Mirror walls and bounce light on the GPU (planned 2026-12-11)

The owner's brief: make real use of WebGPU and show it off; build true
mirror walls, blur that grows with distance, panels that break the
reflection, and bounce light as a compute shader. Section 8.1's rules still
hold for all of it.

### 9.1 What is WebGPU-only here and what is not

- **Bounce light in a compute shader** is the WebGPU showcase: compute
  shaders and storage textures do not exist in WebGL. It replaces 6 to 7.5 ms
  of CPU work a frame (Phase 1) with a GPU pass.
- **Mirror walls, distance blur and panels** are fragment-shader ray work.
  WebGL could run them too. They are here because they look good, and they
  cost little because the scene is one analytic shader.

### 9.2 Facts from the documentation

Each is marked *doc* (read on the page named) or *tested* (run on
2026-12-11 in headless Chrome and windowed Firefox Nightly on the
development machine, inside a validation error scope that stayed empty).

Compute and storage textures:
- A compute pass can write `rgba16float` through a write-only storage
  texture. *doc*: webgpufundamentals, storage textures lesson, lists
  rgba16(float/sint/uint) as storage formats. *tested* in both browsers.
- The storage binding may be a `2d-array` view, and
  `textureStore(t, coords, array_index, value)` writes one layer. *doc*: MDN
  `createBindGroupLayout` (viewDimension "2d-array"). *tested*: a compute
  pass wrote five layers of a 32 x 24 texture.
- The same texture can be written by a compute pass and then sampled with a
  linear filter in a render pass of the same command encoder, given usage
  `STORAGE_BINDING | TEXTURE_BINDING`. *tested* (the filtered value read
  back was the expected one). Within one dispatch a texture cannot be both
  written and sampled (from a summary of the spec's usage-scope rule, not
  read on the page; the design does not rely on it either way).
- A texture written by one dispatch can be read by a later dispatch of the
  same compute pass. *tested*: `direct` then `gather`, and the result
  matches the reference.
- `rgba32float` can be a write-only storage texture. *doc*: storage
  textures lesson (rgba32 float/sint/uint). *tested*: the source grid, in
  both browsers.
- Only `r32float`, `r32sint` and `r32uint` can be read-write; other formats
  are read or write within one shader. *doc*: storage textures lesson. So
  the gather reads its sources from a second texture.
- Storage textures cannot be multisampled, and storage bindings are not
  allowed in the vertex stage. *doc*: MDN `createTexture`,
  `createBindGroupLayout`.
- Default limits: workgroup size 256 x 256 x 64, 256 invocations per
  workgroup, 65535 workgroups per dimension, 4 storage textures and 8
  storage buffers per stage, 16 sampled textures per stage, 4 bind groups.
  *doc*: MDN `GPUSupportedLimits`. *tested*: both browsers report 256, 256,
  4, 8 for the four read.
- "Choose a workgroup size of 64 unless you have some specific reason."
  *doc*: webgpufundamentals, compute shaders lesson. Here 8 x 8 x 1.
- `dispatchWorkgroups` takes counts of workgroups, not of invocations.
  *doc*: MDN.
- `createComputePipelineAsync` is preferred: it "prevents blocking of GPU
  operation execution on pipeline compilation". *doc*: MDN.
- `timestampWrites` is accepted by `beginComputePass`. *doc*: MDN.
  *tested* in both browsers.

Shader language:
- Functions must not be recursive. *doc*: WGSL spec section 5. So bounces
  are a fixed loop over one "what does this ray see" function.
- `textureSample`, `textureSampleBias`, `textureSampleCompare` and the
  derivative functions (`dpdx`, `dpdy`, `fwidth`) are fragment-only and must
  be called in uniform control flow; a violation is an error by default.
  *doc*: WGSL spec 2.3.2; WGSL function reference. `textureSampleLevel` is
  not in that list (it is what the scene already uses) and worked inside
  branches. So line widths come from the ray's travel distance, never from
  `fwidth`.
- `&&` and `||` short-circuit. *doc*: WGSL spec 8.7.
- An `override` constant is fixed at pipeline creation from the
  `constants` field. *doc*: WGSL spec 7.2.2; toji.dev. Not used: the
  strengths are uniforms, so they can be changed live.

Practice:
- Wrap set-up in error scopes; listen for `uncapturederror`; never await
  `device.lost`. *doc*: toji.dev error handling and device loss. Already
  done in `renderer.ts`.
- "When in doubt, `writeBuffer()`". *doc*: toji.dev buffer uploads. Already
  how the uniform block is sent.
- Unused bindings of an explicit layout must still be set. *doc*: toji.dev
  bind groups.

Not confirmed from the pages (the spec fetches were cut short): the
accuracy of `atan`, `tan`, `pow`, `exp` per backend, and whether `select`
evaluates both operands. Nothing here depends on either.

### 9.3 Mirror walls (scene.wgsl)

In warped space the court is a true box: side walls at x = ±hw and
y = ±hh, the mouth at depth 0, the back wall at depth 3F. A reflection is
therefore a ray in a box, in closed form.

1. From the wall point the primary ray meets, reflect and find the next
   surface (another side wall, the back wall, or out through the mouth).
2. At that point draw what is really there: the nine rings and four long
   edges, the depth ring, the opponent's paddle with its true shape on the
   back plane, and on the way the ball as a shaded sphere.
3. Line width in pixels comes from the unfolded path: the mirror image of a
   point sits where the primary ray would be after the same travel, so its
   drawn scale is F / (F + depth of that image).
4. Blur with distance: each line's half-width grows with the reflected
   ray's travel, and its brightness falls by the same factor. Sharp where a
   ring meets the wall, soft further off. No extra samples.
5. Panels: each wall panel (the existing seams) gets its own small
   roughness and tilt from a hash, so reflections step at the seams.
6. A second bounce repeats 1 to 4 from the second surface, weaker by its
   own grazing-angle term.
7. Mirrored rings go through the same handover as real ones, or the depth
   ring crossing a mirrored ring would blink.

Switch: `Effects.mirror` (strength, 0 off) and `Effects.panels`. With both
at 0 the shader takes the old path and the picture is pixel-identical to
the baseline.

### 9.4 Bounce light in compute (bounce.wgsl)

`bounce.ts` stays, as the reference the GPU map is compared against, in the
development build only.

1. Once, at start: a compute pass writes the steady light of the neon rings
   and edges into a static 32 x 24 x 5 texture.
2. Each frame, pass `direct`: the light of the ball and the two paddles on a
   16 x 12 x 5 source grid, kept as `rgba32float` because 768 of them are
   summed per texel.
3. Each frame, pass `gather`: every one of the 3,840 map texels sums the 768
   sources on the other four surfaces (a wall sends nothing to itself)
   through the closed-form form factor, adds the static ring light, and
   stores the result. 2.9 million form factors a frame, worked out in the
   shader and not stored.
4. The scene samples the map exactly as it does now.
5. Pipelines are created asynchronously inside an error scope. If they
   fail, bounce light stays off; the renderer itself carries on.

Done when: the GPU map matches `bounce.ts` at every standard view; all-off
is pixel-identical to the baseline; on-minus-off traces show no steps; the
cost is stated against the scene pass; a rally runs in Chrome and Firefox
Nightly without falling back to classic graphics.

Both ship as beta settings rows, off by default, in separate commits.

### 9.5 Result (2026-12-11)

Built as planned, both behind beta settings rows that start off: "mirror
walls (test)" and "bounce light (test)" (off, low 2, medium 4, high 8).

- All effects off: every standard view hashes the same as the Phase 0
  baseline, scene and canvas.
- The GPU light map against `bounce.ts` at the ten standard views: largest
  difference 0.00014 against values up to 0.2, in Chrome and in Firefox
  Nightly. That is the rounding of the 16-bit map.
- Steadiness, same 800-frame run at new level 6 with a miss, on minus off.
  Mirror walls add 11% to the picture's mean brightness and that share moves
  by at most 0.0004 between frames (the picture's own largest step is
  0.0063). Bounce light at 4 adds 18%, swings between 0.003 and 0.013 as the
  ball travels, largest step 0.0025, on the miss.
- Cost: this machine cannot resolve it. Four alternating rounds on a frozen
  view at 1189 x 849 gave scene 0.10 to 0.31 ms with mirrors off and 0.29 to
  0.52 ms with them on, bounce 0.4 to 0.96 ms, and the untouched bloom pass
  anywhere from 0.07 to 0.6 ms. All that can be said is that every pass
  stayed under 1 ms and the frame interval stayed at 5.7 ms.
- Hit flash: `flashes()` reads zero on the standard hit views with or
  without mirrors, so it says nothing here. The mirrored paddles are given
  30% of the flash (`MIRROR_FLASH`), in keeping with the 2026-12-10 rule
  that the flash stays on the paddle.
- Firefox Nightly, windowed: a 50 second bot rally with everything on stayed
  on WebGPU.
- A reserved word caught on the way: `patch` cannot name a WGSL function.
- Not done: no weak device or software adapter was measured; the looks have
  been seen in stills and films by the author only, not judged by the owner.

### 9.6 Mirror walls removed; hit flash and paddle outlines (2026-12-11)

The owner played the beta and found the mirror walls and the hit flash far
too distracting, and the paddles blurry.

- **Mirror walls: removed** from the code (the setting, the values and the
  shader block of 9.3). Not to be proposed again. With every option at its
  earlier value the ten standard views hash the same as the Phase 0
  baseline. The older soft reflections of the ball and paddles in the walls
  are part of that baseline and stay. Bounce light stays as a test row.
- **Hit flash:** a beta row, "hit flash": original, strong, medium (the
  default), light. The three new ones are shorter (6, 6 and 5 ticks against
  9, the same fade played faster, the two-tick swell kept), dimmer (0.6, 0.4,
  0.25 of the strength) and stay on the paddle: no extra light on the walls,
  in the soft reflections or in the glow round the paddle, and the white on
  the face is held under 0.5, where bloom begins. Measured at 1400 wide, the
  largest change a flash makes to any pixel outside the paddle: 67 of 255
  for the original on the player's paddle and 73 on the opponent's; 5 or
  less for the three new ones.
- **Why the paddles looked blurry.** Two causes. (1) The outline was drawn
  as a soft band whose width was set in paddle units: about ten pixels of
  fade at 1400 wide and twice that at 2800, so more resolution never made
  it sharper. It is as soft before bloom as after, so bloom is not the
  cause. (2) The watchdog in main.ts lowers the drawing resolution to 75%
  and then 55% when the frame rate stays under 45 for two seconds, and never
  raises it; nothing told the player. Whether that happened on the
  owner's machine is not known. (3) The canvas box was a fraction of a
  pixel off the canvas's own size (1188.59 CSS pixels wide for 1189 drawn),
  so the browser resampled the whole picture a little.
- **Fix:** outlines, dividers and the centre box are lines of fixed width
  with one pixel of softening measured in screen pixels, as the tunnel's
  lines are (`crisp`, on in beta; `?crisp=0` for the earlier look). The
  settings note now says when the resolution has been lowered (the note
  itself has not been seen firing). The canvas box is snapped to whole
  screen pixels in `layout()`: 1188 for 1188 in Chrome, 1281 for 1281 in
  Firefox Nightly. Moving the paddle a pixel and a half, the brightness
  across its sharp edge wobbles by about 1.5% either way, as any
  one-pixel-soft line does; the soft band did not. Whether the
  watchdog should be allowed to step back up is the owner's call.
