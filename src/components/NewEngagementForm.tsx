import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { BUS, STATUS } from '../lib/labels'
import { Field, Opts, run, toast, useLoad } from './ui'
import { useApp } from '../lib/ctx'

interface CRow { company: string; contact_name: string; contact_phone: string; contact_email: string; status: string }
const blankRow = (): CRow => ({ company: '', contact_name: '', contact_phone: '', contact_email: '', status: 'asked' })

export default function NewEngagementForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { project } = useApp()
  const names = useLoad(async () => {
    const [s, c] = await Promise.all([supabase.from('schools').select('name').is('archived_at', null).order('name'), supabase.from('companies').select('legal_name').is('archived_at', null).order('legal_name')])
    return { schools: (s.data ?? []).map(x => x.name as string), companies: (c.data ?? []).map(x => x.legal_name as string) }
  }, [])
  const [f, setF] = useState({ school: '', dept: '', students: '', teachers: '', tname: '', ttitle: '', tphone: '', temail: '', school_status: 'asked', next: '', leader: '', meet: '', bus: 'not_yet' })
  const [rows, setRows] = useState<CRow[]>([blankRow()])
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const setRow = (i: number, k: keyof CRow, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))

  async function save() {
    if (!project) return
    if (!f.school.trim()) { toast('請先填學校名稱'); return }
    setBusy(true)
    const res = await run<{ engagement_ids: string[]; new_school: boolean; new_companies: number }>(supabase.rpc('save_engagement', {
      p: {
        project_id: project.id, school: { name: f.school }, dept: f.dept, students: f.students, teachers: f.teachers,
        teacher: { name: f.tname, title: f.ttitle, phone: f.tphone, email: f.temail }, school_status: f.school_status,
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
        <Field label="學校"><input list="dl-s" value={f.school} onChange={set('school')} placeholder="選擇或直接輸入新學校" /></Field>
        <Field label="科系"><input value={f.dept} onChange={set('dept')} placeholder="例：資訊管理系" /></Field>
        <Field label="學生人數"><input type="number" min="0" value={f.students} onChange={set('students')} /></Field>
        <Field label="師長人數"><input type="number" min="0" value={f.teachers} onChange={set('teachers')} /></Field>
        <Field label="聯繫老師"><input value={f.tname} onChange={set('tname')} /></Field>
        <Field label="職稱"><input value={f.ttitle} onChange={set('ttitle')} /></Field>
        <Field label="聯繫電話"><input type="tel" value={f.tphone} onChange={set('tphone')} /></Field>
        <Field label="Email"><input type="email" value={f.temail} onChange={set('temail')} /></Field>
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
            <Field label="企業名稱"><input list="dl-c" value={r.company} onChange={e => setRow(i, 'company', e.target.value)} placeholder="選擇或輸入新企業" /></Field>
            <Field label="企業窗口"><input value={r.contact_name} onChange={e => setRow(i, 'contact_name', e.target.value)} /></Field>
            <Field label="電話"><input type="tel" value={r.contact_phone} onChange={e => setRow(i, 'contact_phone', e.target.value)} /></Field>
            <Field label="Email"><input type="email" value={r.contact_email} onChange={e => setRow(i, 'contact_email', e.target.value)} /></Field>
            <Field label="聯繫狀態"><select value={r.status} onChange={e => setRow(i, 'status', e.target.value)}><Opts list={STATUS} /></select></Field>
          </div>
          {rows.length > 1 && <div className="acts"><button className="btn" onClick={() => setRows(rows.filter((_, j) => j !== i))}>移除這家</button></div>}
        </div>
      ))}
      <div className="acts"><button className="btn" onClick={() => setRows([...rows, blankRow()])}>＋ 再加一家企業</button></div>
      <datalist id="dl-s">{(names.data?.schools ?? []).map(n => <option key={n} value={n} />)}</datalist>
      <datalist id="dl-c">{(names.data?.companies ?? []).map(n => <option key={n} value={n} />)}</datalist>
      <div className="acts"><button className="btn p" disabled={busy} onClick={save}>{busy ? '儲存中…' : '儲存接洽'}</button><button className="btn" onClick={onCancel}>取消</button></div>
      <p className="meta">儲存後，學校、聯繫老師與這幾家企業會自動存進資料庫；已存在的不會重複建立。標為「不合作」的企業只存資料，不進接洽清單。</p>
    </div>
  )
}
