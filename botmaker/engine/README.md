# 리스 엔진 (시험 대화용)

💬 시험 대화는 RisuAI 원본 코드(GPL-3.0, https://github.com/kwaroran/RisuAI)를 화면 없이 묶어 브라우저에서 돌려요. 로어북·CBS·정규식·트리거·Lua·모듈이 리스와 똑같이 움직여요.

- `build.sh`: 정해 둔 RisuAI 커밋을 받아 `gb.vite.config.ts`로 엔진만 묶어 `botmaker/risu/`에 넣어요. 사이트를 올릴 때(GitHub Actions) 자동으로 돌아요. 묶음은 저장소에 넣지 않아요(.gitignore).
- `gb-entry.ts`: 앱이 쓰는 몇 가지(봇 넣기·보내기·화면 글·AI가 받는 글·변수)만 꺼내요. RisuAI 코드는 고치지 않아요.
- `gb-fetch.ts`: 리스가 보내는 모델 요청을 가로채 앱의 AI(구독·버텍스)로 돌리고, `/lua`·wasmoon 파일을 엔진 폴더에서 읽게 해요.
- 엔진 묶음이 없으면(내 컴퓨터에서 안 묶었을 때) 예전 간이 시험으로 돌아가요.

GPL-3.0 제13조에 따라 AGPL-3.0인 이 앱과 함께 쓸 수 있어요. 원본 소스: 위 저장소의 `RISU_COMMIT` 커밋.
