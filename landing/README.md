# 교사용 안내 페이지 (landing/)

빌드 없는 정적 페이지입니다. Cloudflare Pages에 올릴 때:

- Framework preset: None
- Build command: (비움)
- Build output directory: `landing`

시작 프롬프트를 바꾸면 아래 명령으로 `index.html`의 프롬프트 칸과 `start.prompt.txt`를 함께 맞춥니다.

```sh
node scripts/landing-sync-prompt.mjs path/to/start.prompt.txt
```

`화면 1~4` 자리는 아직 비어 있습니다. 실제 화면을 `landing/img/step1.png`처럼 넣고 `.shot` 안의 `<span>`을 `<img>`로 바꾸면 됩니다.
