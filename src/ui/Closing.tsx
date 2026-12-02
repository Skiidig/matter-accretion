interface ClosingProps {
  onReturn: () => void;
}

export function Closing({ onReturn }: ClosingProps) {
  return (
    <footer className="closing" aria-labelledby="closing-title">
      <div className="closing__column" data-material-mask>
        <h2 id="closing-title" className="closing__mark">
          MATTER
        </h2>
        <p className="closing__tagline">The invisible forces that shape everything.</p>
        <p className="closing__meta">EXPERIMENT 01 — FIELD × ELEMENT</p>
        <button className="closing__button" type="button" onClick={onReturn}>
          RETURN TO ORIGIN
        </button>
        <p className="closing__fine">PROTOTYPE · RENDERED IN WEBGL2 · 2026</p>
      </div>
    </footer>
  );
}
