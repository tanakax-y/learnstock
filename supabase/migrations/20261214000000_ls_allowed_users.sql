-- LearnStock: サーバー側の AI（ls-ai）と本文取得（ls-fetch）を使えるアカウントの一覧
-- ここに載っている user_id だけが使えます（他の人が新規登録しても、あなたの API キーは使えない）。
-- アプリからは読めません（RLS 有効・ポリシーなし。Edge Function が service role で確認します）。
create table if not exists public.ls_allowed_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table public.ls_allowed_users enable row level security;

-- 追加の例:  insert into public.ls_allowed_users (user_id, note) select id, 'owner' from auth.users where email = 'あなたのメール';
