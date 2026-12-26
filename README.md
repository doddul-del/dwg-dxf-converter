# dwg-dxf-converter

브라우저 안에서만 동작하는 **DWG → DXF 변환기**입니다. 도면 파일은 서버로 전송되지 않고, 내 기기의 브라우저 메모리에서 변환됩니다.
A standalone, browser-local DWG to DXF converter — the file never leaves your device.

- 라이선스: [GNU GPL v3.0](LICENSE) (`GPL-3.0-only`)
- 변환 엔진: GNU LibreDWG 기반 [`@mlightcad/libredwg-web`](https://github.com/mlightcad/libredwg-web) **0.10.0** (WebAssembly, GPL-3.0)
- 서버 코드 0줄 · 정적 파일만 · 외부 CDN 0 · 분석/광고 0 · 쿠키/localStorage 0

---

## 기능

| # | 기능 | 내용 |
|---|---|---|
| F1 | DWG → DXF 변환 | 브라우저 안 Web Worker에서 `libredwg-web`으로 변환, 결과는 `.dxf` 파일로 저장 |
| F2 | 단계형 진행률 | 준비 → 읽기 → 분석 → 변환 → 완료 (WASM 호출이 동기 블록이라 단계 메시지로 표시, UI 프리즈 없음) |
| F3 | 오류 코드·한국어 안내 | `E01`~`E99` 코드, 원인, 대안 안내, 접어 둔 "기술 정보"에 LibreDWG 오류값 표시 |
| F4 | 썸네일 미리보기 | 도면에 저장된 미리보기(BMP/PNG)를 표시, 없으면 "썸네일 없음" |
| F5 | 도면 요약 | DWG 버전, 코드페이지(한글 CP949 표시), 레이어 · 엔티티 · 블록 수, DXF 크기 (숫자만 표시) |
| F6 | 파일 다운로드 | 원본 파일명 유지(`foo.dwg` → `foo.dxf`), `URL.revokeObjectURL`로 정리 |
| F7 | GPL 고지 | 하단 고정 `소스 받기 (GPL-3.0)` 링크, `/LICENSE` 전문, `/NOTICE` 제3자 고지 |
| F8 | 안내 문구 | "도면은 이 브라우저 안에서만 변환됩니다" 상단 · 하단 고지 |

## 프라이버시 — 파일이 기기 밖으로 나가지 않는 이유

1. 변환은 전부 브라우저 안(Web Worker + WebAssembly)에서 일어납니다. 업로드 API도, 서버 코드도 없습니다.
2. WASM 바이너리는 **빌드할 때 워커 번들에 base64로 내장**됩니다(`vite.config.ts`의 `virtual:libredwg-wasm`).
   그래서 실행 중에 WASM을 받아오는 `fetch()`조차 하지 않습니다.
3. `public/_headers`의 CSP가 `connect-src 'none'`입니다. 페이지의 어떤 코드도 외부로 요청을 보낼 수 없습니다.
4. 쿠키 · localStorage · IndexedDB · 분석 도구 · 광고 · 외부 폰트를 쓰지 않습니다.
5. 변환 결과 요약은 화면에만 표시하며, 도면 내용이나 파일명을 어디에도 저장·전송하지 않습니다.

> 호스팅 사업자(Cloudflare Pages)의 통상적인 HTTP 접속 메타데이터(DNS·IP·UA)는 인프라 기본 로그이며, 도면 내용·파일명과는 무관합니다.

## 사용법

1. 사이트를 엽니다.
2. `.dwg` 파일을 끌어다 놓거나 **DWG 파일 선택** 버튼으로 고릅니다.
3. 진행률(준비 → 읽기 → 분석 → 변환 → 완료)이 끝나면 요약과 썸네일이 표시됩니다.
4. **`파일명.dxf` 다운로드** 버튼을 누르면 원본과 같은 이름의 `.dxf`가 저장됩니다.

출력된 `.dxf` 파일은 도구의 출력물이며 **전적으로 사용자의 소유**입니다.

### 지원 버전

AutoCAD **R13(AC1012) ~ 2018(AC1032)** DWG 서명을 지원합니다.
R12 이하 구형(R1.x ~ R12)과 미지원 신형 버전은 `E02`로 안내합니다.

### 알려진 한계

- 외부 참조(XREF)는 포함되지 않습니다 — CAD에서 XREF를 바인딩(결합)한 뒤 변환하세요.
- 동적 블록은 익명 블록으로 풀려 저장됩니다(형상은 대부분 유지).
- 최신 CAD의 프록시 객체(Civil 3D · ArchiCAD 등)는 일부 누락될 수 있습니다.
- SHX 글꼴은 포함되지 않으므로 글자 모양이 다르게 보일 수 있습니다.
- 3DSOLID · REGION · SURFACE는 보존되지만 일부 뷰어에서는 보이지 않을 수 있습니다.
- 암호가 걸린 도면은 변환할 수 없습니다(`E03`).
- 대용량 파일 가드:
  - 전체 하드 상한 **150 MB** (초과 시 `E05`, 차단)
  - 모바일 UA 또는 `navigator.hardwareConcurrency <= 4` 기기: **30 MB 초과** 경고 확인, **50 MB 초과** 차단
  - 그 외 기기: **80 MB 초과** 경고 확인
- 변환은 한 번에 1건씩, 변환이 끝나면 Worker를 종료해 WASM 메모리를 반환합니다. 제한 시간은 3분(`E07`).

## 오류 코드

| 코드 | 의미 | 대안 |
|---|---|---|
| E01 | DWG 파일이 아니거나 손상됨 | 원본 다시 받기 |
| E02 | 지원하지 않는 버전 (R12 이하 구형 · 미지원 신형) | CAD에서 `다른 이름으로 저장 → AutoCAD 2013 DXF` / ODA File Converter |
| E03 | 암호가 걸린/보호된 도면 | 보호 해제 후 재시도 |
| E04 | 변환 실패 (`dwg_write_dxf` 빈 값) | CAD에서 DXF 저장 / ODA File Converter |
| E05 | 메모리 부족 · 파일 크기 초과 | PC에서 변환, 도면 분할 |
| E06 | 엔티티 0개 (빈 도면) | 도면 내용 확인 |
| E07 | 처리 시간 초과 (3분, 워커 강제 종료) | 파일 분할 · PC |
| E99 | 알 수 없음 | 새로고침 후 재시도 |

LibreDWG 내부 오류 비트값은 화면의 "기술 정보" 접기 영역에만 표시합니다.

---

## 개발

요구 사항: **Node.js 20.19 이상 또는 22.12 이상** (Vite 7 요구), npm.

```bash
npm ci          # 의존성 설치 (package-lock.json 고정)
npm run dev     # 개발 서버 (http://localhost:5173)
npm run build   # 타입 검사 + 프로덕션 빌드 → dist/
npm run preview # dist 미리보기
```

> `npm run dev` / `npm run preview`는 `public/_headers`(CSP)를 적용하지 않습니다.
> CSP까지 그대로 확인하려면 `npx wrangler pages dev dist`(Cloudflare Wrangler)를 사용하세요.

### 구조

```
dwg-dxf-converter/
├─ index.html                 메인 페이지 (정적 HTML, 인라인 스크립트 없음)
├─ src/
│  ├─ main.ts                 파일 선택·크기 가드·워커 지휘·진행률·요약·다운로드
│  ├─ worker.ts               LibreDwg.create · dwg_read_file · dwg_bmp · dwg_write_dxf · dwg_free
│  ├─ bmp.ts                  DIB 미리보기에 14바이트 BMP 파일 헤더를 붙여 브라우저에 표시
│  ├─ dxf-meta.ts             출력 DXF에서 블록 정의 수 계산 (바이트 스캔)
│  ├─ errors.ts               E01~E99 카탈로그 · DWG 서명 판별 · LibreDWG 오류 비트 매핑
│  ├─ protocol.ts             main ↔ worker 메시지 타입
│  ├─ ui/styles.css           Apple풍 라이트 UI (외부 폰트 0, 390px 대응)
│  └─ vite-env.d.ts
├─ public/
│  ├─ _headers                Cloudflare Pages 헤더 (CSP `connect-src 'none'`, 캐시, noindex)
│  ├─ LICENSE                 GPL-3.0 전문 사본 (사이트 /LICENSE)
│  ├─ NOTICE                  제3자 고지 사본 (사이트 /NOTICE)
│  └─ favicon.svg
├─ LICENSE                    GNU GPL v3.0 전문
├─ NOTICE                     제3자 고지 (GNU LibreDWG · @mlightcad/libredwg-web 0.10.0)
├─ .github/workflows/deploy.yml  Cloudflare Pages 배포 (태그 정렬 검사 포함)
├─ vite.config.ts             WASM 인라인 플러그인 · worker es 번들
└─ package.json               @mlightcad/libredwg-web = 0.10.0 고정
```

### 빌드 시 WASM을 내장하는 방식

`vite.config.ts`의 `libredwgWasmInline()` 플러그인이
`node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm`(7.88 MB)을 읽어
`virtual:libredwg-wasm` 모듈(base64 문자열)로 워커 번들에 넣습니다.
워커는 `createModule({ wasmBinary })`로 그 바이트를 바로 넘기므로 `fetch()`가 필요 없고,
그래서 CSP를 `connect-src 'none'`으로 유지할 수 있습니다.
(부작용: 워커 청크가 약 10.5 MB가 되며, gzip 전송 시 원래 WASM 크기에 가깝게 줄어듭니다.)

WASM은 npm 패키지 원본을 **수정하지 않고** 그대로 사용합니다. sha256:
`cdc12050d2fdf31a7ea61be2df3cc8a73c5c18be8336d40123d243c0d84695fa`

> **CSP 참고 — `script-src`의 `'unsafe-eval'`**
> 고정한 `@mlightcad/libredwg-web@0.10.0`의 Emscripten 빌드는 embind 호출 생성에 런타임 `new Function(...)`을 씁니다.
> 헤드리스 Chromium에서 검증한 결과, `'unsafe-eval'` 없이는 첫 LibreDWG 호출이
> `EvalError: Evaluating a string as JavaScript violates ... 'unsafe-eval' is not an allowed source of script`로 실패했습니다.
> 그래서 `script-src`에 `'unsafe-eval'`을 넣었습니다. 페이지에는 같은 출처의 정적 스크립트만 있고 사용자 입력 문자열을 eval하는 코드는 없으며,
> **`connect-src 'none'`은 그대로 유지**되어 어떤 요청도 기기 밖으로 나갈 수 없습니다.
> (`connect-src 'none'` + `worker-src 'self'` + `'wasm-unsafe-eval'`만으로는 이 업스트림 빌드가 동작하지 않습니다.)

## 배포 (Cloudflare Pages)

빌드 결과물 `dist/`는 정적 파일만 들어 있어 그대로 정적 호스팅에 올리면 됩니다.
`public/_headers`가 자동으로 `dist/_headers`에 복사됩니다.

### 방법 A — 대시보드에서 Git 연결 (가장 빠름)

> A와 B는 **둘 중 하나만** 쓰세요. 둘 다 연결하면 같은 커밋이 두 번 배포됩니다.

1. Cloudflare 대시보드 → **Workers & Pages → Create → Pages → Connect to Git** → `doddul-del/dwg-dxf-converter` 선택
2. 프로젝트 이름 `dwg-dxf-converter` · **Build command** `npm run build` · **Build output directory** `dist` → **Save and Deploy**
3. 배포가 끝나면 `https://dwg-dxf-converter.pages.dev` 로 접속 (커스텀 도메인은 Pages → Custom domains에서 추가)

### 방법 B — GitHub Actions (`.github/workflows/deploy.yml`)

저장소 Secrets에 `CLOUDFLARE_API_TOKEN`(Cloudflare Pages 편집 권한)과 `CLOUDFLARE_ACCOUNT_ID`를 넣으면
`main` 푸시와 `v*` 태그 푸시 때 같은 커밋이 `dwg-dxf-converter` Pages 프로젝트로 배포됩니다.
(시크릿이 없으면 배포 단계만 건너뛰고 빌드까지만 확인합니다.)
태그 푸시 시 **태그 이름과 `package.json` version이 다르면 배포를 막습니다**(배포 태그 = 소스 태그 정렬).

```bash
git tag v0.1.0 && git push origin v0.1.0
```

### 배포 후 확인

```bash
curl -sI https://dwg-dxf-converter.pages.dev | grep -iE 'content-security-policy|x-robots-tag|x-content-type|referrer-policy|cache-control'
curl -sI https://dwg-dxf-converter.pages.dev/LICENSE | grep -i content-type   # text/plain
```

브라우저 DevTools → Network에서 변환 중 요청 0건인지 확인합니다.

## 라이선스 및 고지

이 저장소의 모든 소스는 **GNU General Public License v3.0**으로 배포됩니다. 전문은 [`LICENSE`](LICENSE)를 보세요.
제3자 구성 요소( GNU LibreDWG, `@mlightcad/libredwg-web` 0.10.0 )의 라이선스와 출처는 [`NOTICE`](NOTICE)에 있습니다.

이 프로그램은 어떠한 보증도 제공하지 않습니다(상세: GPL-3.0 제15·16조).
