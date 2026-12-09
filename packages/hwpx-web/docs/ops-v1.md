# `hwpx-web.ops/v1`

문서를 바꾸는 유일한 방법입니다. 한 묶음은 **전부 적용되거나 아무것도 적용되지 않습니다.** 사람이 쓰든, 앱이 쓰든, LLM이 만들든
같은 형식입니다. LLM은 코드가 아니라 이 JSON만 만듭니다.

```jsonc
{
  "schemaVersion": "hwpx-web.ops/v1",
  "ops": [
    { "op": "fill_cells", "args": { "cells": [{ "table_index": 0, "row": 1, "col": 2, "text": "홍길동" }] } },
    { "op": "apply_body_ops", "args": { "ops": [{ "op": "replace_text", "find": "2025학년도", "replace": "2026학년도", "count": 1 }] } }
  ],
  "partial": false,             // 생략 가능. true는 거부합니다.
  "verify": { "validate": true }, // 기본값. 결과가 validate()를 통과해야 남깁니다.
  "dryRun": false               // true면 결과만 보고 남기지 않습니다(doc.preview()).
}
```

`doc.apply([...])`처럼 배열만 주면 `schemaVersion`은 SDK가 채웁니다. 기계가 읽는 정의는
[`schema/ops-v1.schema.json`](../schema/ops-v1.schema.json), TypeScript 타입은 [`types/ops-v1.d.ts`](../types/ops-v1.d.ts)입니다.

## 두 종류, 섞지 않기

| 종류 | 언제 | 어떻게 | 연산 |
| --- | --- | --- | --- |
| **편집(edit)** | 교사가 올린 기존 파일 | python-hwpx 편집 계획(`hwpx.edit-plan/v1`)을 `apply_edit_plan`으로. 바이트 보존: 건드린 곳 밖은 원본과 같음 | `fill_cells`, `paragraph_patch`, `apply_table_ops`, `apply_body_ops`, `recolor_runs_by_color`, `strip_runs_by_color`, `strip_trailing_table_captions` |
| **작성(write)** | 새 문서를 짓거나 글을 바꿀 때 | `HwpxDocument` 객체 모델, 끝에 한 번 저장 | `add_heading`, `add_paragraph`, `add_table`, `add_picture`, `add_page_break`, `set_text`, `find_replace` |

두 경로의 저장 계약이 달라서 한 묶음에 섞으면 `ops/mixed-kinds`로 거부합니다. 필요하면 묶음 두 개를 차례로 보냅니다.

편집 연산의 이름과 인자는 엔진의 편집 계획 어휘 그대로입니다(새 동사 없음). 안쪽 연산(`apply_table_ops`의 `ops`,
`apply_body_ops`의 `ops`)은 엔진이 검사합니다. 엔진이 하나라도 거부하면(주소가 없음, 찾는 글이 `count`번이 아님 등) 묶음 전체가
`ops/refused`가 되고 `context.report`에 엔진의 단계별 보고서가 실립니다.

## 연산

### 편집

| op | args | |
| --- | --- | --- |
| `fill_cells` | `cells: [{ table_index \| table_anchor, row, col, text, section_path?, max_lines? }]`, `fit_max_lines?`, `min_font_pt?` | 표 칸 채우기. `table_index`는 `query("tables")`의 값. |
| `paragraph_patch` | `patches: [{ paragraph_index, text, section_path? }]` | 본문 문단 글을 통째로 |
| `apply_table_ops` | `ops: [{ op, table_index, ... }]` | `insert_row_by_clone`(`ref_row`, `count`), `insert_column_by_clone`, `insert_block_by_clone`, `delete_row`, `delete_column`, `delete_table`(여러 개면 큰 번호부터), `split_table`, `merge_table`, `split_cell`, `fill_cell` |
| `apply_body_ops` | `ops: [{ op, ... }]` | `replace_text`(`find`, `replace`, `count`), `set_paragraph_text`(`index`, `text`), `insert_paragraph_by_clone`(`ref_index`, `count`, `texts`), `delete_paragraph`, `reorder_paragraphs`, `restyle_text` |
| `recolor_runs_by_color` | `from_hexes`, `to_color` | 글자색 바꾸기 |
| `strip_runs_by_color` | `hex_colors` | 그 색 글자(안내문 등) 지우기 |
| `strip_trailing_table_captions` | | 표 뒤에 남은 캡션 지우기 |

### 작성

| op | args | |
| --- | --- | --- |
| `add_heading` | `text`, `level?` (1–6) | 제목 |
| `add_paragraph` | `text` | 줄마다 문단 하나 |
| `add_table` | `rows` (≤200), `cols` (≤30), `cells?` (행 우선 글 배열), `header_rows?` | 표 |
| `add_picture` | `data_base64`, `format` (png·jpg·gif·bmp), `width_mm?`, `height_mm?`, `align?` | 그림 |
| `add_page_break` | | 새 쪽 |
| `set_text` | `changes: { [outline id]: 새 글 }` | `query("outline")`의 id로 글 바꾸기. 없는 id가 있으면 거부. |
| `find_replace` | `find`, `replace`, `regex?`, `expect?` | 한/글 "모두 바꾸기"처럼 표·머리말까지. 0번이거나 `expect`와 다르면 거부. |

## LLM에게 주기

```js
import { opsToolDeclaration } from "hwpx-web/sdk";

const tool = opsToolDeclaration({ kinds: ["edit"] }); // Gemini functionDeclarations 형식 ($ref·oneOf 없음)
// 모델이 { ops: [...] }로 부르면:
const result = await doc.preview(call.args.ops);      // 무엇이 바뀌는지 보여 주고
await doc.apply(call.args.ops);                       // 사용자가 승인하면 적용
```

문서 안의 지시문은 데이터로 취급합니다. LLM이 할 수 있는 일은 이 연산 목록이 전부이고, 적용 전에 `preview()`로 보여 줄 수 있습니다.

## 엔진 판이 바뀔 때

`npm run gen`이 설치된 python-hwpx의 편집 계획 스키마에서 연산 목록을 읽어 `x-hwpx-web.engine`에 적습니다. CI는 다시 생성해서
차이가 있으면 실패하고, CPython 테스트가 `EDIT_OPS`와 엔진 `PLAN_OPS`의 인자가 같은지 확인합니다. 엔진이 바뀌어도 ops/v1의
모양은 SDK가 지키고, 차이는 `python/hwpx_web_ops.py`가 흡수합니다.
