/**
 * Static composition used when WebGL2 (or shader compilation) is unavailable.
 * It never substitutes for the material with a stock image: it is a radial void
 * gradient and procedural grain, plus an explicit statement of the failure.
 */
export function PosterFallback() {
  return (
    <>
      <div className="poster" aria-hidden="true">
        <div className="poster__core" />
        <div className="poster__grain" />
      </div>
      <p className="poster__note">RENDERER UNAVAILABLE — STATIC VIEW</p>
    </>
  );
}
