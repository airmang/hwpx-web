// SPDX-License-Identifier: Apache-2.0
// hwpx-web runtime message protocol v1 (ROADMAP 3.3). Every message is { v: 1, id, type, ... }.
// This is the ops-only build: there is no message type that runs code.
export const PROTOCOL_VERSION = 1;
export const OPS_SCHEMA_VERSION = "hwpx-web.ops/v1";
export const REQUEST_TYPES = Object.freeze(["init", "open", "create", "query", "apply", "export", "close", "validateBatch"]);

export class HwpxError extends Error {
  /** @param {{code:string,message:string,context?:object,suggestion?:string}} e */
  constructor(e) {
    super(e.message);
    this.name = "HwpxError";
    this.code = e.code;
    this.context = e.context || {};
    this.suggestion = e.suggestion;
  }
  toJSON() {
    return { code: this.code, message: this.message, context: this.context, suggestion: this.suggestion };
  }
}

export function errorFrom(e) {
  if (e instanceof HwpxError) return e;
  if (e && typeof e === "object" && typeof e.code === "string") return new HwpxError(e);
  return new HwpxError({ code: "runtime/error", message: String((e && e.message) || e) });
}
