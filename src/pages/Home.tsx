import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/ctx'
import { BUS, BUS_LABEL, CHANNELS, CLOSE_REASONS, DAY_STATUS_LABEL, STATUS, STATUS_LABEL, WAIT_LABEL } from '../lib/labels'
import { addDays, dueState, fmtDate, todayISO } from '../lib/dates'
import { Empty, Field, Opts, Tag, nz, numOrNull, run, toast, useLoad } from '../components/ui'
import NewEngagementForm from '../components/NewEngagementForm'
import { PRE_CONFIRM, executingDays, isDueNow, negotiatingCases, sortByDue, type Row } from '../lib/workbench'
import { engagementsDocBody, exportDocx } from '../lib/docx'

const ENG_SELECT = '*, companies(legal_name), schools(name), departments(name), school_contacts(name,phone,email,line_name,note), company_contacts(name,phone,email,line_name,note), visit_days(id,title,status,confirmed_date,tentative_date)'
const DAY_SELECT = '*, visit_company_stops(id, companies(legal_name)), visit_school_participants(id, schools(name), departments(name)), visit_lunches(*)'

export default function Home() {
  const { project, roc, go } = useApp()
  const [tab, setTab] = useState<'neg' | 'exe'>('neg')
  const [wait, setWait] = useState(''); const [q, setQ] = useState(''); const [adding, setAdding] = useState(false)
  const pid = project!.id
  const data = useLoad(async () => {
    const [e, d, a, c] = await Promise.all([
      supabase.from('engagements').select(ENG_SELECT).eq('project_id', pid).is('closed_at', null),
      supabase.from('visit_days').select(DAY_SELECT).eq('project_id', pid).not('status', 'in', '("closed","cancelled")').order('confirmed_date', { nullsFirst: false }),
      supabase.from('v_visit_day_alerts').select('*').eq('project_id', pid),
      supabase.from('v_project_counts').select('*').eq('project_id', pid).maybeSingle(),
    ])
    return { eng: (e.data ?? []) as Row[], days: (d.data ?? []) as Row[], alerts: (a.data ?? []) as Row[], counts: c.data as Row | null }
  }, [pid])
  const d = data.data
  const hit = (r: Row) => !q || JSON.stringify(r).includes(q)
  const neg = useMemo(() => negotiatingCases(d?.eng ?? []), [d])
  const exe = useMemo(() => executingDays(d?.days ?? []), [d])
  const negShown = sortByDue(neg.filter(hit).filter(e => !wait || e.waiting_on === wait))
  const exeShown = exe.filter(hit)
  const dueNow = neg.filter(isDueNow).length
  const awaiting = exe.filter(x => x.status === 'awaiting_results').length
  const alertOf = (id: string) => (d?.alerts.find(a => a.visit_day_id === id)?.open_items ?? []) as string[]
  const cm = d?.counts

  return (
    <main>
      <h1>工作首頁</h1>
      <p className="sub">{project!.name}・今天是 {fmtDate(todayISO(), roc)}
        {cm && cm.count_mode !== 'none' && `・${cm.count_mode === 'visit_day' ? '已確認參訪日' : '已確認企業項次'} ${cm.count_mode === 'visit_day' ? cm.visit_days_confirmed : cm.company_stops_confirmed}${cm.target_count ? ` / 目標 ${cm.target_count}` : ''}`}</p>
      <div className="bar">
        <input placeholder="搜尋企業、學校、下一步" value={q} onChange={e => setQ(e.target.value)} aria-label="搜尋" />
        <button className="btn p" onClick={() => setAdding(true)}>＋ 新增接洽</button>
        <button className="btn" onClick={() => exportDocx('接洽清單', engagementsDocBody(negShown, roc))}>下載接洽清單</button>
      </div>
      {adding && <NewEngagementForm onCancel={() => setAdding(false)} onDone={() => { setAdding(false); setTab('neg'); data.reload() }} />}
      <div className="kpis">
        <button className="kpi" onClick={() => { setTab('neg'); setWait('') }}><b>{neg.length}</b><span>接洽中</span></button>
        <button className="kpi warn" onClick={() => { setTab('neg'); setWait('') }}><b>{dueNow}</b><span>今日到期或逾期</span></button>
        <button className="kpi" onClick={() => setTab('exe')}><b>{exe.length}</b><span>執行中（參訪日）</span></button>
        <button className="kpi" onClick={() => setTab('exe')}><b>{awaiting}</b><span>待登錄成果</span></button>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'neg'} className={`tab ${tab === 'neg' ? 'on' : ''}`} onClick={() => setTab('neg')}>接洽中 {neg.length}</button>
        <button role="tab" aria-selected={tab === 'exe'} className={`tab ${tab === 'exe' ? 'on' : ''}`} onClick={() => setTab('exe')}>執行中 {exe.length}</button>
      </div>
      {data.loading && !d && <Empty>載入中…</Empty>}
      {tab === 'neg' && d && <>
        <div className="chips">{[['', '全部'], ['me', '待我處理'], ['company', '待企業回覆'], ['school', '待校方回覆']].map(([k, v]) =>
          <button key={k} className={`chip ${wait === k ? 'on' : ''}`} onClick={() => setWait(k)}>{v}</button>)}</div>
        {negShown.map(e => <EngagementCard key={e.id} e={e} days={d.days.filter(x => PRE_CONFIRM.includes(x.status))} onChange={data.reload} />)}
        {!negShown.length && <Empty>沒有符合的接洽。按「＋ 新增接洽」開始，或調整搜尋與篩選。</Empty>}
      </>}
      {tab === 'exe' && d && <>
        {exeShown.map(x => {
          const date = x.confirmed_date; const due = dueState(date)
          const open = alertOf(x.id)
          return <div className="card" key={x.id}>
            <div className="row"><div><b>{x.title}</b>
              <div className="meta">日期：<b>{fmtDate(date, roc)}</b>　預計 <b>{x.expected_headcount ?? '未定'}</b> 人　<Tag kind={due.state === 'overdue' && ['confirmed', 'preparing'].includes(x.status) ? 'od' : undefined}>{due.label}</Tag></div></div>
              <Tag kind={x.status === 'awaiting_results' ? 'od' : 'ok'}>{DAY_STATUS_LABEL[x.status]}</Tag></div>
            <div className="meta">學校：<b>{x.visit_school_participants.map((p: Row) => p.schools?.name).join('、') || '未定'}</b></div>
            <div className="meta">企業：<b>{x.visit_company_stops.map((s: Row) => s.companies?.legal_name).join('、') || '未定'}</b>（共 {x.visit_company_stops.length} 站，只算 1 個參訪日）</div>
            <div className="meta">帶隊老師：<b>{x.leader_teacher || '未定'}</b>　集合地點：<b>{x.assembly_point || '未定'}</b>　遊覽車：<b>{BUS_LABEL[x.bus_status]}</b></div>
            {['confirmed', 'preparing'].includes(x.status) && (open.length
              ? <div className="meta">行前待辦：{open.map(o => <Tag key={o} kind="od">{o}</Tag>)}</div>
              : <div className="meta"><Tag kind="ok">行前項目都已完成</Tag></div>)}
            <div className="acts"><button className="btn p" onClick={() => go('itinerary', x.id)}>開啟行程與文件</button></div>
          </div>
        })}
        {!exeShown.length && <Empty>目前沒有執行中的參訪日。接洽排入參訪日並「正式確認」後，會出現在這裡。</Empty>}
      </>}
    </main>
  )
}

