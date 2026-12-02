# MATTER — Art Direction

This document converts the approved creative direction into executable visual parameters. It is binding for MAT-002. Where a number appears, it is a starting value to be refined against rendered output — never a reason to skip looking.

Philosophy: **Scientific in structure. Cinematic in experience.**
Language: Scientific Minimalism × Cinematic Immersion × Computational Art.
Signature: **Continuum × Singularity**. Interaction: **Observation × Influence**.

---

## 1. Palette

| Token | Value | Use |
| --- | --- | --- |
| `--void` | `#080909` | Page ground, deepest shadow, negative space |
| `--ivory` | `#E8E5DC` | Primary type, wordmark, core highlight family |
| `--titanium` | `#929B9D` | Secondary type, metadata, cold metal mid-tone |
| `--amber` | `#C6A477` | **Accent only** — influence, energy, presence of force |

Derived:
- `--hairline: rgba(232,229,220,0.10)` — 1px rules, chapter index ticks.
- `--type-secondary: rgba(232,229,220,0.74)` — lede and body copy (contrast ≈ 11:1 on void).
- `--type-meta: rgba(146,155,157,0.86)` — mono metadata (contrast ≈ 6.4:1 on void).
- `--amber-dim: rgba(198,164,119,0.55)`.

**Discipline:** amber may never exceed ~3 % of any frame's area, and may never be used as a decorative fill. It is a *signal of influence*, so it appears only where the pointer has actually acted, never as an idle glow. No gradients as decoration; the only gradients in the interface are hairlines fading at their ends and the material's own light.

## 2. Typography

| Role | Family | Weight | Size | Tracking | Case |
| --- | --- | --- | --- | --- | --- |
| Wordmark / display | **Inter Tight** | 500 | `clamp(88px, 20.5vw, 336px)` hero; settles to `11px` mono-adjacent mark at perimeter | `-0.045em` | UPPER |
| Chapter title | **Inter Tight** | 400 | `clamp(38px, 5.4vw, 78px)` | `-0.02em` | sentence |
| Lede | **Inter** | 400 | `clamp(17px, 1.45vw, 21px)`, line-height 1.5 | `-0.005em` | sentence |
| Body | **Inter** | 400 | `15.5px`, line-height 1.68 | `0` | sentence |
| Metadata | **IBM Plex Mono** | 400 | `10.5px`, line-height 1.7 | `0.16em` | UPPER |

Rules
- Max measure: lede 46ch, body 42ch. Text never spans the full desktop width.
- Sentence case for editorial titles and body. Uppercase reserved for mono metadata and the wordmark — this contrast is the "scientific" register.
- No display font substitutes, no condensed grotesques, no all-caps marketing headlines, no oversized headline + emoji-arrow pairing.
- Numerals in metadata use Plex Mono tabular figures: `CHAPTER 01 / 04`.
- Licensing: Inter Tight, Inter and IBM Plex Mono are SIL Open Font License 1.1. Bundled locally via `@fontsource` (self-hosted woff2), no external font CDN at runtime. Verify the license files ship with the packages before release.

## 3. Grid and composition

Desktop ≥ 1280px:
- 12 columns, 24px gutter, outer margin `clamp(28px, 4.4vw, 72px)`.
- Canvas full-bleed and fixed; editorial text sits in the column grid above it.
- Perimeter anchors: wordmark upper-left (after opening), `FIELD × ELEMENT` upper-right, chapter index lower-left, scroll cue lower-right.
- The central 60 % of the viewport is reserved for the material. No text over the core's centre; copy enters at the left or right column edges and never covers the core's silhouette.

Tablet 768–1279px:
- 8 columns, 20px gutter, margin 32px. Chapter title scale clamps to 44px. Core radius 30vh.

Mobile ≤ 767px (reference 390×844):
- 4 columns, 16px gutter, margin 20px.
- Core sits in the upper 52 % of the first viewport, wordmark above it at `clamp(52px, 17vw, 92px)`.
- Copy below the fold, single column, native scrolling preserved, no pinning.
- Mono metadata strips to the essentials (`CHAPTER 02 / 04`), never wraps into two lines.

## 4. The material — Hybrid Matter

One substance in three connected states. Not a sphere with a particle effect attached.

### 4a. Sculptural core (state A)
- Analytic SDF: sphere radius 1.0, displaced by 3-octave value/simplex fbm at amplitude 0.055 idle, 0.10 in perturbation.
- Magnetic ridges: displacement along the pointer-to-surface direction, `amplitude = 0.30 * influence^1.6`, falloff in world space with radius 0.75, so ridges *travel* with the pointer rather than staying pinned.
- Shading: metallic F0 `0.72`, GGX roughness `0.16` (wet) → `0.30` (granular), Fresnel-Schlick 5th power.
- Environment: procedural studio — cool top-left key (soft, large), narrow cool strip right, warm amber low-right rim at low intensity, deep void floor. Reflections must show *structure* (soft box edges), not a flat gradient smear.
- Crease occlusion: march-step occlusion multiplied into the diffuse+spec ambient, minimum 0.18, so folds go near-black.
- Edges: 1px-regime anti-aliasing via SDF gradient normalisation and `fwidth`; no jaggies on the silhouette.

