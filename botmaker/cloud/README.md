# ☁️ 봇 만들기 클라우드 저장 (Claude가 직접 봇 고치기)

수파베이스 프로젝트 `gongbang-botmaker` (id `zdsnatztoirwyjqnqyyh`, 서울)에 봇이 저장돼요.
앱은 `cloud.js` 로 코드가 맞을 때만 `bm_*` 함수를 불러 읽고 써요. 표는 RLS로 막혀 있어요.
Claude는 Supabase 연결(MCP `execute_sql`)로 관리자 권한으로 바로 고쳐요.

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
