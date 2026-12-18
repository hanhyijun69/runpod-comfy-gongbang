-- 📬 우편함 (폰 서버 시대의 수파베이스)
-- 봇·그림·이야기 본체는 희준 폰(Termux 폰 서버)에 있어요. 수파베이스에는 작은 것만:
--   botmaker_mail        주고받는 편지 (Claude → 폰: 고친 봇·이야기 / 폰 → Claude: 요청한 이야기·그림)
--   botmaker_mail_files  편지에 딸린 그림 (편지와 같이 지워져요)
--   botmaker_mail_log    처리된 편지 기록 (내용 없이 한 줄, 30일)
--   botmaker_mirror      봇 글 거울 (그림·이야기 빼고, 폰이 올려요) → 폰이 꺼져 있어도 Claude가 읽어요
--   botmaker_lock        "Claude 고치는 중" 표시 (30분, 막지는 않고 앱에 띠로 보여 줘요)
--   botmaker_kv          작은 공용 값: gongbangUrl, pod, phoneUrl(폰 터널 주소)
-- 앱·폰 서버는 코드가 맞을 때만 아래 bm_* 함수로, Claude는 관리자(SQL)로 써요.

create table if not exists public.botmaker_mail (
  id bigserial primary key,
  dir text not null check (dir in ('to_phone', 'to_claude')),
  kind text not null,             -- to_phone: bot | bot_new | bot_delete | play | want_play | want_bot_images | ping
                                  -- to_claude: play | images | note | pong
  bot_id text,
  play_id text,
  base bigint,                    -- Claude가 보고 고친 버전(거울의 updated). 폰은 이걸 기준으로 합쳐요
  data jsonb,
  by text not null default 'claude',
  note text,
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  tries int not null default 0,
  last_error text
);
create index if not exists botmaker_mail_dir on public.botmaker_mail (dir, id);
create table if not exists public.botmaker_mail_files (
  mail_id bigint not null references public.botmaker_mail (id) on delete cascade,
  key text not null,
  type text not null default '',
  size bigint not null default 0,
  b64 text not null,
  primary key (mail_id, key)
);
create table if not exists public.botmaker_mail_log (
  id bigint primary key, kind text, bot_id text, play_id text, by text, result text,
  created_at timestamptz, done_at timestamptz not null default now()
);
create table if not exists public.botmaker_mirror (
  id text primary key,
  name text not null default '',
  updated bigint not null default 0,
  edited_by text not null default 'app',
  deleted boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  mirrored_at timestamptz not null default now()
);
create table if not exists public.botmaker_lock (
  bot_id text primary key,
  by text not null default 'claude',
  note text,
  at timestamptz not null default now()
);
alter table public.botmaker_mail enable row level security;
alter table public.botmaker_mail_files enable row level security;
alter table public.botmaker_mail_log enable row level security;
alter table public.botmaker_mirror enable row level security;
alter table public.botmaker_lock enable row level security;
revoke all on public.botmaker_mail, public.botmaker_mail_files, public.botmaker_mail_log, public.botmaker_mirror, public.botmaker_lock from anon, authenticated;

-- ---------- 폰 서버가 부르는 함수 ----------
-- 폰에 올 편지 (5번 넘게 실패한 건 빼요 → Claude가 last_error 보고 고쳐요)
create or replace function public.bm_mail_take(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  update botmaker_mail set taken_at = now() where dir = 'to_phone' and tries < 5;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'bot_id', m.bot_id, 'play_id', m.play_id, 'base', m.base, 'data', m.data, 'by', m.by, 'note', m.note,
    'files', coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'type', f.type, 'size', f.size)) from botmaker_mail_files f where f.mail_id = m.id), '[]'::jsonb)) order by m.id), '[]'::jsonb)
    into r from botmaker_mail m where m.dir = 'to_phone' and m.tries < 5;
  return r;
end $$;

