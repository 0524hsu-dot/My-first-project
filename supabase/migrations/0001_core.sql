-- VisitFlow 0001：核心資料表、狀態守門、工作台 view、RLS
-- 設計重點：單人使用為主，但保留專案成員與角色，之後加同事不必重做。

-- ============ 共用 ============
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'planner' check (role in ('admin','planner','viewer')),
  created_at timestamptz not null default now()
);

-- 第一位登入者自動成為 admin，之後的人預設為 planner（須由 admin 邀請/啟用）
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', new.email),
          case when exists(select 1 from profiles) then 'viewer' else 'admin' end);
  return new;
end $$;

create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('admin','planner'))
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role = 'admin')
$$;

-- ============ 專案 ============
create table projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  fiscal_year int not null,                 -- 西元年；介面可轉民國
  county text,
  client_note text,                         -- 委託單位（純備註，不做機關流程）
  -- 計數口徑僅供自己統計參考；none = 不計
  count_mode text not null default 'none' check (count_mode in ('none','visit_day','company_stop')),
  target_count int,
  require_job_posting boolean not null default false,
  require_hands_on boolean not null default false,
  notes text,
  is_demo boolean not null default false,
  archived_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table project_memberships (
  project_id uuid references projects(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  role text not null default 'planner' check (role in ('planner','viewer')),
  primary key (project_id, user_id)
);

create or replace function can_access_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists(
    select 1 from project_memberships m join profiles p on p.id = m.user_id
    where m.project_id = pid and m.user_id = auth.uid() and p.role in ('admin','planner'))
$$;

-- 建立專案者自動成為成員
create or replace function add_creator_membership() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.created_by is not null then
    insert into project_memberships(project_id, user_id) values (new.id, new.created_by)
    on conflict do nothing;
  end if;
  return new;
end $$;

-- ============ 學校與科系（跨專案主檔） ============
create table schools (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  short_name text,
  level text not null check (level in ('大學','科技大學','專科','高中','高職','完全中學','綜合高中','其他')),
  ownership text check (ownership in ('公立','私立')),
  county text,
  district text,
  address text,
  website text,
  region_tag text,                          -- 例：嘉義、南投，供篩選
  status text not null default 'active' check (status in ('active','closed','merged')),
  note text,
  verified_at date,                         -- 人工查證日；空白代表尚未查證
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on schools (county, level);

create table departments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name text not null,
  field text,                               -- 學群/領域
  valid_from date,
  valid_to date,                            -- 改名或停招時填，舊專案仍保留舊名稱
  successor_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, name)
);

