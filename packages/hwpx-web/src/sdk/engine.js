// SPDX-License-Identifier: Apache-2.0
// Public SDK API: HwpxEngine.create() → engine.open(bytes) / engine.create() → doc.query() /
// doc.apply(batch) / doc.save(). Importing this module touches no browser globals, so it is safe to
// import during server-side rendering; only create() needs a browser (or Node for the inline mode).
import { PROTOCOL_VERSION, OPS_SCHEMA_VERSION, HwpxError, errorFrom } from "./protocol.js";

/** @typedef {import("../../types/sdk").EngineOptions} EngineOptions */

let nextId = 1;

function shimWorker(url) {
  // Cross-origin module URL (e.g. the package on jsdelivr): start a same-origin blob that imports it.
  const shim = new Blob([`import ${JSON.stringify(String(url))};`], { type: "text/javascript" });
  return new Worker(URL.createObjectURL(shim), { type: "module" });
}

function makeWorker(url) {
  if (url) {
    try {
      return new Worker(url, { type: "module" });
    } catch {
      return shimWorker(url);
    }
  }
  // jsdelivr's bundled "/+esm" build has no ./worker.js beside it: use the package's own file.
  const cdn = /^https:\/\/cdn\.jsdelivr\.net\/npm\/hwpx-web@([^/]+)\/(?!src\/)/.exec(import.meta.url);
  if (cdn) return shimWorker(`https://cdn.jsdelivr.net/npm/hwpx-web@${cdn[1]}/src/sdk/worker.js`);
  try {
    // Written out literally so bundlers (Vite, webpack 5, Parcel) find and emit the worker.
    return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  } catch {
    return shimWorker(new URL("./worker.js", import.meta.url).href);
  }
}

class WorkerTransport {
  constructor(url) {
    this.pending = new Map();
    this.worker = makeWorker(url);
    this.worker.onmessage = (ev) => this._receive(ev.data);
    this.worker.onerror = (ev) => {
      const err = new HwpxError({ code: "runtime/worker-failed", message: ev.message || "The runtime worker failed to start." });
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
  }
  _receive(m) {
    const p = this.pending.get(m.id);
    if (!p) return;
    if (m.type === "progress") return p.onEvent && p.onEvent(m);
    this.pending.delete(m.id);
    p.resolve(m);
  }
  send(msg, onEvent) {
    return new Promise((resolve, reject) => {
      this.pending.set(msg.id, { resolve, reject, onEvent });
      const t = msg.bytes && msg.bytes.buffer ? [msg.bytes.buffer] : [];
      this.worker.postMessage(msg, t);
    });
  }
  terminate() {
    this.worker.terminate();
    const err = new HwpxError({ code: "runtime/terminated", message: "The engine was closed." });
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }
}

class InlineTransport {
  constructor() {
    this.host = import("./host.js").then((m) => m.createHost());
    this.queue = Promise.resolve();
  }
  send(msg, onEvent) {
    // One message at a time, like a worker.
    const run = this.queue.then(async () => (await this.host).handle(msg, onEvent));
    this.queue = run.catch(() => {});
    return run;
  }
  terminate() {}
}

export class HwpxEngine {
  /**
   * Boot the runtime (Pyodide + python-hwpx) and resolve when it is ready.
   * @param {EngineOptions} [options]
   * @returns {Promise<HwpxEngine>}
   */
  static async create(options = {}) {
    const mode = options.worker ?? "auto";
    const canWorker = typeof Worker !== "undefined" && typeof Blob !== "undefined";
    if (mode === true && !canWorker) throw new HwpxError({ code: "runtime/no-worker", message: "Web Workers are not available here." });
    const useWorker = mode === true || (mode === "auto" && canWorker);
    const transport = useWorker ? new WorkerTransport(options.workerUrl) : new InlineTransport();
    const engine = new HwpxEngine(transport, useWorker ? "worker" : "inline");
    const init = { assets: options.assets, features: options.features, pyodideOptions: options.pyodideOptions };
    const ready = await engine._send({ type: "init", options: init }, options.onProgress);
    engine.versions = ready.versions;
    engine.capabilities = ready.capabilities;
    engine.assets = ready.assets;
    return engine;
  }

