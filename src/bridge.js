// The bridge hub: jobs for the Safari extension. Safari lets the extension call the app, but the app
// cannot reliably call the extension, so the extension long-polls for work (next) and posts what
// happened (complete). Engine code submits a job and waits for its result.
//
// Safari runs one copy of the extension per Safari profile, each seeing only its own profile's
// windows, and every copy polls. Each says who it is (instance), which windows it has and when its
// profile last had focus. A job about a window goes to the copy that has it; any other job goes to
// the copy whose profile was focused last.

export class BridgeError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export class BridgeHub {
  constructor({ jobTimeout = 20000, staleAfter = 35000, ackTimeout = 1000, now = () => Date.now() } = {}) {
    this.jobTimeout = jobTimeout;   // how long a submitted job may wait for the extension
    // A handed-out job must be acknowledged this soon, or it is handed out again: the answer to a
    // long poll can be lost on its way through Safari, and the job with it (most often in the first
    // seconds after the app starts). Acknowledgements normally arrive within 25 ms; the extension
    // runs a job it is sent twice only once.
    this.ackTimeout = ackTimeout;
    this.acks = new Map();          // id -> timer, for jobs handed out but not yet acknowledged
    this.staleAfter = staleAfter;   // the extension counts as connected if it asked this recently
    this.now = now;
    this.nextId = 1;
    this.queue = [];                // jobs not yet handed out
    this.pending = new Map();       // id -> { resolve, reject, timer }
    this.waiters = [];              // extension polls waiting for a job
    this.lastSeen = 0;
    this.recent = [];               // the last 50 jobs' timelines, for diagnosing stalls (status())
    this.info = null;               // what the extension said about itself on its last poll
    this.instances = new Map();     // instance -> { lastSeen, windows: Set, focusedAt, info }
  }

  // Records what a copy of the extension said about itself.
  hello(info) {
    if (!info || typeof info !== 'object') return;
    this.info = info;
    const id = String(info.instance || 'default');
    const rec = this.instances.get(id) || { windows: new Set(), focusedAt: 0 };
    rec.lastSeen = this.now();
    if (Array.isArray(info.windows)) rec.windows = new Set(info.windows.map(Number));
    rec.focusedAt = Math.max(rec.focusedAt || 0, Number(info.focusedAt) || 0);
    rec.info = info;
    this.instances.set(id, rec);
    return id;
  }

  live() {
    return [...this.instances.entries()].filter(([, r]) => this.now() - r.lastSeen < this.staleAfter);
  }

  // Which copy should do this job: null means any.
  targetFor(job) {
    const live = this.live();
    if (live.length < 2) return null;
    const w = job.args && job.args.windowId;
    if (w !== undefined && w !== null) {
      const owner = live.find(([, r]) => r.windows.has(Number(w)));
      if (owner) return owner[0];
    }
    live.sort(([, a], [, b]) => (b.focusedAt - a.focusedAt) || (b.windows.size - a.windows.size));
    return live[0][0];
  }

  get connected() { return this.lastSeen > 0 && this.now() - this.lastSeen < this.staleAfter; }

  status() {
    const instances = this.live().map(([id, r]) => ({ id, windows: [...r.windows], focusedAt: r.focusedAt || null, version: r.info && r.info.version }));
    return { connected: this.connected, lastSeen: this.lastSeen || null, queued: this.queue.length, pending: this.pending.size, waiting: this.waiters.length, extension: this.info, instances, recent: this.recent };
  }

