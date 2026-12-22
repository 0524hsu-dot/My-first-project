import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/ctx'
import { ATTEND, ATTEND_LABEL, BUS, DAY_STATUS_LABEL, LUNCH_MODE, LUNCH_STATUS, NEXT_STEPS, ROLES, STATUS, STEP_BUTTON } from '../lib/labels'
import { fmtDate, fmtTime } from '../lib/dates'
import { Empty, Field, Opts, Tag, nz, numOrNull, run, toast, useLoad } from '../components/ui'
import { dayDocBody, dayTimeline, exportDocx } from '../lib/docx'
import { one, type Row } from '../lib/workbench'

const DAY_FULL = '*, visit_company_stops(*, companies(legal_name)), visit_school_participants(*, schools(name), departments(name)), itinerary_items(*), visit_lunches(*), visit_day_attendees(*)'

export default function Itinerary() {
  const { project, focusDay, roc } = useApp()
  const pid = project!.id
  const [sel, setSel] = useState<string | null>(focusDay); const [all, setAll] = useState(false)
  const data = useLoad(async () => {
    const [d, s, c] = await Promise.all([
      supabase.from('visit_days').select(DAY_FULL).eq('project_id', pid).order('confirmed_date', { nullsFirst: false }),
      supabase.from('schools').select('id,name,departments(id,name)').is('archived_at', null).order('name'),
      supabase.from('companies').select('id,legal_name').is('archived_at', null).order('legal_name'),
    ])
    return { days: (d.data ?? []) as Row[], schools: (s.data ?? []) as Row[], companies: (c.data ?? []) as Row[] }
  }, [pid])
  const days = (data.data?.days ?? []).filter(d => all || !['closed', 'cancelled'].includes(d.status) || d.id === sel)
  const day = days.find(d => d.id === sel) ?? days[0]
  return (
    <main>
      <h1>參訪行程</h1>
      <p className="sub">參訪日的基本資料、企業與學校、行程、午餐與出席人員都在這裡，可下載成 Word。</p>
      <div className="bar">
        <select aria-label="選擇參訪日" value={day?.id ?? ''} onChange={e => setSel(e.target.value)}>
          {days.map(d => <option key={d.id} value={d.id}>{d.title}（{DAY_STATUS_LABEL[d.status]}）</option>)}</select>
        <label className="meta"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} style={{ width: 'auto' }} /> 含已結案／已取消</label>
      </div>
      {data.loading && !data.data && <Empty>載入中…</Empty>}
      {!data.loading && !day && <Empty>還沒有參訪日。到工作首頁，把接洽「排入參訪日」就會出現在這裡。</Empty>}
      {day && data.data && <DayEditor key={day.id + day.updated_at + (day.itinerary_items ?? []).length} day={day} roc={roc} schools={data.data.schools} companies={data.data.companies} reload={data.reload} />}
    </main>
  )
}

