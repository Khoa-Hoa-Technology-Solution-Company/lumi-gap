import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { flattenLocales } from "./vite.flatten-locales";

function devDependencyCache(): Plugin {
  return {
    name: "lumigap-dev-dependency-cache",
    apply: "serve",
    config(config, { isPreview }) {
      if (isPreview || config.cacheDir) return;
      const { port = 3000, strictPort } = config.server ?? {};
      // Servers that can fall back to another port may be running concurrently.
      const instance = strictPort && port > 0 ? `port-${port}` : `process-${process.pid}`;
      return { cacheDir: path.resolve(__dirname, "node_modules", ".vite", instance) };
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ command, isPreview, mode }) => {
  const envDir = path.resolve(__dirname, "../..");
  const publicConfig = loadEnv(mode, envDir, "API_PORT");
  return {
    envDir,
    plugins: [devDependencyCache(), react(), flattenLocales()],
    // Generated preview/QA HTML is not an application entry point.
    optimizeDeps: {
      entries: ["index.html"],
    },
    build: {
      manifest: true,
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, "/");
            if (normalizedId.endsWith("/src/i18n/locales/en.ts")) {
              return "i18n-en";
            }
            if (!normalizedId.includes("node_modules")) return undefined;
            if (
              normalizedId.includes("/node_modules/react/") ||
              normalizedId.includes("/node_modules/react-dom/") ||
              normalizedId.includes("/node_modules/react-router-dom/")
            ) {
              return "vendor-react";
            }
            if (normalizedId.includes("/node_modules/@radix-ui/")) {
              return "vendor-radix";
            }
            if (normalizedId.includes("/node_modules/@tanstack/")) {
              return "vendor-query";
            }
            // Let Rollup split icons by actual route usage. One global icon chunk
            // pulls every lazy screen's icons into the initial application graph.
            if (
              normalizedId.includes("/node_modules/react-markdown/") ||
              normalizedId.includes("/node_modules/remark-gfm/") ||
              normalizedId.includes("/node_modules/micromark") ||
              normalizedId.includes("/node_modules/mdast") ||
              normalizedId.includes("/node_modules/unist") ||
              normalizedId.includes("/node_modules/hast")
            ) {
              return "vendor-markdown";
            }
            if (normalizedId.includes("/node_modules/three/")) {
              return "vendor-three";
            }
            if (normalizedId.includes("/node_modules/recharts/") || normalizedId.includes("/node_modules/d3-")) {
              return "vendor-charts";
            }
            if (normalizedId.includes("/node_modules/@codemirror/") || normalizedId.includes("/node_modules/@lezer/")) {
              return "vendor-editor";
            }
            if (normalizedId.includes("/node_modules/pdfjs-dist/")) {
              return "vendor-pdf";
            }
            if (normalizedId.includes("/node_modules/katex/")) {
              return "vendor-katex";
            }
            if (normalizedId.includes("/node_modules/react-hook-form/") || normalizedId.includes("/node_modules/zod/")) {
              return "vendor-forms";
            }
            if (
              normalizedId.includes("/node_modules/axios/") ||
              normalizedId.includes("/node_modules/zustand/") ||
              normalizedId.includes("/node_modules/sonner/") ||
              normalizedId.includes("/node_modules/class-variance-authority/") ||
              normalizedId.includes("/node_modules/clsx/") ||
              normalizedId.includes("/node_modules/tailwind-merge/") ||
              normalizedId.includes("/node_modules/next-themes/")
            ) {
              return "vendor-app";
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        // Watch shared runtime exports in dev instead of serving a stale dist rebuild.
        ...(command === "serve" && !isPreview && {
          "@trend/shared-types": path.resolve(__dirname, "../../packages/shared-types/src/index.ts"),
        }),
      },
    },
    server: {
      port: 3000,
      // Development modules change across restarts and dependency optimization.
      // Do not retain an immutable browser copy of an old dependency chunk.
      headers: {
        "Cache-Control": "no-store",
      },
      watch: {
        ignored: ["**/.cache/**", "**/dist/**", "**/dist-*/**", "**/artifacts/**"],
      },
      proxy: {
        // Optional: proxy /api during dev so cookies work without CORS.
        // Remove if you prefer hitting the backend directly via VITE_API_BASE.
        "/api": {
          target: `http://localhost:${publicConfig.API_PORT || "4000"}`,
          changeOrigin: true,
          ws: true,
        },
      },
    },
  };
});
