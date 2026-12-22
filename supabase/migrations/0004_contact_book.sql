-- VisitFlow 0004：聯絡人資料、跨年度沿用、Data API 權限
BEGIN;
ALTER TABLE public.school_contacts ADD COLUMN IF NOT EXISTS line_name text;
ALTER TABLE public.company_contacts ADD COLUMN IF NOT EXISTS line_name text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS contact_note text;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.projects, public.schools, public.companies,
 public.engagements, public.visit_days, public.visit_lunches TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments, public.school_contacts,
 public.company_contacts, public.visit_company_stops, public.visit_school_participants,
 public.itinerary_items, public.visit_day_attendees TO authenticated;
GRANT SELECT, INSERT ON public.contact_logs TO authenticated;
GRANT SELECT ON public.v_workbench_cases, public.v_project_counts, public.v_visit_day_alerts TO authenticated;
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
      insert into schools(name, level, county, region_tag, note)
      values (v_sname, coalesce(nullif(p#>>'{school,level}', ''), '其他'), v_county, left(v_county, 2), nullif(trim(p#>>'{school,note}'), ''))
      returning id into v_school;
      v_new_school := true;
    elsif nullif(trim(p#>>'{school,note}'), '') is not null then
      update schools set note = trim(p#>>'{school,note}') where id = v_school;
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
        insert into school_contacts(school_id, name, title, phone, email, line_name, note)
        values (v_school, v_tname, nullif(p#>>'{teacher,title}', ''), nullif(p#>>'{teacher,phone}', ''), nullif(p#>>'{teacher,email}', ''), nullif(p#>>'{teacher,line_name}', ''), nullif(p#>>'{teacher,note}', ''))
        returning id into v_sc;
      else
        update school_contacts set title = coalesce(nullif(p#>>'{teacher,title}', ''), title),
          phone = coalesce(nullif(p#>>'{teacher,phone}', ''), phone),
          email = coalesce(nullif(p#>>'{teacher,email}', ''), email),
          line_name = coalesce(nullif(p#>>'{teacher,line_name}', ''), line_name),
          note = coalesce(nullif(p#>>'{teacher,note}', ''), note) where id = v_sc;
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
        insert into companies(legal_name, contact_note) values (v_name, nullif(trim(r->>'company_note'), '')) returning id into v_co;
        v_new_cos := v_new_cos + 1;
      elsif nullif(trim(r->>'company_note'), '') is not null then
        update companies set contact_note = trim(r->>'company_note') where id = v_co;
      end if;
      v_cname := trim(coalesce(r->>'contact_name', ''));
      if v_cname <> '' then
        select id into v_cc from company_contacts where company_id = v_co and name = v_cname;
        if v_cc is null then
          insert into company_contacts(company_id, name, phone, email, line_name, note, title)
          values (v_co, v_cname, nullif(r->>'contact_phone', ''), nullif(r->>'contact_email', ''), nullif(r->>'contact_line', ''), nullif(r->>'contact_note', ''), nullif(r->>'contact_title', '')) returning id into v_cc;
        else
          update company_contacts set phone = coalesce(nullif(r->>'contact_phone', ''), phone),
            email = coalesce(nullif(r->>'contact_email', ''), email),
            line_name = coalesce(nullif(r->>'contact_line', ''), line_name),
            note = coalesce(nullif(r->>'contact_note', ''), note),
            title = coalesce(nullif(r->>'contact_title', ''), title) where id = v_cc;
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

GRANT EXECUTE ON FUNCTION public.save_engagement(jsonb),
 public.assign_visit_day(uuid[], uuid, text, date), public.confirm_visit_day(uuid),
 public.set_visit_day_status(uuid, text, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
