/// <reference types="vite/client" />

declare module 'virtual:libredwg-wasm' {
  /** Base64-encoded contents of @mlightcad/libredwg-web/wasm/libredwg-web.wasm (pinned 0.10.0). */
  const base64: string;
  export default base64;
}

/** package.json version, injected by vite.config.ts */
declare const __APP_VERSION__: string;
