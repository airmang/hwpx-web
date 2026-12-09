# 자체 호스팅 (CDN·PyPI 없이)

기본값으로 SDK는 Pyodide를 jsdelivr에서, python-hwpx 휠을 PyPI에서 받습니다. 학교 내부망이나 CSP가 엄격한 사이트에서는 필요한 파일을
한 폴더에 모아 직접 내보냅니다.

```sh
npx hwpx-web-assets public/hwpx                       # 기본 (약 15 MB)
npx hwpx-web-assets public/hwpx --features markdown   # Markdown 기능 포함 (약 20 MB)
```

만들어지는 것:

```
public/hwpx/
  pyodide/   pyodide.mjs, pyodide.asm.*, python_stdlib.zip, pyodide-lock.json, micropip·lxml(·pydantic) 휠
  wheels/    python_hwpx-7.3.1-py3-none-any.whl (· python_hwpx_automation-8.3.0)
  hwpx-web-assets.json   고정 판과 파일 목록
```

PyPI 휠은 PyPI가 알려 준 sha256과 맞춰 봅니다. 그다음:

```js
const engine = await HwpxEngine.create({
  assets: { pyodide: "/hwpx/pyodide/", wheels: "/hwpx/wheels/" },
});
```

- 인터넷이 없는 곳에서 만들려면 Pyodide 릴리스 폴더와 휠 폴더를 미리 받아 `--pyodide-from <폴더>`, `--wheels-from <폴더>`를 줍니다.
- 서버는 `.wasm`을 `application/wasm`, `.mjs`를 `text/javascript`로 보내야 합니다.
- CSP: `script-src`에 `'wasm-unsafe-eval'`와 자산 출처, `worker-src`에 `blob:`(패키지를 다른 출처에서 불러올 때)과 자기 출처가 필요합니다.
- SDK를 한 판 올리면 자산도 다시 만듭니다. 판이 맞지 않으면 엔진이 `runtime/version-mismatch`로 멈춥니다.
