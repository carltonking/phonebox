import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  root: "web",
  resolve: {
    alias: { "@shared": path.resolve(__dirname, "shared") },
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
  server: {
    port: 5317,
    proxy: { "/api": "http://127.0.0.1:8741" },
  },
});
