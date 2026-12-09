# 표 지도 읽기: 연 파일의 표와 칸 글을 문서 순서대로 출력합니다.
from hwpx import HwpxDocument

if INPUT is None:
    raise SystemExit("먼저 [파일 열기]로 .hwpx 파일을 여세요.")

doc = HwpxDocument.open(INPUT)
for t_index, table in enumerate(doc.tables.map()["tables"]):
    where = "칸 안의 표" if table["parent"] else "본문 표"
    print(f"── 표 {t_index} ({where})")
    for cell in table["cells"]:
        if cell["text"].strip():
            print(f"  ({cell['row']}, {cell['col']}) {cell['text']}")
