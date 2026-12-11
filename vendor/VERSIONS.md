# 포함한 외부 라이브러리

앱은 아래 두 라이브러리만 사용하며, 모두 이 저장소 안에 들어 있습니다(CDN을 쓰지 않음).

| 라이브러리 | 버전 | 라이선스 | 위치 | 받은 곳 |
| --- | --- | --- | --- | --- |
| pdfjs-dist (PDF.js) | 6.5.438 | Apache-2.0 | `vendor/pdfjs/` | npm 패키지 `pdfjs-dist@6.5.438` |
| pdf-lib | 1.17.1 | MIT | `vendor/pdf-lib/pdf-lib.esm.min.js` | npm 패키지 `pdf-lib@1.17.1`의 `dist/pdf-lib.esm.min.js` |

## PDF.js에서 가져온 파일

| 저장소 경로 | 원본(npm 패키지 안) |
| --- | --- |
| `vendor/pdfjs/pdf.mjs` | `build/pdf.min.mjs` (최소화 빌드, 이름만 바꿈) |
| `vendor/pdfjs/pdf.worker.mjs` | `build/pdf.worker.min.mjs` (최소화 빌드, 이름만 바꿈) |
| `vendor/pdfjs/cmaps/` | `cmaps/` — 한글 등 CJK 글꼴 문자표(169개) |
| `vendor/pdfjs/standard_fonts/` | `standard_fonts/` — 표준 14 글꼴 대체 데이터 |
| `vendor/pdfjs/wasm/` | `wasm/` 중 JBIG2·OpenJPEG·QCMS(색 관리) 디코더. JavaScript 실행용 `quickjs-*`는 쓰지 않아 뺌 |
| `vendor/pdfjs/iccs/` | `iccs/` — CMYK 색 변환용 ICC 프로필 |
| `vendor/pdfjs/LICENSE` | `LICENSE` |

- 모든 파일은 jsDelivr 데이터 API가 알려 주는 SHA-256 값과 대조해 원본과 같음을 확인했습니다.
- `pdf.mjs`, `pdf.worker.mjs`, `pdf-lib.esm.min.js` 끝의 `//# sourceMappingURL=` 한 줄은 지웠습니다(없는 파일을 요청하지 않도록). 그 외 내용은 바꾸지 않았습니다.
- PDF.js 6에는 `isEvalSupported` 옵션이 없습니다. PDF.js 6은 `eval`/`new Function`을 아예 쓰지 않기 때문에 이 옵션이 삭제되었습니다.
- PDF.js가 WebAssembly 디코더를 쓰므로 CSP에 `'wasm-unsafe-eval'`만 추가했습니다.

## 라이선스 원문

- PDF.js: `vendor/pdfjs/LICENSE` (Apache License 2.0). `wasm/`, `standard_fonts/`, `iccs/` 안의 `LICENSE*` 파일은 각 구성 요소의 라이선스입니다.
- pdf-lib: MIT License — Copyright (c) 2019 Andrew Dillon. 아래 전문.

```
MIT License

Copyright (c) 2019 Andrew Dillon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 테스트 전용(앱에는 포함되지 않음)

| 라이브러리 | 버전 | 라이선스 | 위치 | 용도 |
| --- | --- | --- | --- | --- |
| @pdf-lib/fontkit | 1.1.1 | MIT | `tests/lib/fontkit.umd.min.cjs` | 테스트용 한글 PDF를 만들 때 글꼴 임베드 |
| @playwright/test | 1.65.1 | Apache-2.0 | `package.json` (npm으로 설치) | 자동 테스트 |
