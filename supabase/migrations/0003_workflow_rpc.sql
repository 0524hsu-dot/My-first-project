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
