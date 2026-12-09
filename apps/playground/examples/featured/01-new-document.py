# 새 문서 만들기: 제목, 문단, 표를 넣고 저장합니다.
# 저장한 .hwpx는 오른쪽 미리보기와 구조·검증에 바로 나타납니다.
from hwpx import HwpxDocument

doc = HwpxDocument.new()
doc.add_heading("2026학년도 학부모 상담 주간 안내", 1)
doc.add_paragraph("학부모님 안녕하십니까. 학생들의 학교생활을 함께 살피고자 상담 주간을 운영합니다.")
doc.add_paragraph("아래 일정 가운데 편하신 때를 골라 회신해 주시기 바랍니다.")

table = doc.add_table(3, 3)
for col, head in enumerate(["구분", "날짜", "방법"]):
    table.cell(0, col).text = head
table.cell(1, 0).text = "1차"
table.cell(1, 1).text = "3월 23일(월) ~ 27일(금)"
table.cell(1, 2).text = "대면·전화"
table.cell(2, 0).text = "2차"
table.cell(2, 1).text = "9월 21일(월) ~ 25일(금)"
table.cell(2, 2).text = "대면·전화"

doc.add_paragraph("○○고등학교장")
doc.save("상담주간_안내.hwpx")
print("저장했습니다:", "상담주간_안내.hwpx")
