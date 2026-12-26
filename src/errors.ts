// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 doddul-del — https://github.com/doddul-del/dwg-dxf-converter

/**
 * Converter-level error codes (E01–E99) shown to the user.
 * Internal LibreDWG error bits are kept in the collapsible "기술 정보" block only,
 * because their meaning can change between LibreDWG builds.
 */
export type ErrorCode = 'E01' | 'E02' | 'E03' | 'E04' | 'E05' | 'E06' | 'E07' | 'E99';

export interface ErrorCopy {
  title: string;
  message: string;
  alternatives: string[];
}

export const ERROR_COPY: Record<ErrorCode, ErrorCopy> = {
  E01: {
    title: 'DWG 파일이 아니거나 손상되었습니다',
    message: '파일 앞부분에서 DWG 서명을 확인하지 못했습니다. 파일이 손상되었거나 DWG 형식이 아닐 수 있습니다.',
    alternatives: [
      '원본 파일을 다시 받아서 시도해 주세요.',
      'CAD에서 다시 저장한 파일로 시도해 주세요.',
    ],
  },
  E02: {
    title: '이 버전은 변환기가 지원하지 않습니다',
    message: 'R12 이하의 구형 DWG이거나 아직 지원하지 않는 최신 버전입니다. 이 변환기는 AutoCAD R13 ~ 2018 DWG를 지원합니다.',
    alternatives: [
      "AutoCAD에서 '다른 이름으로 저장 → AutoCAD 2013 DXF'로 내보내 주세요.",
      '무료 ODA File Converter로 DXF 변환을 이용해 주세요.',
    ],
  },
  E03: {
    title: '암호가 걸린 도면입니다',
    message: '암호로 보호된 도면은 열 수 없습니다.',
    alternatives: ['CAD에서 암호 보호를 해제한 뒤 다시 시도해 주세요.'],
  },
  E04: {
    title: '변환에 실패했습니다',
    message: '도면에 포함된 복잡한 객체 때문에 DXF로 바꾸지 못했습니다.',
    alternatives: [
      "AutoCAD에서 '다른 이름으로 저장 → AutoCAD 2013 DXF'로 내보내 주세요.",
      '무료 ODA File Converter로 DXF로 변환해 주세요.',
    ],
  },
  E05: {
    title: '파일이 너무 큽니다',
    message: '기기 메모리 한계를 넘는 파일입니다.',
    alternatives: [
      'PC에서 다시 시도해 주세요.',
      '도면을 나누거나 불필요한 객체를 정리한 뒤 변환해 주세요.',
    ],
  },
  E06: {
    title: '도면에 객체가 없습니다',
    message: '도면에 엔티티(객체)가 하나도 없어 DXF로 저장할 내용이 없습니다.',
    alternatives: ['도면 내용이 들어 있는 파일인지 확인해 주세요.'],
  },
  E07: {
    title: '처리 시간이 너무 깁니다',
    message: '변환 제한 시간(3분)을 넘어 작업을 중단했습니다.',
    alternatives: [
      'PC에서 다시 시도해 주세요.',
      '파일을 나누거나 불필요한 객체를 정리한 뒤 변환해 주세요.',
    ],
  },
  E99: {
    title: '알 수 없는 오류가 발생했습니다',
    message: '변환 중 예상하지 못한 오류가 발생했습니다.',
    alternatives: [
      '페이지를 새로고침한 뒤 다시 시도해 주세요.',
      '다른 파일에서도 같은 문제가 생기면 CAD에서 DXF로 저장해 사용해 주세요.',
    ],
  },
};

export const ERROR_CODES = Object.keys(ERROR_COPY) as ErrorCode[];

/** DWG version signatures that the bundled LibreDWG build is tested with. */
const SUPPORTED_HEADERS: Record<string, string> = {
  AC1012: 'AutoCAD R13',
  AC1014: 'AutoCAD R14',
  AC1015: 'AutoCAD 2000',
  AC1016: 'AutoCAD 2000i',
  AC1017: 'AutoCAD 2002',
  AC1018: 'AutoCAD 2004',
  AC1021: 'AutoCAD 2007',
  AC1024: 'AutoCAD 2010',
  AC1027: 'AutoCAD 2013',
  AC1032: 'AutoCAD 2018',
};

