-- LearnStock（まなびストック）: 学習ストック用のテーブル一式
-- 既存の LifeLog（tb_*）・LifeDashboard（ld_*）には触れず、ls_ で始まる新しいテーブルだけを作る。
-- すべての行は user_id = auth.uid() の本人だけが読み書きできる（RLS）。
-- updated_at はサーバー時刻で付け直す（端末間の差分同期のカーソルに使う）。

-- ---------- 共通: updated_at をサーバー時刻にする ----------
create or replace function public.ls_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' and new.created_at is null then
    new.created_at := now();
  end if;
  return new;
end;
$$;

-- ---------- 資料（記事・動画・文字起こし・調査レポート・メモ） ----------
create table if not exists public.ls_items (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text default 'article',
  title text default '',
  url text default '',
  source text default '',
  via text default 'manual',
  author text default '',
  published_at date,
  captured_at timestamptz default now(),
  lang text default '',
  status text default 'queued',      -- queued | processing | ready | error
  state text default 'new',          -- new | skimmed | read | studied | archived
  later boolean default false,
  summary jsonb,
  tags jsonb default '[]',
  topic_ids jsonb default '[]',
  term_ids jsonb default '[]',
  importance int,
  est_minutes int,
  note text default '',
  error text default '',
  opened_at timestamptz,
  processed_at timestamptz,
  ai_meta jsonb,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 本文（大きいので別テーブル。id = ls_items.id）
create table if not exists public.ls_bodies (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  text text default '',
  truncated boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- トピック（木構造）
create table if not exists public.ls_topics (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  parent_id text,
  description text default '',
  evolution jsonb,
  evolution_at timestamptz,
  evolution_count int,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 用語・概念・フレームワーク・英単語
create table if not exists public.ls_terms (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  aliases jsonb default '[]',
  reading text default '',
  kind text default 'term',
  definition text default '',
  background text default '',
  example text default '',
  why_important text default '',
  meaning_ja text default '',
  contexts jsonb default '[]',        -- [{item_id, text, date}] 記事ごとの使われ方
  related_names jsonb default '[]',   -- [{name, relation, note}]
  item_ids jsonb default '[]',
  starred boolean default false,
  topic_id text,
  first_seen_at text,
  note text default '',
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- つながり（資料↔資料・用語↔用語）
create table if not exists public.ls_links (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_type text not null,
  from_id text not null,
  to_type text not null,
  to_id text not null,
  type text default 'related',
  reason text default '',
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 年表の出来事（date は 2024 / 2024-06 / 2024-06-20 のどれでも）
create table if not exists public.ls_timeline (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date text not null,
  event text not null,
  item_id text,
  topic_id text,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- クイズ・暗記カード（srs = 間隔反復の状態）
create table if not exists public.ls_cards (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_id text,
  term_id text,
  topic_id text,
  type text not null,
  question text not null,
  answer text default '',
  choices jsonb default '[]',
  explanation text default '',
  srs jsonb,
  suspended boolean default false,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 回答の記録
create table if not exists public.ls_reviews (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id text not null,
  rating int,
  correct boolean,
  ms int,
  reviewed_at timestamptz,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 学習ログ（XP・連続日数・LifeDash 向け集計の元）
create table if not exists public.ls_activity (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null,
  ref_id text,
  ref_table text,
  xp int default 0,
  day date default current_date,
  occurred_at timestamptz default now(),
  meta jsonb,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- フォロー中のサイト（RSS）
create table if not exists public.ls_feeds (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  url text not null,
  site_url text default '',
  title text default '',
  last_fetched_at timestamptz,
  overview_md text default '',
  overview_at timestamptz,
  error text default '',
  active boolean default true,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ls_feed_entries (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  feed_id text not null,
  title text default '',
  url text default '',
  published_at text,
  snippet text default '',
  digest text default '',
  importance int,
  tags jsonb default '[]',
  status text default 'new',   -- new | seen | stocked | skipped
  item_id text,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- AI で作ったもの（一枚もの・ポッドキャスト台本・深掘り・画像・週次ふりかえり）
create table if not exists public.ls_creations (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null,
  ref_type text,
  ref_id text,
  title text default '',
  data jsonb,
  deleted boolean not null default false,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 取り込みトークン（iPhone ショートカット・ブックマークレット・Gmail / Drive の Apps Script 用）
-- 平文は保存せず SHA-256 のハッシュだけを持つ
create table if not exists public.ls_ingest_tokens (
  token_hash text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- ---------- トリガー・索引・RLS ----------
do $$
declare
  t text;
begin
  foreach t in array array['ls_items','ls_bodies','ls_topics','ls_terms','ls_links','ls_timeline','ls_cards','ls_reviews','ls_activity','ls_feeds','ls_feed_entries','ls_creations']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.ls_touch()', t || '_touch', t);
    execute format('create index if not exists %I on public.%I (user_id, updated_at)', t || '_user_updated_idx', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_own', t);
  end loop;
end $$;

create index if not exists ls_items_user_url_idx on public.ls_items (user_id, url) where url <> '';
create index if not exists ls_activity_user_day_idx on public.ls_activity (user_id, day);
create index if not exists ls_cards_user_item_idx on public.ls_cards (user_id, item_id);

alter table public.ls_ingest_tokens enable row level security;
drop policy if exists ls_ingest_tokens_select on public.ls_ingest_tokens;
drop policy if exists ls_ingest_tokens_insert on public.ls_ingest_tokens;
drop policy if exists ls_ingest_tokens_delete on public.ls_ingest_tokens;
create policy ls_ingest_tokens_select on public.ls_ingest_tokens for select to authenticated using (user_id = (select auth.uid()));
create policy ls_ingest_tokens_insert on public.ls_ingest_tokens for insert to authenticated with check (user_id = (select auth.uid()));
create policy ls_ingest_tokens_delete on public.ls_ingest_tokens for delete to authenticated using (user_id = (select auth.uid()));
-- last_used_at の更新は Edge Function（service role）だけが行う

-- ---------- LifeDash 向け: 日ごとの学習集計 ----------
create or replace view public.ls_daily_stats
with (security_invoker = true)
as
select
  user_id,
  day,
  sum(xp)::int as xp,
  count(distinct ref_id) filter (where type in ('item_skimmed', 'item_read')) as items_consumed,
  count(distinct ref_id) filter (where type = 'item_read') as items_read,
  count(*) filter (where type = 'card_review') as cards_reviewed,
  count(*) filter (where type = 'card_review' and (meta->>'correct')::boolean) as cards_correct,
  count(*) filter (where type = 'card_review' and (meta->>'english')::boolean) as english_reviewed,
  count(*) filter (where type = 'term_added') as terms_added,
  count(*) filter (where type = 'term_mastered') as terms_mastered,
  count(*) filter (where type = 'creation') as creations
from public.ls_activity
where not deleted
group by user_id, day;

comment on view public.ls_daily_stats is 'LearnStock: 日ごとの学習量（LifeDash の表示用）';
