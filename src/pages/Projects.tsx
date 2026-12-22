import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/ctx'
import { Field, Opts, nz, numOrNull, run, toast } from '../components/ui'

const COUNT_MODES: [string, string][] = [['none', '不計'], ['visit_day', '依參訪日'], ['company_stop', '依企業項次']]

export default function Projects() {
  const { projects, reloadProjects, setProjectId, role } = useApp()
  const [f, setF] = useState({ name: '', fiscal_year: String(new Date().getFullYear()), county: '', count_mode: 'none', target_count: '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  async function create() {
    if (!f.name.trim()) { toast('請填專案名稱'); return }
    const r = await run<{ id: string }>(supabase.from('projects').insert({ name: f.name.trim(), fiscal_year: Number(f.fiscal_year), county: nz(f.county), count_mode: f.count_mode, target_count: numOrNull(f.target_count) }).select('id').single(), '已建立專案')
    if (r) { await reloadProjects(); setProjectId(r.id); setF({ ...f, name: '' }) }
  }
  return <main>
    <h1>專案設定</h1><p className="sub">一個專案代表一個縣市或一個年度的案子。計數口徑只是給您自己統計用，不影響其他功能。</p>
    <div className="card"><h2>新增專案</h2><div className="fgrid">
      <Field label="專案名稱"><input value={f.name} onChange={set('name')} placeholder="例：嘉義116年度" /></Field>
      <Field label="年度（西元）"><input type="number" value={f.fiscal_year} onChange={set('fiscal_year')} /></Field>
      <Field label="縣市"><input value={f.county} onChange={set('county')} placeholder="例：嘉義縣" /></Field>
      <Field label="計數口徑"><select value={f.count_mode} onChange={set('count_mode')}><Opts list={COUNT_MODES} /></select></Field>
      <Field label="目標數（選填）"><input type="number" min="0" value={f.target_count} onChange={set('target_count')} /></Field></div>
      <p className="meta">「縣市」會用來決定新學校的地區標籤（取前兩個字，例如嘉義縣→嘉義）。</p>
      <div className="acts"><button className="btn p" disabled={role === 'viewer'} onClick={create}>建立專案</button></div></div>
    {projects.map(p => <Row2 key={p.id} p={p} onDone={reloadProjects} />)}
  </main>
}
function Row2({ p, onDone }: { p: Record<string, any>; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState(p.count_mode); const [target, setTarget] = useState(String(p.target_count ?? ''))
  return <div className="card"><div className="row"><div><b>{p.name}</b><div className="meta">{p.fiscal_year}年・{p.county ?? '縣市未填'}</div></div>
    <button className="btn d" onClick={async () => { if (await run(supabase.from('projects').update({ archived_at: new Date().toISOString() }).eq('id', p.id), '已封存專案')) await onDone() }}>封存</button></div>
    <div className="fgrid" style={{ marginTop: 8 }}><Field label="計數口徑"><select value={mode} onChange={e => setMode(e.target.value)}><Opts list={COUNT_MODES} /></select></Field>
      <Field label="目標數"><input type="number" min="0" value={target} onChange={e => setTarget(e.target.value)} /></Field></div>
    <div className="acts"><button className="btn" onClick={async () => { if (await run(supabase.from('projects').update({ count_mode: mode, target_count: numOrNull(target) }).eq('id', p.id), '已儲存')) await onDone() }}>儲存設定</button></div></div>
}