create or replace function public.bm_mail_file(p_code text, p_mail bigint, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return (select jsonb_build_object('type', f.type, 'b64', f.b64) from botmaker_mail_files f where f.mail_id = p_mail and f.key = p_key);
end $$;

-- 잘 들어간 걸 확인한 편지: 기록 한 줄만 남기고 지워요 (그림도 같이)
create or replace function public.bm_mail_done(p_code text, p_id bigint, p_result text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  insert into botmaker_mail_log (id, kind, bot_id, play_id, by, result, created_at)
    select m.id, m.kind, m.bot_id, m.play_id, m.by, left(p_result, 500), m.created_at from botmaker_mail m where m.id = p_id and m.dir = 'to_phone'
    on conflict (id) do nothing;
  delete from botmaker_mail where id = p_id and dir = 'to_phone';
  -- 이 봇에 대한 Claude 편지가 더 없으면 '고치는 중' 표시도 내려요
  delete from botmaker_lock l where not exists (select 1 from botmaker_mail m where m.dir = 'to_phone' and m.bot_id = l.bot_id)
    and l.bot_id = (select bot_id from botmaker_mail_log where id = p_id) and l.at < now() - interval '2 minutes';
end $$;

create or replace function public.bm_mail_fail(p_code text, p_id bigint, p_error text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  update botmaker_mail set tries = tries + 1, last_error = left(p_error, 500) where id = p_id and dir = 'to_phone';
end $$;

-- 폰 → Claude (Claude가 부탁한 이야기·그림, 알림). p_files: [{key,type,b64}]
create or replace function public.bm_mail_send(p_code text, p_kind text, p_bot text, p_play text, p_base bigint, p_data jsonb, p_files jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare mid bigint; f jsonb;
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  insert into botmaker_mail (dir, kind, bot_id, play_id, base, data, by) values ('to_claude', p_kind, p_bot, p_play, p_base, p_data, 'phone') returning id into mid;
  for f in select e from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) e loop
    insert into botmaker_mail_files (mail_id, key, type, size, b64) values (mid, f->>'key', coalesce(f->>'type', ''), length(decode(f->>'b64', 'base64')), f->>'b64');
  end loop;
  return mid;
end $$;

create or replace function public.bm_mirror_list(p_code text) returns table (id text, updated bigint, deleted boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return query select m.id, m.updated, m.deleted from botmaker_mirror m;
end $$;

create or replace function public.bm_mirror_put(p_code text, p_id text, p_name text, p_updated bigint, p_edited_by text, p_deleted boolean, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  insert into botmaker_mirror (id, name, updated, edited_by, deleted, data, mirrored_at) values (p_id, p_name, p_updated, p_edited_by, p_deleted, case when p_deleted then '{}'::jsonb else p_data end, now())
  on conflict (id) do update set name = excluded.name, updated = excluded.updated, edited_by = excluded.edited_by, deleted = excluded.deleted, data = excluded.data, mirrored_at = now();
end $$;

-- 앱이 봇 화면에 "Claude 고치는 중" 띠를 보여 줄 때
create or replace function public.bm_locks(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('bot_id', l.bot_id, 'by', l.by, 'note', l.note, 'at', (extract(epoch from l.at) * 1000)::bigint,
    'waiting', (select count(*) from botmaker_mail m where m.dir = 'to_phone' and m.bot_id = l.bot_id)))
    from botmaker_lock l where l.at > now() - interval '30 minutes' or exists (select 1 from botmaker_mail m where m.dir = 'to_phone' and m.bot_id = l.bot_id)), '[]'::jsonb);
end $$;

revoke all on function public.bm_mail_take(text), public.bm_mail_file(text, bigint, text), public.bm_mail_done(text, bigint, text), public.bm_mail_fail(text, bigint, text),
  public.bm_mail_send(text, text, text, text, bigint, jsonb, jsonb), public.bm_mirror_list(text), public.bm_mirror_put(text, text, text, bigint, text, boolean, jsonb), public.bm_locks(text) from public;
grant execute on function public.bm_mail_take(text), public.bm_mail_file(text, bigint, text), public.bm_mail_done(text, bigint, text), public.bm_mail_fail(text, bigint, text),
  public.bm_mail_send(text, text, text, text, bigint, jsonb, jsonb), public.bm_mirror_list(text), public.bm_mirror_put(text, text, text, bigint, text, boolean, jsonb), public.bm_locks(text) to anon;

-- ---------- Claude가 (관리자 SQL로) 쓰는 함수 ----------
-- 봇 고친 걸 폰에 보내기. p_data = 고친 봇 전체(거울에서 읽은 data 를 고친 것), 기준 = 읽을 때의 거울 updated.
--   select mail_bot('<봇 id>', '<고친 data jsonb>'::jsonb, <거울 updated>);
-- 거울 글도 바로 고친 모습으로 바꿔 둬요(다른 스레드가 이어서 고칠 때 최신을 보게). updated 는 그대로 둬서
-- 다음 편지도 폰이 아는 기준 버전을 가리켜요. 폰이 합친 뒤 진짜 모습(새 updated)으로 다시 올려요.
create or replace function public.mail_bot(p_bot text, p_data jsonb, p_base bigint, p_by text default 'claude', p_note text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare mid bigint; t bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  insert into botmaker_mail (dir, kind, bot_id, base, data, by, note) values ('to_phone', case when p_base is null then 'bot_new' else 'bot' end, p_bot, p_base, p_data, p_by, p_note) returning id into mid;
  insert into botmaker_mirror (id, name, updated, edited_by, deleted, data) values (p_bot, coalesce(p_data->>'name', ''), coalesce(p_base, t), 'claude-pending', false, p_data)
  on conflict (id) do update set name = excluded.name, edited_by = 'claude-pending', data = excluded.data, mirrored_at = now();
  return mid;
end $$;
-- 편지에 그림 붙이기 (봇 data.images 의 blob 자리는 {"__blob":"img:<그림id>"} → key 'img:<그림id>')
create or replace function public.mail_file(p_mail bigint, p_key text, p_type text, p_b64 text) returns void
language sql security definer set search_path = public as $$
  insert into botmaker_mail_files (mail_id, key, type, size, b64) values (p_mail, p_key, p_type, length(decode(p_b64, 'base64')), p_b64)
  on conflict (mail_id, key) do update set type = excluded.type, size = excluded.size, b64 = excluded.b64;
$$;
-- "Claude 고치는 중" 표시
create or replace function public.lock_bot(p_bot text, p_note text default null, p_by text default 'claude') returns void
language sql security definer set search_path = public as $$
  insert into botmaker_lock (bot_id, by, note, at) values (p_bot, p_by, p_note, now()) on conflict (bot_id) do update set by = excluded.by, note = excluded.note, at = now();
$$;
revoke all on function public.mail_bot(text, jsonb, bigint, text, text), public.mail_file(bigint, text, text, text), public.lock_bot(text, text, text) from public, anon, authenticated;
grant execute on function public.mail_bot(text, jsonb, bigint, text, text), public.mail_file(bigint, text, text, text), public.lock_bot(text, text, text) to service_role;

-- ---------- 청소 (매일 04:00 KST) ----------
-- 7일 넘게 아무도 안 가져간 편지, 30일 지난 기록, 하루 지난 잠금 표시
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('gongbang-mail-clean') where exists (select 1 from cron.job where jobname = 'gongbang-mail-clean');
    perform cron.schedule('gongbang-mail-clean', '0 19 * * *', $c$
      delete from public.botmaker_mail where created_at < now() - interval '7 days';
      delete from public.botmaker_mail_log where done_at < now() - interval '30 days';
      delete from public.botmaker_lock where at < now() - interval '1 day';
    $c$);
  end if;
end $$;