function EngagementCard({ e, days, onChange }: { e: Row; days: Row[]; onChange: () => void }) {
  const { roc } = useApp()
  const [mode, setMode] = useState<'log' | 'edit' | 'sched' | 'close' | 'hist' | null>(null)
  const due = dueState(e.next_followup_on)
  const toggle = (m: typeof mode) => setMode(mode === m ? null : m)
  const done = () => { setMode(null); onChange() }
  return (
    <div className="card">
      <div className="row"><div>
        {e.companies ? <b>{e.companies.legal_name}</b> : <Tag>尚未安排企業</Tag>}／{e.schools ? <b>{e.schools.name}{e.departments ? `・${e.departments.name}` : ''}</b> : <Tag>尚未配對學校</Tag>}
        {e.visit_days && <div className="meta">已排入：{e.visit_days.title}（{DAY_STATUS_LABEL[e.visit_days.status]}）</div>}</div>
        <div><Tag kind={due.state === 'overdue' || due.state === 'today' ? 'od' : undefined}>{due.label}</Tag><Tag>{WAIT_LABEL[e.waiting_on]}</Tag><Tag>企業：{STATUS_LABEL[e.company_status]}</Tag></div></div>
      <div className="meta">最後聯繫：<b>{e.last_contact_on ? fmtDate(e.last_contact_on, roc) : '尚無紀錄'}</b>　下次追蹤：<b>{fmtDate(e.next_followup_on, roc)}</b></div>
      {e.missing_info && <div className="meta">尚缺：<b>{e.missing_info}</b></div>}
      {e.company_contacts && <div className="meta">企業窗口：<b>{e.company_contacts.name}</b>　{[e.company_contacts.phone, e.company_contacts.email, e.company_contacts.line_name && "LINE：" + e.company_contacts.line_name, e.company_contacts.note && "備註：" + e.company_contacts.note].filter(Boolean).join("・")}</div>}
      <div className="meta">人數：學生 {e.students ?? '未定'}、師長 {e.teachers ?? '未定'}{e.school_contacts && <>　聯繫老師：<b>{e.school_contacts.name}</b>{e.school_contacts.phone && `（${e.school_contacts.phone}）`}{e.school_contacts.email && `・${e.school_contacts.email}`}{e.school_contacts.line_name && `・LINE：${e.school_contacts.line_name}`}{e.school_contacts.note && `・備註：${e.school_contacts.note}`}</>}</div>
      <div className="meta">帶隊老師：<b>{e.leader_teacher || '未定'}</b>　集合地點：<b>{e.assembly_point || '未定'}</b>　遊覽車：<b>{BUS_LABEL[e.bus_status]}</b></div>
      <div className="meta">下一步：<b>{e.next_step || '未填'}</b></div>
      <div className="acts">
        <button className="btn p" onClick={() => toggle('log')}>記錄聯繫</button>
        <button className="btn" onClick={() => toggle('edit')}>編輯</button>
        {!e.visit_days && <button className="btn" onClick={() => toggle('sched')}>排入參訪日</button>}
        <button className="btn" onClick={() => toggle('hist')}>聯繫紀錄</button>
        <button className="btn d" onClick={() => toggle('close')}>不合作／結案</button>
      </div>
      {mode === 'log' && <LogForm e={e} onDone={done} />}
      {mode === 'edit' && <EditForm e={e} onDone={done} />}
      {mode === 'sched' && <SchedForm e={e} days={days} onDone={done} />}
      {mode === 'close' && <CloseForm e={e} onDone={done} />}
      {mode === 'hist' && <History id={e.id} />}
    </div>
  )
}