create table school_contacts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name text not null, title text, unit text, phone text, email text, note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============ 企業（跨專案主檔） ============
create table companies (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null,
  short_name text,
  tax_id text unique,
  website text,
  industry text,
  summary text,
  summary_source text,                      -- 簡介出處；沒有來源就不要寫成事實
  summary_checked_at date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table company_sites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null, address text, county text, district text, map_url text,
  is_visit_site boolean not null default false,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table company_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null, title text, department text, phone text, ext text, email text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table job_postings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  site_id uuid not null references company_sites(id),   -- 實際工作地點必填
  title text not null,
  employment_type text check (employment_type in ('全職','兼職','暑期工讀','實習','儲備幹部','其他')),
  related_departments text,
  min_education text,
  experience text check (experience in ('無經驗','需經驗','未揭露')),
  description text,
  source_type text check (source_type in ('104','1111','台灣就業通','企業官網','政府徵才活動','企業書面回覆','其他')),
  source_url text,
  source_excerpt text,
  checked_at date,                          -- 最後人工查核日
  status text not null default 'to_verify'
    check (status in ('to_verify','listed','company_confirmed','historical','closed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============ 接洽與參訪日 ============
create table visit_days (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  title text not null,
  theme text,
  status text not null default 'draft' check (status in
    ('draft','negotiating','date_tentative','confirmed','preparing',
     'executed','awaiting_results','closed','cancelled')),
  tentative_date date,
  confirmed_date date,
  start_time time, end_time time,
  expected_headcount int, actual_headcount int,
  has_hands_on text not null default 'unknown' check (has_hands_on in ('yes','no','unknown')),
  internal_notes text,
  cancel_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on visit_days (project_id, status);

create table visit_company_stops (
  id uuid primary key default gen_random_uuid(),
  visit_day_id uuid not null references visit_days(id) on delete cascade,
  company_id uuid not null references companies(id),
  site_id uuid references company_sites(id),
  company_status text not null default 'asked' check (company_status in
    ('not_contacted','asked','waiting','willing','need_info','info_provided',
     'date_negotiating','date_tentative','confirmed','declined','cancelled')),
  start_time time, end_time time,
  capacity int,
  content text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table visit_school_participants (
  id uuid primary key default gen_random_uuid(),
  visit_day_id uuid not null references visit_days(id) on delete cascade,
  school_id uuid not null references schools(id),
  department_id uuid references departments(id),
  school_status text not null default 'asked' check (school_status in
    ('not_contacted','asked','waiting','willing','need_info','info_provided',
     'date_negotiating','date_tentative','confirmed','declined','cancelled')),
  students int, teachers int, staff int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table itinerary_items (
  id uuid primary key default gen_random_uuid(),
  visit_day_id uuid not null references visit_days(id) on delete cascade,
  seq int not null,
  start_time time, end_time time,
  title text not null, location text, content text, note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on itinerary_items (visit_day_id, seq);

create table engagements (                  -- 接洽案件：尚未有正式參訪日也能追蹤
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  company_id uuid references companies(id),
  site_id uuid references company_sites(id),
  school_id uuid references schools(id),
  department_id uuid references departments(id),
  visit_day_id uuid references visit_days(id),
  owner_id uuid default auth.uid() references profiles(id),
  company_status text not null default 'not_contacted',
  school_status text not null default 'not_contacted',
  waiting_on text not null default 'me' check (waiting_on in ('me','company','school','none')),
  last_contact_on date,
  next_followup_on date,                    -- 空白 = 未設定，介面會顯示「未設定」
  missing_info text,
  next_step text,
  closed_at timestamptz,
  close_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on engagements (project_id, closed_at, next_followup_on);

create table contact_logs (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references engagements(id) on delete cascade,
  channel text check (channel in ('電話','Email','LINE','面談','表單回覆','其他')),
  contacted_at date not null default current_date,
  summary text not null,
  next_followup_on date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ============ 文件快照 ============
create table documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  visit_day_id uuid references visit_days(id),
  doc_type text not null,                   -- 例：單場規劃表、企畫書、邀約函
  title text not null,
  version int not null default 1,
  status text not null default 'draft' check (status in ('draft','final')),
  snapshot jsonb not null,                  -- 產生當下的資料；Word 與 PDF 都由此產生
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, visit_day_id, doc_type, version)
);

create or replace function freeze_final_document() returns trigger language plpgsql as $$
begin
  if old.status = 'final' and (new.snapshot is distinct from old.snapshot
     or new.status <> 'final' or new.version <> old.version) then
    raise exception '已定稿的文件版本不可修改，請建立新版本';
  end if;
  return new;
end $$;

-- ============ 正式確認守門 ============
create or replace function guard_visit_day_status() returns trigger language plpgsql as $$
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed'
     and coalesce(current_setting('app.via_confirm', true), '') <> 'on' then
    raise exception '請使用 confirm_visit_day() 正式確認，不可直接修改狀態';
  end if;
  return new;
end $$;

create or replace function confirm_visit_day(p_id uuid) returns visit_days
language plpgsql security invoker as $$
declare v visit_days; missing text[] := '{}';
begin
  select * into v from visit_days where id = p_id for update;
  if not found then raise exception '找不到參訪日'; end if;
  if v.confirmed_date is null then missing := array_append(missing, '尚未填正式日期'); end if;
  if not exists(select 1 from visit_company_stops where visit_day_id = p_id and company_status = 'confirmed') then
    missing := array_append(missing, '沒有已確認的企業'); end if;
  if exists(select 1 from visit_company_stops where visit_day_id = p_id
            and company_status not in ('confirmed','declined','cancelled')) then
    missing := array_append(missing, '仍有企業未回覆確認'); end if;
  if not exists(select 1 from visit_school_participants where visit_day_id = p_id and school_status = 'confirmed') then
    missing := array_append(missing, '沒有已確認的學校'); end if;
  if exists(select 1 from visit_school_participants where visit_day_id = p_id
            and school_status not in ('confirmed','declined','cancelled')) then
    missing := array_append(missing, '仍有學校未回覆確認'); end if;
  if array_length(missing, 1) is not null then
    raise exception '無法正式確認：%', array_to_string(missing, '、');
  end if;
  perform set_config('app.via_confirm', 'on', true);
  update visit_days set status = 'confirmed' where id = p_id returning * into v;
  return v;
end $$;

-- ============ 工作台 view（首頁數字、列表、日曆共用同一來源） ============
-- 接洽中：尚未正式確認的接洽（一筆接洽一列）
-- 執行中：已正式確認以後的參訪日（一個參訪日一列，不因多家企業重複計數）
create view v_workbench_cases with (security_invoker = true) as
select 'negotiating'::text as lane, 'engagement'::text as kind, e.id as case_id,
       e.project_id, e.visit_day_id, e.owner_id,
       e.waiting_on, e.next_followup_on as due_on, e.last_contact_on,
       e.missing_info, e.next_step,
       case when e.next_followup_on is null then 'unset'
            when e.next_followup_on < current_date then 'overdue'
            when e.next_followup_on = current_date then 'today'
            else 'upcoming' end as due_state
from engagements e
left join visit_days v on v.id = e.visit_day_id
where e.closed_at is null
  and (v.id is null or v.status in ('draft','negotiating','date_tentative'))
union all
select 'executing', 'visit_day', v.id, v.project_id, v.id, v.created_by,
       'me', v.confirmed_date, null, null, null,
       case when v.confirmed_date is null then 'unset'
            when v.confirmed_date < current_date and v.status in ('confirmed','preparing') then 'overdue'
            when v.confirmed_date = current_date then 'today'
            else 'upcoming' end
from visit_days v
where v.status in ('confirmed','preparing','executed','awaiting_results');

-- 統計口徑：同時給日數與企業項次，由專案 count_mode 決定「主要口徑」
create view v_project_counts with (security_invoker = true) as
select p.id as project_id, p.name, p.count_mode, p.target_count,
  (select count(*) from visit_days v where v.project_id = p.id
     and v.status in ('confirmed','preparing','executed','awaiting_results','closed')) as visit_days_confirmed,
  (select count(*) from visit_days v where v.project_id = p.id and v.status in ('executed','awaiting_results','closed')) as visit_days_executed,
  (select count(*) from visit_company_stops s join visit_days v on v.id = s.visit_day_id
     where v.project_id = p.id and s.company_status = 'confirmed'
       and v.status in ('confirmed','preparing','executed','awaiting_results','closed')) as company_stops_confirmed
from projects p;

-- ============ 觸發器 ============
do $$
declare t text;
begin
  foreach t in array array['projects','schools','departments','school_contacts','companies','company_sites',
    'company_contacts','job_postings','visit_days','visit_company_stops','visit_school_participants',
    'itinerary_items','engagements','documents'] loop
    execute format('create trigger trg_%1$s_updated before update on %1$s for each row execute function set_updated_at()', t);
  end loop;
end $$;
create trigger trg_visit_days_guard before update on visit_days for each row execute function guard_visit_day_status();
create trigger trg_documents_freeze before update on documents for each row execute function freeze_final_document();
create trigger trg_projects_member after insert on projects for each row execute function add_creator_membership();

-- ============ RLS ============
do $$
declare t text;
begin
  foreach t in array array['profiles','projects','project_memberships','schools','departments','school_contacts',
    'companies','company_sites','company_contacts','job_postings','visit_days','visit_company_stops',
    'visit_school_participants','itinerary_items','engagements','contact_logs','documents'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

create policy profiles_self on profiles for select using (id = auth.uid() or is_admin());
create policy profiles_admin_write on profiles for all using (is_admin()) with check (is_admin());

create policy projects_rw on projects for all using (can_access_project(id)) with check (is_staff());
create policy memberships_admin on project_memberships for all using (is_admin()) with check (is_admin());
create policy memberships_self on project_memberships for select using (user_id = auth.uid());

-- 跨專案主檔：承辦與管理員可讀寫，viewer 唯讀
do $$
declare t text;
begin
  foreach t in array array['schools','departments','school_contacts','companies','company_sites',
                           'company_contacts','job_postings'] loop
    execute format('create policy %1$s_read on %1$s for select using (is_staff() or exists(select 1 from profiles where id = auth.uid()))', t);
    execute format('create policy %1$s_write on %1$s for all using (is_staff()) with check (is_staff())', t);
  end loop;
end $$;

-- 專案資料：必須是該專案成員
create policy visit_days_rw on visit_days for all using (can_access_project(project_id)) with check (can_access_project(project_id));
create policy engagements_rw on engagements for all using (can_access_project(project_id)) with check (can_access_project(project_id));
create policy documents_rw on documents for all using (can_access_project(project_id)) with check (can_access_project(project_id));

create policy stops_rw on visit_company_stops for all
  using (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)))
  with check (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)));
create policy participants_rw on visit_school_participants for all
  using (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)))
  with check (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)));
create policy itinerary_rw on itinerary_items for all
  using (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)))
  with check (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)));
create policy contact_logs_rw on contact_logs for all
  using (exists(select 1 from engagements e where e.id = engagement_id and can_access_project(e.project_id)))
  with check (exists(select 1 from engagements e where e.id = engagement_id and can_access_project(e.project_id)));

-- 新使用者自動建立 profile（Supabase 的 auth.users 上可直接建立觸發器）
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
