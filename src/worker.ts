// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 doddul-del — https://github.com/doddul-del/dwg-dxf-converter
//
// Conversion worker.
//
// Runs @mlightcad/libredwg-web 0.10.0 (GPL-3.0, GNU LibreDWG compiled to
// WebAssembly) inside a dedicated worker so the page never freezes.
// The WASM binary is embedded at build time (see vite.config.ts) and handed to
// the module through Module.wasmBinary, so this worker never calls fetch() and
// the page can keep `connect-src 'none'`.
//
// One worker handles exactly one conversion and is terminated by the page
// afterwards, which returns all WASM memory to the browser.

import {
  DwgCodePage,
  Dwg_Error,
  LibreDwg,
  createModule,
  dwgCodePageToEncoding,
  type LibreDwgEx,
} from '@mlightcad/libredwg-web';
import wasmBase64 from 'virtual:libredwg-wasm';
import { wrapDibAsBmp } from './bmp';
import { countBlockDefinitions } from './dxf-meta';
import { classifyException, classifyHeader, describeLibredwgError, mapReadError, type ErrorCode } from './errors';
import type { ConversionResult, ConvertRequest, StageId, WorkerResponse } from './protocol';

type WasmModule = Awaited<ReturnType<typeof createModule>>;

interface WorkerScope {
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ConvertRequest>) => void) | null;
}

const ctx = globalThis as unknown as WorkerScope;

const INPUT_FILE = 'input.dwg';
const OUTPUT_FILE = 'output.dxf';

interface Engine {
  lib: LibreDwgEx;
  wasm: WasmModule;
}

let enginePromise: Promise<Engine> | null = null;

function post(message: WorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) ctx.postMessage(message, transfer);
  else ctx.postMessage(message);
}

function stage(stageId: StageId, percent: number): void {
  post({ type: 'stage', stage: stageId, percent });
}

