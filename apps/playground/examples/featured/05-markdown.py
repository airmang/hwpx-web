# Markdown으로 보고서 만들기 (python-hwpx-automation)
# 제목 띠, 번호 붙은 절 제목, 괘선 표가 있는 보고서 모양으로 만듭니다.
from hwpx_automation.markdown import from_markdown

doc = from_markdown("""
# 2026학년도 독서 교육 운영 계획

## 목적
- 학생의 자기 주도 독서 습관을 기른다.
- 교과 연계 독서로 깊이 있는 배움을 돕는다.

## 운영 일정

| 시기 | 활동 | 담당 |
|---|---|---|
| 3월 | 독서 동아리 조직 | 국어과 |
| 5월 | 작가와의 만남 | 도서관 |
| 10월 | 독서 토론 대회 | 국어과 |

## 기대 효과
학생 스스로 책을 고르고 읽는 힘이 자란다.
""", byline="○○고등학교 교육과정부")

doc.save("독서교육_계획.hwpx")
print("저장했습니다: 독서교육_계획.hwpx")
