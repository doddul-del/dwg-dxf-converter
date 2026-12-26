// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 doddul-del — https://github.com/doddul-del/dwg-dxf-converter
//
// Page controller: file selection, size guards, one-shot worker lifecycle,
// stage progress, summary card and the .dxf download.

import './ui/styles.css';
import { ERROR_COPY, classifyHeader, type ErrorCode } from './errors';
import {
  STAGE_ORDER,
  type ConversionResult,
  type ConvertRequest,
  type StageId,
  type WorkerResponse,
} from './protocol';

const KB = 1024;
const MB = 1024 * KB;

/** Hard ceiling for every device. */
const HARD_LIMIT_BYTES = 150 * MB;
/** Desktop: confirm before converting a large drawing. */
const DESKTOP_WARN_BYTES = 80 * MB;
/** Phones / low-core devices: confirm above 30 MB. */
const MOBILE_WARN_BYTES = 30 * MB;
/** Phones / low-core devices: refuse above 50 MB. */
const MOBILE_BLOCK_BYTES = 50 * MB;
/** Worker is terminated and E07 is shown after this long. */
const CONVERT_TIMEOUT_MS = 180_000;

const DEFAULT_HINT = 'AutoCAD R13 ~ 2018 · 최대 150MB(모바일 50MB) · 파일은 기기 밖으로 나가지 않습니다';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

// ── Elements ────────────────────────────────────────────────────────────────
const dropSection = byId<HTMLElement>('drop-section');
const dropzone = byId<HTMLElement>('dropzone');
const pickButton = byId<HTMLButtonElement>('pick-button');
const fileInput = byId<HTMLInputElement>('file-input');
const dropHint = byId<HTMLElement>('drop-hint');

const progressSection = byId<HTMLElement>('progress-section');
const progressFilename = byId<HTMLElement>('progress-filename');
const progressFilemeta = byId<HTMLElement>('progress-filemeta');
const progressbar = byId<HTMLElement>('progressbar');
const progressBar = byId<HTMLElement>('progress-bar');
const progressPercent = byId<HTMLElement>('progress-percent');
const stepsList = byId<HTMLOListElement>('steps');
const cancelButton = byId<HTMLButtonElement>('cancel-button');

const resultSection = byId<HTMLElement>('result-section');
const thumbImg = byId<HTMLImageElement>('thumb-img');
const thumbEmpty = byId<HTMLElement>('thumb-empty');
const resultFilename = byId<HTMLElement>('result-filename');
const resultSub = byId<HTMLElement>('result-sub');
const summaryList = byId<HTMLDListElement>('summary');
const downloadButton = byId<HTMLButtonElement>('download-button');
const resetButton = byId<HTMLButtonElement>('reset-button');

const errorSection = byId<HTMLElement>('error-section');
const errorCodeEl = byId<HTMLElement>('error-code');
const errorTitleEl = byId<HTMLElement>('error-title');
const errorMessageEl = byId<HTMLElement>('error-message');
const errorAlternativesEl = byId<HTMLUListElement>('error-alternatives');
const errorDetailEl = byId<HTMLElement>('error-detail');
const errorResetButton = byId<HTMLButtonElement>('error-reset-button');

const guardDialog = byId<HTMLDialogElement>('guard-dialog');
const guardMessage = byId<HTMLElement>('guard-message');
const appVersionEl = byId<HTMLElement>('app-version');

// ── State ───────────────────────────────────────────────────────────────────
interface ActiveJob {
  worker: Worker;
  timer: number;
  file: File;
  dxfName: string;
}

type View = 'drop' | 'progress' | 'result' | 'error';

let job: ActiveJob | null = null;
let outputUrl: string | null = null;
let outputFileName = 'drawing.dxf';
let thumbUrl: string | null = null;

// ── Helpers ─────────────────────────────────────────────────────────────────
function formatBytes(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / KB).toFixed(0)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

function toDxfName(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return `${name}.dxf`;
  return `${name.slice(0, dot)}.dxf`;
}

/** Phones or low-core devices get the tighter memory guards. */
function isConstrainedDevice(): boolean {
  const ua = navigator.userAgent || '';
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|IEMobile/i.test(ua);
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 8;
  return mobileUa || cores <= 4;
}

function showView(view: View): void {
  dropSection.hidden = view !== 'drop';
  progressSection.hidden = view !== 'progress';
  resultSection.hidden = view !== 'result';
  errorSection.hidden = view !== 'error';
}

function revokeOutputs(): void {
  if (outputUrl) {
    URL.revokeObjectURL(outputUrl);
    outputUrl = null;
  }
  if (thumbUrl) {
    URL.revokeObjectURL(thumbUrl);
    thumbUrl = null;
  }
}

function cleanupJob(): void {
  if (!job) return;
  window.clearTimeout(job.timer);
  job.worker.onmessage = null;
  job.worker.onerror = null;
  job.worker.onmessageerror = null;
  job.worker.terminate();
  job = null;
}