function LogForm({ e, onDone }: { e: Row; onDone: () => void }) {
  const [ch, setCh] = useState('電話'); const [sum, setSum] = useState(''); const [next, setNext] = useState(addDays(todayISO(), 3)); const [wait, setWait] = useState('company')
  async function save() {
    if (!sum.trim()) { toast('請寫下這次聯繫的內容'); return }
    const ok = await run(supabase.from('contact_logs').insert({ engagement_id: e.id, channel: ch, summary: sum.trim(), next_followup_on: nz(next), contacted_at: todayISO() }))
    if (!ok) return
    const upd: Row = { last_contact_on: todayISO(), next_followup_on: nz(next), waiting_on: wait }
    if (e.company_status === 'not_contacted' && e.company_id) upd.company_status = 'asked'
    if (await run(supabase.from('engagements').update(upd).eq('id', e.id), '已記錄聯繫')) onDone()
  }
  return <div className="crow"><div className="fgrid">
    <Field label="方式"><select value={ch} onChange={x => setCh(x.target.value)}><Opts list={CHANNELS} /></select></Field>
    <Field label="下次追蹤日"><input type="date" value={next} onChange={x => setNext(x.target.value)} /></Field>
    <Field label="目前等待"><select value={wait} onChange={x => setWait(x.target.value)}><Opts list={[['company', '企業回覆'], ['school', '校方回覆'], ['me', '我處理'], ['none', '無']]} /></select></Field></div>
    <Field label="聯繫內容"><textarea rows={2} value={sum} onChange={x => setSum(x.target.value)} /></Field>
    <div className="acts"><button className="btn p" onClick={save}>儲存</button><button className="btn" onClick={onDone}>取消</button></div></div>
}

