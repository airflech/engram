/// <reference types="vitest/config" />
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

// Served from GitHub Pages at /engram/; the browser demo goes to /engram/demo/.
export default defineConfig({
  base: process.env.ENGRAM_BASE ?? "/",
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        ru: resolve(root, "index.html"),
        en: resolve(root, "en/index.html"),
      },
    },
  },
  server: { port: 1430 },
  test: { environment: "node" },
});