### 4b. Granular transition (state B)
- From `r = 1.0` outward to `r = 1.55`, the surface erodes: high-frequency noise threshold carves the shell into grains of varying size.
- Grains retain the *same BRDF* as the core. This is the single most important rule: grains must be lit like matter, not like dust sprites.
- Density falls as `smoothstep(1.55, 1.0, r)`, modulated by fbm, giving a ragged, organic boundary — never a perfect ring.
- Grain specular continues the core's highlight path so the eye tracks one continuous specular family across the transition.

### 4c. Microscopic flowing field (state C)
- 48 000 points at 1920×1080 (scaled by area, quality tier, and device class), distributed in a shell `1.05–2.4`.
- Advection: curl of a 3-octave noise field (divergence-free by construction), plus radial breathing, plus pointer-injected velocity with exponential decay (τ = 0.55 s).
- Shading per point: size attenuation `1/depth`, soft circular falloff, brightness from `dot(normal, light)`, depth fade into void, and mutual occlusion approximated by a low-frequency density field so clusters read as bodies.
- Cohesion: particle count is irrelevant without velocity coherence — nearby grains share a flow, which is what makes a field rather than static.
- **Honesty label:** this is procedural flow, *not* validated fluid dynamics. No pressure projection, no PIC/FLIP, no conservation claims.

### 4d. Cross-state continuity
- All three states share a single `energy` scalar and a single flow field, so a change in one state propagates visibly into the others.
- State A→B→C is driven by one `dispersion` parameter 0→1, not by scene swaps.

## 5. Chapter choreography

Scroll progress `p ∈ [0,1]` across roughly 5.2 viewport heights. No pinning, no scroll hijack, native scroll only.

| p | Chapter | Material | Interface |
| --- | --- | --- | --- |
| 0.00–0.22 | 01 Equilibrium | Core coherent, radius 1.0, breathing ±1.5 % at 0.09 Hz, fbm 0.055, particles settled in shell | Hero wordmark, then chapter title left column |
| 0.22–0.50 | 02 Perturbation | Ridges engage, pointer influence radius 0.32 NDC, amber rim rises with pointer speed, roughness 0.16→0.24 | Interaction hint `MOVE · HOLD · RELEASE`, energy tick at right edge |
| 0.50–0.78 | 03 Continuum | `dispersion` 0→1: core erodes outside-in, radius 1.0→2.2, grains align to one flow axis, camera drifts back 0.6 | Copy thins out; chapter 03 title holds briefly then releases |
| 0.78–1.00 | 04 Return | Reverse merge, core reforms tighter at 0.94, field settles, energy decays to 0 | Closing identity: wordmark, tagline, `RETURN TO ORIGIN` control |

Camera: slow dolly only. No orbiting, no shake, no FOV pulsing. Motion must feel like a locked-off cinema camera with subtle breathing, not a 3D viewer.

## 6. Opening — Monumental Identity → Pure Immersion

- `t = 0`: void. Material exposure ramps 0→1 over 1.6 s (ease-out cubic). Wordmark at 0.98 opacity, centred, occupying ~86 % of the measure, the core overlapping its centre and occluding the middle letters.
- `t = 0 → 2.7 s`: wordmark migrates to the upper-left perimeter and scales down to the small mark; simultaneously the core rises to the optical centre and gains contrast.
- Interaction is live from the first frame. No "click to begin", no loader gate beyond asset readiness.
- On scroll, the hero wordmark does not fight the chapter titles: it is gone (perimeter mark remains) by the time chapter 01's title arrives.

## 7. Interaction

| Input | Behaviour |
| --- | --- |
| Idle | Breathing, fbm drift, slow specular crawl. Compelling with zero input. |
| Pointer proximity | Localised displacement with a soft falloff; energy rises on approach, decays on retreat. |
| Pointer motion | Directional ridge alignment + velocity-proportional amber rim intensity. |
| Hold / drag | Influence multiplier 2.2, displacement deepens, grains near the contact point lift off the surface. |
| Release | Exponential inertial recovery (τ = 0.55 s) with slight overshoot; no snap-back. |
| Scroll | Continuous global state transformation via spring-smoothed progress (stiffness ~90, damping ~26). |
| Touch | Single-finger proximity/drag only where it does not block vertical scroll (`touch-action: pan-y`); no horizontal interference. |
| Reduced motion | Static, fully legible composition; no autonomous movement, no camera drift; interface still navigable. |

## 8. What MATTER must never look like

- A glowing wireframe sphere with orbiting dots.
- Neon cyberpunk, chromatic aberration, scanline overlays, glitch.
- Glassmorphism cards, floating panels, dashboard HUDs, fake telemetry numbers.
- Heavy bloom hiding low geometry detail; bloom is capped well below "glow".
- A gradient mesh background pretending to be a material.
- Stock "AI art" 3D blobs with plastic specular and no crease occlusion.
- Copy that explains the website instead of the subject.

## 9. Success criteria for a frame

A single still must satisfy: (1) the material reads as one substance with a dense core and a thinning granular edge; (2) the creases are dark and the highlights are directional and warm-on-cool; (3) type sits on the perimeter with generous air; (4) amber appears in at most one region and means something; (5) removing the type would still leave a composition worth looking at.