function renderProgress(stage: StageId, percent: number): void {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  progressBar.style.width = `${value}%`;
  progressbar.setAttribute('aria-valuenow', String(value));
  progressPercent.textContent = `${value}%`;

  const activeIndex = STAGE_ORDER.indexOf(stage);
  stepsList.querySelectorAll<HTMLLIElement>('li.step').forEach((item, index) => {
    item.classList.toggle('is-done', index < activeIndex);
    item.classList.toggle('is-active', index === activeIndex);
  });
}

function resetToDrop(hint: string = DEFAULT_HINT): void {
  cleanupJob();
  revokeOutputs();
  fileInput.value = '';
  dropHint.textContent = hint;
  dropHint.classList.toggle('is-notice', hint !== DEFAULT_HINT);
  showView('drop');
}

function showError(
  code: ErrorCode,
  detail: string,
  options: { message?: string; libredwgError?: number } = {},
): void {
  const copy = ERROR_COPY[code] ?? ERROR_COPY.E99;
  errorCodeEl.textContent = code;
  errorTitleEl.textContent = copy.title;
  errorMessageEl.textContent = options.message ?? copy.message;

  const items = copy.alternatives.map((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  });
  errorAlternativesEl.replaceChildren(...items);

  const lines = [`코드: ${code}`];
  if (detail) lines.push(`내용: ${detail}`);
  if (typeof options.libredwgError === 'number') lines.push(`LibreDWG 오류 코드: ${options.libredwgError}`);
  errorDetailEl.textContent = lines.join('\n');

  showView('error');
  errorSection.scrollIntoView({ block: 'nearest' });
}

function confirmGuard(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    guardMessage.textContent = message;
    guardDialog.returnValue = 'cancel';
    const onClose = (): void => {
      guardDialog.removeEventListener('close', onClose);
      resolve(guardDialog.returnValue === 'confirm');
    };
    guardDialog.addEventListener('close', onClose);
    if (typeof guardDialog.showModal === 'function') guardDialog.showModal();
    else resolve(window.confirm(message));
  });
}

// ── Result rendering ────────────────────────────────────────────────────────
function appendSummaryRow(label: string, value: string, tag?: string): void {
  const item = document.createElement('div');
  item.className = 'summary__item';
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  if (tag) {
    const badge = document.createElement('span');
    badge.className = 'tag';
    badge.textContent = tag;
    dd.append(badge);
  }
  item.append(dt, dd);
  summaryList.append(item);
}

function renderResult(result: ConversionResult, dxf: ArrayBuffer, file: File, dxfName: string): void {
  outputFileName = dxfName;
  outputUrl = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' }));

  resultFilename.textContent = dxfName;
  const seconds = (result.elapsedMs / 1000).toFixed(result.elapsedMs < 10_000 ? 1 : 0);
  resultSub.textContent = `원본 ${formatBytes(file.size)} → DXF ${formatBytes(dxf.byteLength)} · ${seconds}초`;

  if (result.thumbnail) {
    thumbUrl = URL.createObjectURL(new Blob([result.thumbnail.bytes], { type: result.thumbnail.mime }));
    thumbImg.onload = () => {
      thumbImg.hidden = false;
      thumbEmpty.hidden = true;
    };
    thumbImg.onerror = () => {
      thumbImg.hidden = true;
      thumbEmpty.hidden = false;
    };
    thumbImg.src = thumbUrl;
    thumbImg.alt = `${dxfName} 도면 썸네일`;
  } else {
    thumbImg.hidden = true;
    thumbImg.removeAttribute('src');
    thumbEmpty.hidden = false;
  }

  summaryList.replaceChildren();
  appendSummaryRow('DWG 버전', result.versionLabel, result.versionType.toUpperCase());
  appendSummaryRow('코드페이지', result.codePageLabel, result.koreanCodePage ? '한글 도면' : undefined);
  appendSummaryRow('레이어', result.layerCount.toLocaleString('ko-KR'));
  appendSummaryRow('엔티티', result.entityCount.toLocaleString('ko-KR'));
  appendSummaryRow('블록', result.blockCount.toLocaleString('ko-KR'));
  appendSummaryRow('DXF 크기', formatBytes(result.dxfSize));

  downloadButton.textContent = `${dxfName} 다운로드`;
  showView('result');
  resultSection.scrollIntoView({ block: 'nearest' });
}

