// 리스 엔진(RisuAI 원본)을 화면 없이 한 묶음으로 만드는 설정. build.sh가 RisuAI 폴더에 넣고 돌려요.
import { defineConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import wasm from "vite-plugin-wasm";
import strip from "@rollup/plugin-strip";
export default defineConfig({
  plugins: [
    svelte({ preprocess: vitePreprocess(), compilerOptions: { experimental: { async: true } } }),
    wasm(),
    strip({ include: "**/*.(mjs|js|svelte|ts)", functions: ["console.log", "console.debug", "console.info"] }),
  ],
  resolve: { alias: { src: "/src" } },
  define: { "process.env.NODE_ENV": '"production"' },
  worker: { format: "es" },
  publicDir: false,
  build: {
    outDir: "gb-out", emptyOutDir: true, target: "es2022", minify: "oxc", chunkSizeWarningLimit: 100000,
    lib: { entry: "gb-entry.ts", formats: ["es"], fileName: "risu-engine" },
  },
});