  // Engine side: queue a job and wait for the extension's answer.
  submit(op, args = {}, { timeout = this.jobTimeout } = {}) {
    if (typeof op !== 'string' || !op) return Promise.reject(new BridgeError('A job needs an op.', 'BAD_JOB'));
    const job = { id: this.nextId++, op, args };
    const trace = { id: job.id, op, at: this.now(), handed: [], acked: null, done: null, ok: null };
    this.recent.push(trace);
    if (this.recent.length > 50) this.recent.shift();
    Object.defineProperty(job, 'trace', { value: trace, enumerable: false });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(job.id);
        this.unack(job.id);
        trace.done = this.now() - trace.at; trace.ok = 'timeout';
        this.queue = this.queue.filter((j) => j.id !== job.id);
        reject(new BridgeError(
          this.connected
            ? `The Safari extension did not finish "${op}" in time.`
            : 'The Safari extension is not connected. Turn it on in Safari Settings > Extensions, and keep Safari open.',
          this.connected ? 'TIMEOUT' : 'NOT_CONNECTED'));
      }, timeout);
      this.pending.set(job.id, { resolve, reject, timer, job });
      this.dispatch(job);
    });
  }

  // Hands a job to a waiting poll, or queues it.
  dispatch(job, front = false) {
    job.target = this.targetFor(job);
    const i = this.waiters.findIndex((w) => !job.target || w.instance === job.target);
    if (i >= 0) { const [w] = this.waiters.splice(i, 1); this.handedOut(job, w.instance); w.give(job); }
    else if (front) this.queue.unshift(job);
    else this.queue.push(job);
  }

  handedOut(job, instance) {
    job.takenBy = instance;
    job.tries = (job.tries || 0) + 1;
    if (job.trace) job.trace.handed.push(this.now() - job.trace.at);
    this.unack(job.id);
    this.acks.set(job.id, setTimeout(() => {
      this.acks.delete(job.id);
      // Still waiting for its result and never acknowledged: it was lost. Try again, at most 5 times.
      if (this.pending.has(job.id) && job.tries < 5) this.dispatch(job, true);
    }, this.ackTimeout));
  }

  unack(id) {
    const t = this.acks.get(id);
    if (t) { clearTimeout(t); this.acks.delete(id); }
  }

  // Extension side: it received this job and is working on it.
  ack(id) {
    this.lastSeen = this.now();
    const tr = this.recent.find((r) => r.id === Number(id));
    if (tr && tr.acked === null) tr.acked = this.now() - tr.at;
    this.unack(Number(id));
    return this.pending.has(Number(id));
  }

  // Extension side: the next job, waiting up to `wait` ms for one. Resolves null when none came.
  // signal: aborted when the poll's connection closes, so no job is handed to a poll nobody hears.
  next({ wait = 25000, info = null, signal } = {}) {
    this.lastSeen = this.now();
    const instance = info ? this.hello(info) : 'default';
    // Jobs may have been queued for a copy that had not said who it was yet: route them again.
    for (const j of this.queue) j.target = this.targetFor(j);
    const qi = this.queue.findIndex((j) => !j.target || j.target === instance);
    if (qi >= 0) { const [job] = this.queue.splice(qi, 1); this.handedOut(job, instance); return Promise.resolve(job); }
    return new Promise((resolve) => {
      let done = false;
      const give = (j) => { if (!done) { done = true; clearTimeout(timer); resolve(j); } };
      const entry = { instance, give };
      const drop = () => { this.waiters = this.waiters.filter((w) => w !== entry); give(null); };
      const timer = setTimeout(() => { this.lastSeen = this.now(); drop(); }, wait);
      if (signal) { if (signal.aborted) return drop(); signal.addEventListener('abort', drop, { once: true }); }
      this.waiters.push(entry);
    });
  }

  // Extension side: the result of a job it was given.
  complete(id, { ok, value, error } = {}) {
    this.lastSeen = this.now();
    const p = this.pending.get(Number(id));
    this.unack(Number(id));
    const tr = this.recent.find((r) => r.id === Number(id));
    if (tr && tr.done === null) { tr.done = this.now() - tr.at; tr.ok = ok ? 'ok' : 'error'; }
    if (!p) return false;   // timed out already, or unknown
    // A new window belongs to the copy that opened it, before that copy's next report says so.
    const made = value && typeof value === 'object' ? value.windowId : value;
    if (ok && p.job && p.job.op === 'newWindow' && p.job.takenBy && typeof made === 'number') {
      const rec = this.instances.get(p.job.takenBy);
      if (rec) rec.windows.add(made);
    }
    this.pending.delete(Number(id));
    clearTimeout(p.timer);
    if (ok) p.resolve(value === undefined ? null : value);
    else p.reject(new BridgeError(String(error || 'The Safari extension reported an error.'), 'EXTENSION'));
    return true;
  }

  close() {
    for (const t of this.acks.values()) clearTimeout(t);
    this.acks.clear();
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new BridgeError('The app is closing.', 'CLOSED')); }
    this.pending.clear();
    this.queue = [];
    for (const w of this.waiters) w.give(null);
    this.waiters = [];
  }
}
