// The bridge hub: jobs for the Safari extension. Safari lets the extension call the app, but the app
// cannot reliably call the extension, so the extension long-polls for work (next) and posts what
// happened (complete). Engine code submits a job and waits for its result.

export class BridgeError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export class BridgeHub {
  constructor({ jobTimeout = 20000, staleAfter = 35000, now = () => Date.now() } = {}) {
    this.jobTimeout = jobTimeout;   // how long a submitted job may wait for the extension
    this.staleAfter = staleAfter;   // the extension counts as connected if it asked this recently
    this.now = now;
    this.nextId = 1;
    this.queue = [];                // jobs not yet handed out
    this.pending = new Map();       // id -> { resolve, reject, timer }
    this.waiters = [];              // extension polls waiting for a job
    this.lastSeen = 0;
    this.info = null;               // what the extension said about itself on its last poll
  }

  get connected() { return this.lastSeen > 0 && this.now() - this.lastSeen < this.staleAfter; }

  status() {
    return { connected: this.connected, lastSeen: this.lastSeen || null, queued: this.queue.length, pending: this.pending.size, extension: this.info };
  }

  // Engine side: queue a job and wait for the extension's answer.
  submit(op, args = {}, { timeout = this.jobTimeout } = {}) {
    if (typeof op !== 'string' || !op) return Promise.reject(new BridgeError('A job needs an op.', 'BAD_JOB'));
    const job = { id: this.nextId++, op, args };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(job.id);
        this.queue = this.queue.filter((j) => j.id !== job.id);
        reject(new BridgeError(
          this.connected
            ? `The Safari extension did not finish "${op}" in time.`
            : 'The Safari extension is not connected. Turn it on in Safari Settings > Extensions, and keep Safari open.',
          this.connected ? 'TIMEOUT' : 'NOT_CONNECTED'));
      }, timeout);
      this.pending.set(job.id, { resolve, reject, timer });
      const waiter = this.waiters.shift();
      if (waiter) waiter(job); else this.queue.push(job);
    });
  }

  // Extension side: the next job, waiting up to `wait` ms for one. Resolves null when none came.
  next({ wait = 25000, info = null } = {}) {
    this.lastSeen = this.now();
    if (info) this.info = info;
    const job = this.queue.shift();
    if (job) return Promise.resolve(job);
    return new Promise((resolve) => {
      let done = false;
      const give = (j) => { if (!done) { done = true; clearTimeout(timer); resolve(j); } };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== give);
        this.lastSeen = this.now();
        give(null);
      }, wait);
      this.waiters.push(give);
    });
  }

  // Extension side: the result of a job it was given.
  complete(id, { ok, value, error } = {}) {
    this.lastSeen = this.now();
    const p = this.pending.get(Number(id));
    if (!p) return false;   // timed out already, or unknown
    this.pending.delete(Number(id));
    clearTimeout(p.timer);
    if (ok) p.resolve(value === undefined ? null : value);
    else p.reject(new BridgeError(String(error || 'The Safari extension reported an error.'), 'EXTENSION'));
    return true;
  }

  close() {
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new BridgeError('The app is closing.', 'CLOSED')); }
    this.pending.clear();
    this.queue = [];
    for (const w of this.waiters) w(null);
    this.waiters = [];
  }
}
