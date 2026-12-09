// Every runtime dependency is pinned. Changing one of these is a release, gated by `npm run compat`.
export const VERSIONS = {
  pyodide: "314.0.8",
  // Fixed-address keep page (docs/keep.html via GitHub Pages): holds the teacher's encrypted file across Canvas re-runs.
  keep: "https://airmang.github.io/hwpx-web/docs/keep.html",
  wheels: [
    { name: "python-hwpx", version: "7.3.1" },
    { name: "python-hwpx-automation", version: "8.2.0" },
    { name: "et-xmlfile", version: "2.0.0", feature: "form" },
    { name: "openpyxl", version: "3.1.5", feature: "form" },
    { name: "python-docx", version: "1.2.0", feature: "worksheet" },
  ],
  // Single modules replaced after install, pinned by commit (fixes not yet in a release).
  patches: [
    {
      // python-hwpx-automation preview renderer: Hancom-fidelity fixes (inline tables seated on their line,
      // header/footer pictures, per-run fonts). Drop when a release includes it.
      module: "hwpx_automation.preview.layout_preview",
      url: "https://cdn.jsdelivr.net/gh/airmang/python-hwpx-automation@9cbeeb77928f51f83db097af4b416697afa31587/src/hwpx_automation/preview/layout_preview.py",
    },
  ],
  pyodidePackages: { base: ["micropip", "lxml", "pydantic"], exam: ["pillow"], worksheet: ["typing-extensions"] },
};
export const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${VERSIONS.pyodide}/full/`;
