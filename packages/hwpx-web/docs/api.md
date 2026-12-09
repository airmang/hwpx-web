# hwpx-web SDK API

```js
import { HwpxEngine, HwpxError, opsSchema, opsToolDeclaration } from "hwpx-web/sdk";
```

모듈을 import하는 것만으로는 `window`·`document`·`Worker`를 건드리지 않습니다. 서버 렌더링(SSR) 중에 import해도 깨지지 않고,
`HwpxEngine.create()`를 부를 때 처음으로 런타임을 띄웁니다.

## `HwpxEngine.create(options?) → Promise<HwpxEngine>`

| 옵션 | 기본값 | 설명 |
| --- | --- | --- |
| `features` | `[]` | `["markdown"]`: python-hwpx-automation을 더 받아 `create({ markdown })`, `export("md")`를 씁니다(+약 2 MB). |
| `assets.pyodide` | jsdelivr의 Pyodide 314.0.8 | Pyodide 릴리스 폴더 URL. |
| `assets.wheels` | `"pypi"` | 휠을 받을 곳. `"pypi"`, 휠 폴더 URL, 또는 `{ "python-hwpx": url }`. |
| `assets.expect` | `{ "python-hwpx": "7.3.1" }` | 판이 다르면 `runtime/version-mismatch`. |
| `worker` | `"auto"` | `true`면 항상 Worker, `false`면 같은 스레드(Node 포함). |
| `workerUrl` | 패키지의 `src/sdk/worker.js` | 번들러가 워커 파일을 옮겼을 때. |
| `onProgress` | | `{ step: "pyodide"|"wheels"|"bridge"|"ready", done, total }` |

패키지가 다른 출처(jsdelivr 등)에서 왔으면 같은 출처의 작은 blob 워커가 그 파일을 import하는 방식으로 Worker를 띄웁니다.

엔진 속성: `mode`(`"worker"`|`"inline"`), `versions`(python, python-hwpx, automation, lxml, schemaVersion, protocol),
`capabilities`(editOps, writeOps, queries, exportFormats, markdown, `exec: false`).

- `engine.open(bytes, { name?, transfer? }) → HwpxDoc`: `.hwpx`, 또는 `.hwp`(HWPX로 바꿔 열고 `doc.converted === true`).
  Worker로 보낼 때 기본은 복사합니다. `transfer: true`면 복사하지 않고 넘깁니다(원래 버퍼는 비워집니다).
- `engine.create({ name?, markdown?, style? }) → HwpxDoc`: 빈 문서, 또는 Markdown에서(`features: ["markdown"]`).
- `engine.validateBatch(batch)`: 문서 없이 묶음만 검사합니다.
- `engine.close()`: 런타임을 끝냅니다. 열린 문서도 사라집니다.

## `HwpxDoc`

| 메서드 | 돌려주는 것 |
| --- | --- |
| `query("info")` | `{ handle, name, revision, bytes, sections, paragraphs, tables }` |
| `query("text")` 또는 `{ name: "text", maxChars }` | `{ text, truncated, chars }` |
| `query("outline")` 또는 `{ name: "outline", maxChars, after }` | `{ items: [{ id, where, text }], complete, next }`. `id`는 `set_text`에 씁니다. |
| `query("tables")` 또는 `{ name: "tables", maxCells }` | `[{ section_path, table_index, rows, cols, nested, cells: [{ row, col, rowSpan, colSpan, text }] }]`. 주소는 `fill_cells`·`apply_table_ops`가 세는 방식과 같습니다(구역마다, 안쪽 표 포함 문서 순서). |
| `query("validate")` | `{ ok, errors, warnings }` |
| `query(["info", "tables"])` | `{ info, tables, revision }` |
| `apply(batch)` | `{ kind, dryRun, changed, revision, report, validation }`. 배열만 주면 `{ ops: 배열 }`로 봅니다. |
| `preview(batch)` | `apply`와 같지만 아무것도 남기지 않습니다(`dryRun: true`). 승인 화면용. |
| `save()` | 현재 문서 `.hwpx` 바이트(`Uint8Array`) |
| `export("txt" \| "md")` | 글 |
| `close()` | 런타임에서 문서를 지웁니다. |

`revision`은 문서가 실제로 바뀔 때마다 1씩 오릅니다.

## 오류

모든 실패는 `HwpxError { code, message, context, suggestion }`입니다. 실패한 `apply`는 문서를 바꾸지 않습니다.

| code | 뜻 |
| --- | --- |
| `ops/schema` | 묶음 모양이 틀림(`context.path`에 위치) |
| `ops/unknown-op` | 없는 연산 |
| `ops/mixed-kinds` | 편집 연산과 작성 연산을 한 묶음에 섞음 |
| `ops/partial-unsupported` | `partial: true` (ops/v1은 전부 아니면 전무만) |
| `ops/refused` | 엔진이 연산을 거부함. `context.opIndex`, 편집 연산이면 `context.report`(엔진의 plan-report) |
| `ops/validate-failed` | 결과가 `validate()`를 통과하지 못함 |
| `doc/unknown-handle`, `doc/open-failed` | 닫힌 문서, 열 수 없는 파일 |
| `query/unknown`, `query/schema`, `export/unknown-format` | 없는 조회·형식 |
| `capability/missing` | 필요한 기능을 켜지 않음(예: Markdown) |
| `engine/<code>` | python-hwpx `HwpxError`의 코드를 그대로 옮김 |
| `runtime/asset-failed`, `runtime/version-mismatch`, `runtime/worker-failed`, `runtime/terminated` | 런타임 |
| `protocol/*` | 메시지 프로토콜 |

## 메시지 프로토콜 v1

SDK 안쪽에서 Worker와 주고받는 메시지입니다. 직접 쓸 일은 드뭅니다. 모든 메시지는 `{ v: 1, id, type, ... }`이고 문서 바이트는
`Uint8Array`를 Transferable로 넘깁니다.

| 요청 `type` | 내용 | 응답 |
| --- | --- | --- |
| `init` | `options: { assets, features }` | `ready { versions, capabilities, assets }`, 중간에 `progress` |
| `open` | `bytes`, `name` | `result { handle, revision, converted, name }` |
| `create` | `name`, `markdown?`, `style?` | 같음 |
| `query` | `handle`, `queries` | `result { [name]: …, revision }` |
| `apply` | `handle`, `batch` | `result { kind, dryRun, changed, revision, report, validation }` |
| `export` | `handle`, `format` | `result { format, revision, bytes \| text }` |
| `close` | `handle` | `result { closed }` |
| `validateBatch` | `batch` | `result { kind, validate, dryRun }` |

실패하면 `error { code, message, context, suggestion }`. 이 빌드에는 코드를 실행하는 메시지(`exec`)가 없습니다. 런타임이 실행하는
Python은 고정된 부트 문자열 하나뿐이고, 정적 검사(`test/static.test.mjs`)가 이를 확인합니다. 임의 Python은 별도 출처에서 도는
Playground에서만 씁니다.

아직 없는 것: 취소(`cancel`), Worker 재활용, Worker 풀.