  constructor(transport, mode) {
    this._t = transport;
    /** "worker" or "inline" */
    this.mode = mode;
    this.versions = null;
    this.capabilities = null;
    this._closed = false;
  }

  async _send(body, onEvent) {
    if (this._closed) throw new HwpxError({ code: "runtime/terminated", message: "The engine was closed." });
    const msg = { v: PROTOCOL_VERSION, id: nextId++, ...body };
    const r = await this._t.send(msg, onEvent);
    if (r.type === "error") throw errorFrom(r.error);
    return r.type === "result" ? r.result : r;
  }

  /**
   * Open an .hwpx (or legacy .hwp, converted) file. The bytes are copied unless transfer is true.
   * @param {Uint8Array|ArrayBuffer} bytes
   * @param {{name?:string, transfer?:boolean}} [o]
   */
  async open(bytes, o = {}) {
    let data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
    if (!(data instanceof Uint8Array)) throw new HwpxError({ code: "protocol/bad-bytes", message: "open() takes a Uint8Array or ArrayBuffer." });
    if (!o.transfer && this.mode === "worker") data = data.slice();
    const r = await this._send({ type: "open", name: o.name, bytes: data });
    return new HwpxDoc(this, r);
  }

  /**
   * Start a new blank document, or one built from Markdown (needs features: ["markdown"]).
   * @param {{name?:string, markdown?:string, style?:string}} [o]
   */
  async create(o = {}) {
    const r = await this._send({ type: "create", name: o.name, markdown: o.markdown, style: o.style });
    return new HwpxDoc(this, r);
  }

  /** Check an ops/v1 batch without a document. Resolves { kind, validate, dryRun } or throws HwpxError. */
  validateBatch(batch) {
    return this._send({ type: "validateBatch", batch });
  }

  /** Stop the runtime. Open documents are gone. */
  close() {
    this._closed = true;
    this._t.terminate();
  }
}

export class HwpxDoc {
  constructor(engine, info) {
    this._e = engine;
    this.handle = info.handle;
    this.name = info.name;
    this.revision = info.revision;
    /** True when the input was a legacy .hwp file that was converted to HWPX. */
    this.converted = !!info.converted;
  }

  /**
   * Read-only queries: "info" | "text" | "outline" | "tables" | "validate", or {name, ...options}.
   * A single name resolves to that query's result; an array resolves to { [name]: result, revision }.
   */
  async query(q) {
    const r = await this._e._send({ type: "query", handle: this.handle, queries: q });
    this.revision = r.revision;
    if (typeof q === "string") return r[q];
    if (q && !Array.isArray(q) && typeof q === "object") return r[q.name];
    return r;
  }

  /**
   * Apply one hwpx-web.ops/v1 batch, all or nothing. Pass an array as shorthand for { ops }.
   * @returns {Promise<import("../../types/sdk").ApplyResult>}
   */
  async apply(batch) {
    const full = Array.isArray(batch) ? { schemaVersion: OPS_SCHEMA_VERSION, ops: batch } : { schemaVersion: OPS_SCHEMA_VERSION, ...batch };
    const r = await this._e._send({ type: "apply", handle: this.handle, batch: full });
    this.revision = r.revision;
    return r;
  }

  /** Same as apply() but nothing is kept: shows what would change. */
  preview(batch) {
    const b = Array.isArray(batch) ? { ops: batch } : batch;
    return this.apply({ ...b, dryRun: true });
  }

  /** The current document as .hwpx bytes. */
  async save() {
    const r = await this._e._send({ type: "export", handle: this.handle, format: "hwpx" });
    return r.bytes;
  }

  /** Export as "hwpx" (bytes) or "txt" / "md" (text). */
  async export(format = "hwpx") {
    const r = await this._e._send({ type: "export", handle: this.handle, format });
    return format === "hwpx" ? r.bytes : r.text;
  }

  /** Free the document in the runtime. */
  async close() {
    await this._e._send({ type: "close", handle: this.handle });
  }
}
