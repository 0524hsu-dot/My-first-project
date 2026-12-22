import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/ctx'
import { SCHOOL_LEVELS } from '../lib/labels'
import { fmtDate, todayISO } from '../lib/dates'
import { Empty, Field, Opts, Tag, nz, run, toast, useLoad } from '../components/ui'
import { downloadCSV, exportDocx, schoolsDocBody } from '../lib/docx'
import type { Row } from '../lib/workbench'

export default function Schools() {
  const { roc } = useApp()
  const [q, setQ] = useState(''); const [rg, setRg] = useState(''); const [sel, setSel] = useState<string | null>(null); const [adding, setAdding] = useState(false)
  const data = useLoad(async () => ((await supabase.from('schools').select('*, departments(*), school_contacts(*)').is('archived_at', null).order('name')).data ?? []) as Row[], [])
  const all = data.data ?? []
  const regions = useMemo(() => [...new Set(all.map(s => s.region_tag).filter(Boolean))] as string[], [all])
  const list = all.filter(s => (!rg || s.region_tag === rg) && (!q || s.name.includes(q)))
  const cur = all.find(s => s.id === sel)
  return <main>
    <h1>學校與科系</h1><p className="sub">共 {all.length} 所。不需要先建完，從工作首頁新增接洽時也會自動建立。</p>
    <div className="bar"><input placeholder="搜尋學校名稱" value={q} onChange={e => setQ(e.target.value)} aria-label="搜尋學校" />
      <button className="btn p" onClick={() => setAdding(true)}>＋ 新增學校</button>
      <button className="btn" onClick={() => exportDocx('學校與科系', schoolsDocBody(list, roc))}>下載 Word</button>
      <button className="btn" onClick={() => downloadCSV('學校與科系', ['學校', '類型', '縣市', '行政區', '地址', '官網', '科系', '聯繫老師', '電話', 'Email', 'LINE', '老師備註', '學校備註', '查證日'],
        list.flatMap(s => { const ds = (s.departments ?? []) as Row[]; const cs = (s.school_contacts ?? []) as Row[]; return (ds.length ? ds : [{ name: '' }]).flatMap(d => (cs.length ? cs : [{} as Row]).map(c => [s.name, s.level, s.county, s.district, s.address, s.website, d.name, c?.name, c?.phone, c?.email, c?.line_name, c?.note, s.note, s.verified_at])) }))}>下載 CSV</button></div>
    {adding && <SchoolForm onDone={id => { setAdding(false); if (id) setSel(id); data.reload() }} />}
    <div className="chips">{['', ...regions].map(r => <button key={r} className={`chip ${rg === r ? 'on' : ''}`} onClick={() => setRg(r)}>{r || '全部'}</button>)}</div>
    <div className="split"><div className="list">
      {list.map(s => <button key={s.id} className={`it ${sel === s.id ? 'on' : ''}`} onClick={() => setSel(s.id)}><b>{s.name}</b>
        <div className="meta">{s.level}・{[s.county, s.district].filter(Boolean).join('') || '地點待補'}・科系 {(s.departments ?? []).length}</div></button>)}
      {!list.length && <Empty>找不到符合的學校。</Empty>}</div>
      <div>{cur ? <Detail key={cur.id + (cur.updated_at ?? '')} s={cur} roc={roc} reload={data.reload} /> : <Empty>從左側選一所學校，設定它的科系與聯繫老師。</Empty>}</div></div>
  </main>
}

