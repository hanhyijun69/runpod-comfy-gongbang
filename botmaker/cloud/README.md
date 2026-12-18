# ☁️ 수파베이스 (지금은 '우편함'만)

> 📱 **12-18부터 봇·이야기·그림 본체는 희준 폰(Termux 폰 서버)에 있어요.** 옛 프로젝트 `gongbang-botmaker`(zdsnatztoirwyjqnqyyh)는 디스크가 차서 지웠어요.
> 지금 프로젝트: **`gongbang-mailbox`** (id `tftapfhccmzmtjepjqds`, 서울, 무료). 여기엔 우편함·봇 글 거울·작은 공용 값만 있어요.
> - 표·함수: 기본(`botmaker_secret`, `bm_ok`, `botmaker_kv`+`bm_kv_*`, `bm_gongbang_url_set`, `botmaker_runpod`) + `mailbox.sql` 전부
> - Edge Function: `botmaker-mcp`(폰 모드가 기본: 거울 읽기·우편함 쓰기), `gongbang-pod`(런팟 키는 앱에서 다시 넣어야 해요)
> - Claude가 봇 고치는 법: `../phone/README.md` 의 "Claude가 봇 고치는 법" (거울 읽기 → `mail_bot`)
> - 아래 옛 설명(`botmaker_bots`·`botmaker_blobs`·`botmaker_plays`·자동 백업)은 옛 프로젝트 이야기예요. 같은 함수들은 이제 폰 서버가 대답해요.

## 표
- `botmaker_bots(id, name, updated bigint ms, edited_by, deleted, data jsonb)` — `data` 는 앱 안의 봇 객체 그대로(JSON).
  그림 등 파일 자리는 `{"__blob": "img:<그림id>"}` 처럼 들어 있고 실제 파일은 `botmaker_blobs(bot_id, key, type, size, b64)`.
- `botmaker_secret(code)` — 앱 연결 코드. 연결 링크: `https://hanhyijun69.github.io/runpod-comfy-gongbang/#cloud=<url인코딩 주소>&key=<anon 키>&code=<코드>`

## 봇 데이터 모양 (중요한 칸)
`name, description, personality, scenario, first_mes, alternate_greetings[], mes_example, system_prompt, post_history_instructions, creator_notes,
lore[{id, name, keys[], content, enabled, constant, order, ext{da_kind: person|place|setting|…}}], relations[{a,b,label}],
tiers{title, rows[{name,color}], items{인물:{tier,note}}}, items{grades, list[…]}, world{factions, frels, events, status{fields, people}, toLore}, look, images[…]`

## Claude가 고치는 법
1. 읽기: `select id, name, updated, edited_by from botmaker_bots where not deleted;` → `select data from botmaker_bots where id = '…';`
2. 고치기: `update botmaker_bots set data = jsonb_set(data, '{description}', to_jsonb('…'::text)), updated = (extract(epoch from now())*1000)::bigint, edited_by = 'claude' where id = '…';`
   - 로어북 항목은 `data->'lore'` 배열. 새 항목은 `{"id": gen_random_uuid()::text, "name": …, "keys": […], "content": …, "enabled": true, "constant": false, "order": 100, "ext": {"da_kind": "person"}}`.
   - 큰 수정은 `data` 를 통째로 읽어 고친 뒤 통째로 다시 넣어도 돼요.
   - `[관계·자동]`·`[티어·자동]` 같은 자동 칸은 직접 안 써도 돼요: `relations`·`tiers` 등만 고치면, 앱이 받을 때 다시 맞춰요(edited_by='claude' 일 때).
3. **꼭** `updated` 를 지금 시각(ms)으로, `edited_by='claude'` 로. 그래야 앱이 열릴 때·돌아올 때(그리고 켜 둔 동안 1분마다) 받아요. 받기 전 버전은 앱의 🕘 버전 기록에 "☁️ 받기 전"으로 남아요.
4. 새 봇은 `id` 에 새 uuid, `data.id` 도 같은 값, `images: []`, `lore: []` 등 빈 칸을 채워서 insert.
5. 지우기는 `deleted = true, updated = 지금` (앱이 받으면 기기에서도 지워요).

무료 프로젝트라 일주일 넘게 안 쓰면 잠들어요 → MCP `restore_project` 로 깨워요.

## 일반 Claude 대화에서 쓰는 전용 연결 (MCP)
수파베이스 Edge Function `botmaker-mcp` (소스: `cloud/mcp/index.ts`, verify_jwt 끔, 주소의 `?k=<연결 코드>` 로 확인).
주소: `https://zdsnatztoirwyjqnqyyh.supabase.co/functions/v1/botmaker-mcp?k=<코드>` → Claude 설정 → 커넥터 → 커스텀 커넥터 추가.
도구: list_bots, get_bot, update_text, set_greetings, upsert_lore, delete_lore, set_part(relations·tiers·items·world·look·eras), create_bot. 고치면 edited_by='claude'.
고친 뒤 다시 올리기: 같은 이름으로 `deploy_edge_function` (verify_jwt=false).

## 공방(런팟) 주소 자동으로 따라가기

