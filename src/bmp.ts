// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 doddul-del — https://github.com/doddul-del/dwg-dxf-converter

/**
 * LibreDWG returns the embedded preview as a raw DIB (BITMAPINFOHEADER +
 * palette + pixels, no BITMAPFILEHEADER). Browsers only draw a complete .bmp
 * file, so add the 14-byte file header in front.
 *
 * Returns null when the DIB is malformed; the caller then shows "썸네일 없음".
 */
export function wrapDibAsBmp(dib: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (dib.length < 40) return null;

  const view = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const headerSize = view.getUint32(0, true);
  if (headerSize < 40 || 14 + headerSize > dib.length) return null;

  const bitCount = view.getUint16(14, true);
  const compression = view.getUint32(16, true);
  const clrUsed = view.getUint32(32, true);

  // BI_BITFIELDS (3) / BI_ALPHABITFIELDS (6) carry three or four extra DWORD masks
  // directly after the header when the header is the plain 40-byte BITMAPINFOHEADER.
  let extraMasks = 0;
  if (headerSize === 40 && (compression === 3 || compression === 6)) extraMasks = compression === 3 ? 12 : 16;

  let paletteEntries = clrUsed;
  if (paletteEntries === 0 && bitCount <= 8) paletteEntries = 1 << bitCount;

  const offBits = 14 + headerSize + extraMasks + paletteEntries * 4;
  if (offBits > 14 + dib.length) return null;

  const out = new Uint8Array(14 + dib.length);
  const outView = new DataView(out.buffer);
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  outView.setUint32(2, out.length, true); // bfSize
  outView.setUint32(6, 0, true); // bfReserved1 | bfReserved2
  outView.setUint32(10, offBits, true); // bfOffBits
  out.set(dib, 14);
  return out;
}
