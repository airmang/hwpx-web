# hwpx-web

한글(HWPX) 문서를 **브라우저 안에서** 만들고, 읽고, 고치는 라이브러리입니다. [python-hwpx](https://github.com/airmang/python-hwpx)
엔진을 고치지 않고 Pyodide(WebAssembly Python) 위에서 그대로 돌립니다. 서버가 없고, 문서 파일은 사용자의 브라우저 밖으로 나가지 않습니다.

- **SDK (`hwpx-web/sdk`)**: `HwpxEngine.create()` → `open()` / `create()` → `query()` / `apply(ops)` / `save()`. Web Worker에서 돌고,
  문서 변경은 전부 아니면 전무(all-or-nothing)인 연산 묶음 [`hwpx-web.ops/v1`](docs/ops-v1.md) 한 가지 방법으로만 합니다.
  코드를 실행하는 경로가 없습니다(ops-only).
- **Gemini Canvas용 (`hwpx-web`)**: `loadHwpx()`, 학교 문서 도구(양식·보고서·시험지), 미리보기 UI. Canvas 시작 프롬프트가 씁니다.

Apache-2.0.

## 30초 예제

```html
<script type="module">
  import { HwpxEngine } from "https://cdn.jsdelivr.net/npm/hwpx-web@0.1.0/src/sdk/index.js";

  const engine = await HwpxEngine.create();                 // Pyodide + python-hwpx 준비 (처음 몇 초)
  const doc = await engine.create({ name: "가정통신문.hwpx" });
  await doc.apply([
    { op: "add_heading", args: { text: "가정통신문" } },
    { op: "add_paragraph", args: { text: "다음 주 금요일은 체험학습일입니다." } },
    { op: "add_table", args: { rows: 2, cols: 2, cells: [["학생 이름", ""], ["보호자 확인", ""]] } },
  ]);
  const bytes = await doc.save();                           // Uint8Array (.hwpx)
</script>
```

교사가 올린 파일을 고칠 때는 바이트 보존 편집 연산을 씁니다. 건드리지 않은 부분은 원본과 바이트까지 같습니다.

```js
const doc = await engine.open(fileBytes, { name: "신청서.hwpx" });   // .hwp도 열리고 HWPX로 바뀝니다
const [table] = await doc.query("tables");
await doc.apply([
  { op: "fill_cells", args: { cells: [{ table_index: table.table_index, row: 1, col: 2, text: "홍길동" }] } },
  { op: "apply_body_ops", args: { ops: [{ op: "replace_text", find: "2025학년도", replace: "2026학년도", count: 1 }] } },
]);
```

jsdelivr의 묶음판 `https://cdn.jsdelivr.net/npm/hwpx-web@0.1.0/sdk/+esm`도 됩니다(Worker 파일은 패키지 원본 경로에서 받습니다).
npm으로 쓸 때: `npm i hwpx-web` 후 `import { HwpxEngine } from "hwpx-web/sdk"`. Vite는 `optimizeDeps.exclude: ["hwpx-web"]`가
필요합니다([예제](examples/vite)). React·Next.js는 [클라이언트 컴포넌트 예제](examples/react/HwpxFiller.jsx)를 보세요.

## 문서

- [API](docs/api.md): `HwpxEngine`, `HwpxDoc`, 조회, 오류 코드, 메시지 프로토콜
- [ops/v1 연산](docs/ops-v1.md): 연산 14개, 원자성, LLM 도구 정의(`opsToolDeclaration()`)
- [자체 호스팅](docs/self-hosting.md): CDN·PyPI 없이 학교 내부망에서 (`npx hwpx-web-assets`)
- JSON Schema: [`schema/ops-v1.schema.json`](schema/ops-v1.schema.json), TypeScript: [`types/`](types/)

## 버전 표

런타임이 쓰는 것은 모두 고정되어 있습니다. 엔진이 준비되면 `engine.versions`로 실제 판을 확인하고, python-hwpx 판이 다르면
`runtime/version-mismatch`로 멈춥니다.

| hwpx-web | ops 스키마 | python-hwpx | python-hwpx-automation (`features: ["markdown"]`) | Pyodide (Python) |
| --- | --- | --- | --- | --- |
| 0.1.0 | `hwpx-web.ops/v1` | 7.3.1 | 8.2.0 | 314.0.8 (3.14.2) |

Pyodide 0.26.x는 쓰지 않습니다(libxml2 2.9.10 직렬화 버그로 한글 긴 문단 저장이 실패). 저장소 루트 README의 호환성 결과를 보세요.

## 개발

```sh
npm run setup                      # 저장소 루트: Pyodide 릴리스, 픽스처
cd packages/hwpx-web
npm run gen                        # python/hwpx_web_ops.py → 스키마, TS 타입, 내장 모듈
npm run test:py                    # CPython (pip install python-hwpx==7.3.1 pytest)
npm run test:assets && npm test    # Node + Pyodide, 자체 호스팅 자산으로
npm run test:browser               # Chromium, 다른 출처에서 불러온 Worker
```