function EditForm({ e, onDone }: { e: Row; onDone: () => void }) {
  const [f, setF] = useState({ company_status: e.company_status, school_status: e.school_status, waiting_on: e.waiting_on, next_step: e.next_step ?? '', missing_info: e.missing_info ?? '', next_followup_on: e.next_followup_on ?? '',
    leader_teacher: e.leader_teacher ?? '', assembly_point: e.assembly_point ?? '', bus_status: e.bus_status, students: String(e.students ?? ''), teachers: String(e.teachers ?? '') })
  const set = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: x.target.value })
  async function save() {
    const ok = await run(supabase.from('engagements').update({ ...f, next_step: nz(f.next_step), missing_info: nz(f.missing_info), next_followup_on: nz(f.next_followup_on),
      leader_teacher: nz(f.leader_teacher), assembly_point: nz(f.assembly_point), students: numOrNull(f.students), teachers: numOrNull(f.teachers) }).eq('id', e.id), '已儲存')
    if (ok) onDone()
  }
  return <div className="crow"><div className="fgrid">
    <Field label="企業狀態"><select value={f.company_status} onChange={set('company_status')}><Opts list={STATUS} /></select></Field>
    <Field label="學校狀態"><select value={f.school_status} onChange={set('school_status')}><Opts list={STATUS} /></select></Field>
    <Field label="目前等待"><select value={f.waiting_on} onChange={set('waiting_on')}><Opts list={Object.entries(WAIT_LABEL)} /></select></Field>
    <Field label="下次追蹤日"><input type="date" value={f.next_followup_on} onChange={set('next_followup_on')} /></Field>
    <Field label="學生人數"><input type="number" min="0" value={f.students} onChange={set('students')} /></Field>
    <Field label="師長人數"><input type="number" min="0" value={f.teachers} onChange={set('teachers')} /></Field>
    <Field label="帶隊老師"><input value={f.leader_teacher} onChange={set('leader_teacher')} /></Field>
    <Field label="集合地點"><input value={f.assembly_point} onChange={set('assembly_point')} /></Field>
    <Field label="遊覽車"><select value={f.bus_status} onChange={set('bus_status')}><Opts list={BUS} /></select></Field>
    <Field label="尚缺資料"><input value={f.missing_info} onChange={set('missing_info')} /></Field>
    <Field label="下一步"><input value={f.next_step} onChange={set('next_step')} /></Field></div>
    <div className="acts"><button className="btn p" onClick={save}>儲存</button><button className="btn" onClick={onDone}>取消</button></div></div>
}

function SchedForm({ e, days, onDone }: { e: Row; days: Row[]; onDone: () => void }) {
  const [dayId, setDayId] = useState(''); const [title, setTitle] = useState(`${e.schools?.name ?? ''}參訪日`); const [date, setDate] = useState('')
  async function save() {
    const r = await run(supabase.rpc('assign_visit_day', { p_engagements: [e.id], p_visit_day: dayId || null, p_title: dayId ? null : title, p_date: dayId ? null : nz(date) }), '已排入參訪日')
    if (r) onDone()
  }
  return <div className="crow"><div className="fgrid">
    <Field label="排入"><select value={dayId} onChange={x => setDayId(x.target.value)}><option value="">＋ 建立新的參訪日</option>{days.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</select></Field>
    {!dayId && <><Field label="參訪日名稱"><input value={title} onChange={x => setTitle(x.target.value)} /></Field>
      <Field label="暫定日期（可空白）"><input type="date" value={date} onChange={x => setDate(x.target.value)} /></Field></>}</div>
    <div className="acts"><button className="btn p" onClick={save}>確定排入</button><button className="btn" onClick={onDone}>取消</button></div></div>
}

function CloseForm({ e, onDone }: { e: Row; onDone: () => void }) {
  const [reason, setReason] = useState(CLOSE_REASONS[0]); const [note, setNote] = useState('')
  async function save() {
    if (await run(supabase.from('engagements').update({ closed_at: new Date().toISOString(), close_reason: note.trim() ? `${reason}：${note.trim()}` : reason }).eq('id', e.id), '已結案，歷史紀錄保留')) onDone()
  }
  return <div className="crow"><div className="fgrid">
    <Field label="結案原因"><select value={reason} onChange={x => setReason(x.target.value)}><Opts list={CLOSE_REASONS} /></select></Field>
    <Field label="補充說明"><input value={note} onChange={x => setNote(x.target.value)} /></Field></div>
    <p className="meta">只結案這一筆接洽，同一場的其他企業不受影響。</p>
    <div className="acts"><button className="btn d" onClick={save}>確定結案</button><button className="btn" onClick={onDone}>取消</button></div></div>
}

function History({ id }: { id: string }) {
  const { roc } = useApp()
  const logs = useLoad(async () => ((await supabase.from('contact_logs').select('*').eq('engagement_id', id).order('created_at', { ascending: false })).data ?? []) as Row[], [id])
  return <div className="crow">{logs.loading ? '載入中…' : (logs.data ?? []).map(l => <div className="meta" key={l.id}><b>{fmtDate(l.contacted_at, roc)}</b>　{l.channel}　{l.summary}</div>)}
    {!logs.loading && !logs.data?.length && <span className="meta">還沒有聯繫紀錄。</span>}</div>
}
