// SPDX-License-Identifier: Apache-2.0
// Worker entry for the hwpx-web runtime. Loaded by HwpxEngine.create() (directly, or through a
// small blob shim when the package is served from another origin such as jsdelivr).
import { createHost } from "./host.js";

const host = createHost();
self.onmessage = async (ev) => {
  const out = await host.handle(ev.data, (e) => self.postMessage(e));
  const bytes = out.result && out.result.bytes;
  self.postMessage(out, bytes && bytes.buffer ? [bytes.buffer] : []);
};
