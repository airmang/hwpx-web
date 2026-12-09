// SPDX-License-Identifier: Apache-2.0
// Where the runtime comes from. Defaults: Pyodide from jsdelivr, wheels from PyPI (via micropip).
// Self-host by passing assets.pyodide (a Pyodide release folder URL) and assets.wheels (a folder URL
// holding the pinned .whl files): see docs/self-hosting.md and `npx hwpx-web-assets`.
import { VERSIONS } from "../versions.js";

const pin = (name) => (VERSIONS.wheels.find((w) => w.name === name) || {}).version;

/** Optional engine features and what each one loads. */
export const FEATURES = Object.freeze({
  markdown: { pyodidePackages: ["pydantic"], wheels: ["python-hwpx-automation"] },
});

export const PINS = Object.freeze({
  pyodide: VERSIONS.pyodide,
  "python-hwpx": pin("python-hwpx"),
  "python-hwpx-automation": pin("python-hwpx-automation"),
});

export const DEFAULT_PYODIDE = `https://cdn.jsdelivr.net/pyodide/v${PINS.pyodide}/full/`;

const wheelFile = (name, version) => `${name.replace(/-/g, "_")}-${version}-py3-none-any.whl`;
const slash = (u) => (u.endsWith("/") ? u : `${u}/`);

/**
 * @param {{pyodide?:string, wheels?:"pypi"|string|Record<string,string>, expect?:Record<string,string>}} [a]
 */
export function resolveAssets(a = {}) {
  const pyodide = slash(a.pyodide || DEFAULT_PYODIDE);
  const wheels = a.wheels || "pypi";
  const expect = { "python-hwpx": PINS["python-hwpx"], ...(a.expect || {}) };
  function spec(name) {
    const version = PINS[name];
    if (typeof wheels === "object") return wheels[name] || `${name}==${version}`;
    if (wheels === "pypi") return `${name}==${version}`;
    return `${slash(wheels)}${wheelFile(name, version)}`;
  }
  function wheelsFor(features) {
    const names = ["python-hwpx", ...features.flatMap((f) => (FEATURES[f] ? FEATURES[f].wheels : []))];
    return [...new Set(names)].map((name) => ({ name, spec: spec(name) }));
  }
  return { pyodide, wheelsFor, expect };
}

export { wheelFile };
