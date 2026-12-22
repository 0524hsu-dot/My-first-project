import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { BUS, STATUS } from '../lib/labels'
import { Field, Opts, run, toast, useLoad } from './ui'
import { useApp } from '../lib/ctx'
import type { Row } from '../lib/workbench'

interface CRow { company: string; contact_name: string; contact_phone: string; contact_email: string; contact_line: string; contact_note: string; contact_title: string; company_note: string; status: string }
const blankRow = (): CRow => ({ company: '', contact_name: '', contact_phone: '', contact_email: '', contact_line: '', contact_note: '', contact_title: '', company_note: '', status: 'asked' })

export default function NewEngagementForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { project } = useApp()
  const names = useLoad(async () => {
    const [s, c] = await Promise.all([supabase.from('schools').select('name,note,school_contacts(*)').is('archived_at', null).order('name'), supabase.from('companies').select('legal_name,contact_note,company_contacts(*)').is('archived_at', null).order('legal_name')])
    if (s.error || c.error) throw new Error(s.error?.message ?? c.error?.message)
    return { schools: (s.data ?? []) as Row[], companies: (c.data ?? []) as Row[] }
  }, [])
  const [f, setF] = useState({ school: '', dept: '', students: '', teachers: '', tname: '', ttitle: '', tphone: '', temail: '', tline: '', tnote: '', schoolNote: '', school_status: 'asked', next: '', leader: '', meet: '', bus: 'not_yet' })
  const [rows, setRows] = useState<CRow[]>([blankRow()])
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const setRow = (i: number, k: keyof CRow, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))

  const school = names.data?.schools.find(x => x.name === f.school.trim())
  const chooseSchool = (name: string) => {
    const found = names.data?.schools.find(x => x.name === name.trim())
    setF(old => ({ ...old, school: name, schoolNote: found?.note ?? '', tname: '', ttitle: '', tphone: '', temail: '', tline: '', tnote: '' }))
  }
  const chooseTeacher = (id: string) => {
    const k = (school?.school_contacts ?? []).find((x: Row) => x.id === id)
    if (k) setF(old => ({ ...old, tname: k.name, ttitle: k.title ?? '', tphone: k.phone ?? '', temail: k.email ?? '', tline: k.line_name ?? '', tnote: k.note ?? '' }))
  }
  const chooseCompany = (i: number, name: string) => {
    const found = names.data?.companies.find(x => x.legal_name === name.trim())
    setRows(old => old.map((r, j) => j === i ? { ...blankRow(), status: r.status, company: name, company_note: found?.contact_note ?? '' } : r))
  }
  const chooseContact = (i: number, id: string) => {
    const k = (names.data?.companies.find(x => x.legal_name === rows[i].company.trim())?.company_contacts ?? []).find((x: Row) => x.id === id)
    if (k) setRows(old => old.map((r, j) => j === i ? { ...r, contact_name: k.name, contact_title: k.title ?? '', contact_phone: k.phone ?? '', contact_email: k.email ?? '', contact_line: k.line_name ?? '', contact_note: k.note ?? '' } : r))
  }
  async function save() {
    if (!project) return
    if (!f.school.trim()) { toast('請先填學校名稱'); return }
    if (!f.tname.trim() && [f.ttitle, f.tphone, f.temail, f.tline, f.tnote].some(x => x.trim())) { toast('請填聯繫老師姓名或稱呼（也可使用 LINE 名稱）'); return }
    if (rows.some(r => r.company.trim() && !r.contact_name.trim() && [r.contact_title,r.contact_phone,r.contact_email,r.contact_line,r.contact_note].some(x => x.trim()))) { toast('請填企業窗口姓名或稱呼（也可使用 LINE 名稱）'); return }
    setBusy(true)
    const res = await run<{ engagement_ids: string[]; new_school: boolean; new_companies: number }>(supabase.rpc('save_engagement', {
      p: {
        project_id: project.id, school: { name: f.school, note: f.schoolNote }, dept: f.dept, students: f.students, teachers: f.teachers,
        teacher: { name: f.tname, title: f.ttitle, phone: f.tphone, email: f.temail, line_name: f.tline, note: f.tnote }, school_status: f.school_status,
        next_followup_on: f.next, leader_teacher: f.leader, assembly_point: f.meet, bus_status: f.bus, rows,
      },
    }))
    setBusy(false)
    if (res) { toast(`已儲存 ${res.engagement_ids.length} 筆接洽；新增企業 ${res.new_companies} 家；${res.new_school ? '新增學校' : '沿用既有學校'}`); onDone() }
  }
  return (
    <div className="card">
      <h2>新增接洽</h2>
      <div className="fgrid">
        <Field label="學校"><input list="dl-s" value={f.school} onChange={e => chooseSchool(e.target.value)} placeholder="選擇或直接輸入新學校" /></Field>
        <Field label="科系"><input value={f.dept} onChange={set('dept')} placeholder="例：資訊管理系" /></Field>
        <Field label="學生人數"><input type="number" min="0" value={f.students} onChange={set('students')} /></Field>
        <Field label="師長人數"><input type="number" min="0" value={f.teachers} onChange={set('teachers')} /></Field>
        {!!school?.school_contacts?.length && <Field label="沿用既有聯繫老師"><select value="" onChange={e => chooseTeacher(e.target.value)}><option value="">選擇去年或先前的聯絡人</option>{school.school_contacts.map((k: Row) => <option key={k.id} value={k.id}>{k.name} {k.line_name ? '・LINE：' + k.line_name : ''}</option>)}</select></Field>}
        <Field label="聯繫老師"><input value={f.tname} onChange={set('tname')} /></Field>
        <Field label="職稱"><input value={f.ttitle} onChange={set('ttitle')} /></Field>
        <Field label="聯繫電話"><input type="tel" value={f.tphone} onChange={set('tphone')} /></Field>
        <Field label="Email"><input type="email" value={f.temail} onChange={set('temail')} /></Field>
        <Field label="LINE 名稱／ID"><input value={f.tline} onChange={set('tline')} /></Field>
        <Field label="老師聯繫備註"><textarea rows={2} value={f.tnote} onChange={set('tnote')} /></Field>
        <Field label="學校備註（跨年度）"><textarea rows={2} value={f.schoolNote} onChange={set('schoolNote')} placeholder="例如去年聯繫情形、偏好" /></Field>
        <Field label="學校聯繫狀態"><select value={f.school_status} onChange={set('school_status')}><Opts list={STATUS} /></select></Field>
        <Field label="下次追蹤日"><input type="date" value={f.next} onChange={set('next')} /></Field>
        <Field label="帶隊老師"><input value={f.leader} onChange={set('leader')} /></Field>
        <Field label="集合地點"><input value={f.meet} onChange={set('meet')} placeholder="例：學校大門口" /></Field>
        <Field label="遊覽車"><select value={f.bus} onChange={set('bus')}><Opts list={BUS} /></select></Field>
      </div>
      <h2 style={{ marginTop: 14 }}>預計安排的企業參訪</h2>
      {rows.map((r, i) => (
        <div className="crow" key={i}>
          <div className="fgrid">
            <Field label="企業名稱"><input list="dl-c" value={r.company} onChange={e => chooseCompany(i, e.target.value)} placeholder="選擇或輸入新企業" /></Field>
            {!!names.data?.companies.find(x => x.legal_name === r.company.trim())?.company_contacts?.length && <Field label="沿用既有企業窗口"><select value="" onChange={e => chooseContact(i, e.target.value)}><option value="">選擇先前的窗口</option>{names.data?.companies.find(x => x.legal_name === r.company.trim())?.company_contacts.map((k: Row) => <option key={k.id} value={k.id}>{k.name} {k.line_name ? '・LINE：' + k.line_name : ''}</option>)}</select></Field>}
            <Field label="企業窗口"><input value={r.contact_name} onChange={e => setRow(i, 'contact_name', e.target.value)} /></Field>
            <Field label="職稱"><input value={r.contact_title} onChange={e => setRow(i, 'contact_title', e.target.value)} /></Field>
            <Field label="電話"><input type="tel" value={r.contact_phone} onChange={e => setRow(i, 'contact_phone', e.target.value)} /></Field>
            <Field label="Email"><input type="email" value={r.contact_email} onChange={e => setRow(i, 'contact_email', e.target.value)} /></Field>
            <Field label="LINE 名稱／ID"><input value={r.contact_line} onChange={e => setRow(i, 'contact_line', e.target.value)} /></Field>
            <Field label="窗口備註"><textarea rows={2} value={r.contact_note} onChange={e => setRow(i, 'contact_note', e.target.value)} /></Field>
            <Field label="企業備註（跨年度）"><textarea rows={2} value={r.company_note} onChange={e => setRow(i, 'company_note', e.target.value)} /></Field>
            <Field label="聯繫狀態"><select value={r.status} onChange={e => setRow(i, 'status', e.target.value)}><Opts list={STATUS} /></select></Field>
          </div>
          {rows.length > 1 && <div className="acts"><button className="btn" onClick={() => setRows(rows.filter((_, j) => j !== i))}>移除這家</button></div>}
        </div>
      ))}
      <div className="acts"><button className="btn" onClick={() => setRows([...rows, blankRow()])}>＋ 再加一家企業</button></div>
      <datalist id="dl-s">{(names.data?.schools ?? []).map(n => <option key={n.name ?? n.legal_name} value={n.name ?? n.legal_name} />)}</datalist>
      <datalist id="dl-c">{(names.data?.companies ?? []).map(n => <option key={n.name ?? n.legal_name} value={n.name ?? n.legal_name} />)}</datalist>
      <div className="acts"><button className="btn p" disabled={busy} onClick={save}>{busy ? '儲存中…' : '儲存接洽'}</button><button className="btn" onClick={onCancel}>取消</button></div>
      <p className="meta">儲存後，學校、聯繫老師與這幾家企業會自動存進資料庫；已存在的不會重複建立。標為「不合作」的企業只存資料，不進接洽清單。</p>
    </div>
  )
}
