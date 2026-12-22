import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/ctx'
import { DAY_STATUS_LABEL, STATUS_LABEL } from '../lib/labels'
import { fmtDate } from '../lib/dates'
import { Empty, Field, nz, run, toast, useLoad } from '../components/ui'
import { companiesDocBody, downloadCSV, exportDocx } from '../lib/docx'
import type { Row } from '../lib/workbench'

export default function Companies() {
  const { roc } = useApp()
  const [q, setQ] = useState(''); const [sel, setSel] = useState<string | null>(null); const [adding, setAdding] = useState(false); const [name, setName] = useState('')
  const data = useLoad(async () => ((await supabase.from('companies').select('*, company_contacts(*)').is('archived_at', null).order('legal_name')).data ?? []) as Row[], [])
  const all = data.data ?? []; const list = all.filter(c => !q || c.legal_name.includes(q) || (c.short_name ?? '').includes(q))
  const cur = all.find(c => c.id === sel)
  return <main>
    <h1>企業資料庫</h1><p className="sub">共 {all.length} 家。不需要先建檔：在工作首頁新增接洽時，聯繫過的企業會自動存到這裡。</p>
    <div className="bar"><input placeholder="搜尋企業名稱" value={q} onChange={e => setQ(e.target.value)} aria-label="搜尋企業" />
      <button className="btn p" onClick={() => setAdding(!adding)}>＋ 新增企業</button>
      <button className="btn" onClick={() => exportDocx('企業資料庫', companiesDocBody(list, roc))}>下載 Word</button>
      <button className="btn" onClick={() => downloadCSV('企業資料庫', ['企業', '統編', '網站', '產業', '窗口', '電話', 'Email', 'LINE', '窗口備註', '企業聯繫備註', '簡介', '簡介出處'],
        list.flatMap(c => { const ks = (c.company_contacts ?? []) as Row[]; return (ks.length ? ks : [{}]).map((k: Row) => [c.legal_name, c.tax_id, c.website, c.industry, k.name, k.phone, k.email, k.line_name, k.note, c.contact_note, c.summary, c.summary_source]) }))}>下載 CSV</button></div>
    {adding && <form className="add card" onSubmit={async e => { e.preventDefault(); if (!name.trim()) return; const r = await run<Row>(supabase.from('companies').insert({ legal_name: name.trim() }).select('id').single(), '已新增企業'); if (r) { setName(''); setAdding(false); setSel(r.id); data.reload() } }}>
      <input placeholder="企業名稱" value={name} onChange={e => setName(e.target.value)} autoFocus /><button className="btn p">新增</button></form>}
    <div className="split"><div className="list">
      {list.map(c => <button key={c.id} className={`it ${sel === c.id ? 'on' : ''}`} onClick={() => setSel(c.id)}><b>{c.legal_name}</b><div className="meta">窗口 {(c.company_contacts ?? []).length} 位{c.website ? `・${c.website}` : ''}</div></button>)}
      {!list.length && <Empty>還沒有企業。到工作首頁按「新增接洽」，聯繫過的企業就會出現在這裡。</Empty>}</div>
      <div>{cur ? <Detail key={cur.id + cur.updated_at} c={cur} roc={roc} reload={data.reload} /> : <Empty>從左側選一家企業。</Empty>}</div></div>
  </main>
}

