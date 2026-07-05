import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  test: {
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/target/**",
      "**/$stage/**",
      "**/_source-package-stage/**",
      "**/_task02_artifacts/**",
      "**/task02-evidence/**",
      "**/wave01-evidence/**",
      "**/_wave01_source_stage/**",
      "**/_control_pack_review_stage/**",
      "**/alpha-test-backups/**",
      "**/exports/**",
      "**/*.zip/**",
    ],
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    proxy: {
      "/local-ai/ollama": {
        target: "http://127.0.0.1:11434",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/local-ai\/ollama/, ""),
      },
    },
  },
});
