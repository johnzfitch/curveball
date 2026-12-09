# Curveball

A WebGPU remake of Curveball, the 2002 Flash game: 3D pong in a tunnel, where
moving your paddle as you hit the ball puts spin on it.

The goal is the same game with the same feel and modern graphics. The
simulation is a line-by-line port of the original ActionScript, run at the
original 30 frames per second, and is checked tick for tick against the
original SWF running in [Ruffle](https://ruffle.rs).

Status: the simulation, a Canvas2D renderer in the original look, and a first
pass of the WebGPU renderer are done. See [PLAN.md](PLAN.md).

## Run it

```
cd web
npm install
npm run dev     # then open the printed address
npm test
```

The game uses BankGothic BT Medium, a commercial font that is not included
here. Without it the page falls back to a system font. To use your own
licensed copy, put `bankgothic-md-bt-medium-webfont.woff` in `web/public/fonts/`.

Keys: `P` or `Esc` pause, `M` mute, `F` fullscreen, `C` switch between the
WebGPU and classic renderers, `I` toggle frame
interpolation (off shows each 30 fps frame as Flash did).

## Layout

| Path | What |
|---|---|
| `Curveball.swf` | The original game |
| `decompiled/` | Its ActionScript, sounds and metadata |
| `swf-assets/` | Shapes, sprites and frames exported from the SWF |
| `web/src/sim/` | The simulation: no DOM, deterministic |
| `web/src/render/` | Renderers |
| `web/test/` | Tests, including the comparison against the original |

## Rights

Curveball, its code, art and sounds are © the author. All rights reserved.
