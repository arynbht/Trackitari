import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@test": fileURLToPath(new URL("./test", import.meta.url)),
    },
  },
  clearScreen: false,
  server: { port: 5174, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: { target: "es2023" },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    // A screen's test starts with: // @vitest-environment happy-dom
    environment: "node",
    maxWorkers: 2,
    testTimeout: 15_000,
  },
});
