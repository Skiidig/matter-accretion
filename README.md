# MATTER — ACCRETION

**The invisible forces that shape everything.**

![A pale granular material folding through a dark field.](public/social-preview.png)

MATTER is an interactive computational artwork about material concentration,
dispersion, and localized influence. One persistent material runs through four
chapters — Equilibrium, Perturbation, Continuum, Return — shaped by native
scroll and by local pointer force. The rendering is the experience: there are no
separate scenes to cross-fade, only one field whose density, dispersion, and
flow respond to where you are and what you touch.

Live edition: **<https://matter-accretion.vercel.app>**

## The experience

- **Four chapters.** Scroll position drives a single continuum: a held silver
  seam, then local perturbation under the pointer, then dispersion into grains
  and curved paths, then a return as the currents draw together. Scroll is
  native; nothing is hijacked.
- **Interactive Laboratory.** A dedicated workspace shares the same canvas,
  field, and WebGL2 context, with four bounded controls (density, field
  strength, dispersion, flow speed), pause/resume, reset, and a client-side PNG
  export of the current composition.
- **Editorial interface at the perimeter.** The central area belongs to the
  material; text sits at the edges, with real headings, landmarks, keyboard
  controls, and a polite status region.

The material is procedural: an SDF core displaced by layered fbm and pointer
ridges, lit by a small studio environment, with a granular shell sampled from
the same density field. The flow is an artistic device built from curl noise and
pointer-injected velocity. It is **not** a validated fluid simulation, and this
project makes no scientific claim about the behaviour it depicts.

## Architecture

- WebGL2 and hand-written GLSL ES 3.00. No Three.js or Babylon: the material is
  authored rather than assembled from stock shading.
- One `WebGL2RenderingContext` for the session. The density field is baked once
  into a 224 × 184 × 112 3D texture; the volume pass raymarches it at 56 steps
  into an offscreen target, and a particle pass draws a `gl.POINTS` shell from
  the same texture. Chapter, Laboratory, and export all reuse that context.
- React 19 and TypeScript (strict) for the interface and state; GSAP animates
  only the opening wordmark and editorial transitions. Scroll and pointer
  smoothing are springs inside the render loop.
- Export renders the current view into a temporary framebuffer, reads it back,
  and encodes a PNG in the browser. Dimensions follow the live canvas, so a
  downscaled mobile composite produces a smaller file than the desktop one.

More detail: [`docs/technology.md`](docs/technology.md),
[`docs/creative-specification.md`](docs/creative-specification.md),
[`docs/art-direction.md`](docs/art-direction.md).

## Stack

| Layer | Choice |
| --- | --- |
| UI | React 19, TypeScript strict |
| Build | Vite 6, ES2022 output |
| Rendering | WebGL2, GLSL ES 3.00 |
| Motion | GSAP for the opening wordmark and UI transitions only |
| Type | Inter Tight, Inter, IBM Plex Mono via `@fontsource` |
| Tests | Vitest, Node's test runner, Playwright through `playwright-core` |

## Run locally

Requires Node 20 or newer and a WebGL2-capable browser.

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build      # tsc -b && vite build
npm run preview    # production build on http://localhost:4199
npm run typecheck
npm test
```

The standalone Laboratory build is separate:

```bash
npm run accretion:build     # outputs prototype/accretion-lab/dist
npm run accretion:preview   # serves it on http://localhost:5184
```

Preview and verification commands share a render lease so only one rendering
session runs at a time; `npm run lease:status` reports whether it is free.

## Accessibility and failure

- The canvas is decorative (`aria-hidden`); the opening carries a text
  description of the material and each chapter is a real section with a
  heading. The Laboratory becomes a `main` landmark while active.
- Every control is keyboard reachable with a visible focus ring; range inputs
  expose a label, value, and `aria-valuetext`. Export, pause, and reset messages
  are announced through a polite status region.
- `prefers-reduced-motion` renders a static composition and keeps the controls
  usable.
- Without WebGL2, or when shader compilation fails, the page shows the in-repo
  poster and an explicit note that live rendering is unavailable. It is never a
  blank canvas.

## Measured performance

GPU time is read from `EXT_disjoint_timer_query_webgl2` after a warmup window,
over roughly 240 frames per workload, and reported as p50, p95, and max. CPU
work and frame intervals are recorded separately; `requestAnimationFrame` counts
are not presented as refresh-rate claims.

Measurement machine: Windows desktop, NVIDIA RTX 4060, Chromium through
`playwright-core`, 1920 × 1080 viewport, device scale 1. Figures are only
comparable at the same viewport, canvas scale, field pose, and window.

| Workload | GPU p50 | GPU p95 | GPU max |
| --- | ---: | ---: | ---: |
| Experience idle (Equilibrium) | 2.08 ms | 2.46 ms | 3.28 ms |
| Experience chapter scroll | 2.40 ms | 2.94 ms | 7.00 ms |
| Experience drag | 2.25 ms | 2.67 ms | 6.36 ms |
| Continuum, maximum dispersion | 2.75 ms | 5.91 ms | 8.51 ms |
| Laboratory idle | 2.26 ms | 5.89 ms | 6.41 ms |
| Laboratory drag | 2.34 ms | 6.12 ms | 7.44 ms |

The sustained cost (p50) stays between 2.08 and 2.84 ms across every measured
workload, including maximum dispersion and the Laboratory; the p95 tail varies
with pose and interface state. No final-run sample exceeded 16.67 ms of GPU work.
These numbers describe one physical machine and are not a claim about other
hardware, browsers, or mobile devices.

## Known limitations

- The flow field is procedural, not a validated physical simulation.
- Chromium is the exercised browser. Safari and Firefox follow the same path but
  have not been verified to the same depth; unsupported configurations fall back
  to the poster.
- Mobile checks were performed with viewport emulation, not on physical
  handsets. Snapdragon X performance is unmeasured.
- GPU allocation failure is covered at the simulation level, not by inducing a
  physical out-of-memory condition.
- The PNG export captures the live canvas resolution; it is not an offline
  high-resolution renderer.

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

The browser suites start one managed preview server, launch one owned browser,
use one tab, and release the render lease on exit. They require a local
Chromium-based browser (Microsoft Edge by default, or set `MATTER_BROWSER_PATH`).
Reports and screenshots are written under `evaluation/`, which is local output
and not tracked.

## License and attribution

- **Project source code** is released under the [MIT License](LICENSE).
- **Third-party software and fonts** keep their own licenses: React, React DOM
  and Scheduler (MIT), the Vite modulepreload runtime (MIT), GSAP (GreenSock
  standard "no charge" license), and Inter, Inter Tight and IBM Plex Mono
  (SIL Open Font License 1.1). Full texts and copyright notices are in
  [`public/THIRD_PARTY_NOTICES.txt`](public/THIRD_PARTY_NOTICES.txt), which is
  also copied into every production build.
- **Artwork and visual assets** — the rendered compositions, the poster, the
  favicon, and the social preview — are generated by this project's renderer.
  The MIT license covers the source code; it does not transfer ownership of the
  artwork, the MATTER name, or the identity of the work.

No third-party images, models, or textures are bundled. `references/manifest.md`
records the external works studied during development; none of their assets are
included.
