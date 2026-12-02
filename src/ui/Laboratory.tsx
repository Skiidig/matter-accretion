import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import type { LaboratoryControls } from '../experience/laboratory';

interface LaboratoryProps {
  controls: LaboratoryControls;
  paused: boolean;
  reducedMotion: boolean;
  renderStatus: 'pending' | 'live' | 'fallback';
  exporting: boolean;
  statusMessage: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Increments when the skip link asks for the controls, including the mobile drawer. */
  focusControls: number;
  onControlChange: (key: keyof LaboratoryControls, value: number) => void;
  onTogglePause: () => void;
  onReset: () => void;
  onExport: () => void;
  onReturn: () => void;
}

const SLIDERS: readonly { key: keyof LaboratoryControls; id: string; label: string }[] = [
  { key: 'density', id: 'lab-density', label: 'Density' },
  { key: 'fieldStrength', id: 'lab-field-strength', label: 'Field strength' },
  { key: 'dispersion', id: 'lab-dispersion', label: 'Dispersion' },
  { key: 'flowSpeed', id: 'lab-flow-speed', label: 'Flow speed' },
];

export function Laboratory({
  controls,
  paused,
  reducedMotion,
  renderStatus,
  exporting,
  statusMessage,
  headingRef,
  focusControls,
  onControlChange,
  onTogglePause,
  onReset,
  onExport,
  onReturn,
}: LaboratoryProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const firstControlRef = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef(false);
  const unavailable = renderStatus === 'fallback';
  const exportDisabled = renderStatus !== 'live' || exporting;

  useEffect(() => {
    if (!focusControls) return;
    pendingFocus.current = true;
    setMobileOpen(true);
  }, [focusControls]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    // Wait until the collapsed mobile drawer has actually been committed.
    const drawerCollapsed = toggleRef.current
      ? getComputedStyle(toggleRef.current).display !== 'none'
      : false;
    if (drawerCollapsed && !mobileOpen) return;
    pendingFocus.current = false;
    const first = firstControlRef.current;
    if (first && !first.disabled) first.focus();
    else controlsRef.current?.focus();
  }, [focusControls, mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMobileOpen(false);
      toggleRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const guidance = unavailable
    ? 'Live rendering is unavailable. Controls and PNG export require WebGL2.'
    : paused
      ? reducedMotion
        ? 'Reduced motion is active. Adjust controls to compose a still, or resume motion.'
        : 'Field paused. Adjust controls to compose a still, or resume motion.'
      : 'Move over the field to disturb it. Drag to bend a current, then release.';

  return (
    <main
      id="laboratory"
      className="lab-studio"
      aria-labelledby="lab-studio-title"
      data-open={mobileOpen ? 'true' : 'false'}
    >
      <div className="lab-rail">
        <div className="lab-rail__top">
          <h1 id="lab-studio-title" ref={headingRef} tabIndex={-1}>
            Laboratory
          </h1>
          <button
            ref={toggleRef}
            type="button"
            className="lab-drawer-toggle"
            aria-expanded={mobileOpen}
            aria-controls="lab-controls-body"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? 'Hide controls' : 'Controls'}
          </button>
        </div>

        <p className="lab-guidance">{guidance}</p>

        <div id="lab-controls-body" className="lab-drawer-body">
          <p className="lab-note">An artistic study, not a physical simulation.</p>

          <div className="lab-controls" role="group" aria-label="Material controls" ref={controlsRef} tabIndex={-1}>
            {SLIDERS.map(({ key, id, label }, index) => {
              const value = controls[key];
              const progress = `${value}%`;
              return (
                <div className="lab-control" key={key}>
                  <div className="lab-control__header">
                    <label htmlFor={id}>{label}</label>
                    <output htmlFor={id} className="lab-control__value">
                      {value}%
                    </output>
                  </div>
                  <input
                    id={id}
                    ref={index === 0 ? firstControlRef : undefined}
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={value}
                    aria-valuetext={`${value} percent`}
                    disabled={unavailable}
                    style={{ '--slider-progress': progress } as CSSProperties}
                    onChange={(event) => onControlChange(key, event.currentTarget.valueAsNumber)}
                  />
                </div>
              );
            })}
          </div>

          <button type="button" className="lab-return lab-return--drawer" onClick={onReturn}>
            Return to experience
          </button>
        </div>

        <div className="lab-actions" role="group" aria-label="Laboratory actions">
          <button
            type="button"
            className="lab-action"
            onClick={onTogglePause}
            disabled={unavailable}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            className="lab-action"
            onClick={onReset}
            disabled={unavailable}
          >
            Reset
          </button>
          <button
            type="button"
            className="lab-action lab-action--primary"
            onClick={onExport}
            disabled={exportDisabled}
            aria-busy={exporting || undefined}
          >
            {exporting ? 'Exporting…' : 'Export PNG'}
          </button>
        </div>

        <p className="lab-status" role="status" aria-live="polite">
          {statusMessage}
        </p>

        <button type="button" className="lab-return lab-return--desktop" onClick={onReturn}>
          Return to experience
        </button>
      </div>
    </main>
  );
}
