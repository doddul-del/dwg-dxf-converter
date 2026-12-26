// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 doddul-del — https://github.com/doddul-del/dwg-dxf-converter
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

/**
 * Embeds the pinned libredwg-web WebAssembly binary into the worker bundle as
 * a base64 module (`virtual:libredwg-wasm`).
 *
 * Why inline instead of a separate .wasm asset:
 * the worker then never calls fetch(). The site can therefore enforce the
 * strictest CSP (`connect-src 'none'`), so no code path in the page can send
 * anything to any server — the drawing file can't leave the device by
 * construction, not only by convention.
 */
function libredwgWasmInline(): Plugin {
  const virtualId = 'virtual:libredwg-wasm';
  const resolvedId = '\0' + virtualId;
  return {
    name: 'libredwg-wasm-inline',
    resolveId(id) {
      return id === virtualId ? resolvedId : null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      const wasmPath = fileURLToPath(
        new URL('./node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', import.meta.url),
      );
      this.addWatchFile(wasmPath);
      const base64 = readFileSync(wasmPath).toString('base64');
      return `export default ${JSON.stringify(base64)};\n`;
    },
    // The emscripten glue still contains a `new URL("libredwg-web.wasm", import.meta.url)`
    // fallback. Vite would copy that 7.9 MB file into dist/ although the worker always
    // receives the embedded `wasmBinary` and never uses the fallback — neutralise it so
    // no fetchable .wasm asset is shipped.
    transform(code, id) {
      if (!id.includes('@mlightcad/libredwg-web/wasm/libredwg-web.js')) return null;
      const needle = 'new URL("libredwg-web.wasm",import.meta.url).href';
      if (!code.includes(needle)) return null;
      return { code: code.replace(needle, '""'), map: null };
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [libredwgWasmInline()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  worker: {
    format: 'es',
    // Vite builds the worker in its own environment; register the virtual WASM module there too.
    plugins: () => [libredwgWasmInline()],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // The worker chunk carries the embedded WASM binary (~7.9 MB → ~10.5 MB base64).
    chunkSizeWarningLimit: 12000,
  },
});
