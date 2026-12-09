// SPDX-License-Identifier: Apache-2.0
// The ops/v1 schema for callers and LLMs. An LLM emits ops (data), never code.
import { OPS_SCHEMA } from "./schema.js";

/** The hwpx-web.ops/v1 JSON Schema (draft 2020-12). A fresh copy each call. */
export function opsSchema() {
  return JSON.parse(JSON.stringify(OPS_SCHEMA));
}

/**
 * A function declaration for LLM tool calling (Gemini functionDeclarations / OpenAPI subset:
 * no $ref or oneOf). The model returns { ops: [...] }; pass it to doc.apply().
 * @param {{name?:string, kinds?:Array<"edit"|"write">}} [o]
 */
export function opsToolDeclaration(o = {}) {
  const kinds = o.kinds || ["edit", "write"];
  const meta = OPS_SCHEMA["x-hwpx-web"];
  const names = [...(kinds.includes("edit") ? meta.editOps : []), ...(kinds.includes("write") ? meta.writeOps : [])];
  const lines = names.map((n) => {
    const d = OPS_SCHEMA.$defs[n];
    const args = d.properties.args ? Object.keys(d.properties.args.properties) : [];
    const req = new Set((d.properties.args && d.properties.args.required) || []);
    return `- ${n}(${args.map((a) => (req.has(a) ? a : `${a}?`)).join(", ")}): ${d.description}`;
  });
  return {
    name: o.name || "apply_hwpx_ops",
    description:
      "Change the open HWPX document with one all-or-nothing batch of ops. " +
      (kinds.length === 2 ? "Use edit ops for an existing file and write ops to build; never mix the two in one call. " : "") +
      "Ops:\n" + lines.join("\n"),
    parameters: {
      type: "object",
      properties: {
        ops: {
          type: "array",
          items: {
            type: "object",
            properties: {
              op: { type: "string", enum: names },
              args: { type: "object", description: "Arguments for the op, as listed in the tool description." },
            },
            required: ["op"],
          },
        },
      },
      required: ["ops"],
    },
  };
}
