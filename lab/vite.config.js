import { defineConfig } from "vite";

// Python runs in a Web Worker and waits for the duck with Atomics.wait on a
// SharedArrayBuffer. Browsers only allow that on a "cross-origin isolated"
// page, which is what these two headers ask for.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { headers: isolation, port: 5173, strictPort: false },
  preview: { headers: isolation },
  optimizeDeps: { exclude: ["@mujoco/mujoco", "onnxruntime-web"] },
  worker: { format: "es" },
  build: { target: "es2022", chunkSizeWarningLimit: 4000 },
});
