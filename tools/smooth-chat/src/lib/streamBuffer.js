// rAF-batching text buffer.
//
// Producers call push(chunk) on every async callback. Chunks accumulate in
// `pending`; when a frame scheduler is supplied, at most one flush is scheduled
// per animation frame. A flush moves `pending` into `committed` and notifies
// the consumer once, so React sees one state update per frame instead of one
// per chunk.
//
// Without requestFrame (e.g. in unit tests) pushes simply accumulate until
// flush() is called manually.

export class StreamBuffer {
  constructor({ onFlush = null, requestFrame = null, cancelFrame = null, now = () => Date.now() } = {}) {
    this.onFlush = onFlush;
    this._requestFrame = requestFrame;
    this._cancelFrame = cancelFrame;
    this.now = now;

    this.pending = '';
    this.committed = '';

    this.pushes = 0;
    this.flushes = 0;
    this.dropped = 0;
    this.frames = 0;

    this.closed = false;
    this._scheduled = false;
    this._frameId = null;
    this._scheduledAt = null;
  }

  push(chunk) {
    const text = chunk == null ? '' : String(chunk);
    if (this.closed) {
      this.dropped += 1;
      return false;
    }
    this.pushes += 1;
    if (text.length > 0) {
      this.pending += text;
      this._schedule();
    }
    return true;
  }

  _schedule() {
    if (!this._requestFrame || this._scheduled) return;
    this._scheduled = true;
    this._scheduledAt = this.now();
    this._frameId = this._requestFrame(() => {
      this._frameId = null;
      this._scheduled = false;
      this.frames += 1;
      this.flush();
    });
  }

  // Returns the delta that was committed (or '' when nothing was pending).
  // pending is cleared before onFlush runs so a push made during onFlush is
  // kept for the next flush instead of being lost.
  flush() {
    if (!this.pending) return '';
    const delta = this.pending;
    this.pending = '';
    this.committed += delta;
    this.flushes += 1;
    if (this.onFlush) this.onFlush(delta, this.committed);
    return delta;
  }

  cancelFrame() {
    if (this._scheduled && this._frameId != null && this._cancelFrame) {
      this._cancelFrame(this._frameId);
    }
    this._frameId = null;
    this._scheduled = false;
  }

  close() {
    this.closed = true;
    this.cancelFrame();
  }

  getCounters() {
    return {
      pushes: this.pushes,
      flushes: this.flushes,
      dropped: this.dropped,
      frames: this.frames,
      pendingLength: this.pending.length,
      committedLength: this.committed.length,
    };
  }
}

export function createStreamBuffer(options) {
  return new StreamBuffer(options);
}
