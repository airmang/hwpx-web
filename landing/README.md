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

## Canvas 공유 링크

주 경로는 Gemini Canvas 공유 링크입니다. 링크가 정해지면 `index.html`의 `#open-link`에 `href`를 넣고 `data-ready="1"`로 바꿉니다. 그러면 "준비 중" 안내가 사라지고 링크가 새 탭에서 열립니다. 시작 프롬프트(Ⅳ장)는 링크가 안 될 때 쓰는 대체 경로입니다.
