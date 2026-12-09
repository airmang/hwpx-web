# 검증 보고서: 파일을 열어 validate()로 스키마 검사를 하고 문제를 출력합니다.
from hwpx import HwpxDocument

if INPUT is None:
    raise SystemExit("먼저 [파일 열기]로 .hwpx 파일을 여세요.")

doc = HwpxDocument.open(INPUT)
report = doc.validate()
print("검사한 파트:", ", ".join(report.validated_parts))
if report.ok:
    print("문제 없음")
for issue in report.issues:
    print(f"[{issue.severity}] {issue.part_name}:{issue.line} {issue.message}")
