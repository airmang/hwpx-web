# hwpx-web

[python-hwpx](https://github.com/airmang/python-hwpx) 엔진을 별도 프로그램 설치 없이 웹 브라우저(WebAssembly/Pyodide)에서 그대로 실행하는 저장소입니다.
학교 PC나 교육청 계정처럼 프로그램 설치가 제한된 환경에서도 브라우저와 Gemini Canvas만으로 한/글(`.hwpx`) 문서를 만들고 내려받을 수 있습니다.

## 바로 써 보기

| 하려는 일 | 바로가기 |
|---|---|
| **선생님 · Gemini Canvas로 학교 문서 만들기** | [학교 문서 도우미 사용 안내](https://airmang.github.io/hwpx-web/landing/) · [시작 프롬프트](apps/canvas/build/start.prompt.txt) |
| **브라우저에서 `python-hwpx` 코드 바로 실행·미리보기** | [python-hwpx 놀이터 (Playground)](https://airmang.github.io/hwpx-web/apps/playground/) |
| **웹 앱에 HWPX 엔진 붙이기 (`hwpx-web` SDK)** | [SDK 안내](packages/hwpx-web/README.md) · [API](packages/hwpx-web/docs/api.md) · [예제](packages/hwpx-web/examples/) |

## 호환성 시험 결과 (2026-12-09)

python-hwpx 7.2.1, 헤드리스 Chrome 158, Web Worker 안에서 실행했습니다.

| 항목 | Pyodide 0.26.4 | **Pyodide 314.0.8 (고정)** |
| --- | --- | --- |
| Python / lxml / libxml2 | 3.12.1 / 5.2.1 / 2.9.10 | 3.14.2 / 6.1.3 / 2.15.3 |
| 설치·import (micropip, `deps=False`) | 통과 | 통과 |
| 새 문서(제목·스타일·표·칸 합치기·그림) 저장·재열기 | 바이트까지 동일 | 바이트까지 동일 |
| 양식 채우기 `mode="patch"` | 동일 | 동일 |
| HWP 18개 읽기, HWP 쓰기(실험) | 동일 | 동일 |
| 쪽 수 추정 `estimate_pages`(실험) | 동일 | 동일 |
| 픽스처 1,376개: 열기·평문·표·그림 | 1,376 동일 | 1,376 동일 |
| 픽스처 1,376개: `validate()`·재저장·무수정 patch | 1,336 동일, **40 실패** | **1,376개 결과 일치** (재저장 1,374개 성공) |
| 콜드 로드 → `import hwpx` | 3.9 s | 4.1 s |
| 처리 속도 (CPython 대비) | 약 1.8배 느림 | 약 2배 느림 |
| WASM 힙: import 직후 | 44 MB | 54 MB |

Pyodide 314.0.8에서 1,376개 모두 CPython과 결과가 일치했습니다. 두 IRB 양식(`irb_form_blank.hwpx`, `irb_form_filled.hwpx`)은
양쪽 모두 재저장과 무수정 patch에서 `open-safety-failed`가 발생했습니다. 무수정 patch는 HWPX 파일에만 적용합니다.
성공한 작업은 평문·표 맵·그림 해시·검증 보고서·저장 바이트 해시를 비교했습니다. 시각·ID는 `seed`/`now`로 고정했습니다.

**Pyodide 0.26.4는 쓰지 않습니다.** 그 판의 libxml2 2.9.10은 `etree.tostring()`(인코딩 지정 없음)에서 비ASCII 글자의
문자 참조가 약 4 KB 출력 버퍼 경계에 걸리면 `SerialisationError: IO_ENCODER`를 냅니다. 엔진의 `_tree_digest`가 이
호출을 쓰기 때문에 긴 문단에 한글이 있는 문서 40개의 저장·검증이 실패했습니다.
재현: [`probe/repro_libxml2_io_encoder.py`](probe/repro_libxml2_io_encoder.py).

검증하지 않은 것: Windows 한컴 재열기, Firefox·Safari·모바일, CDN에서의 실제 로딩 시간, 대용량 파일 취소·재시작.
브라우저에서 불가능한 것: 한컴 COM·실제 렌더, python-hwpx-automation의 MCP 서버·LangChain·LlamaIndex 연동
(automation 8.2.0의 `from_markdown`은 314.0.8에서 동작).

원자료는 [`results/2026-12-09/`](results/2026-12-09/)에 있습니다.

## 놀이터 (Playground)

[`apps/playground/`](apps/playground/README.md): 브라우저에서 python-hwpx 코드를 실행하고 결과를 쪽 모양으로 미리 보는 정적 사이트.
`npm run playground:build && npm run playground:serve`.

## SDK (npm `hwpx-web`)

[`packages/hwpx-web/`](packages/hwpx-web/README.md): 웹 개발자용 SDK. `HwpxEngine.create()` → `open()`/`create()` →
`query()` / `apply(ops)` / `save()`, Web Worker에서 돌고 문서 변경은 전부 아니면 전무인 연산 묶음
[`hwpx-web.ops/v1`](packages/hwpx-web/docs/ops-v1.md)으로만 합니다(코드 실행 경로 없음).
[API](packages/hwpx-web/docs/api.md) · [자체 호스팅](packages/hwpx-web/docs/self-hosting.md) · [예제](packages/hwpx-web/examples/).

## Gemini Canvas

교사는 [시작 프롬프트](apps/canvas/build/start.prompt.txt)를 Gemini Canvas에 붙여 넣어 학교 문서를 만들 수 있습니다.
`npm run canvas:build`로 시작 파일을 생성하고 `npm run canvas:test`로 배포용 시작 파일과 현재 SDK의 문서 생성·다운로드를 검사합니다.
Canvas의 [SDK 버전](packages/hwpx-web/src/versions.js)은 위 호환성 시험과 별도로 고정합니다.

## 구조

```
versions.json            고정 버전: Pyodide, python-hwpx, 비교용 CPython·lxml, 픽스처 커밋
www/worker.mjs           Web Worker: Pyodide → lxml → python-hwpx 휠(deps=False) → probe 실행
www/index.html           워커를 띄우는 페이지 (window.run())
probe/probe.py           CPython과 Pyodide에서 똑같이 도는 결정적 지문 + 시나리오
probe/compare.py         두 결과 비교, 다르면 exit 1
scripts/setup.sh         vendor/ 에 Pyodide 릴리스·휠·픽스처·CPython venv 내려받기 (CDN 없이 자체 호스팅)
scripts/compat.sh        CPython 실행 → 브라우저 실행 → 비교
scripts/run-browser.mjs  Playwright로 헤드리스 Chromium에서 실행, 시간·메모리 기록
```

## 실행

필요한 것: Node 22, Python 3, [uv](https://docs.astral.sh/uv/), git, curl.

```bash
npm install
npx playwright install chromium      # 또는 CHROME=/path/to/chrome 로 기존 Chrome 사용
npm run setup                        # vendor/ 준비 (약 330 MB, 1분 안팎)
npm run compat:quick                 # 시나리오 + 픽스처 60개
npm run compat                       # 픽스처 1,376개 전체 (CPython 약 4분 + 브라우저 약 7분)
```

브라우저에서 직접 보려면 `npm run serve` 후
`http://127.0.0.1:8765/www/index.html?pyodide=314.0.8&wheel=python_hwpx-7.2.1-py3-none-any.whl&limit=20`
을 열고 콘솔에서 `await run()`을 부릅니다.

Pyodide·python-hwpx 판을 올릴 때는 `versions.json`만 고치고 `npm run setup && npm run compat`을 돌립니다.

## 다음 단계 (제안)

1. Windows 한컴에서 브라우저 출력 재열기 확인 (출력 바이트가 CPython과 같으므로 기존 검증과 묶어서)
2. Firefox·Safari(WebKit) 실행, 문서 N개마다 워커 재시작으로 메모리 상한 관리
3. ~~공식 Playground~~ (apps/playground)
4. ~~SDK~~ (packages/hwpx-web/sdk): 남은 것은 취소, 워커 재활용·풀, npm 배포
