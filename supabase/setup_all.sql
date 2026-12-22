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
-- VisitFlow 0002：帶隊老師、集合地點、遊覽車狀態、午餐規劃、行程負責人、出席人員
-- 交通說明：學校統一有遊覽車，因此只追蹤「是否已向車行訂車」，不建車輛與費用。
-- 老師保險由學校統一準備，不在系統追蹤。

alter table engagements
  add column leader_teacher   text,
  add column assembly_point   text,
  add column bus_status       text not null default 'not_yet' check (bus_status in ('not_yet','asking','booked'));

alter table visit_days
  add column leader_teacher   text,
  add column assembly_point   text,
  add column bus_status       text not null default 'not_yet' check (bus_status in ('not_yet','asking','booked'));

-- 一個參訪日一份午餐規劃
create table visit_lunches (
  id uuid primary key default gen_random_uuid(),
  visit_day_id uuid not null unique references visit_days(id) on delete cascade,
  mode text not null default 'none' check (mode in ('none','box','restaurant','host','self')),
  meal_time time,
  venue text,
  meals int,                          -- 總份數
  special_diet_meals int,             -- 素食／特殊飲食份數
  budget_per_person numeric(8,2),
  status text not null default 'todo' check (status in ('todo','asking','ordered')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_visit_lunches_updated before update on visit_lunches
  for each row execute function set_updated_at();
alter table visit_lunches enable row level security;
create policy lunches_rw on visit_lunches for all
  using (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)))
  with check (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)));

-- 行前提醒：供首頁與文件檢核使用（只列出「還沒完成」的項目）
create view v_visit_day_alerts with (security_invoker = true) as
select v.id as visit_day_id, v.project_id, v.title, v.confirmed_date,
  array_remove(array[
    case when v.bus_status <> 'booked' then '尚未向車行訂車' end,
    case when coalesce(v.assembly_point,'') = '' then '未填集合地點' end,
    case when coalesce(v.leader_teacher,'') = '' then '未填帶隊老師' end,
    case when coalesce(l.mode,'none') = 'none' then '午餐尚未規劃'
         when l.status <> 'ordered' then '午餐尚未訂定' end,
    case when l.meals is not null and v.expected_headcount is not null
              and l.meals <> v.expected_headcount then '午餐份數與預計人數不同' end
  ], null) as open_items
from visit_days v left join visit_lunches l on l.visit_day_id = v.id
where v.status in ('confirmed','preparing') ;

-- 行程項目：加上內容、負責人、備註
alter table itinerary_items add column owner_name text;   -- content / note 已在 0001

-- 當天預計出席的長官與人員
create table visit_day_attendees (
  id uuid primary key default gen_random_uuid(),
  visit_day_id uuid not null references visit_days(id) on delete cascade,
  name text not null,
  org_title text,                     -- 單位／職稱
  role text not null default '長官' check (role in ('長官','貴賓','企業代表','學校代表','工作人員')),
  attendance text not null default 'invited' check (attendance in ('invited','confirmed','declined')),
  note text,                          -- 例：是否致詞
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_visit_day_attendees_updated before update on visit_day_attendees
  for each row execute function set_updated_at();
alter table visit_day_attendees enable row level security;
create policy attendees_rw on visit_day_attendees for all
  using (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)))
  with check (exists(select 1 from visit_days v where v.id = visit_day_id and can_access_project(v.project_id)));
-- VisitFlow 0003：工作流程函式（一次存完整接洽、排入參訪日、狀態轉換）
-- 全部為 security invoker：一律受 RLS 約束，不會繞過權限。

alter table engagements
  add column students int,
  add column teachers int,
  add column school_contact_id  uuid references school_contacts(id)  on delete set null,
  add column company_contact_id uuid references company_contacts(id) on delete set null;

alter table engagements
  add constraint engagements_company_status_chk check (company_status in
    ('not_contacted','asked','waiting','willing','need_info','info_provided',
     'date_negotiating','date_tentative','confirmed','declined','cancelled')),
  add constraint engagements_school_status_chk check (school_status in
    ('not_contacted','asked','waiting','willing','need_info','info_provided',
     'date_negotiating','date_tentative','confirmed','declined','cancelled'));

