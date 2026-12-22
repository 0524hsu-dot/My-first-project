-- 本機測試：以 stub 模擬 Supabase 的 auth schema。用法見 README「執行資料庫測試」。
\set ON_ERROR_STOP on
create schema if not exists auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
