# MATTER — Creative Specification (approved)

Status: **APPROVED** — this document consolidates the owner's approved creative direction. It is not open for renegotiation. Where engineering must choose a mechanism, the choice is recorded in `docs/decision-log.md`, and the approved *experience* remains unchanged.

Related: `docs/art-direction.md` (executable visual parameters), `docs/references.md`, `references/manifest.md`, `docs/roadmap.md`, `docs/plans/mat-002-plan.md`.

---

## 1. Identity

- **Name:** MATTER
- **Tagline:** The invisible forces that shape everything.
- **Category:** Independent experimental immersive website
- **Creative direction:** FIELD × ELEMENT
- **Philosophy:** Scientific in structure. Cinematic in experience.
- **Artistic language:** Scientific Minimalism × Cinematic Immersion × Computational Art
- **Signature experience:** Continuum × Singularity
- **Interaction philosophy:** Observation × Influence
- **Composition:** Immersive Canvas × Cinematic Journey

MATTER explores how invisible forces shape visible matter through real-time interactive computational art. It is not a game, dashboard, physics playground, conventional landing page, or a collection of disconnected effects. **The simulation is the experience.**

## 2. Atmosphere

Scientific precision with the sensory quality of a contemporary digital art installation: restrained typography, deliberate composition, sophisticated lighting, substantial negative space, visually convincing material behaviour.

Forbidden: generic AI aesthetics, excessive gradients, neon cyberpunk, decorative HUD chrome, glassmorphism, unnecessary cards, gimmicky interactions.

## 3. Signature material — Hybrid Matter

One coherent substance capable of changing state, in three visually connected layers:

1. **Dense, sculptural metallic core.**
2. **Granular transitional surface.**
3. **Microscopic flowing particle field.**

The layers must not read as an effect attached to a sphere. They share one BRDF family, one flow field, and one energy scalar; they transition through a single `dispersion` parameter.

## 4. Experience architecture

One cohesive single-page experience, one persistent visual system, four chapters:

| # | Chapter | Intent |
| --- | --- | --- |
| 01 | **Equilibrium** | A calm core with subtle autonomous movement; the visitor discovers the material and its responsiveness. |
| 02 | **Perturbation** | External force disturbs the material; localised deformation, directional influence, reactive energy. |
| 03 | **Continuum** | The material disperses into an expansive flowing field; organic, continuous, cinematic. |
| 04 | **Return** | The material reforms into a cohesive core; restrained editorial identity and a return-to-origin interaction. |

Scroll guides global material state; pointer introduces localised influence. No chapter may feel like an unrelated landing-page section. No excessive pinning, no artificial scroll restriction, no transition that compromises responsiveness.

## 5. Opening

The experience begins with a calm central core emerging from darkness. The hero transitions from **Monumental Identity** to **Pure Immersion**:

- A large MATTER wordmark initially sits behind / interacts compositionally with the material.
- The wordmark moves toward the upper-left perimeter.
- The material becomes the primary focal point.
- Influence is available immediately — no waiting for an intro sequence to finish.

Suggested duration 2–3.3 s, refined by visual review (implementation uses 2.7 s with an ease that can be tuned).

## 6. Visual identity

Palette: Void `#080909`, Ivory `#E8E5DC`, Titanium `#929B9D`, Amber `#C6A477` (used sparingly, to communicate influence or energy). Lighting: cold metallic precision with subtle reactive warmth.

Typography: Neo-Grotesk. Inter Tight (display/wordmark), Inter (editorial/body), IBM Plex Mono (scientific metadata). Validated visually; licenses verified (OFL 1.1).

## 7. Interaction requirements

Idle autonomous movement · pointer proximity disturbance · directional influence on movement · hold/drag stronger deformation · release with gradual inertial recovery · scroll as continuous global transformation · touch adapted while preserving native scrolling · reduced-motion restrained/static presentation.

Must feel responsive, physically inspired, temporally coherent. No abrupt resets, visible animation loops, artificial delays, or uncontrolled chaos. **Compelling with zero interaction.**

## 8. Technical direction

Long-term preferred stack: React, TypeScript, Vite, native WebGPU, WGSL compute, GPU particle simulation, hybrid material rendering, adaptive quality.

GSAP only for editorial/interface choreography — never for animating large particle populations. Do not commit prematurely to a production simulation architecture; the renderer decision for the prototype is recorded in `docs/decision-log.md`.

Prototype approximations must be labelled as such. Procedural deformation, particle interpolation, and curl-noise flow are **not** validated physical fluid dynamics, and no document may claim otherwise.

## 9. Milestone boundaries

- **MAT-001** — this documentation set: creative spec, roadmap, decision log, `AGENTS.md`, MAT-002 plan. ✅ authorized
- **MAT-002** — high-fidelity interactive prototype in the authorized scope. ✅ authorized
- MAT-003 … MAT-009 — planning context only. **Not authorized.**

## 10. Quality gate

Completion requires actual browser-based visual inspection: composition and hierarchy, wordmark proportions, material depth/detail/coherence, lighting restraint, artwork↔interface relationship, opening and transition quality, scroll choreography, pointer responsiveness, mobile composition, artistic identity. Representative screenshots of all four chapters, idle and interactive states, plus at least one dedicated refinement cycle after the initial implementation.

No arbitrary numerical quality scores substitute for evidence. Final subjective artistic approval belongs to the owner.

## 11. Performance philosophy

Temporal fidelity is part of quality: frame presentation, stable pacing, low interaction latency, visual consistency — ahead of impressive rAF counters. Conditional targets on capable hardware: 16.67 ms (60 Hz), 8.33 ms (120 Hz), 6.94 ms (144 Hz). Distinguish rAF intervals, GPU duration, compositor activity and presented frames; if presentation-level data is unavailable, say so. Never claim 120/144 FPS from rAF frequency.

## 12. Engineering assumptions (explicitly not approved creative decisions)

These are implementation hypotheses that may change without violating the creative direction:

1. **Renderer:** WebGL2 + GLSL for MAT-002, because WebGPU (`navigator.gpu`) is absent in the verification environment, making a WebGPU-only artifact unverifiable. Rationale and consequences in the decision log (D-002).
2. **Framework:** React 19 + TypeScript + Vite, matching the approved long-term stack so prototype work is reusable.
3. **Flow model:** curl-noise advection with pointer-injected velocity; explicitly *not* PIC/FLIP (D-004).
4. **Type delivery:** self-hosted `@fontsource` packages (no runtime CDN).
5. **Scroll model:** native scroll with spring-smoothed progress; no pinning or hijacking.
6. **Quality scaling:** internal render scale 0.65–1.0 of CSS pixels, adapted at runtime from measured frame time.

Where an engineering assumption visibly harms the approved experience, the assumption yields — not the specification.
