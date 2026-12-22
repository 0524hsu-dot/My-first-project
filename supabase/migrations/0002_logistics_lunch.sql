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
