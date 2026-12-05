import { appearanceBuild } from "./appearance-build.ts";
import { defineConfig, loadEnv } from "vite";
import { hostingBase, hostingBuild } from "./hosting-build.ts";
import { pwaBuild } from "./pwa-build.ts";
import { socialPreviewBuild } from "./social-preview-build.ts";
import react from "@vitejs/plugin-react";

// Root hosting is the default; preview folders opt in at build time.
export default defineConfig(({ mode }) => ({
  plugins: [react(), hostingBuild(), pwaBuild(), socialPreviewBuild(), appearanceBuild()],
  base: hostingBase(loadEnv(mode, process.cwd(), "VITE_").VITE_OSP_BASE_PATH),
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2022",
    // koilib + protobufjs + noble crypto form one ~1.1 MB chunk; that is expected for this app.
    chunkSizeWarningLimit: 1500,
  },
  server: {
    fs: {
      // deployments/*.json live at the repository root (import.meta.glob in src/config.ts)
      allow: ["../.."],
    },
  },
}));