-- 一次存完整接洽：學校、科系、聯繫老師、企業、企業窗口、接洽案件
-- 已存在的不重複建立；標為「不合作」的企業只存資料，不建接洽。
create or replace function save_engagement(p jsonb) returns jsonb
language plpgsql security invoker as $$
declare
  v_project uuid := (p->>'project_id')::uuid;
  v_county text; v_school uuid; v_dept uuid; v_sc uuid; v_co uuid; v_cc uuid;
  r jsonb; v_name text; v_status text; v_cname text;
  v_new_school boolean := false; v_new_cos int := 0; v_ids uuid[] := '{}'; v_eid uuid;
  v_sname text := trim(coalesce(p#>>'{school,name}', ''));
  v_dname text := trim(coalesce(p->>'dept', ''));
  v_tname text := trim(coalesce(p#>>'{teacher,name}', ''));
  v_rows jsonb := coalesce(p->'rows', '[]'::jsonb);
begin
  if v_project is null or not can_access_project(v_project) then
    raise exception '沒有此專案的權限';
  end if;
  select county into v_county from projects where id = v_project;

  if v_sname <> '' then
    select id into v_school from schools where name = v_sname;
    if v_school is null then
      insert into schools(name, level, county, region_tag)
      values (v_sname, coalesce(nullif(p#>>'{school,level}', ''), '其他'), v_county, left(v_county, 2))
      returning id into v_school;
      v_new_school := true;
    end if;
    if v_dname <> '' then
      select id into v_dept from departments where school_id = v_school and name = v_dname;
      if v_dept is null then
        insert into departments(school_id, name) values (v_school, v_dname) returning id into v_dept;
      end if;
    end if;
    if v_tname <> '' then
      select id into v_sc from school_contacts where school_id = v_school and name = v_tname;
      if v_sc is null then
        insert into school_contacts(school_id, name, title, phone, email)
        values (v_school, v_tname, nullif(p#>>'{teacher,title}', ''), nullif(p#>>'{teacher,phone}', ''), nullif(p#>>'{teacher,email}', ''))
        returning id into v_sc;
      else
        update school_contacts set title = coalesce(nullif(p#>>'{teacher,title}', ''), title),
          phone = coalesce(nullif(p#>>'{teacher,phone}', ''), phone),
          email = coalesce(nullif(p#>>'{teacher,email}', ''), email) where id = v_sc;
      end if;
    end if;
  end if;

  -- 沒有填任何企業：仍建立一筆只有學校的接洽
  if not exists (select 1 from jsonb_array_elements(v_rows) x where trim(coalesce(x->>'company', '')) <> '') then
    v_rows := jsonb_build_array(jsonb_build_object('company', '', 'status', 'not_contacted'));
  end if;

  for r in select * from jsonb_array_elements(v_rows) loop
    v_name := trim(coalesce(r->>'company', ''));
    v_status := coalesce(nullif(r->>'status', ''), 'not_contacted');
    v_co := null; v_cc := null;
    if v_name <> '' then
      select id into v_co from companies where legal_name = v_name or short_name = v_name limit 1;
      if v_co is null then
        insert into companies(legal_name) values (v_name) returning id into v_co;
        v_new_cos := v_new_cos + 1;
      end if;
      v_cname := trim(coalesce(r->>'contact_name', ''));
      if v_cname <> '' then
        select id into v_cc from company_contacts where company_id = v_co and name = v_cname;
        if v_cc is null then
          insert into company_contacts(company_id, name, phone, email)
          values (v_co, v_cname, nullif(r->>'contact_phone', ''), nullif(r->>'contact_email', '')) returning id into v_cc;
        else
          update company_contacts set phone = coalesce(nullif(r->>'contact_phone', ''), phone),
            email = coalesce(nullif(r->>'contact_email', ''), email) where id = v_cc;
        end if;
      end if;
    end if;
    continue when v_status = 'declined';

    insert into engagements(project_id, company_id, school_id, department_id, students, teachers,
        school_contact_id, company_contact_id, company_status, school_status, waiting_on,
        last_contact_on, next_followup_on, leader_teacher, assembly_point, bus_status, next_step)
    values (v_project, v_co, v_school, v_dept,
        nullif(p->>'students', '')::int, nullif(p->>'teachers', '')::int, v_sc, v_cc,
        v_status, coalesce(nullif(p->>'school_status', ''), 'not_contacted'),
        case when v_status in ('asked', 'date_negotiating', 'date_tentative') then 'company' else 'me' end,
        case when v_status <> 'not_contacted' then current_date end,
        coalesce(nullif(p->>'next_followup_on', '')::date,
                 case when v_status = 'not_contacted' then current_date else current_date + 3 end),
        nullif(p->>'leader_teacher', ''), nullif(p->>'assembly_point', ''),
        coalesce(nullif(p->>'bus_status', ''), 'not_yet'), '依聯繫狀態追蹤')
    returning id into v_eid;
    v_ids := v_ids || v_eid;
  end loop;

  return jsonb_build_object('engagement_ids', to_jsonb(v_ids), 'new_school', v_new_school, 'new_companies', v_new_cos);
end $$;

-- 把接洽排入參訪日（指定既有參訪日，或建立新的）；同時建立企業站與學校參與
create or replace function assign_visit_day(
  p_engagements uuid[], p_visit_day uuid default null, p_title text default null, p_date date default null
) returns uuid language plpgsql security invoker as $$
declare v_project uuid; v_day uuid := p_visit_day; e engagements; v_first engagements; v_cnt int; v_head int;
begin
  select count(distinct project_id), min(project_id::text)::uuid into v_cnt, v_project
    from engagements where id = any(p_engagements);
  if v_cnt is null or v_cnt = 0 then raise exception '找不到接洽'; end if;
  if v_cnt > 1 then raise exception '只能把同一專案的接洽排進同一個參訪日'; end if;
  if not can_access_project(v_project) then raise exception '沒有此專案的權限'; end if;
  select * into v_first from engagements where id = any(p_engagements) order by created_at limit 1;

  if v_day is null then
    select coalesce(sum(x), 0) into v_head from (
      select distinct on (school_id, department_id) coalesce(students, 0) + coalesce(teachers, 0) as x
      from engagements where id = any(p_engagements) order by school_id, department_id) t;
    insert into visit_days(project_id, title, status, tentative_date, leader_teacher, assembly_point, bus_status, expected_headcount)
    values (v_project, coalesce(nullif(trim(p_title), ''), '未命名參訪日'),
            case when p_date is null then 'negotiating' else 'date_tentative' end, p_date,
            v_first.leader_teacher, v_first.assembly_point, v_first.bus_status, nullif(v_head, 0))
    returning id into v_day;
  else
    if not exists (select 1 from visit_days where id = v_day and project_id = v_project) then
      raise exception '參訪日不存在或不屬於同一專案';
    end if;
  end if;

  for e in select * from engagements where id = any(p_engagements) loop
    update engagements set visit_day_id = v_day where id = e.id;
    if e.company_id is not null and not exists (select 1 from visit_company_stops where visit_day_id = v_day and company_id = e.company_id) then
      insert into visit_company_stops(visit_day_id, company_id, site_id, company_status)
      values (v_day, e.company_id, e.site_id, e.company_status);
    end if;
    if e.school_id is not null and not exists (
        select 1 from visit_school_participants where visit_day_id = v_day and school_id = e.school_id
          and department_id is not distinct from e.department_id) then
      insert into visit_school_participants(visit_day_id, school_id, department_id, school_status, students, teachers)
      values (v_day, e.school_id, e.department_id, e.school_status, e.students, e.teachers);
    end if;
  end loop;
  return v_day;
end $$;

-- 參訪日狀態轉換（正式確認請用 confirm_visit_day）
create or replace function set_visit_day_status(p_id uuid, p_to text, p_reason text default null)
returns visit_days language plpgsql security invoker as $$
declare v visit_days; ok boolean;
begin
  select * into v from visit_days where id = p_id for update;
  if not found then raise exception '找不到參訪日'; end if;
  if p_to = 'confirmed' then raise exception '請使用 confirm_visit_day() 正式確認'; end if;
  ok := case v.status
    when 'draft'            then p_to in ('negotiating', 'cancelled')
    when 'negotiating'      then p_to in ('date_tentative', 'cancelled')
    when 'date_tentative'   then p_to in ('negotiating', 'cancelled')
    when 'confirmed'        then p_to in ('preparing', 'date_tentative', 'cancelled')   -- date_tentative = 改期
    when 'preparing'        then p_to in ('executed', 'cancelled')
    when 'executed'         then p_to in ('awaiting_results')
    when 'awaiting_results' then p_to in ('closed')
    when 'cancelled'        then p_to in ('negotiating')
    else false end;
  if not ok then raise exception '不能從「%」改成「%」', v.status, p_to; end if;
  if p_to = 'cancelled' and coalesce(trim(p_reason), '') = '' then raise exception '取消請填寫原因'; end if;
  update visit_days set status = p_to,
    cancel_reason = case when p_to = 'cancelled' then p_reason else cancel_reason end
  where id = p_id returning * into v;
  return v;
end $$;
-- ===== 學校種子名單（可選；不需要可刪掉這一段） =====
-- 自動產生，請勿手改；請改 data/schools_seed.csv 後重跑 scripts/make_schools_seed.py
-- verified_at 一律留空：名單來自公開資料整理，尚未由您逐校查證。
insert into schools (name, level, ownership, county, district, address, website, region_tag, note) values
('國立中正大學', '大學', '公立', '嘉義縣', '民雄鄉', null, null, '嘉義', '待補地址與官網；來源：嘉義縣市大專院校相關新聞'),
('南華大學', '大學', '私立', '嘉義縣', '大林鎮', null, null, '嘉義', '待補地址與官網'),
('吳鳳科技大學', '科技大學', '私立', '嘉義縣', '民雄鄉', null, null, '嘉義', '正式名稱含學校財團法人字樣，待查'),
('國立嘉義大學', '大學', '公立', '嘉義市', '東區', null, null, '嘉義', '多校區（含位於嘉義縣的民雄校區）；各校區地址待補'),
('崇仁醫護管理專科學校', '專科', '私立', '嘉義縣', null, null, null, '嘉義', '專科學校，非大學；縣市以外的欄位待查，不需要可刪除'),
('國立暨南國際大學', '大學', '公立', '南投縣', '埔里鎮', null, null, '南投', '待補地址與官網'),
('南開科技大學', '科技大學', '私立', '南投縣', '草屯鎮', '南投縣草屯鎮中正路568號', 'https://www.nkut.edu.tw/', '南投', '地址與官網來自該校招生簡章'),
('國立南投高級中學', '高中', '公立', '南投縣', '南投市', null, null, '南投', '普通高中附設高職；行政區為依校名推定，待查證'),
('國立中興高級中學', '高中', '公立', '南投縣', '南投市', '南投縣南投市中學路2號', null, '南投', '地址來自國教署相關公文'),
('國立竹山高級中學', '高中', '公立', '南投縣', '竹山鎮', '南投縣竹山鎮下橫街253號', null, '南投', '綜合高中附設高職'),
('國立暨南國際大學附屬高級中學', '高中', '公立', '南投縣', '埔里鎮', null, null, '南投', '綜合高中'),
('國立仁愛高級農業職業學校', '高職', '公立', '南投縣', '仁愛鄉', null, null, '南投', '簡稱仁愛高農；行政區依校名推定，待查證'),
('國立埔里高級工業職業學校', '高職', '公立', '南投縣', '埔里鎮', '南投縣埔里鎮中山路一段435號', null, '南投', '簡稱埔里高工'),
('國立南投高級商業職業學校', '高職', '公立', '南投縣', '南投市', '南投縣南投市彰南路一段993號', null, '南投', '簡稱南投高商'),
('國立草屯商工', '高職', '公立', '南投縣', '草屯鎮', '南投縣草屯鎮芬草路二段736號', null, '南投', '全名請以學校官方為準'),
('國立水里商工', '高職', '公立', '南投縣', '水里鄉', '南投縣水里鄉南湖路2號', null, '南投', '全名請以學校官方為準'),
('私立五育高中', '高中', '私立', '南投縣', null, null, null, '南投', '行政區與地址待查'),
('私立三育高中', '高中', '私立', '南投縣', null, null, null, '南投', '行政區與地址待查'),
('私立弘明實驗高中', '高中', '私立', '南投縣', null, null, null, '南投', '行政區與地址待查'),
('私立普台高中', '高中', '私立', '南投縣', null, null, null, '南投', '行政區與地址待查'),
('南投縣同德高中', '高中', '私立', '南投縣', null, null, null, '南投', '舊名同德家商，近期文件作「南投縣同德高中」；正式校名待查'),
('南投縣立旭光高中', '完全中學', '公立', '南投縣', null, null, null, '南投', '縣立完全中學；行政區與地址待查')
on conflict (name) do nothing;
