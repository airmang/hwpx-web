# python-hwpx 놀이터 (Playground)

브라우저에서 python-hwpx 코드를 실행하고 결과 `.hwpx`를 쪽 모양 그대로 미리 보는 정적 사이트입니다. 서버가 없습니다.

- **실행**: Pyodide 314.0.8(자체 호스팅) + python-hwpx + python-hwpx-automation. 판은 `versions.json`에 고정합니다.
- **예제**: 대표 예제 6개(`examples/featured/*.py`) + python-hwpx 설명서에서 "Standalone example"로 표시된 블록 77개
  (`examples/docs.json`, 고정 태그에서 `scripts/playground_examples.py`로 뽑음). 77개 모두 브라우저에서 실행을 확인합니다.
- **미리보기**: python-hwpx-automation의 배치 렌더러(`render_layout_preview`)를 그대로 씁니다. 줄·쪽 위치는 엔진이 계산합니다.
  렌더러는 모든 글을 한 글꼴로 그리므로, `python/playground.py`가 글자 모양(charPr)마다 문서에 적힌 한글·영문 글꼴을 붙입니다.
  그 글꼴이 있는 PC(한/글이 깔린 학교 PC의 함초롬바탕·함초롬돋움)에서는 실제 글꼴로, 없으면 같은 계열(바탕/돋움)로 대신 보입니다.
  구조·검증 탭이 글꼴마다 "이 컴퓨터에 있음/없음"을 알려 줍니다.
- **구조·검증**: `validate()` 결과, 구역·문단·표·그림 수, 용지·여백, 글꼴, 표 목록, 패키지 파트, 평문.
- **파일**: [파일 열기]나 끌어 놓기로 연 문서는 `/work/<이름>`에 있고 코드에서는 `INPUT`입니다. 실행 중 `/work`에 저장한
  `.hwpx`는 자동으로 미리보기에 뜨고 내려받을 수 있습니다.
- **다시 시작**: 실행 환경(iframe+워커)을 통째로 버리고 새로 띄웁니다. 무한 루프도 멈춥니다. 연 파일만 다시 올립니다.
- **링크 복사**: 코드를 URL 해시에 압축해 담습니다(파일은 담지 않음).

## 격리

```
index.html (놀이터 출처)
 ├─ iframe sandbox="allow-scripts"  runner.html  ← 불투명(null) 출처: 놀이터의 저장소·쿠키·DOM 접근 불가
 │    └─ Web Worker (blob)  worker.js → Pyodide → 사용자 Python
 └─ iframe sandbox="allow-scripts"  preview.html × 쪽 수  ← 렌더러 HTML, CSP로 글꼴 외 네트워크 차단
```

- 놀이터와 러너는 `MessagePort` 하나로만 이야기합니다.
- 러너 CSP: `eval` 금지, 접속은 자기 사이트와 PyPI(`micropip`)만.
- Chrome은 불투명 출처 문서의 blob 모듈 워커를 막습니다. 그래서 클래식 blob 워커가 `worker.js`를 동적 import하고,
  Pyodide가 클래식 워커로 오인하지 않도록 `importScripts`를 먼저 꺼 둡니다(`runner.html` 주석 참고).
- 운영용(ops 전용) 제품과는 다른 출처(별도 Pages 프로젝트/도메인)로 배포합니다.

## 빌드·실행·검증

```bash
npm install
npm run playground:build      # dist/playground (약 20 MB). vendor/pyodide-<v>가 없으면 Pyodide 릴리스를 내려받음
npm run playground:serve      # http://127.0.0.1:8770/  (_headers의 CSP·CORS를 그대로 적용)
CHROME=/usr/bin/google-chrome npm run playground:test -- --all-examples --shots /tmp/shots
```

Windows에서 로컬 서버는 `python scripts/serve.py 8770 dist/playground`로 실행합니다.
빌드의 `--out`에는 비어 있는 폴더나 이전 놀이터 빌드 폴더를 지정합니다.

Cloudflare Pages: 빌드 명령 `npm ci && npm run playground:build`, 출력 디렉터리 `dist/playground`.
헤더는 `_headers`에 있습니다. (아직 배포하지 않았습니다.)

## 아직 확인하지 않은 것

Firefox·Safari, 실제 한/글과 미리보기 나란히 비교, 큰 파일(수십 MB)의 메모리.
