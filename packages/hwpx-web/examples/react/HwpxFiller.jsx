// React (and Next.js App Router) client component. hwpx-web is imported inside an effect, so the
// module never runs during server rendering; importing it on the server is also safe (no globals).
"use client";
import { useEffect, useRef, useState } from "react";

export default function HwpxFiller() {
  const engine = useRef(null);
  const [status, setStatus] = useState("엔진 준비 중…");

  useEffect(() => {
    let alive = true;
    import("hwpx-web/sdk").then(async ({ HwpxEngine }) => {
      const e = await HwpxEngine.create({ onProgress: (p) => alive && setStatus(`준비 중: ${p.step}`) });
      if (!alive) return e.close();
      engine.current = e;
      setStatus("준비 완료");
    });
    return () => {
      alive = false;
      engine.current?.close();
    };
  }, []);

  async function onFile(ev) {
    const file = ev.target.files[0];
    if (!file || !engine.current) return;
    const doc = await engine.current.open(new Uint8Array(await file.arrayBuffer()), { name: file.name });
    const { items } = await doc.query("outline");
    setStatus(`${items.length}개 항목: ${items.slice(0, 3).map((i) => i.text).join(" / ")}`);
    await doc.close();
  }

  return (
    <div>
      <input type="file" accept=".hwpx,.hwp" onChange={onFile} />
      <p>{status}</p>
    </div>
  );
}
