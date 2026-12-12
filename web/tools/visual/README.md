# Visual tools

Scripts that drive a real browser against the development server
(`npm run dev`), for screenshots, measurements and films of the WebGPU
renderer. They talk to the development harness in `src/dev/harness.ts`,
which a development build puts on `window.__cb`.

- `shot.mjs`: headless Chrome through a list of steps (run script, wait,
  screenshot, save a capture).
- `ffx.mjs`: the same for Firefox Nightly, in a window, with a throwaway
  profile.
- `film.mjs`: a bot rally rendered one sim step at a time and joined into
  a film with ffmpeg, so a slow experimental effect still plays at true
  speed.

Useful harness calls:

| call | what it does |
| --- | --- |
| `__cb.views` | names of the standard views |
| `__cb.freeze(name)` | show a standard view in place of the game; `null` to stop |
| `__cb.fingerprint(w, h)` | hashes of every standard view at a fixed size: equal hashes mean pixel-identical output |
| `__cb.capture(key, view, w, h)` | render a view and keep its pixels under `key` |
| `__cb.compare(a, b, rect)` | how two captures differ, on the canvas (8-bit steps) and in the scene texture (linear light) |
| `__cb.png(key)` | a capture as a PNG data URL |
| `__cb.bot(level, levels)` | let the bot play real games; `__cb.botStop()` |
| `__cb.timing(true)` then `__cb.timingReport()` | GPU milliseconds per pass, and the time between frames |
| `__cb.trace({level, ticks, dodgeFrom, dodgeTo, quiet})` | mean brightness of every frame of a stepped rally, with the sim events: the test for one-frame jumps. Also returns `edge`, the same for the strips at the left and right of the court. `dodgeFrom`..`dodgeTo` makes the bot miss |
| `__cb.depthScan(view, from, to, step)` | brightness as the ball is moved through depth |
| `__cb.flashes()` | how much of the picture each hit flash changes |
| `__cb.effects({bounce, dust, ..., flashGain, flashTicks, flashSpill, crisp})` | set the optional effects on the WebGPU renderer (`NO_EFFECTS` in effects.ts is the plain picture) |
| `__cb.line(key, y, x0, x1)` | brightness along one row of a capture, canvas and scene |
| `__cb.spill(a, b, [x0,y0,x1,y1])` | largest pixel change between two captures, inside and outside a rectangle |
| `__cb.bounceInfo(view, strength)` | brightest wall value with bounce light, and the CPU cost of one light map |
| `__cb.bounceCheck(view)` | the GPU's light map against the reference in `bounce.ts`: largest difference and largest value |
| `__cb.status()` | renderer in use, device alive, mode, level |

Opening the page with `?harness` adds a small panel with the same controls.

Write output outside the repository. Browser paths come from `CHROME`,
`FIREFOX` and `FFMPEG` when the defaults do not fit.
