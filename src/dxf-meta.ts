// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 doddul-del — https://github.com/doddul-del/dwg-dxf-converter

/**
 * Counts block definitions in an ASCII DXF produced by LibreDWG.
 *
 * Layout blocks (*Model_Space, *Paper_Space, *Paper_Space0, ...) are excluded
 * so the number matches what CAD users call "블록 수".
 * Works directly on bytes, so a large DXF is never turned into a JS string.
 */
export function countBlockDefinitions(dxf: Uint8Array): number {
  let count = 0;
  let inBlock = false;
  let named = false;
  let code = -1;
  let expectValue = false;
  let pos = 0;
  const len = dxf.length;

  while (pos < len) {
    let end = pos;
    while (end < len && dxf[end] !== 10) end++;

    let start = pos;
    let stop = end;
    while (stop > start && (dxf[stop - 1] === 13 || dxf[stop - 1] === 32 || dxf[stop - 1] === 9)) stop--;
    while (start < stop && (dxf[start] === 32 || dxf[start] === 9)) start++;
    pos = end + 1;

    if (!expectValue) {
      code = parseGroupCode(dxf, start, stop);
      expectValue = true;
      continue;
    }
    expectValue = false;

    if (code === 0) {
      inBlock = equalsAscii(dxf, start, stop, 'BLOCK');
      named = false;
      if (inBlock) count++;
    } else if (inBlock && code === 2 && !named) {
      named = true;
      if (isLayoutBlockName(dxf, start, stop)) count--;
    }
  }

  return Math.max(0, count);
}

function parseGroupCode(dxf: Uint8Array, start: number, stop: number): number {
  if (start >= stop) return -1;
  let value = 0;
  for (let i = start; i < stop; i++) {
    const byte = dxf[i];
    if (byte < 48 || byte > 57) return -1;
    value = value * 10 + (byte - 48);
    if (value > 100000) return -1;
  }
  return value;
}

function equalsAscii(dxf: Uint8Array, start: number, stop: number, text: string): boolean {
  if (stop - start !== text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (toUpperAscii(dxf[start + i]) !== text.charCodeAt(i)) return false;
  }
  return true;
}

function startsWithAscii(dxf: Uint8Array, start: number, stop: number, prefix: string): boolean {
  if (stop - start < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (toUpperAscii(dxf[start + i]) !== prefix.charCodeAt(i)) return false;
  }
  return true;
}

function toUpperAscii(byte: number): number {
  return byte >= 97 && byte <= 122 ? byte - 32 : byte;
}

function isLayoutBlockName(dxf: Uint8Array, start: number, stop: number): boolean {
  return (
    startsWithAscii(dxf, start, stop, '*MODEL_SPACE') ||
    startsWithAscii(dxf, start, stop, '*PAPER_SPACE')
  );
}
