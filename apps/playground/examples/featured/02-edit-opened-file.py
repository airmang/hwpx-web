# 연 파일 고치기: [파일 열기]로 연 .hwpx는 INPUT 경로에 있습니다.
# 글을 바꾸고 다른 이름으로 저장합니다. 원본은 그대로 둡니다.
from hwpx import HwpxDocument

if INPUT is None:
    raise SystemExit("먼저 [파일 열기]로 .hwpx 파일을 여세요.")

doc = HwpxDocument.open(INPUT)
print("문단 수:", len(doc.paragraphs))
print("표 수:", len(doc.tables.with_nested))

# everywhere=True면 표 칸·머리말·꼬리말·글상자의 글까지 바꿉니다.
doc.text.replace("2025", "2026", everywhere=True)

doc.save("고친_문서.hwpx")
print("저장했습니다: 고친_문서.hwpx")