function Detail({ c, roc, reload }: { c: Row; roc: boolean; reload: () => void }) {
  const [f, setF] = useState({ legal_name: c.legal_name, short_name: c.short_name ?? '', tax_id: c.tax_id ?? '', website: c.website ?? '', industry: c.industry ?? '', summary: c.summary ?? '', summary_source: c.summary_source ?? '', contact_note: c.contact_note ?? '' })
  const [k, setK] = useState({ name: '', title: '', phone: '', email: '', line_name: '', note: '' })
  const [editingContact, setEditingContact] = useState<string | null>(null)
  const set = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [key]: e.target.value })
  const hist = useLoad(async () => ((await supabase.from('engagements').select('id,company_status,created_at,closed_at,close_reason,schools(name),projects(name),visit_days(title,status)').eq('company_id', c.id).order('created_at', { ascending: false })).data ?? []) as Row[], [c.id])
  async function save() {
    if (f.summary.trim() && !f.summary_source.trim()) { toast('有填簡介時，請一併填寫出處，避免把未查證的內容當成事實'); return }
    if (await run(supabase.from('companies').update({ legal_name: f.legal_name.trim() || c.legal_name, short_name: nz(f.short_name), tax_id: nz(f.tax_id), website: nz(f.website), industry: nz(f.industry), summary: nz(f.summary), summary_source: nz(f.summary_source), contact_note: nz(f.contact_note), summary_checked_at: f.summary.trim() ? new Date().toISOString().slice(0, 10) : null }).eq('id', c.id), '已儲存')) reload()
  }
  const contacts = (c.company_contacts ?? []) as Row[]
  return <>
    <div className="card"><h2>{c.legal_name}</h2><div className="fgrid">
      <Field label="企業全名"><input value={f.legal_name} onChange={set('legal_name')} /></Field><Field label="簡稱"><input value={f.short_name} onChange={set('short_name')} /></Field>
      <Field label="統一編號"><input value={f.tax_id} onChange={set('tax_id')} /></Field><Field label="網站"><input value={f.website} onChange={set('website')} /></Field>
      <Field label="產業"><input value={f.industry} onChange={set('industry')} /></Field></div>
      <Field label="企業聯繫備註（跨年度）"><textarea rows={3} value={f.contact_note} onChange={set('contact_note')} /></Field>
      <Field label="簡介"><textarea rows={3} value={f.summary} onChange={set('summary')} /></Field>
      <Field label="簡介出處（網址或說明）"><input value={f.summary_source} onChange={set('summary_source')} /></Field>
      {c.summary_checked_at && <div className="meta">簡介最後確認：{fmtDate(c.summary_checked_at, roc)}</div>}
      <div className="acts"><button className="btn p" onClick={save}>儲存</button>
        <button className="btn d" onClick={async () => { if (await run(supabase.from('companies').update({ archived_at: new Date().toISOString() }).eq('id', c.id), '已封存（歷史紀錄保留）')) reload() }}>封存</button></div></div>
    <div className="card"><h2>窗口（{contacts.length}）</h2>
      {contacts.map(x => <div className="row crow" key={x.id}><div><b>{x.name}</b> {x.title} <span className="meta">{x.phone} {x.email}{x.line_name && "・LINE：" + x.line_name}</span>{x.note && <div className="meta">備註：{x.note}</div>}</div>
        <div className="acts"><button className="btn" onClick={() => { setEditingContact(x.id); setK({ name: x.name, title: x.title ?? '', phone: x.phone ?? '', email: x.email ?? '', line_name: x.line_name ?? '', note: x.note ?? '' }) }}>編輯</button><button className="btn d" onClick={async () => { if (await run(supabase.from('company_contacts').delete().eq('id', x.id))) reload() }}>刪除</button></div></div>)}
      {!contacts.length && <Empty>尚未記錄窗口。</Empty>}
      <form className="add" onSubmit={async e => { e.preventDefault(); if (!k.name.trim()) return; const values = { name: k.name.trim(), title: nz(k.title), phone: nz(k.phone), email: nz(k.email), line_name: nz(k.line_name), note: nz(k.note) }; if (await run(editingContact ? supabase.from('company_contacts').update(values).eq('id', editingContact) : supabase.from('company_contacts').insert({ company_id: c.id, ...values }), '已新增窗口')) { setK({ name: '', title: '', phone: '', email: '', line_name: '', note: '' }); setEditingContact(null); reload() } }}>
        <input placeholder="姓名" value={k.name} onChange={e => setK({ ...k, name: e.target.value })} /><input placeholder="職稱" value={k.title} onChange={e => setK({ ...k, title: e.target.value })} />
        <input placeholder="電話" value={k.phone} onChange={e => setK({ ...k, phone: e.target.value })} /><input placeholder="Email" value={k.email} onChange={e => setK({ ...k, email: e.target.value })} />
        <input placeholder="LINE 名稱／ID" value={k.line_name} onChange={e => setK({ ...k, line_name: e.target.value })} />
        <input placeholder="聯繫備註" value={k.note} onChange={e => setK({ ...k, note: e.target.value })} />
        <button className="btn p">{editingContact ? '儲存修改' : '新增'}</button>{editingContact && <button type="button" className="btn" onClick={() => { setEditingContact(null); setK({ name: '', title: '', phone: '', email: '', line_name: '', note: '' }) }}>取消編輯</button>}</form></div>
    <div className="card"><h2>接洽歷史</h2>
      {(hist.data ?? []).map(h => <div className="meta" key={h.id}><b>{fmtDate(h.created_at, roc)}</b>　{h.projects?.name}　{h.schools?.name ?? '未配對學校'}　{STATUS_LABEL[h.company_status]}
        {h.visit_days && `　${h.visit_days.title}（${DAY_STATUS_LABEL[h.visit_days.status]}）`}{h.closed_at && `　已結案：${h.close_reason ?? ''}`}</div>)}
      {!hist.loading && !hist.data?.length && <Empty>還沒有接洽紀錄。</Empty>}</div>
  </>
}
