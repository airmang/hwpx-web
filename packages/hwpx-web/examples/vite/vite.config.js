import { defineConfig } from "vite";

export default defineConfig({
  // Keep hwpx-web out of dependency pre-bundling so its worker URL (new URL("./worker.js", import.meta.url)) survives.
  optimizeDeps: { exclude: ["hwpx-web"] },
  worker: { format: "es" },
});