function DayEditor({ day, roc, schools, companies, reload }: { day: Row; roc: boolean; schools: Row[]; companies: Row[]; reload: () => void }) {
  const [f, setF] = useState({ title: day.title ?? '', theme: day.theme ?? '', tentative_date: day.tentative_date ?? '', confirmed_date: day.confirmed_date ?? '', start_time: fmtTime(day.start_time), end_time: fmtTime(day.end_time),
    expected_headcount: String(day.expected_headcount ?? ''), actual_headcount: String(day.actual_headcount ?? ''), leader_teacher: day.leader_teacher ?? '', assembly_point: day.assembly_point ?? '', bus_status: day.bus_status, internal_notes: day.internal_notes ?? '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const [cancelling, setCancelling] = useState(false); const [reason, setReason] = useState('')
  const stops = (day.visit_company_stops ?? []) as Row[]; const parts = (day.visit_school_participants ?? []) as Row[]

  async function saveBasics() {
    const ok = await run(supabase.from('visit_days').update({ title: f.title.trim() || day.title, theme: nz(f.theme), tentative_date: nz(f.tentative_date), confirmed_date: nz(f.confirmed_date), start_time: nz(f.start_time), end_time: nz(f.end_time),
      expected_headcount: numOrNull(f.expected_headcount), actual_headcount: numOrNull(f.actual_headcount), leader_teacher: nz(f.leader_teacher), assembly_point: nz(f.assembly_point), bus_status: f.bus_status, internal_notes: nz(f.internal_notes) }).eq('id', day.id), '已儲存')
    if (ok) reload()
  }
  async function step(to: string) {
    if (to === 'cancelled' && !cancelling) { setCancelling(true); return }
    if (await run(supabase.rpc('set_visit_day_status', { p_id: day.id, p_to: to, p_reason: to === 'cancelled' ? reason : null }), `已改為「${DAY_STATUS_LABEL[to]}」`)) { setCancelling(false); reload() }
  }
  async function confirm() { if (await run(supabase.rpc('confirm_visit_day', { p_id: day.id }), '已正式確認')) reload() }

  return <>
    <div className="card">
      <div className="row"><h2>{day.title}</h2>
        <div className="acts" style={{ margin: 0 }}><Tag kind="ok">{DAY_STATUS_LABEL[day.status]}</Tag>
          <button className="btn p" onClick={() => exportDocx(day.title, dayDocBody(day, roc))}>下載 Word</button></div></div>
      <div className="acts">
        {day.status === 'date_tentative' && <button className="btn p" onClick={confirm}>正式確認</button>}
        {(NEXT_STEPS[day.status] ?? []).map(s => <button key={s} className={`btn ${s === 'cancelled' ? 'd' : ''}`} onClick={() => step(s)}>{STEP_BUTTON[s]}</button>)}
      </div>
      {day.status === 'date_tentative' && <p className="meta">正式確認需要：已填正式日期、企業與學校都已回覆且至少各有一個「已確認」。不足時會告訴您缺什麼。</p>}
      {cancelling && <div className="crow"><Field label="取消原因（必填）"><input value={reason} onChange={e => setReason(e.target.value)} /></Field>
        <div className="acts"><button className="btn d" onClick={() => step('cancelled')}>確定取消</button><button className="btn" onClick={() => setCancelling(false)}>返回</button></div></div>}
      {day.cancel_reason && day.status === 'cancelled' && <div className="meta">取消原因：<b>{day.cancel_reason}</b></div>}
      <div className="fgrid" style={{ marginTop: 10 }}>
        <Field label="名稱"><input value={f.title} onChange={set('title')} /></Field>
        <Field label="主題"><input value={f.theme} onChange={set('theme')} /></Field>
        <Field label={`暫定日期（${fmtDate(f.tentative_date, roc)}）`}><input type="date" value={f.tentative_date} onChange={set('tentative_date')} /></Field>
        <Field label={`正式日期（${fmtDate(f.confirmed_date, roc)}）`}><input type="date" value={f.confirmed_date} onChange={set('confirmed_date')} /></Field>
        <Field label="開始時間"><input type="time" value={f.start_time} onChange={set('start_time')} /></Field>
        <Field label="結束時間"><input type="time" value={f.end_time} onChange={set('end_time')} /></Field>
        <Field label="預計人數"><input type="number" min="0" value={f.expected_headcount} onChange={set('expected_headcount')} /></Field>
        <Field label="實際人數"><input type="number" min="0" value={f.actual_headcount} onChange={set('actual_headcount')} /></Field>
        <Field label="帶隊老師"><input value={f.leader_teacher} onChange={set('leader_teacher')} /></Field>
        <Field label="集合地點"><input value={f.assembly_point} onChange={set('assembly_point')} /></Field>
        <Field label="遊覽車"><select value={f.bus_status} onChange={set('bus_status')}><Opts list={BUS} /></select></Field></div>
      <Field label="內部備註（不會出現在 Word）"><textarea rows={2} value={f.internal_notes} onChange={set('internal_notes')} /></Field>
      <div className="acts"><button className="btn p" onClick={saveBasics}>儲存基本資料</button></div>
    </div>

    <div className="card"><h2>參訪企業與學校</h2>
      {stops.map(s => <div className="row crow" key={s.id}><div><b>{s.companies?.legal_name}</b></div><div className="acts" style={{ margin: 0 }}>
        <select aria-label="企業狀態" value={s.company_status} onChange={async e => { if (await run(supabase.from('visit_company_stops').update({ company_status: e.target.value }).eq('id', s.id))) reload() }}><Opts list={STATUS} /></select>
        <button className="btn d" onClick={async () => { if (await run(supabase.from('visit_company_stops').delete().eq('id', s.id))) reload() }}>移除</button></div></div>)}
      {!stops.length && <Empty>還沒有企業。</Empty>}
      <AddStop dayId={day.id} companies={companies} onDone={reload} />
      <h2 style={{ marginTop: 14 }}>參與學校</h2>
      {parts.map(p => <div className="row crow" key={p.id}><div><b>{p.schools?.name}</b>{p.departments?.name && `・${p.departments.name}`}<span className="meta">　學生 {p.students ?? '未定'}／師長 {p.teachers ?? '未定'}</span></div><div className="acts" style={{ margin: 0 }}>
        <select aria-label="學校狀態" value={p.school_status} onChange={async e => { if (await run(supabase.from('visit_school_participants').update({ school_status: e.target.value }).eq('id', p.id))) reload() }}><Opts list={STATUS} /></select>
        <button className="btn d" onClick={async () => { if (await run(supabase.from('visit_school_participants').delete().eq('id', p.id))) reload() }}>移除</button></div></div>)}
      {!parts.length && <Empty>還沒有學校。</Empty>}
      <AddPart dayId={day.id} schools={schools} onDone={reload} />
    </div>

    <Items day={day} onDone={reload} />
    <Lunch day={day} onDone={reload} />
    <Attendees day={day} onDone={reload} />
  </>
}

function AddStop({ dayId, companies, onDone }: { dayId: string; companies: Row[]; onDone: () => void }) {
  const [name, setName] = useState('')
  async function add() {
    const n = name.trim(); if (!n) return
    let c = companies.find(x => x.legal_name === n)
    if (!c) { const r = await run<Row>(supabase.from('companies').insert({ legal_name: n }).select('id,legal_name').single()); if (!r) return; c = r }
    if (await run(supabase.from('visit_company_stops').insert({ visit_day_id: dayId, company_id: c.id, company_status: 'asked' }), '已加入企業')) { setName(''); onDone() }
  }
  return <form className="add" onSubmit={e => { e.preventDefault(); add() }}><input list="dl-co" value={name} onChange={e => setName(e.target.value)} placeholder="加入企業（可輸入新企業）" />
    <datalist id="dl-co">{companies.map(c => <option key={c.id} value={c.legal_name} />)}</datalist><button className="btn">加入</button></form>
}
function AddPart({ dayId, schools, onDone }: { dayId: string; schools: Row[]; onDone: () => void }) {
  const [sid, setSid] = useState(''); const [did, setDid] = useState(''); const [st, setSt] = useState(''); const [te, setTe] = useState('')
  const depts = (schools.find(s => s.id === sid)?.departments ?? []) as Row[]
  async function add() {
    if (!sid) return
    if (await run(supabase.from('visit_school_participants').insert({ visit_day_id: dayId, school_id: sid, department_id: nz(did), students: numOrNull(st), teachers: numOrNull(te), school_status: 'asked' }), '已加入學校')) { setSid(''); setDid(''); setSt(''); setTe(''); onDone() }
  }
  return <form className="add" onSubmit={e => { e.preventDefault(); add() }}>
    <select value={sid} onChange={e => { setSid(e.target.value); setDid('') }}><option value="">選擇學校</option>{schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
    <select value={did} onChange={e => setDid(e.target.value)}><option value="">（不指定科系）</option>{depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
    <input type="number" min="0" placeholder="學生數" value={st} onChange={e => setSt(e.target.value)} /><input type="number" min="0" placeholder="師長數" value={te} onChange={e => setTe(e.target.value)} /><button className="btn">加入</button></form>
}

function Items({ day, onDone }: { day: Row; onDone: () => void }) {
  const [edit, setEdit] = useState<string | 'new' | null>(null)
  const items = (day.itinerary_items ?? []) as Row[]
  const rows = dayTimeline(day)
  return <div className="card"><h2>行程</h2>
    {rows.map((x, i) => edit === x.id ? <ItemForm key={x.id} day={day} item={items.find(i2 => i2.id === x.id)} onDone={() => { setEdit(null); onDone() }} /> :
      <div className="crow" key={x.id ?? `l${i}`}><div className="row"><div><b>{x.t}</b>　{x.x}{x.o && <>　<Tag>負責：{x.o}</Tag></>}</div>
        {x.id && <div className="acts" style={{ margin: 0 }}><button className="btn" onClick={() => setEdit(x.id!)}>編輯</button>
          <button className="btn d" onClick={async () => { if (await run(supabase.from('itinerary_items').delete().eq('id', x.id!))) onDone() }}>移除</button></div>}</div>
        {x.c && <div className="meta">內容：{x.c}</div>}{x.n && <div className="meta">備註：{x.n}</div>}{x.lunch && <div className="meta">（由下方午餐規劃自動排入）</div>}</div>)}
    {!rows.length && <Empty>還沒有行程項目。</Empty>}
    {edit === 'new' ? <ItemForm day={day} onDone={() => { setEdit(null); onDone() }} /> : <div className="acts"><button className="btn" onClick={() => setEdit('new')}>＋ 新增行程項目</button></div>}
  </div>
}
function ItemForm({ day, item, onDone }: { day: Row; item?: Row; onDone: () => void }) {
  const [f, setF] = useState({ t: fmtTime(item?.start_time), e: fmtTime(item?.end_time), title: item?.title ?? '', content: item?.content ?? '', owner: item?.owner_name ?? '', note: item?.note ?? '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  async function save() {
    if (!f.title.trim()) { toast('請填行程項目'); return }
    const row = { start_time: nz(f.t), end_time: nz(f.e), title: f.title.trim(), content: nz(f.content), owner_name: nz(f.owner), note: nz(f.note) }
    const q = item ? supabase.from('itinerary_items').update(row).eq('id', item.id) : supabase.from('itinerary_items').insert({ ...row, visit_day_id: day.id, seq: ((day.itinerary_items ?? []) as Row[]).length + 1 })
    if (await run(q, '已儲存')) onDone()
  }
  return <div className="crow"><div className="fgrid">
    <Field label="開始時間"><input type="time" value={f.t} onChange={set('t')} /></Field><Field label="結束時間"><input type="time" value={f.e} onChange={set('e')} /></Field>
    <Field label="項目"><input value={f.title} onChange={set('title')} placeholder="例：企業簡報" /></Field><Field label="內容"><input value={f.content} onChange={set('content')} /></Field>
    <Field label="負責人"><input value={f.owner} onChange={set('owner')} /></Field><Field label="備註"><input value={f.note} onChange={set('note')} /></Field></div>
    <div className="acts"><button className="btn p" onClick={save}>儲存</button><button className="btn" onClick={onDone}>取消</button></div></div>
}

function Lunch({ day, onDone }: { day: Row; onDone: () => void }) {
  const l = one<Row>(day.visit_lunches)
  const [f, setF] = useState({ mode: l?.mode ?? 'none', meal_time: fmtTime(l?.meal_time) || '12:00', venue: l?.venue ?? '', meals: String(l?.meals ?? ''), special: String(l?.special_diet_meals ?? ''), budget: String(l?.budget_per_person ?? ''), status: l?.status ?? 'todo', note: l?.note ?? '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const mismatch = f.meals && day.expected_headcount && Number(f.meals) !== day.expected_headcount
  async function save() {
    const ok = await run(supabase.from('visit_lunches').upsert({ visit_day_id: day.id, mode: f.mode, meal_time: nz(f.meal_time), venue: nz(f.venue), meals: numOrNull(f.meals), special_diet_meals: numOrNull(f.special), budget_per_person: numOrNull(f.budget), status: f.status, note: nz(f.note) }, { onConflict: 'visit_day_id' }), '已儲存午餐規劃')
    if (ok) onDone()
  }
  return <div className="card"><h2>午餐規劃 {mismatch && <Tag kind="od">份數與預計人數（{day.expected_headcount}）不同</Tag>}</h2>
    <div className="fgrid">
      <Field label="用餐方式"><select value={f.mode} onChange={set('mode')}><Opts list={LUNCH_MODE} /></select></Field>
      <Field label="用餐時間"><input type="time" value={f.meal_time} onChange={set('meal_time')} /></Field>
      <Field label="地點／店家"><input value={f.venue} onChange={set('venue')} /></Field>
      <Field label="總份數"><input type="number" min="0" value={f.meals} onChange={set('meals')} /></Field>
      <Field label="素食／特殊飲食份數"><input type="number" min="0" value={f.special} onChange={set('special')} /></Field>
      <Field label="每人預算"><input type="number" min="0" value={f.budget} onChange={set('budget')} /></Field>
      <Field label="狀態"><select value={f.status} onChange={set('status')}><Opts list={LUNCH_STATUS} /></select></Field>
      <Field label="備註"><input value={f.note} onChange={set('note')} /></Field></div>
    <div className="acts"><button className="btn p" onClick={save}>儲存午餐規劃</button></div></div>
}

function Attendees({ day, onDone }: { day: Row; onDone: () => void }) {
  const [edit, setEdit] = useState<string | 'new' | null>(null)
  const list = (day.visit_day_attendees ?? []) as Row[]
  return <div className="card"><h2>當天預計出席長官與人員</h2>
    {list.map(a => edit === a.id ? <AttForm key={a.id} day={day} a={a} onDone={() => { setEdit(null); onDone() }} /> :
      <div className="row crow" key={a.id}><div><b>{a.name}</b> <span className="meta">{a.org_title}</span> <Tag>{a.role}</Tag><Tag kind={a.attendance === 'confirmed' ? 'ok' : a.attendance === 'declined' ? 'od' : undefined}>{ATTEND_LABEL[a.attendance]}</Tag>{a.note && <div className="meta">{a.note}</div>}</div>
        <div className="acts" style={{ margin: 0 }}><button className="btn" onClick={() => setEdit(a.id)}>編輯</button>
          <button className="btn d" onClick={async () => { if (await run(supabase.from('visit_day_attendees').delete().eq('id', a.id))) onDone() }}>移除</button></div></div>)}
    {!list.length && <Empty>尚未填寫。</Empty>}
    {edit === 'new' ? <AttForm day={day} onDone={() => { setEdit(null); onDone() }} /> : <div className="acts"><button className="btn" onClick={() => setEdit('new')}>＋ 新增人員</button></div>}
  </div>
}
function AttForm({ day, a, onDone }: { day: Row; a?: Row; onDone: () => void }) {
  const [f, setF] = useState({ name: a?.name ?? '', org: a?.org_title ?? '', role: a?.role ?? '長官', att: a?.attendance ?? 'invited', note: a?.note ?? '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  async function save() {
    if (!f.name.trim()) { toast('請填姓名'); return }
    const row = { name: f.name.trim(), org_title: nz(f.org), role: f.role, attendance: f.att, note: nz(f.note) }
    const q = a ? supabase.from('visit_day_attendees').update(row).eq('id', a.id) : supabase.from('visit_day_attendees').insert({ ...row, visit_day_id: day.id })
    if (await run(q, '已儲存')) onDone()
  }
  return <div className="crow"><div className="fgrid">
    <Field label="姓名"><input value={f.name} onChange={set('name')} /></Field><Field label="單位／職稱"><input value={f.org} onChange={set('org')} /></Field>
    <Field label="角色"><select value={f.role} onChange={set('role')}><Opts list={ROLES} /></select></Field><Field label="出席狀態"><select value={f.att} onChange={set('att')}><Opts list={ATTEND} /></select></Field>
    <Field label="備註"><input value={f.note} onChange={set('note')} placeholder="例：是否致詞" /></Field></div>
    <div className="acts"><button className="btn p" onClick={save}>儲存</button><button className="btn" onClick={onDone}>取消</button></div></div>
}
