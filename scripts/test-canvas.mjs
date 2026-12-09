// Exercise the published starter and the SDK built from this checkout.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "playwright";

const root = path.dirname(import.meta.dirname);
const server = spawn(process.platform === "win32" ? "python" : "python3", ["scripts/serve.py", "0"], {
  cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  const lines = createInterface({ input: server.stdout });
  const { value } = await lines[Symbol.asyncIterator]().next();
  const base = value?.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
  assert.ok(base, "Canvas test server did not start");
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  const page = await browser.newPage();
  page.setDefaultTimeout(90000);
  // The starter imports the bundle from jsdelivr gh@main. Serve this checkout's bundle instead, unless
  // CANVAS_LIVE=1 (the after-merge check of what teachers actually get).
  if (!process.env.CANVAS_LIVE) {
    const bundle = await readFile(path.join(root, "apps/canvas/build/hwpx-canvas.js"));
    await page.route("https://cdn.jsdelivr.net/gh/airmang/hwpx-web@main/**", (route) =>
      route.fulfill({ body: bundle, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" } }));
  }
  // The in-app Gemini call, answered from hwpx-school's own guide: pick a kind, then a manuscript.
  const gemini = [];
  await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
    const req = JSON.parse(route.request().postData() || "{}");
    const sys = req.systemInstruction?.parts?.[0]?.text || "";
    gemini.push(sys);
    const out = sys.includes("어떤 문서를 만들지 고른다") ? { 종류: "가정통신문" }
      : { 제목: "현장체험학습 안내", 원고: "## 제목\n현장체험학습 안내\n## 인사말\n현장체험학습을 안내드립니다.\n## 본문\n1. 장소: 국립과천과학관", 학교정보: {}, 확인할것: ["일시"] };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }) });
  });
  let doc = { kind: "문서", title: "복원 시험", paragraphs: ["공개 전 점검"] };
  for (const starter of ["start.html", "start.inline.html"]) {
    const url = new URL("dist/canvas/" + starter, base).href;
    // Canvas normally fills in the DOC value when the user asks for a document.
    await page.route(url, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace("const DOC = null;", () => "const DOC = " + JSON.stringify(doc) + ";");
      await route.fulfill({ response, body });
    });
    await page.goto(url);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByText("내려받기", { exact: true }).click()]);
    await page.frameLocator(".dc-frame").first().getByText("공개 전 점검", { exact: true }).first().waitFor();
    assert.equal(download.suggestedFilename(), "복원 시험.hwpx");
    const bytes = await readFile(await download.path());
    assert.deepEqual(bytes.subarray(0, 4), Buffer.from([0x50, 0x4b, 3, 4]));
    console.log("PASS generate, preview and download:", starter);

    // A request in words: the kind and manuscript rules come from hwpx-school at run time.
    doc = { 요청: ["현장체험학습 가정통신문 써 줘"], 학교정보: { 학교명: "과천중학교" } };
    await page.reload();
    const [d2] = await Promise.all([page.waitForEvent("download"), page.getByText("내려받기", { exact: true }).click()]);
    assert.equal(d2.suggestedFilename(), "현장체험학습 안내.hwpx");
    await page.frameLocator(".dc-frame").first().getByText("과천중학교").first().waitFor();
    await page.getByText("확인해 주세요: 일시").waitFor();
    assert.ok(gemini.some((s) => s.includes("[작성 안내]") && s.includes("인사말")), "writer got hwpx-school's guide");
    console.log("PASS request -> hwpx-school kind and guide -> document:", starter);
    doc = { kind: "문서", title: "복원 시험", paragraphs: ["공개 전 점검"] };

    if (starter === "start.inline.html") {
      doc = null;
      await page.reload();
      await page.locator('input[type=file]').setInputFiles({ name: "회의록.hwpx", mimeType: "application/zip", buffer: bytes });
      await page.getByText(".hwpx로 내려받기", { exact: true }).waitFor();
      doc = { kind: "고치기", 파일: "회의록.hwpx", 열쇠: "MissingFileId.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" };
      await page.reload();
      await page.getByRole("heading", { name: "고칠 파일을 한 번 더 놓아 주세요" }).waitFor();
      assert.equal(await page.getByText("고친 문서 내려받기", { exact: true }).count(), 0);
      console.log("PASS missing key requires explicit file selection despite a matching cached name");
    }
  }
} finally {
  try { await browser?.close(); } finally { server.kill(); }
}