팟을 새로 만들면 공방 주소가 바뀌어요. 지금 주소는 `botmaker_kv` 의 `gongbangUrl` 에 적혀 있고(비밀번호 없음), 앱은 열릴 때·돌아올 때·그림 그리기 전에 읽어서 알아서 바꿔요.

팟을 새로 만든 쪽(Claude)은 SQL 한 줄만 실행하면 돼요:

```sql
select bm_gongbang_url_set('https://<pod id>-8080.proxy.runpod.net');
```

앱 설정에서 주소를 직접 바꿔도 같은 곳에 적혀요. 비밀번호는 여기에 넣지 않아요.

## ⚡ 앱에서 공방 켜기·끄기 + 자동 교체

수파베이스 Edge Function `gongbang-pod` (소스: `cloud/pod/index.ts`, verify_jwt 끔, 몸통의 `k` = 연결 코드로 확인).
런팟 API 키는 앱의 "⚡ 공방 켜기·끄기 → 키 저장"으로 한 번 넣으면 `botmaker_runpod` 표(앱·anon 은 못 읽음)에 들어가요.

켜기를 누르면:
1. 같은 볼륨(`4vg9v9t22e`)을 쓰는 팟이 이미 켜져 있으면 그 주소로 맞추기만 해요.
2. 지금 팟(`gongbangUrl`) → 예전 팟(최근 3개) 순서로 `start` 를 시도해요.
3. 다 자리가 없으면 가장 최근 팟 모양 그대로 새 팟 `comfy-gongbang-N` 을 만들어요 (4090 → RTX PRO 4500 Blackwell, 시간당 $1 넘으면 취소).
   `dataCenterId` 는 넣지 않고(볼륨이 정해요), 비밀번호는 늘 런팟 비밀 `{{ RUNPOD_SECRET_gongbang_password }}`.
4. 켠 팟 주소를 `bm_gongbang_url_set` 으로 적어요 → 모든 기기가 따라가요.
두 기기에서 동시에 눌러도 팟이 두 개 생기지 않게 2분 잠금(`lock_at`)이 있어요. 끄기는 `stop`(지우지 않음).

Claude 가 직접 쓸 때(앱 대신): 이 함수에 `{"k":"<코드>","action":"start"}` 를 POST 하면 같은 일이 일어나요.
고친 뒤 다시 올리기: 같은 이름으로 `deploy_edge_function` (verify_jwt=false). 시험: `/tmp` 에 index.ts 를 .mjs 로 복사해 fetch 를 흉내 내서 돌려요.

## ▶ 플레이 이야기 증분 저장 (`bm_play_patch`)

앱은 이야기를 올릴 때 매번 통째로 보내지 않고, 마지막으로 올린 모습의 지문(해시 나무, 기기 kv `playSent:<이야기 id>`)과 비교해 **바뀐 곳만** 보내요.
- 고치기 목록: `{p:[경로], v:값}` 넣기 · `{p, d:1}` 키 지우기 · `{p, n:새 길이, add:[...]}` 배열 자르고 뒤에 붙이기(새 메시지, 되돌리기).
- 서버는 `updated` 가 그 기기가 마지막으로 올린 값(`p_base`)과 **똑같을 때만** 고쳐요. 다른 기기·Claude·백업 되살리기가 그 사이에 바꿨으면 `false` → 앱이 예전처럼 전체(`bm_play_put`)를 올려요. 경로가 없거나 범위를 벗어나면 아무것도 안 바꾸고 `false`.
- 혹시 모를 어긋남 대비로 150번마다 또는 6시간마다 한 번은 전체를 올려요. 클라우드에서 받은 이야기는 받은 모습을 기준으로 적어 둬서 바로 조금씩 보내요.
- 저장되는 모양(`botmaker_plays.data`)은 그대로라 받기·목록·백업·MCP 모두 바뀐 게 없어요. 시험: `/tmp` 에 cloud.js 를 .mjs 로 복사해 `playTree/playDiff/playApply/playPush` 를 가짜 rpc 로 돌려요.

## 🛟 자동 백업 (매일 새벽 3시 KST)

수파베이스 `pg_cron` 작업 `gongbang-daily-backup`(UTC 18:00)이 `backup.take_snapshot()` 을 돌려요.
백업은 앱·anon 이 접근 못 하는 별도 스키마 `backup` 에 들어가요(RLS 켬, 권한 없음). Claude 가 `execute_sql` 로만 다뤄요.

- **무엇을**: 봇(`botmaker_bots`), 플레이(`botmaker_plays`), 설정(`botmaker_kv`), 이미지(`botmaker_blobs`). 런팟 키(`botmaker_runpod`)·접속 코드는 일부러 뺐어요.
- **얼마나**: 매일 스냅샷 `d-YYYY-MM-DD` 최근 7개. 복원 직전 자동 스냅샷 `pre-restore-…` 최근 5개.
- **용량 절약**: 글(봇·플레이)은 매일 통째로(≈1MB), 이미지는 `backup.blob_store` 에 내용(md5)이 바뀐 것만 한 벌씩 저장해요. 어떤 스냅샷도 안 쓰는 옛 이미지는 자동 정리.
- **내 맘대로 지금 찍기**: `select backup.take_snapshot();` 또는 이름 붙여서 `select backup.take_snapshot('before-big-edit');` (이름 붙인 건 자동으로 안 지워져요.)

