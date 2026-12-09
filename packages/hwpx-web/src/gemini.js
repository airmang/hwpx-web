// SPDX-License-Identifier: Apache-2.0
// Ask Gemini from inside a Gemini Canvas app. Canvas fills in the empty API key with the signed-in
// user's own access, so no key or server of ours is involved. Outside Canvas, pass { apiKey }.
export const GEMINI_MODEL = "gemini-3-flash-preview";

// thinking: "minimal" | "low" | "medium" | "high" (Gemini 3 thinkingLevel; the model default is high,
// which costs tens of seconds per call). If the endpoint rejects it, the call is retried without it.
export async function askGemini(prompt, { system, json = false, schema, model = GEMINI_MODEL, apiKey = "", retries = 3, thinking } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const body = { contents: [{ role: "user", parts: [{ text: prompt }] }] };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (json || schema) body.generationConfig = { responseMimeType: "application/json", ...(schema ? { responseSchema: schema } : {}) };
  if (thinking) body.generationConfig = { ...(body.generationConfig || {}), thinkingConfig: { thinkingLevel: thinking } };
  let last;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 400 && body.generationConfig?.thinkingConfig) {
        delete body.generationConfig.thinkingConfig;  // older model or proxy without thinkingLevel
        i--;
        continue;
      }
      if (!r.ok) throw new Error(`Gemini ${r.status}`);
      const data = await r.json();
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      if (!text) throw new Error("Gemini 응답이 비어 있어요");
      return json || schema ? JSON.parse(text) : text;
    } catch (e) {
      last = e;
      await new Promise((res) => setTimeout(res, 800 * 2 ** i));
    }
  }
  throw last;
}
