# Technology

This document describes how the public edition is built and how its claims are
verified. It is not a second creative brief; `docs/creative-specification.md` and
`docs/art-direction.md` remain authoritative for the visual intent.

## Runtime

| Layer | Choice |
| --- | --- |
| UI | React 19, TypeScript strict |
| Build | Vite 6, ES2022 output |
| Rendering | WebGL2, GLSL ES 3.00, no Three.js or Babylon |
| Motion | GSAP only for the opening wordmark and editorial interface |
| Scroll and pointer | Native scroll events plus springs/lerp inside the render loop |
| Type | Inter Tight, Inter, IBM Plex Mono via `@fontsource` |
| Tests | Vitest, Node's test runner, Playwright through `playwright-core` |

The production entry point is `src/main.tsx` → `src/ui/AccretionExperience.tsx`.
The earlier material study app in `src/App.tsx` is not mounted.

## One material, one context

`src/gl/accretion/field.ts` mounts one `WebGL2RenderingContext` on one canvas and
owns it for the session. Entering the Laboratory, changing controls, pausing,
resetting, exporting, and returning to the tour all reuse that context. The
verification suites assert `contextInitCount === 1` across those transitions.

At initialization the density field is baked once into a 224 × 184 × 112 3D
texture. The bake renders 112 slices into a layered framebuffer and reads them
back through a pixel-pack buffer. The same texture feeds the volume pass and the
particle pass.

Each animated frame:

1. The volume program raymarches the 3D field at 56 steps and writes to an
   offscreen colour target at `volumeScale ×` the canvas size.
2. The copy program presents that target.
3. The particle program draws a `gl.POINTS` shell sampled from the same density
   field, with additive/over blending.

There is no cross-fade between independent scenes. Dispersion, density, pointer
force, and camera state are uniforms shared by both passes.

## State and camera

The tour maps native scroll position to a chapter and a local progress. Chapter
dispersion is damped inside the render loop; the opening wordmark is the only
GSAP-driven element. The Laboratory maps its four controls to field values in
`src/experience/laboratory.ts`:

```text
density      = 0.30 + 1.20 d + 0.40 d²
influence    = 2 f                     (f ≤ 0.5)
             = 1 + 1.3 (f − 0.5)      (f > 0.5)
forceRadius  = 0.34 + 0.14 f
dispersion   = p
speed        = 2 q
```

where `d`, `f`, `p`, and `q` are the four 0–100 controls divided by 100.

The camera projects world XY with `xy / film + frameOffset`. On mobile
Laboratory layouts, the interface measures the live header and control rail with
`ResizeObserver` and passes a normalized fit region to the renderer. The
renderer computes the film size and centre offset needed to keep the visible body
inside the unobstructed area above the rail. The fit follows the actual drawer
height, including two-column control layouts and short viewports; it is not a
fixed zoom offset. Export deliberately ignores this fit and renders the full
composition.

## Laboratory and export

The Laboratory is a `main` landmark while active, with a real heading, range
inputs, labels, current values, and a polite status region. Pause freezes pointer
integration and the field clock. Reset restores the four defaults without
recreating the context or reseeding geometry.

`exportPng()` renders the current view into a temporary framebuffer at the
canvas resolution, reads it back, flips the rows, and encodes a PNG with a 2D
canvas. The temporary framebuffer and texture are deleted in `finally`. Export
dimensions are the actual canvas dimensions, so a downscaled mobile composite
produces a smaller PNG than the desktop composite; the status message reports
the real size.

## Quality and failure

- Desktop composite scale is 1; the volume target is 0.75 × canvas size.
- Mobile composite is capped so the longest edge is about 800 px; volume is 0.70
  × that; particle counts are clamped between 32,000 and 82,000.
- `prefers-reduced-motion` sets a static frame and pauses Laboratory motion;
  controls still redraw on change.
- A missing WebGL2 context or shader failure falls back to the in-repo poster and
  an explicit unavailable message. There is no blank canvas.
- Context loss and restore are exercised by the experience suite; the renderer
  reinitializes on restore and reports the context initialization count.