### 🕘 앱 버전 기록과 차이
| | 앱 🕘 버전 기록 | 자동 백업 |
|---|---|---|
| 어디 | 각 기기 안(브라우저) | 클라우드 DB 별도 공간 |
| 범위 | 봇 하나의 글, 최대 20개 | 모든 봇+플레이+설정+이미지, 7일치 |
| 쓸 때 | "방금 고친 걸 되돌리기" | 앱이 빈 화면이 됐거나 데이터가 날아갔을 때 |

### 복원 (Claude 가 해 줘요 / SQL 로 직접도 가능)
```sql
select label, taken_at, bots, plays, blobs from backup.snapshots order by taken_at desc;  -- 어떤 날짜가 있나
select label, id, name, jsonb_array_length(coalesce(data->'lore','[]')) lore from backup.bots; -- 그날 봇 확인
select backup.restore_bot('d-2026-12-13', '<bot id>');   -- 봇 글+이미지 되살리기 (현재 상태는 pre-restore 로 먼저 저장됨)
select backup.restore_plays('d-2026-12-13', '<bot id>'); -- 그 봇의 플레이 기록 되살리기(같은 id 는 덮어씀)
```
복원하면 `edited_by='restore'`, `updated=지금` 이라 앱이 다음에 열 때/60초마다 받아 가요(앱은 받기 전 상태를 "☁️ 받기 전" 버전으로 남겨요).
복원이 마음에 안 들면 `restore_bot('pre-restore-…', id)` 로 직전으로 되돌려요.

**앱에서 직접**: ⚙ 설정 → ☁️ 클라우드 저장 → "🛟 백업에서 되살리기". 백업 목록(자동·이름 붙인·되살리기 직전)에서 봇을 고르고 "글+그림" 또는 "플레이 이야기"를 되살려요(되돌리기 전 확인창). 창구 RPC 두 개(코드 필요, `backup` 스키마는 그대로 안 열려 있어요): `bm_backup_list(p_code)` → `{now:[…], snaps:[{label,at,bots:[{id,name,lore,images,plays,turns}]}]}`, `bm_backup_restore(p_code,p_label,p_bot,p_what 'bot'|'plays')`. 봇과 플레이는 **따로 한 번씩** 불러요(같은 트랜잭션이면 now() 가 같아 `pre-restore-…` 이름이 겹쳐요). 이 SQL 은 실제 DB 에서 시험 봇으로 확인했어요(되돌린 뒤 롤백).
삭제된 이미지가 아직 `blob_store` 에 있으면 그대로 되살아나요.
기존 수동 백업(`backup_botmaker_*_20261213`, public 스키마, RLS 켬)은 그대로 둬요.

### 한계
- 같은 DB 안이라 프로젝트 자체가 날아가면 같이 사라져요. 큰 작업 전 앱의 "책 내보내기/내려받기"로 파일 한 벌 받아 두면 안전.
- 무료 플랜은 일주일 안 쓰면 일시정지 → 이때 cron 도 멈춰요(복구하면 다시 돌아요).

앱의 ⚙ 설정 → ☁️ 클라우드 저장 카드에 "🛟 마지막 자동 백업" 시각이 보여요(RPC `bm_backup_status`). 이틀 넘게 백업이 안 찍히면 빨간 글씨로, 앱을 열 때(하루 한 번) 알림도 떠요.

## 💾 내 기기 백업 파일 (서버와 별개로 한 벌 더)

앱 ⚙ 설정 → 💾 내 기기 백업(`backup.js`): 클라우드의 봇·그림·플레이 이야기를 압축 없는 zip 한 개(`gongbang-backup-날짜.zip`)로 기기에 저장해요. 비밀번호·키는 안 들어가요.
- 폰: 만든 뒤 "이 기기에 저장" 또는 "공유"(드라이브 등). PC(크롬·엣지): 저장 위치를 고르면 디스크에 바로 써요.
- 되살리기: 같은 카드의 "백업 파일에서 되살리기". 봇은 덮어쓰기(직전 모습은 🕘 버전 기록에 "📥 백업 복원 전") 또는 새 봇 복사본, 이야기는 같은 게 있으면 복사본으로(지우지 않음).
- 이 기기에 일주일 넘게 안 받았으면 홈 맨 위에 알림(설정에서 끔, 이틀 미루기).
- 서버 쪽 함수 `bm_blob_list(p_code, p_id)` 추가 (schema.sql 맨 아래, 이미 적용).
- 파일 안: `gongbang-backup.json`(목록), `bots/<id>.json`+`bots/<id>/N.ext`, `plays/<id>.json`+`plays/<id>/N.ext`, `kv/playPrompt.json`. Claude가 파일로 직접 복구할 때도 JSON 의 `data` 가 봇 객체, `blobs[].key`→`file` 이 그림이에요.