// ── Conversion ──────────────────────────────────────────────────────────────
function startConversion(file: File, dxfName: string): void {
  cleanupJob();
  revokeOutputs();

  progressFilename.textContent = file.name;
  progressFilemeta.textContent = formatBytes(file.size);
  showView('progress');
  renderProgress('prepare', 4);

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const timer = window.setTimeout(() => {
    if (!job) return;
    cleanupJob();
    showError('E07', `제한 시간 ${CONVERT_TIMEOUT_MS / 1000}초 초과 — 워커를 종료했습니다.`);
  }, CONVERT_TIMEOUT_MS);

  const current: ActiveJob = { worker, timer, file, dxfName };
  job = current;

  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    if (job !== current) return;
    const message = event.data;
    if (message.type === 'stage') {
      renderProgress(message.stage, message.percent);
    } else if (message.type === 'done') {
      cleanupJob();
      renderResult(message.result, message.dxf, file, dxfName);
    } else if (message.type === 'error') {
      cleanupJob();
      showError(message.code, message.detail, { libredwgError: message.libredwgError });
    }
  };

  worker.onerror = (event: ErrorEvent) => {
    if (job !== current) return;
    cleanupJob();
    showError('E99', event.message ? `워커 오류: ${event.message}` : '워커에서 처리하지 못한 오류가 발생했습니다.');
  };

  worker.onmessageerror = () => {
    if (job !== current) return;
    cleanupJob();
    showError('E99', '워커 메시지를 읽는 중 오류가 발생했습니다.');
  };

  file
    .arrayBuffer()
    .then((buffer) => {
      if (job !== current) return;
      const request: ConvertRequest = { type: 'convert', buffer };
      worker.postMessage(request, [buffer]);
    })
    .catch((error: unknown) => {
      if (job !== current) return;
      cleanupJob();
      showError('E99', `파일을 읽지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
    });
}

async function handleFile(file: File): Promise<void> {
  cleanupJob();
  revokeOutputs();
  showView('drop');

  if (file.size === 0) {
    showError('E01', '빈 파일(0바이트)입니다.');
    return;
  }

  // 1) DWG signature (first 6 bytes) — catches non-DWG files and unsupported versions early.
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  } catch (error) {
    showError('E99', `파일을 읽지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const check = classifyHeader(head);
  if (check.errorCode) {
    showError(check.errorCode, check.detail);
    return;
  }

  // 2) Memory guards (per-device size limits).
  const constrained = isConstrainedDevice();

  if (file.size > HARD_LIMIT_BYTES) {
    showError('E05', `파일 크기 ${formatBytes(file.size)} > 전체 상한 150MB`, {
      message: `파일이 너무 큽니다(${formatBytes(file.size)}). 이 변환기는 150MB까지 처리할 수 있습니다.`,
    });
    return;
  }
  if (constrained && file.size > MOBILE_BLOCK_BYTES) {
    showError('E05', `파일 크기 ${formatBytes(file.size)} > 모바일 상한 50MB`, {
      message: `모바일에서는 50MB를 넘는 파일을 변환할 수 없습니다(${formatBytes(file.size)}). PC에서 변환해 주세요.`,
    });
    return;
  }
  if (constrained && file.size > MOBILE_WARN_BYTES) {
    const proceed = await confirmGuard(
      `파일이 ${formatBytes(file.size)}로 큽니다. 모바일에서는 30MB를 넘으면 변환이 오래 걸리거나 실패할 수 있습니다. 계속할까요?`,
    );
    if (!proceed) return;
  } else if (!constrained && file.size > DESKTOP_WARN_BYTES) {
    const proceed = await confirmGuard(
      `파일이 ${formatBytes(file.size)}로 큽니다. 크고 복잡한 도면은 변환이 오래 걸리거나 실패할 수 있습니다. 계속할까요?`,
    );
    if (!proceed) return;
  }

  startConversion(file, toDxfName(file.name));
}

// ── Events ──────────────────────────────────────────────────────────────────
pickButton.addEventListener('click', (event) => {
  event.stopPropagation();
  fileInput.click();
});

dropzone.addEventListener('click', (event) => {
  if (event.target instanceof HTMLButtonElement) return;
  fileInput.click();
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (file) void handleFile(file);
});

let dragDepth = 0;
dropzone.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth++;
  dropzone.classList.add('is-dragover');
});
dropzone.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
});
dropzone.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropzone.classList.remove('is-dragover');
});
dropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  dropzone.classList.remove('is-dragover');
  const file = event.dataTransfer?.files?.[0];
  if (file) void handleFile(file);
});

// Dropping a file outside the dropzone must not navigate the page away.
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());

cancelButton.addEventListener('click', () => resetToDrop('변환을 취소했습니다.'));

downloadButton.addEventListener('click', () => {
  if (!outputUrl) return;
  const anchor = document.createElement('a');
  anchor.href = outputUrl;
  anchor.download = outputFileName;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
});

resetButton.addEventListener('click', () => resetToDrop());
errorResetButton.addEventListener('click', () => resetToDrop());

window.addEventListener('beforeunload', () => {
  cleanupJob();
  revokeOutputs();
});

// ── Init ────────────────────────────────────────────────────────────────────
appVersionEl.textContent = `v${__APP_VERSION__}`;
showView('drop');