function fail(code: ErrorCode, detail: string, libredwgError?: number): void {
  post({ type: 'error', code, detail, libredwgError });
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getEngine(): Promise<Engine> {
  if (!enginePromise) {
    enginePromise = (async () => {
      // Once decoded, drop the large base64 strings so only the WASM bytes stay in memory.
      const wasmBinary = base64ToBytes(wasmBase64);
      const wasm = await createModule({ wasmBinary });
      const lib = LibreDwg.createByWasmInstance(wasm);
      return { lib, wasm };
    })();
  }
  return enginePromise;
}

function removeFile(wasm: WasmModule, path: string): void {
  try {
    if (wasm.FS.analyzePath(path, false).exists) wasm.FS.unlink(path);
  } catch {
    // best effort: the worker is terminated after this conversion anyway
  }
}

const KOREAN_CODE_PAGES: ReadonlySet<number> = new Set<number>([
  DwgCodePage.CP_CP949,
  DwgCodePage.CP_ANSI_949,
  DwgCodePage.CP_ANSI_1361,
]);

function formatCodePage(name: string, encoding: string): string {
  const short = name.replace(/^CP_/, '');
  let label = short;
  if (short === 'ANSI_949' || short === 'CP949' || short === 'CP_CP949') label = `CP949 (${short})`;
  else if (short === 'ANSI_1361') label = `CP1361 (${short})`;
  return encoding ? `${label} · ${encoding}` : label;
}

function thumbnailMime(type: number): string | null {
  switch (type) {
    case 2:
      return 'image/bmp';
    case 6:
      return 'image/png';
    default:
      // WMF previews cannot be drawn by browsers; skip them.
      return null;
  }
}

/**
 * Copies the embedded preview out of WASM memory before dwg_free() and makes
 * it browser-displayable. LibreDWG's type 2 preview is a DIB (no "BM" file
 * header), so wrapDibAsBmp() adds the 14-byte header back.
 */
function extractThumbnail(lib: LibreDwgEx, dwgPtr: number): ConversionResult['thumbnail'] {
  try {
    const bmp = lib.dwg_bmp(dwgPtr);
    if (!bmp || !bmp.data || bmp.data.length === 0) return null;
    const mime = thumbnailMime(bmp.type);
    if (!mime) return null;

    const raw = new Uint8Array(bmp.data);
    const bytes = bmp.type === 2 ? wrapDibAsBmp(raw) : raw;
    if (!bytes) return null;
    return { mime, bytes: bytes.buffer as ArrayBuffer };
  } catch {
    // Thumbnail is optional: a missing preview never fails a conversion.
    return null;
  }
}

async function convert(buffer: ArrayBuffer): Promise<void> {
  const startedAt = performance.now();
  const input = new Uint8Array(buffer);

  stage('prepare', 6);

  const header = classifyHeader(input.subarray(0, Math.min(input.length, 8)));
  if (header.errorCode) {
    fail(header.errorCode, header.detail);
    return;
  }

  const { lib, wasm } = await getEngine();

  // ── 1. Read the DWG into a Dwg_Data structure ────────────────────────────
  stage('read', 22);

  let readError = 0;
  let dwgPtr = 0;
  wasm.FS.writeFile(INPUT_FILE, input);
  try {
    const result = wasm.dwg_read_file(INPUT_FILE) as { data?: number; error?: number } | undefined;
    readError = result?.error ?? 0;
    dwgPtr = result?.data ?? 0;
  } finally {
    removeFile(wasm, INPUT_FILE);
  }

  if (readError & Dwg_Error.OUTOFMEM) {
    if (dwgPtr) lib.dwg_free(dwgPtr);
    fail('E05', `dwg_read_file error=${describeLibredwgError(readError)}`, readError);
    return;
  }
  if (!dwgPtr) {
    fail(mapReadError(readError), `dwg_read_file error=${describeLibredwgError(readError)}`, readError);
    return;
  }

  // ── 2. Summary: version, code page, counts, thumbnail ────────────────────
  let versionType = 'invalid';
  let versionLabel = '';
  let codePage = 0;
  let codePageName = '';
  let encoding = '';
  let layerCount = 0;
  let entityCount = 0;
  let objectCount = 0;
  let thumbnail: ConversionResult['thumbnail'] = null;
  let readRejected: { code: ErrorCode; detail: string } | null = null;

  try {
    const version = lib.dwg_get_version_type(dwgPtr);
    if (!version || version.type === 'invalid') {
      readRejected = { code: 'E01', detail: `버전을 판별할 수 없습니다. (읽기 오류: ${describeLibredwgError(readError)})` };
    } else if (readError & Dwg_Error.NOTYETSUPPORTED) {
      readRejected = { code: 'E02', detail: `지원하지 않는 객체 형식이 포함되어 있습니다. (읽기 오류: ${describeLibredwgError(readError)})` };
    } else {
      versionType = version.type;
      versionLabel = version.description;

      codePage = lib.dwg_get_codepage(dwgPtr);
      codePageName = DwgCodePage[codePage] ?? `CP_${codePage}`;
      encoding = dwgCodePageToEncoding(codePage) ?? '';

      layerCount = wasm.dwg_get_layer_count(dwgPtr) | 0;
      entityCount = wasm.dwg_get_num_entities(dwgPtr) | 0;
      objectCount = wasm.dwg_get_num_objects(dwgPtr) | 0;

      thumbnail = extractThumbnail(lib, dwgPtr);
    }
  } finally {
    lib.dwg_free(dwgPtr);
  }

  if (readRejected) {
    fail(readRejected.code, readRejected.detail, readError);
    return;
  }

  stage('inspect', 48);

  if (entityCount === 0) {
    fail('E06', `엔티티 0개 (레이어 ${layerCount}, 전체 객체 ${objectCount})`, readError);
    return;
  }

  // ── 3. DWG → DXF ─────────────────────────────────────────────────────────
  stage('convert', 58);

  let writeError = 0;
  let dxfBytes: Uint8Array | null = null;
  wasm.FS.writeFile(INPUT_FILE, input);
  try {
    writeError = wasm.dwg_write_dxf(INPUT_FILE, OUTPUT_FILE) ?? 0;
    if (writeError === 0 && wasm.FS.analyzePath(OUTPUT_FILE, false).exists) {
      const out = wasm.FS.readFile(OUTPUT_FILE);
      if (out && out.length > 0) dxfBytes = out.slice();
    }
  } finally {
    removeFile(wasm, INPUT_FILE);
    removeFile(wasm, OUTPUT_FILE);
  }

  if (!dxfBytes || dxfBytes.length === 0) {
    fail('E04', `dwg_write_dxf error=${describeLibredwgError(writeError)}`, writeError);
    return;
  }

  // ── 4. Finish: block count + transfer result back to the page ────────────
  stage('finish', 90);

  const blockCount = countBlockDefinitions(dxfBytes);
  const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));

  const result: ConversionResult = {
    dxfSize: dxfBytes.byteLength,
    versionType,
    versionLabel,
    codePage,
    codePageLabel: formatCodePage(codePageName, encoding),
    encoding,
    koreanCodePage: KOREAN_CODE_PAGES.has(codePage),
    layerCount,
    entityCount,
    blockCount,
    objectCount,
    elapsedMs,
    readWarning: readError,
    thumbnail,
  };

  const dxfBuffer = dxfBytes.buffer as ArrayBuffer;
  const transfer: Transferable[] = [dxfBuffer];
  if (thumbnail) transfer.push(thumbnail.bytes);

  post({ type: 'done', result, dxf: dxfBuffer }, transfer);
}

ctx.onmessage = (event: MessageEvent<ConvertRequest>) => {
  const request = event.data;
  if (!request || request.type !== 'convert') return;
  convert(request.buffer).catch((error: unknown) => {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    fail(classifyException(detail), detail);
  });
};
