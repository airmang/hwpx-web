import { HwpxEngine } from "hwpx-web/sdk";

const log = (s) => (document.querySelector("#log").textContent = s);
const engine = await HwpxEngine.create({ onProgress: (p) => log(`준비 중: ${p.step}`) });
log(`준비 완료 (${engine.mode}) · python-hwpx ${engine.versions["python-hwpx"]}`);
const button = document.querySelector("#make");
button.disabled = false;

button.onclick = async () => {
  const doc = await engine.create({ name: "가정통신문.hwpx" });
  await doc.apply([
    { op: "add_heading", args: { text: "가정통신문" } },
    { op: "add_paragraph", args: { text: "학부모님께\n다음 주 금요일은 체험학습일입니다." } },
    { op: "add_table", args: { rows: 2, cols: 2, cells: [["학생 이름", ""], ["보호자 확인", ""]] } },
  ]);
  const { ok } = await doc.query("validate");
  const a = Object.assign(document.createElement("a"), { download: doc.name, href: URL.createObjectURL(new Blob([await doc.save()])) });
  a.click();
  log(`저장했습니다 (검증 ${ok ? "통과" : "실패"}).`);
};
