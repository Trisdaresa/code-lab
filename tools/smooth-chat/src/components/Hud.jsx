import React, { memo, useEffect, useState } from 'react';

// Performance HUD. Its panel state and 300ms sampling interval live here so
// showing live numbers never re-renders the message list.
const Hud = memo(function Hud({ readMetrics, initialOpen = false, fast = false, onFastChange, messageCount = 0 }) {
  const [open, setOpen] = useState(!!initialOpen);
  const [snap, setSnap] = useState(() => readMetrics());

  useEffect(() => {
    if (!open) return undefined;
    setSnap(readMetrics());
    const id = setInterval(() => setSnap(readMetrics()), 300);
    return () => clearInterval(id);
  }, [open, readMetrics]);

  return (
    <div className="hud-wrap">
      <button
        type="button"
        className={`hud-toggle${open ? ' is-open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="perf-hud"
      >
        HUD
      </button>
      {open ? (
        <aside id="perf-hud" className="hud-panel" aria-label="Performance HUD">
          <div className="hud-title">
            <span className="hud-dot" aria-hidden="true" />
            Performance
          </div>
          <div className="hud-grid">
            <span>FPS (1s)</span>
            <strong>{snap.fps}</strong>
            <span>Long frames</span>
            <strong>{snap.longFrames.toLocaleString('en-US')}</strong>
            <span>Messages</span>
            <strong>{Number(messageCount).toLocaleString('en-US')}</strong>
            <span>Rows mounted</span>
            <strong>{snap.mountedRows}</strong>
            <span>Flushes / pushes</span>
            <strong>
              {snap.flushes.toLocaleString('en-US')} / {snap.pushes.toLocaleString('en-US')}
            </strong>
            <span>Render commits</span>
            <strong>{snap.commits.toLocaleString('en-US')}</strong>
          </div>
          <button
            type="button"
            className={`hud-stress${fast ? ' is-on' : ''}`}
            role="switch"
            aria-checked={fast}
            onClick={() => onFastChange(!fast)}
          >
            <span className="switch" aria-hidden="true">
              <span />
            </span>
            <span>Stress: stream fast</span>
          </button>
          <p className="hud-note">Chunks arrive every ~5ms; state still updates once per animation frame.</p>
        </aside>
      ) : null}
    </div>
  );
});

export default Hud;
