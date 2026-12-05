# 캐챗 린트 · charchat-lint

**캐릭터챗 프롬프트 검사기 + SillyTavern 카드 변환기.**
바베챗 같은 캐릭터챗 플랫폼에 올릴 상세정보 · 로어북 · 페르소나를 붙여넣으면, 모델이 헷갈리거나 플랫폼 내부 프롬프트와 부딪히는 부분을 줄 단위로 짚어줍니다.

👉 **바로 쓰기: https://xynsia114114.github.io/charchat-lint/**

설치할 것도, 로그인할 것도 없습니다. 모든 처리는 브라우저 안에서만 이루어지고 어디에도 전송되지 않습니다.

![screenshot](screenshot.png)

## 무엇을 잡아내나

| 구분 | 검사 내용 |
|---|---|
| 헤더 구조 | `#` 하나짜리 헤더(오류), `##` 헤더(경고), 로어북·페르소나의 헤더 단계, `#` 뒤 띄어쓰기 |
| 변수 | `{char}` 처럼 중괄호 하나(오류), `{{ Char }}` 처럼 틀린 표기, 다른 플랫폼의 `<USER>` · `<BOT>` |
| 캐릭터 이름 | "○○의 회사생활"처럼 제목 같은 이름에 `{{char}}` 를 쓴 경우 |
| 플랫폼 지침 충돌 | "500자 이상", "세 문단 이상" 같은 분량 지시, `img:` 키워드, 고정 출력 형식, 내부·외부 이미지 혼용, "출력 금지" 이미지 |
| 형식 | XML 태그, JSON 형식, 지나친 이모지 |
| 수치 변수 | `호감도` · `타락도` 같은 뜻 있는 변수명이나 하트 이모지에 수치 규칙을 건 경우 (모델이 규칙 대신 서사로 해석) |
| 로어북 | 흔한 키워드, 한 글자 키워드, 키워드 없음, 500자 초과, 키워드 중복, 상시 로어북이 5칸을 다 차지하는 경우, 6번째 이후 순서 |

결과를 누르면 해당 줄로 바로 이동합니다.

### 로어북 호출 시뮬레이터

유저 메시지를 붙여넣으면 어떤 로어북이 켜지고, 동시 활성 한도(5개)에 밀려 **빠지는 로어북**이 무엇인지 보여줍니다. 핵심 설정이 밀려나지 않도록 순서를 정할 때 쓰세요.

### SillyTavern 카드 변환

- **불러오기:** SillyTavern 캐릭터 카드(PNG 또는 JSON, V2 · V3)를 읽어 상세정보 · 시작 상황 · 로어북으로 나눕니다. 헤더는 `###` 부터 시작하도록 내리고, `<USER>` · `<BOT>` 은 `{{user}}` · `{{char}}` 로 바꿉니다.
- **내보내기:** 작성한 내용을 SillyTavern V2 카드(JSON 또는 PNG)로 저장합니다. 불러온 PNG가 있으면 그 이미지를 그대로 쓰고, 없으면 이름이 적힌 기본 이미지를 만듭니다.
- **바베챗 입력본 복사:** 칸별로 나눈 텍스트를 클립보드에 복사합니다.

## 규칙의 출처

바베챗 공개 프롬프트 가이드와 제작자 커뮤니티에서 경험으로 정리된 내용을 바탕으로 했습니다. "로어북 제목도 호출에 영향을 준다", "한 번 호출된 로어북이 몇 턴 유지된다" 같은 항목은 관찰이라 확실하지 않으며, 화면에도 그렇게 표시합니다.
**바베챗(BabeChat)과 관계없는 비공식 도구입니다.** 틀린 규칙이나 추가할 규칙이 있으면 이슈로 알려주세요.

## 개발

의존성이 없는 정적 페이지입니다. `index.html` 을 브라우저로 열면 바로 동작합니다.

```
core.js          검사 규칙 · 시뮬레이터 · 카드 변환 · PNG 텍스트 청크 (브라우저와 Node 공용)
index.html       화면
test/            node:test 단위 테스트
```

```bash
npm test        # 또는 node --test test/*.test.js
```

새 규칙은 `core.js` 의 `textRules` / `headerRules` / `lint` 에 추가하고 `test/core.test.js` 에 사례를 넣어 주세요.

## English

**charchat-lint** is a zero-install, client-side linter for character-chat prompts (character detail, lorebook entries, persona) written for Korean platforms such as BabeChat, plus a converter to and from SillyTavern character cards (PNG/JSON, V2/V3).
It flags header levels that break the platform's internal prompt structure, malformed `{{char}}`/`{{user}}` macros, length instructions that fight the system prompt, emotionally loaded counter variables that models tend to "narrate" instead of count, noisy lorebook keywords, and lorebooks that get pushed out by the 5-active-entry limit — with a simulator that shows which entries fire for a given message.
Unofficial; not affiliated with BabeChat. MIT licensed.
