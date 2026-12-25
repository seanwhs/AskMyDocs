import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages friendly: base comes from the environment (set by CI), defaults to "/".
const base = process.env.VITE_BASE ?? "/";

export default defineConfig({
  base,
  plugins: [react()],
  // Injected so every page can show exactly which bundle it is running —
  // makes "stale cached bundle" diagnosable at a glance.
  define: {
    __BUILD_STAMP__: JSON.stringify(new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC"),
  },
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three", "@react-three/fiber", "@react-three/drei"],
        },
      },
    },
  },
});