function SchoolForm({ s, onDone }: { s?: Row; onDone: (id?: string) => void }) {
  const [f, setF] = useState({ name: s?.name ?? '', level: s?.level ?? '高中', ownership: s?.ownership ?? '', county: s?.county ?? '', district: s?.district ?? '', address: s?.address ?? '', website: s?.website ?? '', region_tag: s?.region_tag ?? '', note: s?.note ?? '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  async function save() {
    if (!f.name.trim()) { toast('請填學校名稱'); return }
    const row = { name: f.name.trim(), level: f.level, ownership: nz(f.ownership), county: nz(f.county), district: nz(f.district), address: nz(f.address), website: nz(f.website), region_tag: nz(f.region_tag), note: nz(f.note) }
    if (s) { if (await run(supabase.from('schools').update(row).eq('id', s.id), '已儲存')) onDone(s.id) }
    else { const r = await run<Row>(supabase.from('schools').insert(row).select('id').single(), '已新增學校'); if (r) onDone(r.id) }
  }
  return <div className="card"><div className="fgrid">
    <Field label="名稱"><input value={f.name} onChange={set('name')} /></Field>
    <Field label="類型"><select value={f.level} onChange={set('level')}><Opts list={SCHOOL_LEVELS} /></select></Field>
    <Field label="公私立"><select value={f.ownership} onChange={set('ownership')}><Opts list={[['', '未填'], ['公立', '公立'], ['私立', '私立']]} /></select></Field>
    <Field label="縣市"><input value={f.county} onChange={set('county')} /></Field><Field label="行政區"><input value={f.district} onChange={set('district')} /></Field>
    <Field label="地區標籤（篩選用）"><input value={f.region_tag} onChange={set('region_tag')} placeholder="例：嘉義" /></Field>
    <Field label="地址"><input value={f.address} onChange={set('address')} /></Field><Field label="官網"><input value={f.website} onChange={set('website')} /></Field>
    <Field label="備註"><input value={f.note} onChange={set('note')} /></Field></div>
    <div className="acts"><button className="btn p" onClick={save}>儲存</button><button className="btn" onClick={() => onDone()}>取消</button></div></div>
}

function Detail({ s, roc, reload }: { s: Row; roc: boolean; reload: () => void }) {
  const [editing, setEditing] = useState(false)
  const [dn, setDn] = useState(''); const [df, setDf] = useState('')
  const [c, setC] = useState({ name: '', title: '', phone: '', email: '', line_name: '', note: '' })
  const [editingContact, setEditingContact] = useState<string | null>(null)
  const depts = (s.departments ?? []) as Row[]; const contacts = (s.school_contacts ?? []) as Row[]
  return <>
    {editing ? <SchoolForm s={s} onDone={() => { setEditing(false); reload() }} /> : <div className="card"><div className="row"><h2>{s.name}</h2><div className="acts" style={{ margin: 0 }}><button className="btn" onClick={() => setEditing(true)}>編輯</button></div></div>
      <div className="meta">{s.level}・{s.ownership ?? '公私立未填'}・{[s.county, s.district].filter(Boolean).join('') || '地點待補'}</div>
      <div className="meta">地址：{s.address || '未填'}　官網：{s.website || '未填'}</div>
      {s.note && <div className="meta">備註：{s.note}</div>}
      <div className="meta">{s.verified_at ? <Tag kind="ok">已查證 {fmtDate(s.verified_at, roc)}</Tag> : <Tag kind="od">尚未查證</Tag>}</div>
      <div className="acts"><button className="btn" onClick={async () => { if (await run(supabase.from('schools').update({ verified_at: todayISO() }).eq('id', s.id), '已標記為今天查證')) reload() }}>標記今天已查證</button>
        <button className="btn d" onClick={async () => { if (await run(supabase.from('schools').update({ archived_at: new Date().toISOString() }).eq('id', s.id), '已封存（歷史紀錄保留）')) reload() }}>封存</button></div></div>}
    <div className="card"><h2>科系（{depts.length}）</h2>
      {depts.map(d => <div className="row crow" key={d.id}><div>{d.name}{d.field && <span className="meta"> {d.field}</span>} {d.valid_to && <Tag kind="od">{fmtDate(d.valid_to, roc)} 停招／改名</Tag>}</div>
        <div className="acts" style={{ margin: 0 }}>{!d.valid_to && <button className="btn" onClick={async () => { if (await run(supabase.from('departments').update({ valid_to: todayISO() }).eq('id', d.id), '已標記停招／改名，舊紀錄保留')) reload() }}>標記停招／改名</button>}
          <button className="btn d" onClick={async () => { if (await run(supabase.from('departments').delete().eq('id', d.id))) reload() }}>刪除</button></div></div>)}
      {!depts.length && <Empty>還沒有科系。先新增這次要接洽的科系即可。</Empty>}
      <form className="add" onSubmit={async e => { e.preventDefault(); if (!dn.trim()) return; if (await run(supabase.from('departments').insert({ school_id: s.id, name: dn.trim(), field: nz(df) }), '已新增科系')) { setDn(''); setDf(''); reload() } }}>
        <input placeholder="科系名稱，例：資訊管理系" value={dn} onChange={e => setDn(e.target.value)} /><input placeholder="領域（選填）" value={df} onChange={e => setDf(e.target.value)} /><button className="btn p">新增科系</button></form>
      <p className="meta">停招或改名時，舊科系會保留並標上日期，過去專案的紀錄不會被改壞。已被接洽使用的科系無法刪除，請改用標記停招。</p></div>
    <div className="card"><h2>聯繫老師（{contacts.length}）</h2>
      {contacts.map(k => <div className="row crow" key={k.id}><div><b>{k.name}</b> {k.title} <span className="meta">{k.phone} {k.email}{k.line_name && "・LINE：" + k.line_name}</span>{k.note && <div className="meta">備註：{k.note}</div>}</div>
        <div className="acts"><button className="btn" onClick={() => { setEditingContact(k.id); setC({ name: k.name, title: k.title ?? '', phone: k.phone ?? '', email: k.email ?? '', line_name: k.line_name ?? '', note: k.note ?? '' }) }}>編輯</button><button className="btn d" onClick={async () => { if (await run(supabase.from('school_contacts').delete().eq('id', k.id))) reload() }}>刪除</button></div></div>)}
      {!contacts.length && <Empty>尚未記錄聯繫老師。</Empty>}
      <form className="add" onSubmit={async e => { e.preventDefault(); if (!c.name.trim()) return; const values = { name: c.name.trim(), title: nz(c.title), phone: nz(c.phone), email: nz(c.email), line_name: nz(c.line_name), note: nz(c.note) }; if (await run(editingContact ? supabase.from('school_contacts').update(values).eq('id', editingContact) : supabase.from('school_contacts').insert({ school_id: s.id, ...values }), '已新增聯繫老師')) { setC({ name: '', title: '', phone: '', email: '', line_name: '', note: '' }); setEditingContact(null); reload() } }}>
        <input placeholder="姓名" value={c.name} onChange={e => setC({ ...c, name: e.target.value })} /><input placeholder="職稱" value={c.title} onChange={e => setC({ ...c, title: e.target.value })} />
        <input placeholder="電話" value={c.phone} onChange={e => setC({ ...c, phone: e.target.value })} /><input placeholder="Email" value={c.email} onChange={e => setC({ ...c, email: e.target.value })} />
        <input placeholder="LINE 名稱／ID" value={c.line_name} onChange={e => setC({ ...c, line_name: e.target.value })} />
        <input placeholder="聯繫備註" value={c.note} onChange={e => setC({ ...c, note: e.target.value })} />
        <button className="btn p">{editingContact ? '儲存修改' : '新增'}</button>{editingContact && <button type="button" className="btn" onClick={() => { setEditingContact(null); setC({ name: '', title: '', phone: '', email: '', line_name: '', note: '' }) }}>取消編輯</button>}</form></div>
  </>
}
