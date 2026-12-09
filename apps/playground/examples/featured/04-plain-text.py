# 평문 뽑기: 연 파일(없으면 새로 만든 문서)의 글을 평문으로 출력합니다.
from hwpx import HwpxDocument

doc = HwpxDocument.open(INPUT) if INPUT else HwpxDocument.new()
if INPUT is None:
    doc.add_paragraph("열린 파일이 없어 새 문서로 보여 드립니다.")
text = doc.text.plain()
print(text[:3000])
print(f"\n(글자 {len(text)}자)")
