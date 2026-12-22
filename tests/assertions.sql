\set ON_ERROR_STOP on
-- 小工具：以某使用者身分執行、並檢查結果
create or replace function t_assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not cond then raise exception 'FAIL: %', msg; end if; raise notice 'ok  - %', msg; end $$;

insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','owner@example.com'),   -- 第一位 → admin
 ('00000000-0000-0000-0000-00000000000b','other@example.com');   -- 之後 → viewer
select t_assert((select role from profiles where id='00000000-0000-0000-0000-00000000000a')='admin','第一位使用者自動成為 admin');
select t_assert((select role from profiles where id='00000000-0000-0000-0000-00000000000b')='viewer','後續使用者預設為 viewer');
select t_assert((select count(*) from schools)=22,'學校種子資料已載入 22 筆');
select t_assert((select count(*) from schools where verified_at is not null)=0,'種子學校一律未標示已查證');

-- 升級 B 為 planner，但不是任何專案成員
update profiles set role='planner' where id='00000000-0000-0000-0000-00000000000b';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into projects(name,fiscal_year,county,count_mode) values ('嘉義116年度 DEMO',2027,'嘉義縣','visit_day');
insert into projects(name,fiscal_year,county,count_mode) values ('南投116年度 DEMO',2027,'南投縣','company_stop');
select t_assert((select count(*) from projects)=2,'owner 看得到自己的兩個專案');

-- 建立公司與參訪日
insert into companies(legal_name) values ('示範企業A股份有限公司');
insert into company_sites(company_id,name) select id,'示範廠區' from companies;
insert into visit_days(project_id,title) select id,'嘉義DEMO參訪日' from projects where name like '嘉義%';

-- 專案隔離：B 看不到 A 的專案資料
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t_assert((select count(*) from projects)=0,'非成員看不到任何專案');
select t_assert((select count(*) from visit_days)=0,'非成員看不到參訪日');
select t_assert((select count(*) from schools)=22,'承辦可讀跨專案學校主檔');

-- viewer 角色不能寫主檔
reset role; update profiles set role='viewer' where id='00000000-0000-0000-0000-00000000000b';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  begin insert into schools(name,level) values ('不該寫入','高中'); raise exception 'FAIL: viewer 竟然能寫入學校';
  exception when insufficient_privilege or others then
    if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok  - viewer 無法寫入主檔';
  end;
end $$;

-- 正式確認守門
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ declare vid uuid; begin
  select id into vid from visit_days limit 1;
  begin update visit_days set status='confirmed' where id=vid; raise exception 'FAIL: 直接改狀態成功';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok  - 不可直接把狀態改成 confirmed'; end;
  begin perform confirm_visit_day(vid); raise exception 'FAIL: 缺資料卻能確認';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    if sqlerrm not like '無法正式確認：%尚未填正式日期%沒有已確認的企業%沒有已確認的學校%' then
      raise exception 'FAIL: 錯誤訊息不符預期：%', sqlerrm; end if;
    raise notice 'ok  - 缺資料時拒絕確認（%）', sqlerrm; end;
end $$;

-- 補齊後可確認
do $$ declare vid uuid; begin
  select id into vid from visit_days limit 1;
  update visit_days set confirmed_date = date '2027-03-10' where id=vid;
  insert into visit_company_stops(visit_day_id,company_id,company_status) select vid,id,'confirmed' from companies;
  insert into visit_school_participants(visit_day_id,school_id,school_status) select vid,id,'confirmed' from schools where name='國立中正大學';
  perform confirm_visit_day(vid);
  perform t_assert((select status from visit_days where id=vid)='confirmed','條件齊備後可正式確認');
end $$;

-- 工作台：確認後的參訪日在「執行中」且只算一次（即使有多筆接洽）
insert into engagements(project_id,visit_day_id,company_id)
  select project_id,id,(select id from companies) from visit_days;
insert into engagements(project_id,visit_day_id,company_id)
  select project_id,id,(select id from companies) from visit_days;
