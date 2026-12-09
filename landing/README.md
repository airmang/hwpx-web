# 교사용 안내 페이지 (landing/)

빌드 없는 정적 페이지입니다. Cloudflare Pages에 올릴 때:

- Framework preset: None
- Build command: (비움)
- Build output directory: `landing`

시작 프롬프트를 바꾸면 아래 명령으로 `index.html`의 프롬프트 칸과 `start.prompt.txt`를 함께 맞춥니다.

```sh
node scripts/landing-sync-prompt.mjs path/to/start.prompt.txt
```

사용 순서 화면은 `landing/img/step1~4.png`입니다(학교 계정 화면, 학교명·계정 표시는 흐리게 처리).
