// SPDX-License-Identifier: Apache-2.0
// Public types for `hwpx-web/sdk`. Op types are generated: see ./ops-v1.d.ts.
import type { Op, OpsBatch } from "./ops-v1";
export * from "./ops-v1";

export interface Assets {
  /** Pyodide release folder URL (ends with /). Default: jsdelivr, pinned version. */
  pyodide?: string;
  /** "pypi" (default), a folder URL holding the pinned .whl files, or a name → URL/spec map. */
  wheels?: "pypi" | string | Record<string, string>;
  /** Expected distribution versions; boot fails with runtime/version-mismatch otherwise. */
  expect?: Record<string, string>;
}

export interface Progress { step: "pyodide" | "wheels" | "bridge" | "ready"; done: number; total: number }

export interface EngineOptions {
  /** "markdown" adds python-hwpx-automation: create({ markdown }) and export("md"). */
  features?: Array<"markdown">;
  assets?: Assets;
  /** true: always a Web Worker; false: same thread; "auto" (default): a worker when available. */
  worker?: boolean | "auto";
  /** Worker module URL, if your bundler moves src/sdk/worker.js. */
  workerUrl?: string | URL;
  onProgress?: (p: Progress) => void;
  /** Passed to loadPyodide(). */
  pyodideOptions?: Record<string, unknown>;
}

export interface Versions {
  python: string;
  "python-hwpx": string;
  "python-hwpx-automation": string | null;
  lxml: string;
  schemaVersion: "hwpx-web.ops/v1";
  protocol: 1;
}

export interface Capabilities {
  editOps: string[];
  writeOps: string[];
  queries: QueryName[];
  exportFormats: Array<"hwpx" | "txt" | "md">;
  markdown: boolean;
  exec: false;
}

export type QueryName = "info" | "text" | "outline" | "tables" | "validate";
export type Query = QueryName | { name: QueryName; [option: string]: unknown };

export interface InfoResult { handle: string; name: string; revision: number; bytes: number; sections: number; paragraphs: number; tables: number }
export interface TextResult { text: string; truncated: boolean; chars: number }
export interface OutlineItem { id: string; where: string; text: string }
export interface OutlineResult { items: OutlineItem[]; complete: boolean; next: string | null }
export interface TableCell { row: number; col: number; rowSpan: number; colSpan: number; text: string }
export interface TableResult { section_path: string; table_index: number; rows: number; cols: number; nested: boolean; cells: TableCell[] }
export interface ValidateResult { ok: boolean; errors: string[]; warnings: string[] }

export interface QueryResults {
  info: InfoResult;
  text: TextResult;
  outline: OutlineResult;
  tables: TableResult[];
  validate: ValidateResult;
}

export interface ApplyResult {
  handle: string;
  kind: "edit" | "write";
  dryRun: boolean;
  changed: boolean;
  revision: number;
  /** edit: the engine's hwpx.plan-report/v1. write: { ok, steps }. */
  report: Record<string, unknown>;
  validation: ValidateResult | null;
}

export declare class HwpxError extends Error {
  code: string;
  context: Record<string, unknown>;
  suggestion?: string;
}

export declare class HwpxDoc {
  readonly handle: string;
  readonly name: string;
  readonly revision: number;
  readonly converted: boolean;
  query<Q extends QueryName>(q: Q): Promise<QueryResults[Q]>;
  query<Q extends QueryName>(q: { name: Q; [option: string]: unknown }): Promise<QueryResults[Q]>;
  query(q: Query[]): Promise<Partial<QueryResults> & { revision: number }>;
  apply(batch: Op[] | Omit<OpsBatch, "schemaVersion"> | OpsBatch): Promise<ApplyResult>;
  preview(batch: Op[] | Omit<OpsBatch, "schemaVersion" | "dryRun">): Promise<ApplyResult>;
  save(): Promise<Uint8Array>;
  export(format: "hwpx"): Promise<Uint8Array>;
  export(format: "txt" | "md"): Promise<string>;
  close(): Promise<void>;
}

export declare class HwpxEngine {
  static create(options?: EngineOptions): Promise<HwpxEngine>;
  readonly mode: "worker" | "inline";
  readonly versions: Versions;
  readonly capabilities: Capabilities;
  open(bytes: Uint8Array | ArrayBuffer, o?: { name?: string; transfer?: boolean }): Promise<HwpxDoc>;
  create(o?: { name?: string; markdown?: string; style?: string }): Promise<HwpxDoc>;
  validateBatch(batch: OpsBatch): Promise<{ kind: "edit" | "write"; validate: boolean; dryRun: boolean }>;
  close(): void;
}

export declare const OPS_SCHEMA_VERSION: "hwpx-web.ops/v1";
export declare const PROTOCOL_VERSION: 1;
export declare const PINS: { pyodide: string; "python-hwpx": string; "python-hwpx-automation": string };
export declare const DEFAULT_PYODIDE: string;
export declare const FEATURES: Record<"markdown", { pyodidePackages: string[]; wheels: string[] }>;
export declare function opsSchema(): Record<string, unknown>;
export interface ToolDeclaration { name: string; description: string; parameters: Record<string, unknown> }
export declare function opsToolDeclaration(o?: { name?: string; kinds?: Array<"edit" | "write"> }): ToolDeclaration;