insert into engagements(project_id,company_id,next_followup_on)
  select id,(select id from companies),current_date-1 from projects where name like '南投%';
select t_assert((select count(*) from v_workbench_cases where lane='executing')=1,'執行中：同一參訪日不因多筆接洽重複計數');
select t_assert((select count(*) from v_workbench_cases where lane='negotiating')=1,'接洽中：只含尚未確認的接洽（無參訪日的接洽也在內）');
select t_assert((select due_state from v_workbench_cases where lane='negotiating')='overdue','逾期的接洽標為 overdue');
select t_assert((select visit_days_confirmed from v_project_counts where name like '嘉義%')=1,'統計：嘉義已確認參訪日 1');
select t_assert((select company_stops_confirmed from v_project_counts where name like '嘉義%')=1,'統計：嘉義已確認企業項次 1');

-- 文件定稿後不可改
insert into documents(project_id,doc_type,title,snapshot,status)
  select id,'單場規劃表','測試','{"a":1}','final' from projects where name like '嘉義%';
do $$ begin
  begin update documents set snapshot='{"a":2}'; raise exception 'FAIL: 定稿文件被修改';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok  - 定稿文件不可修改'; end;
end $$;

-- ===== 0002：交通、保險、午餐 =====
reset role;
select t_assert((select bus_status from visit_days limit 1)='not_yet','新參訪日預設尚未訂車');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update visit_days set expected_headcount=30 where title like '嘉義%';
insert into visit_lunches(visit_day_id,mode,meals,status) select id,'box',32,'asking' from visit_days where title like '嘉義%';
select t_assert((select count(*) from v_visit_day_alerts)=1,'提醒 view 列出已確認的參訪日');
select t_assert((select '尚未向車行訂車' = any(open_items) from v_visit_day_alerts),'提醒：尚未訂車');
select t_assert((select '午餐份數與預計人數不同' = any(open_items) from v_visit_day_alerts),'提醒：午餐份數與人數不同');
select t_assert((select '午餐尚未訂定' = any(open_items) from v_visit_day_alerts),'提醒：午餐未訂定');
update visit_days set bus_status='booked',leader_teacher='王老師',assembly_point='校門口' where title like '嘉義%';
update visit_lunches set meals=30,status='ordered';
select t_assert((select cardinality(open_items) from v_visit_day_alerts)=0,'全部完成後無待辦提醒');
do $$ begin
  begin insert into visit_lunches(visit_day_id) select id from visit_days where title like '嘉義%'; raise exception 'FAIL: 同一參訪日出現兩份午餐';
  exception when unique_violation then raise notice 'ok  - 一個參訪日只能有一份午餐規劃'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t_assert((select count(*) from visit_lunches)=0,'非專案成員看不到午餐規劃');

-- ===== 行程負責人與出席人員 =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into itinerary_items(visit_day_id,seq,start_time,title,content,owner_name,note)
  select id,1,'09:40','企業參訪','公司簡介與廠區導覽','企業窗口','請穿包鞋' from visit_days where title like '嘉義%';
select t_assert((select owner_name from itinerary_items)='企業窗口','行程項目可記負責人、內容與備註');
insert into visit_day_attendees(visit_day_id,name,org_title,role,note)
  select id,'林主任','示範機關・主任','長官','需確認是否致詞' from visit_days where title like '嘉義%';
select t_assert((select attendance from visit_day_attendees)='invited','出席人員預設為邀請中');
do $$ begin
  begin insert into visit_day_attendees(visit_day_id,name,role) select id,'X','不存在的角色' from visit_days limit 1; raise exception 'FAIL: 接受了不合法角色';
  exception when check_violation then raise notice 'ok  - 出席人員角色受限制'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t_assert((select count(*) from visit_day_attendees)=0,'非專案成員看不到出席人員');

