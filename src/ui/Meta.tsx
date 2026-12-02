import type { RefObject } from 'react';
import { ProgressBar } from './ProgressBar';

interface MetaProps {
  settled: boolean;
  dimmed: boolean;
  quiet: boolean;
  markRef: RefObject<HTMLHeadingElement | null>;
}

/**
 * Fixed perimeter interface: brand mark, field label, year and scroll progress.
 * All of it is above the material; only the monumental hero wordmark is below.
 * Chapter numerals live in the sections, never duplicated down here.
 */
export function Meta({ settled, dimmed, quiet, markRef }: MetaProps) {
  return (
    <>
      <div
        className="meta meta--brand"
        data-settled={settled ? 'true' : 'false'}
        data-dim={dimmed ? 'true' : 'false'}
      >
        <h1 ref={markRef} className="masthead__mark">
          MATTER
        </h1>
        <p className="masthead__line" data-settled={settled ? 'true' : 'false'}>
          The invisible forces that shape everything.
        </p>
      </div>

      <p
        className="meta meta--top-right"
        aria-hidden="true"
        data-dim={dimmed || quiet ? 'true' : 'false'}
      >
        FIELD × ELEMENT
      </p>

      <p className="meta meta--bottom-left" data-dim={dimmed ? 'true' : 'false'}>
        MATTER — 2026
      </p>

      <ProgressBar dimmed={dimmed} />
    </>
  );
}
