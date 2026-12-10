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

### Soft shadows (2026-12-10)

Asked for: soft shadows from the ball and paddles. Measured before building,
with stills at fixed ball positions and the shadow switched off and on:

- The ball cannot shadow its own light, and its light is nearly all the light
  the walls get.
- The ball blocking the two paddle lights: built (overlap of two discs, closed
  form), measured at most 4/255 difference anywhere. Not visible. Removed.
- The player's paddle sits on the tunnel mouth: nothing behind it to shadow.
- The far paddle in the ball's light, on the back wall: up to 20/255 when the
  ball is deep. Faint but there. Kept (`SHADOW`, `HOVER` in `scene.wgsl`).
- The player's hit-frame wall flash (ball at z=2) is pixel-identical with it
  on or off.
- At the far paddle the shadow fades out before the ball arrives (`fade` on
  the projection factor). Swept ball z from 50 to 75 in 0.5 steps, off and on:
  the difference rises smoothly to 20/255 near z=66, is back to 0 by z=72, and
  the mean back-wall brightness never differs by 1/255. No step at a hit.

A mock-up with a wide steady fill from each paddle made a ball shadow possible
but turned the walls blue and the shadow still did not read. Not shipped.
Visible shadows need brighter walls, which is a change of the base look and is
the owner's call.