-- ===== 0003：工作流程函式 =====
reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table res(j jsonb);
grant all on res to authenticated;
insert into res select save_engagement(jsonb_build_object(
  'project_id',(select id from projects where name like '南投%'),
  'school', jsonb_build_object('name','全新示範高中'), 'dept','資訊科', 'students','30','teachers','2',
  'teacher', jsonb_build_object('name','周老師','phone','0912','email','a@b.c'),
  'school_status','asked','leader_teacher','周老師','assembly_point','校門口','bus_status','asking',
  'rows', jsonb_build_array(
    jsonb_build_object('company','新企業甲','contact_name','林先生','contact_phone','049','status','asked'),
    jsonb_build_object('company','新企業乙','status','declined'),
    jsonb_build_object('company','示範企業A股份有限公司','status','not_contacted'))));
select t_assert((select (j->>'new_school')::boolean from res),'save_engagement：新學校被建立');
select t_assert((select (j->>'new_companies')::int from res)=2,'save_engagement：兩家新企業被建立（既有企業沿用）');
select t_assert((select jsonb_array_length(j->'engagement_ids') from res)=2,'save_engagement：不合作的企業不建接洽');
select t_assert((select count(*) from companies where legal_name in ('新企業乙'))=1,'save_engagement：不合作企業仍存進資料庫');
select t_assert((select count(*) from departments where name='資訊科')=1,'save_engagement：科系已建立');
select t_assert((select count(*) from school_contacts where name='周老師')=1,'save_engagement：聯繫老師已建立');
-- 再存一次：不應重複建立學校、科系、老師、企業
delete from res;
insert into res select save_engagement(jsonb_build_object(
  'project_id',(select id from projects where name like '南投%'),
  'school', jsonb_build_object('name','全新示範高中'), 'dept','資訊科',
  'teacher', jsonb_build_object('name','周老師'),
  'rows', jsonb_build_array(jsonb_build_object('company','新企業甲','status','willing'))));
select t_assert((select not (j->>'new_school')::boolean and (j->>'new_companies')::int=0 from res),'save_engagement：重複輸入不會重複建立');
select t_assert((select count(*) from schools where name='全新示範高中')=1,'學校只有一筆');
select t_assert((select count(*) from company_contacts where name='林先生')=1,'企業窗口只有一筆');
select t_assert((select count(*) from school_contacts where name='周老師')=1,'聯繫老師只有一筆');
-- 非成員不可寫入
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  begin perform save_engagement(jsonb_build_object('project_id',(select id from projects limit 1)));
    raise exception 'FAIL: 非成員竟能儲存接洽';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok  - 非成員無法儲存接洽（%）', sqlerrm; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
-- 排入參訪日
create temp table dres(d uuid); grant all on dres to authenticated;
insert into dres select assign_visit_day(
  (select array_agg(id) from engagements where school_id=(select id from schools where name='全新示範高中')),
  null, '南投新參訪日', date '2027-04-01');
select t_assert((select status from visit_days where id=(select d from dres))='date_tentative','assign_visit_day：有日期則為日期暫定');
select t_assert((select expected_headcount from visit_days where id=(select d from dres))=32,'assign_visit_day：預計人數為學生加師長（不重複計）');
select t_assert((select count(*) from visit_company_stops where visit_day_id=(select d from dres))=2,'assign_visit_day：建立企業站');
select t_assert((select count(*) from visit_school_participants where visit_day_id=(select d from dres))=1,'assign_visit_day：同校科只建一筆參與');
select t_assert((select leader_teacher from visit_days where id=(select d from dres))='周老師','assign_visit_day：帶入帶隊老師');
-- 狀態轉換
do $$ declare d uuid := (select d from dres); begin
  begin perform set_visit_day_status(d,'executed'); raise exception 'FAIL: 跳級轉換成功';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok  - 不能跳級改狀態（%）', sqlerrm; end;
  begin perform set_visit_day_status(d,'cancelled',''); raise exception 'FAIL: 取消未填原因';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok  - 取消必須填原因'; end;
  perform set_visit_day_status(d,'cancelled','企業臨時不便');
  perform t_assert((select status from visit_days where id=d)='cancelled','可以取消並記錄原因');
  perform set_visit_day_status(d,'negotiating');
  perform t_assert((select status from visit_days where id=d)='negotiating','取消後可重新開啟');
end $$;