/** Pre-R13 signatures (R1.1 ~ R12: MC0.0, AC1.x, AC2.x, AC1001–AC1011) → E02. */
const LEGACY_HEADER_PATTERN = /^(MC0\.0|AC[12]\.\d+|AC10(0\d|1[01]))$/;

export interface HeaderCheck {
  /** null when the header is a supported DWG signature. */
  errorCode: ErrorCode | null;
  /** The 6-byte signature as text, e.g. "AC1032". */
  detected: string;
  /** Human-readable detail for the "기술 정보" block. */
  detail: string;
}

/**
 * Checks the DWG file signature (first 6 bytes) before handing the file to WASM.
 */
export function classifyHeader(head: Uint8Array): HeaderCheck {
  if (head.length < 6) {
    return { errorCode: 'E01', detected: '', detail: `파일이 너무 짧습니다(${head.length}바이트).` };
  }
  let magic = '';
  for (let i = 0; i < 6; i++) magic += String.fromCharCode(head[i]);

  const supported = SUPPORTED_HEADERS[magic];
  if (supported) return { errorCode: null, detected: magic, detail: `${supported} (${magic})` };

  if (LEGACY_HEADER_PATTERN.test(magic)) {
    return { errorCode: 'E02', detected: magic, detail: `R12 이하 구형 DWG 서명(${magic})` };
  }
  if (magic.startsWith('AC')) {
    return { errorCode: 'E02', detected: magic, detail: `지원하지 않는 DWG 버전 서명(${magic})` };
  }

  return { errorCode: 'E01', detected: magic, detail: `DWG 서명(AC10xx)이 아닙니다: "${magic.replace(/[^\x20-\x7e]/g, '?')}"` };
}

/** LibreDWG `Dwg_Error` bit flags (mirrors lib/types/enums.d.ts of libredwg-web 0.10.0). */
export const LIBREDWG_ERROR_FLAGS: ReadonlyArray<{ flag: number; name: string }> = [
  { flag: 1, name: 'WRONGCRC' },
  { flag: 2, name: 'NOTYETSUPPORTED' },
  { flag: 4, name: 'UNHANDLEDCLASS' },
  { flag: 8, name: 'INVALIDTYPE' },
  { flag: 16, name: 'INVALIDHANDLE' },
  { flag: 32, name: 'INVALIDEED' },
  { flag: 64, name: 'VALUEOUTOFBOUNDS' },
  { flag: 128, name: 'CLASSESNOTFOUND' },
  { flag: 256, name: 'SECTIONNOTFOUND' },
  { flag: 512, name: 'PAGENOTFOUND' },
  { flag: 1024, name: 'INTERNALERROR' },
  { flag: 2048, name: 'INVALIDDWG' },
  { flag: 4096, name: 'IOERROR' },
  { flag: 8192, name: 'OUTOFMEM' },
];

/** Formats a LibreDWG bitmask error for the technical-details block. */
export function describeLibredwgError(error: number): string {
  if (!error) return '0 (없음)';
  const names = LIBREDWG_ERROR_FLAGS.filter((entry) => (error & entry.flag) !== 0).map((entry) => entry.name);
  return `${error} (${names.join(' | ') || 'UNKNOWN'})`;
}

export const DWG_ERROR_OUTOFMEM = 8192;
export const DWG_ERROR_NOTYETSUPPORTED = 2;

/** Maps a failed `dwg_read_file()` error bitmask to a converter error code. */
export function mapReadError(error: number): ErrorCode {
  if (error & DWG_ERROR_OUTOFMEM) return 'E05';
  if (error & DWG_ERROR_NOTYETSUPPORTED) return 'E02';
  return 'E01';
}

/** Maps an exception message thrown inside the WASM layer to a converter error code. */
export function classifyException(message: string): ErrorCode {
  if (/out of (wasm )?memory|OUTOFMEM|memory/i.test(message)) return 'E05';
  if (/password|encrypt/i.test(message)) return 'E03';
  return 'E99';
}
