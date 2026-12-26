// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 doddul-del — https://github.com/doddul-del/dwg-dxf-converter

import type { ErrorCode } from './errors';

/** Progress stages, in display order. */
export type StageId = 'prepare' | 'read' | 'inspect' | 'convert' | 'finish';

export const STAGE_ORDER: readonly StageId[] = ['prepare', 'read', 'inspect', 'convert', 'finish'];

/** main → worker */
export interface ConvertRequest {
  type: 'convert';
  buffer: ArrayBuffer;
}

export interface ThumbnailData {
  mime: string;
  bytes: ArrayBuffer;
}

/** Summary of the converted drawing. Numbers only — nothing about the content is kept or sent. */
export interface ConversionResult {
  dxfSize: number;
  versionType: string;
  versionLabel: string;
  codePage: number;
  codePageLabel: string;
  encoding: string;
  koreanCodePage: boolean;
  layerCount: number;
  entityCount: number;
  blockCount: number;
  objectCount: number;
  elapsedMs: number;
  /** Non-fatal LibreDWG read warning bitmask (e.g. UNHANDLEDCLASS), 0 when clean. */
  readWarning: number;
  thumbnail: ThumbnailData | null;
}

/** worker → main */
export type WorkerResponse =
  | { type: 'stage'; stage: StageId; percent: number }
  | { type: 'done'; result: ConversionResult; dxf: ArrayBuffer }
  | { type: 'error'; code: ErrorCode; detail: string; libredwgError?: number };
