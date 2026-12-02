import type { ChapterCopy, RailRow } from '../experience/chapters';

interface ChapterProps {
  chapter: ChapterCopy;
}

function Rail({ rows }: { rows: readonly RailRow[] }) {
  return (
    <dl className="chapter__rail" data-material-mask>
      {rows.map((row) => (
        <div className="chapter__rail-row" key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Chapter({ chapter }: ChapterProps) {
  const id = `chapter-${String(chapter.number).padStart(2, '0')}`;
  const titleId = `${id}-title`;

  return (
    <section
      id={id}
      className={`chapter chapter--${chapter.side}`}
      aria-labelledby={titleId}
    >
      <div className="chapter__inner">
        <p className="chapter__index" data-material-mask>{chapter.index}</p>

        <h2 id={titleId} className="chapter__title" data-material-mask>
          {chapter.title}
        </h2>

        <div className="chapter__prose" data-material-mask>
          <p className="chapter__lede">{chapter.lede}</p>
          <p className="chapter__body">{chapter.body}</p>
          {chapter.hint ? <p className="chapter__hint">{chapter.hint}</p> : null}
        </div>

        {/* Sits in the title's baseline row on desktop, after the copy on compact
            layouts (where the grid collapses to one column). */}
        {chapter.rail ? <Rail rows={chapter.rail} /> : null}

        <p className="sr-only">{chapter.materialDescription}</p>
      </div>
    </section>
  );
}
