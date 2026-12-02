# ACCRETION — standalone laboratory

A visual laboratory with one orthographic camera, one directional silver light,
and one WebGL2 density field. The first composition was chosen after reviewing
two configurations; the second composition raises the upper current and opens
more room in the left cavity.

## Managed preview

Run from the repository root with dependencies installed.

```powershell
npm run accretion:build
npm run accretion:preview
```

Open `http://127.0.0.1:5184/`. Choose A, B, or C in the bottom controls. Move the
pointer for light influence, then press and drag to bend the material locally.
**Dispersion** opens and reforms the field. **Influence** and **Flow speed** set
the response and the idle rate. Clear **Animate** to hold the field pose while
the pointer influence settles. **Reset** restores the pose and field settings.
Use `?mode=b&composition=2&idle=0` to inspect alternative volumes. The reduced
motion preference holds the opening pose and allows static dispersion changes.
When WebGL2 is unavailable, the lab shows a captured poster and a status message.

Stop the preview with Ctrl+C before starting verification. The runner uses the
same MATTER render lease and closes the tab, browser, and server it owns.

```powershell
npm run accretion:verify -- acc-003-review a b c c-idle c-hover c-drag c-spread c-return c-record c-pointer c-cycle c-controls c-touch c-reduced c-fallback
npm run lease:status
```

Artifacts are written under `evaluation/mat-acc-002/acc-003-review/`. `c.png` is
the selected 1920×1080 still. The report carries the build SHA-256 and checks the
files actually served by the preview. `c-idle.png` comes from playback, while
`c-later.png` holds the field at second 12. The `idle.webm` recording is taken in
a separate session from the timing samples, at a requested capture rate of
30 fps. Pointer and dispersion-cycle recordings use the names `pointer.webm` and
`cycle.webm`.

## Field and optical approach

- Anisotropic density bands stack in depth. A compressed fold profile,
  flow-aligned relief, and local density reduction form the folds and cavities.
  The shader stores the result once into a 224×184×112 RGBA8 3D texture. The red
  channel encodes the density root and the green channel encodes the filament
  density fraction.
- **A** takes deterministic density-weighted samples to obtain 212,000 grains
  with stable identity. Weights follow density, gradient, and filament
  contribution. Size and opacity still vary with the seed and the local
  structure.
- **B** raymarches at most 56 steps through a volume at 75 % linear resolution.
  Two local samples integrate dense segments smoothly. A central gradient, a
  narrow silver response, and three optical-depth samples direct light onto the
  backs of the folds. The 75 % volume ratio and DPR 1 stay fixed during
  measurement.
- **C** allocates part of the optical contribution in low density to grains.
  Each grain estimates the layer in front of it through ten density samples.
  Premultiplied alpha compositing runs in fixed vertex order, so transmission and
  opacity sharing are a visual approximation.
- Idle motion maps position along curved paths with different amplitudes.
  Dispersion opens the folds by depth and continuously changes grain extinction
  and contribution. The pointer takes depth from the density texture along the
  orthographic ray, then applies a locally bounded push. Grains use the forward
  mapping and the raymarch uses its inverse, with three iterations to invert the
  local push. Shadows use the origin space, while grain transmission approximates
  the curved ray with two segments. This motion is procedural.

An optional GPU timer measures draw commands after a 30-frame warmup. CPU work
and submission time, rAF intervals, and GPU duration are recorded separately per
workload. The lab unit test runs with
`npm exec vitest run -- --root prototype/accretion-lab src/motion.test.ts`.
Headless capture measures short work samples. Physical presentation cadence and
Snapdragon X require separate testing.
