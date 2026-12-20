# 📱 공방 폰 서버 (Termux)

봇·이야기·그림의 **진짜 집은 희준 폰**이에요. 폰 서버가 앱 화면도 띄우고 데이터도 저장해요.
PC는 폰의 임시 터널 주소로 붙고, 수파베이스는 **우편함**(Claude ↔ 폰)과 **봇 글 거울**만 해요.

```
[폰 브라우저] ── http://127.0.0.1:8792 ──▶ [폰 서버 server.mjs] ── ~/gongbang-data (봇·이야기·그림·스냅샷)
[PC 브라우저(github.io)] ── https://xxx.trycloudflare.com ──┘        │
                                                                     ├─ 1분마다 우편함 확인 → 합치기 → 확인 → 지우기
[Claude] ── SQL/커넥터 ──▶ [수파베이스 우편함·거울] ◀────────────────┘   봇 글이 바뀌면 거울에 올리기
```

## 희준이 할 일 (처음 한 번)
1. Termux 에 붙여 넣기:
   `curl -fsSL https://raw.githubusercontent.com/hanhyijun69/runpod-comfy-gongbang/main/botmaker/phone/setup.sh -o gongbang-setup.sh && bash gongbang-setup.sh`
2. 중간에 예전 ☁️ 클라우드 연결 링크를 붙여 넣기 (우편함 연결).
3. `gongbang` → 앱이 폰 브라우저에서 열려요. 처음 한 번 `gongbang-import` 로 예전 수파베이스 데이터를 가져와요.
4. 안드로이드 설정 → Termux → 배터리 "제한 없음".
5. (선택) `gongbang-drive` 로 구글 드라이브 백업, 설치 때 "폰 켜면 자동 시작" + Termux:Boot 앱.

주의: 앱 주소가 github.io → 127.0.0.1:8792 로 바뀌어서, 기기 안에만 있던 설정(AI 키·보야지 키·NAI 키·테마)은 새 주소에서 한 번 다시 넣어야 해요. 봇·이야기·그림은 서버에서 받아요.

## 명령
| 명령 | 하는 일 |
|---|---|
| `gongbang` | 켜기 (폰 서버 + 구독 연결 + PC용 터널). 창 닫아도 계속 돌아요 |
| `gongbang-stop` | 끄기 |
| `gongbang-pc` | PC용 링크 (PC 주소창에 붙여 넣기. 폰에서 다시 켜도 PC는 주소를 알아서 따라가요) |
| `gongbang-update` | 앱 새 버전 받기 (`--back` 전 버전으로) — `gongbang` 켤 때도 알아서 확인 |
| `gongbang-backup` | 지금 백업 |
| `gongbang-import` | 예전 수파베이스 데이터 가져오기 (`--only <봇 id>`, `--no-images`) |
| `gongbang-drive` | 구글 드라이브 주 1회 백업 켜기 |
| `gongbang-log` | 서버 기록 보기 |

## 저장 위치 (`~/gongbang-data`)
- `bots/`, `plays/`, `kv/`: 봇·이야기·설정 JSON (수파베이스 행과 같은 모양)
- `secrets/`: NAI 토큰(앱 설정에서 넣으면 폰·PC가 같이 씀). 폰 안에만, 파일 권한 600. 백업 zip·스냅샷·수파베이스·드라이브엔 안 들어가요
- `blobs/<묶음>.json` 그림 목록 → `files/<sha256>` 실제 그림 (같은 그림은 한 번만)
- `history/<봇>/<updated>.json`: 봇 버전 (Claude 편지의 기준 찾기용, 14일·60개)
- `snaps/`: 매일 새벽 3시 스냅샷 7개 + 되살리기 직전 5개 (앱 🛟 백업에서 되살리기가 이걸 써요)
- `claude-kept/`: 같은 칸 충돌로 희준 쪽을 남겼을 때 Claude 버전 보관
- 백업 zip: `~/storage/downloads/공방백업/` 7개 (앱 💾 "백업 파일에서 되살리기"로 그대로 복구), 드라이브 `gdrive:공방백업`

## Claude가 봇 고치는 법 (폰 서버 시대)
수파베이스 우편함 표·함수: `botmaker/cloud/mailbox.sql`.
1. 읽기: `select updated, data from botmaker_mirror where id = '<봇 id>';` (그림은 `{"__blob":"img:…"}` 자리만)
2. (선택) 표시: `select lock_bot('<봇 id>', '무엇을 고치는지');` → 앱에서 봇 열 때 알림
3. 고친 data 통째로 보내기: `select mail_bot('<봇 id>', '<고친 data>'::jsonb, <1에서 읽은 updated>);` → 편지 번호
   - 새 봇은 기준 `null`. 그림은 data.images 에 항목을 넣고 `select mail_file(<편지 번호>, 'img:<그림 id>', 'image/webp', '<base64>');`
   - 같은 봇을 여러 번 고쳐도 돼요: 거울 글이 바로 고친 모습이 되고, 기준(updated)은 폰이 아는 버전 그대로예요.
4. 확인: `select * from botmaker_mail_log order by done_at desc limit 5;` (폰이 1분 안에 받아요. 폰이 꺼져 있으면 켜질 때 받아요)
   못 받았으면 `select id, tries, last_error from botmaker_mail where dir='to_phone';`
- 이야기 고치기: `insert into botmaker_mail (dir, kind, play_id, bot_id) values ('to_phone','want_play','<이야기 id>','<봇 id>');` →
  폰이 `dir='to_claude', kind='play'` 로 이야기(data, base)를 보내요 → 고쳐서 `insert … (dir,kind,play_id,bot_id,base,data) values ('to_phone','play',…, <받은 base>, '<고친 data>')`.
  그 사이 폰에서 이어 썼으면 안 덮고 `kind='note'` 로 알려요.
- 그림이 필요하면 `kind='want_bot_images'`, `data={"keys":["img:…"]}` → `to_claude` 편지의 `botmaker_mail_files` 로 와요.
- 다 읽은 `to_claude` 편지는 Claude가 지워요: `delete from botmaker_mail where id = …;`
- 합치는 규칙: 앱과 같은 `merge3` (로어·그림은 항목 id 별로). 같은 칸을 둘 다 고쳤으면 **희준(폰) 쪽**이 남아요.
- 커넥터(`botmaker-mcp`)는 함수 비밀값 `GB_PHONE=1` 이면 같은 방식(거울 읽기·우편함 쓰기)으로 동작해요.

## 시험
`/tmp` 에서 가짜 우편함 + 폰 서버를 띄우고 앱의 `cloud.js` 로 두 기기 동기화·이야기 조금씩 저장·Claude 편지 합치기·충돌·백업 zip·되살리기를 돌려요 (PR 설명 참고).
