# Reference Manifest

Study-only record. **No assets from these sources are stored in, copied into, or served by this repository.** All MATTER visuals are generated at runtime from original GLSL. Stills were inspected from the creators' public pages in a headless browser on 2026-12-01 for the purpose of artistic study.

| # | Reference | Creator | URL | Inspected | Method | Access / licensing note |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Protrude, Flow (2001) | Sachiko Kodama | https://www.sachikokodama.com/en/works/protrude-flow-installation/ | Partial | Page text + page structure; embedded Vimeo (786291435) failed to load in this environment; no stills on page | © Sachiko Kodama. Study only, no assets used. Video not viewable here. |
| 2 | Perceptions in Fluid Times (2011) | onformative for Montblanc | https://onformative.com/work/montblanc-generative-artpiece/ | Yes | Page text, layout screenshot, two artwork stills inspected at full size | © onformative / Montblanc. Study only. |
| 3 | Vision Wall (2022) | FIELD.IO for KAPSARC | https://field.io/work/vision-wall | Partial | Page text + hero composition screenshot; artwork stills were not reliably retrievable | © FIELD.IO / KAPSARC. Study only. |
| 4 | datamatics (2006→) | Ryoji Ikeda | https://www.ryojiikeda.com/project/datamatics/ | Yes | Page text, layout screenshot, installation still inspected at full size | © Ryoji Ikeda. Study only. |
| 5 | AirPods Pro case study | Apple (via D&AD) | https://www.dandad.org/work/d-ad-awards-archive/airpods-pro | No | Consent-management wall blocked body content; programmatic dismissal failed | Not studied. Principles in the brief treated as hypothesis only. |
| 6 | Fluid Particles (2016) | David Li | https://experiments.withgoogle.com/fluid-particles | Partial | Experiment page text + repo listing read; live demo loaded but canvas did not render particles in headless capture | MIT-licensed source (repo), not used. PIC/FLIP not implemented here. |
| 7 | Fluid Particles — live demo | David Li | http://david.li/fluid/ | Partial | Demo UI loaded; wireframe container rendered, particles not visible | Study only. |
| 8 | Fluid Particles — repository | David Li | https://github.com/dli/fluid | Partial | File listing read (`shaders/`, `fluidparticles.js`, `camera.js`) | MIT (per repo). Not copied. |
| 9 | Porsche BlackBox | onformative | https://onformative.com/work/porsche-blackbox/ | No | Not visited (time-bounded); planned directional-particle study remains open | Recorded as unstudied. |
| 10 | WebGPU particles sample | W3C / webgpu samples | https://webgpu.github.io/webgpu-samples/samples/particles/ | No (env) | Cannot run: `navigator.gpu` undefined in this environment | Public sample; not used. Informs MAT-003 plan. |
| 11 | WebGPU computeBoids sample | W3C / webgpu samples | https://webgpu.github.io/webgpu-samples/samples/computeBoids/ | No (env) | Same limitation | Public sample; not used. |
| 12 | WGSL specification | W3C | https://www.w3.org/TR/WGSL/ | No | Not read in depth this session; deferred to MAT-003 | Normative spec, public. |
| 13 | MDN WebGPU API | MDN | https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API | Partial | Capability/fallback behaviour referenced from prior knowledge; env probe confirmed absence | Public docs. |
| 14 | GPU Gems ch. 38 — Fast Fluid Dynamics on the GPU | Mark Harris (NVIDIA) | https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu | No | Conceptual reference only; no solver implemented | Public book chapter. |
| 15 | GPU Gems 3 ch. 30 — Real-Time 3D Fluid Simulation and Rendering | Crane, Llamas, Tariq (NVIDIA) | https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-30-real-time-simulation-and-rendering-3d-fluids | No | Conceptual reference for vorticity/flow character | Public book chapter. |

## Legend
- **Yes** — content and pixels actually inspected.
- **Partial** — some content or pixels inspected; the missing part is stated.
- **No** — could not be inspected; the reason is stated. Nothing is claimed about un-inspected references.

## Typeface licensing record

| Font | Package | License | Bundling |
| --- | --- | --- | --- |
| Inter Tight | `@fontsource/inter-tight` | SIL OFL 1.1 | Self-hosted woff2, with `LICENSE` retained in the package |
| Inter | `@fontsource/inter` | SIL OFL 1.1 | Self-hosted woff2 |
| IBM Plex Mono | `@fontsource/ibm-plex-mono` | SIL OFL 1.1 | Self-hosted woff2 |

Verification step required in MAT-002 verification: confirm each package directory contains an `OFL`/`LICENSE` file and that no font byte is fetched from a third-party CDN at runtime.