## Performance measurement

GPU time comes from `EXT_disjoint_timer_query_webgl2` when the browser exposes
it. The harness discards a warmup window, then collects about 240 frames and
reports p50, p95, max, and counts over 16.67 ms and 25 ms. CPU time and
`requestAnimationFrame` intervals are recorded separately. rAF counts are not
treated as refresh-rate or presentation claims.

The measurement machine is a Windows desktop with an NVIDIA RTX 4060, Chromium
through `playwright-core`, a 1920 × 1080 viewport, and device scale 1.
Performance comparisons are only meaningful at the same viewport, canvas scale,
field pose, and measurement window. The provisional release guardrail used during
development was 10 ms GPU p95; the final table below records the measurements of
the published build.

| Final-build workload | GPU p50 | GPU p95 | GPU max | Notes |
| --- | ---: | ---: | ---: | --- |
| Experience idle (Equilibrium) | 2.08 ms | 2.46 ms | 3.28 ms | 315 samples |
| Experience chapter scroll | 2.40 ms | 2.94 ms | 7.00 ms | 3.4 s scroll |
| Experience drag | 2.25 ms | 2.67 ms | 6.36 ms | pointer held |
| Continuum, maximum dispersion | 2.75 ms | 5.91 ms | 8.51 ms | dispersion = 1 |
| Laboratory idle | 2.26 ms | 5.89 ms | 6.41 ms | offset camera |
| Laboratory maximum dispersion | 2.84 ms | 6.09 ms | 7.18 ms | dispersion = 1 |
| Laboratory rapid sliders | 2.61 ms | 6.10 ms | 7.96 ms | 12 changes |
| Laboratory drag | 2.34 ms | 6.12 ms | 7.44 ms | pointer held |

The ordering is the evidence: p50 stays between 2.08 and 2.84 ms in every
workload, including the Laboratory and maximum dispersion, while the p95 tail
moves between roughly 2.5 and 6.1 ms. The tail tracks pose, interface activity,
and timer variance rather than a sustained cost increase. No sample in the final
runs exceeded 16.67 ms of GPU work. Figures are reported as measured; the build
was not tuned to lower the benchmark.

## Verification

```bash
npm run typecheck
npm test
npm run build
npm run accretion:build
npm run experience:verify -- final-experience --full
npm run laboratory:verify -- final-laboratory
npm run navigation:verify -- final-navigation
npm run a11y:audit -- final-accessibility
```

Both browser suites start one managed preview server, launch one owned browser,
use one tab, and release the render lease on exit. Evidence is written under
`evaluation/<phase>/`; set `MATTER_EVIDENCE_ROOT` to redirect a run. Use distinct
phase names for the suites because each writes its own `report.json`. The suites
require a local Chromium-based browser (Microsoft Edge by default, or set
`MATTER_BROWSER_PATH`).

The layout helper `scripts/capture-lab-viewports.mjs` records the drawer geometry,
artwork silhouette, and the mobile/landscape fit; `scripts/audit-accessibility.mjs`
records contrast, focus, target size, tab order, reduced motion, and fallback.

The Laboratory suite covers direct `#laboratory` entry, browser Back/Forward,
all sliders, pause/resume/reset, hover/drag/touch release, PNG dimensions and
non-blank pixels, repeated exports, reduced motion, fallback, 44 px targets,
history cycles, and single-context preservation. The experience suite covers the
four chapters, opening transition, scroll reversal, perturbation, maximum
dispersion, reformation, chapter synchronization, context loss/restore, reduced
motion, and fallback.

Chromium is the exercised browser. WebGL2 behavior in Safari and Firefox is not
claimed as verified; unsupported browsers follow the poster fallback path.

## Known constraints

- The artwork is procedural flow, not a validated fluid simulation.
- The mobile camera fit depends on measured interface geometry; a future layout
  change must keep the header/rail selectors or pass equivalent measurements.
- The PNG export is a client-side capture of the current canvas resolution, not
  an offline high-resolution render.
- The public edition is a static Vite build; it ships no analytics, accounts, or
  server-side component.
