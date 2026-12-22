import JSZip from 'jszip'
import { BUS_LABEL, LUNCH_MODE_LABEL, LUNCH_STATUS_LABEL, ATTEND_LABEL, STATUS_LABEL, DAY_STATUS_LABEL } from './labels'
import { fmtDate, fmtTime, todayISO } from './dates'
import type { Row } from './workbench'
import { one } from './workbench'

const X = (v: unknown) => String(v ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string))
const U = (v: unknown) => (v === undefined || v === null || v === '' ? '未定' : String(v))
const P = (t: string, o: { h?: boolean; b?: boolean; sz?: number } = {}) =>
  `<w:p><w:pPr><w:spacing w:before="${o.h ? 240 : 0}" w:after="80"/></w:pPr><w:r><w:rPr>${o.b || o.h ? '<w:b/>' : ''}<w:sz w:val="${o.sz ?? (o.h ? 26 : 21)}"/></w:rPr><w:t xml:space="preserve">${X(t)}</w:t></w:r></w:p>`
const TB = (head: string[], rows: string[][]) =>
  `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(k => `<w:${k} w:val="single" w:sz="4" w:color="999999"/>`).join('')}</w:tblBorders></w:tblPr>${[head, ...rows].map((r, i) => `<w:tr>${r.map(c => `<w:tc><w:tcPr>${i ? '' : '<w:shd w:val="clear" w:color="auto" w:fill="E3ECE6"/>'}</w:tcPr>${P(c || '', { b: i === 0, sz: 19 })}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>${P('')}`
const foot = (roc: boolean) => P(`產生日期：${fmtDate(todayISO(), roc)}。標示「未定」的欄位代表資料尚未填寫或確認。`, { sz: 18 })

/** 組出 .docx 的位元組（可在瀏覽器與測試環境使用） */
export async function buildDocx(body: string): Promise<Uint8Array> {
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  const Z = new JSZip()
  Z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
  Z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  Z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
  Z.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei"/><w:lang w:val="en-US" w:eastAsia="zh-TW"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`)
  Z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`)
  return Z.generateAsync({ type: 'uint8array' })
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export function downloadBytes(name: string, bytes: Uint8Array | string, mime = DOCX_MIME) {
  const blob = new Blob([bytes as BlobPart], { type: mime })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** 排序：行程項目與午餐依時間 */
export function dayTimeline(day: Row): { t: string; x: string; c: string; o: string; n: string; id?: string; lunch?: boolean }[] {
  const items = (day.itinerary_items ?? []) as Row[]
  const l = one<Row>(day.visit_lunches)
  const list = items.map(i => ({ t: fmtTime(i.start_time), x: i.title, c: i.content ?? '', o: i.owner_name ?? '', n: i.note ?? '', id: i.id as string }))
  if (l && l.mode !== 'none') list.push({ t: fmtTime(l.meal_time) || '12:00', x: `午餐：${LUNCH_MODE_LABEL[l.mode]}${l.venue ? `（${l.venue}）` : ''}`, c: '', o: '', n: '', lunch: true } as never)
  return list.sort((a, b) => a.t.localeCompare(b.t))
}
export function lunchSummary(day: Row): string {
  const l = one<Row>(day.visit_lunches)
  return !l || l.mode === 'none' ? '尚未規劃' : `${LUNCH_MODE_LABEL[l.mode]}・${l.meals ?? '份數未填'} 份・${LUNCH_STATUS_LABEL[l.status]}`
}

export function dayDocBody(day: Row, roc: boolean): string {
  const stops = (day.visit_company_stops ?? []) as Row[]
  const parts = (day.visit_school_participants ?? []) as Row[]
  const l = one<Row>(day.visit_lunches)
  const date = day.confirmed_date ?? day.tentative_date
  return P(day.title, { h: true, sz: 32 })
    + TB(['項目', '內容'], [
      ['日期', date ? `${fmtDate(date, roc)}${day.confirmed_date ? '' : '（暫定）'}` : '未定'],
      ['時間', day.start_time ? `${fmtTime(day.start_time)}–${fmtTime(day.end_time)}` : '未定'],
      ['學校', parts.map(p => `${p.schools?.name ?? ''}${p.departments?.name ? '・' + p.departments.name : ''}`).join('；') || '未定'],
      ['預計人數', day.expected_headcount ? `${day.expected_headcount} 人` : '未定'],
      ['帶隊老師', U(day.leader_teacher)], ['集合地點', U(day.assembly_point)], ['遊覽車', BUS_LABEL[day.bus_status] ?? '未定'],
      ['參訪企業', stops.map(s => s.companies?.legal_name).filter(Boolean).join('、') || '未定'], ['午餐', lunchSummary(day)],
    ])
    + P('行程', { h: true }) + TB(['時間', '項目', '內容', '負責人', '備註'], dayTimeline(day).map(x => [x.t, x.x, x.c, x.o, x.n]))
    + P('午餐規劃', { h: true }) + TB(['用餐方式', '時間', '地點／店家', '總份數', '素食／特殊飲食', '每人預算', '狀態'],
      [[l ? LUNCH_MODE_LABEL[l.mode] : '未規劃', U(fmtTime(l?.meal_time)), U(l?.venue), U(l?.meals), U(l?.special_diet_meals), U(l?.budget_per_person), l ? LUNCH_STATUS_LABEL[l.status] : '未安排']])
    + P('當天預計出席長官與人員', { h: true })
    + TB(['姓名', '單位／職稱', '角色', '出席狀態', '備註'], ((day.visit_day_attendees ?? []) as Row[]).map(a => [a.name, a.org_title ?? '', a.role, ATTEND_LABEL[a.attendance], a.note ?? '']))
    + foot(roc)
}
export function engagementsDocBody(list: Row[], roc: boolean): string {
  return P('接洽清單', { h: true, sz: 32 }) + TB(['學校・科系', '企業', '企業狀態', '聯繫老師', '人數', '最後聯繫', '下次追蹤', '下一步'],
    list.map(e => [`${U(e.schools?.name)}${e.departments?.name ? '・' + e.departments.name : ''}`, U(e.companies?.legal_name), STATUS_LABEL[e.company_status] ?? '',
      e.school_contacts ? `${e.school_contacts.name}${e.school_contacts.phone ? ' ' + e.school_contacts.phone : ''}` : '未定',
      e.students || e.teachers ? `學生${U(e.students)}／師長${U(e.teachers)}` : '未定', e.last_contact_on ? fmtDate(e.last_contact_on, roc) : '尚無',
      fmtDate(e.next_followup_on, roc), e.next_step ?? ''])) + foot(roc)
}
export function companiesDocBody(list: Row[], roc: boolean): string {
  return P('企業資料庫', { h: true, sz: 32 }) + TB(['企業', '窗口', '電話／Email／LINE', '網站', '簡介'],
    list.map(c => [c.legal_name, ((c.company_contacts ?? []) as Row[]).map(x => x.name).join('、') || '未定',
      ((c.company_contacts ?? []) as Row[]).map(x => [x.phone, x.email, x.line_name && 'LINE：' + x.line_name].filter(Boolean).join(' ')).join('；') || '未定', c.website ?? '', c.summary ?? ''])) + foot(roc)
}
export function schoolsDocBody(list: Row[], roc: boolean): string {
  return P('學校與科系', { h: true, sz: 32 }) + TB(['學校', '類型', '地區', '科系', '聯繫老師', '查證'],
    list.map(s => [s.name, s.level, U([s.county, s.district].filter(Boolean).join('')),
      ((s.departments ?? []) as Row[]).map(d => d.name + (d.valid_to ? '（已停招／改名）' : '')).join('、') || '未設定',
      ((s.school_contacts ?? []) as Row[]).map(x => [x.name, x.phone, x.email, x.line_name && 'LINE：' + x.line_name].filter(Boolean).join(' ')).join('；') || '未定', s.verified_at ? fmtDate(s.verified_at, roc) : '尚未查證'])) + foot(roc)
}
export async function exportDocx(name: string, body: string) { downloadBytes(`${name}.docx`, await buildDocx(body)) }

/** CSV（含 BOM，Excel 直接開啟不亂碼） */
export function toCSV(head: string[], rows: (string | number | null | undefined)[][]): string {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  return '\ufeff' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n')
}
export const downloadCSV = (name: string, head: string[], rows: (string | number | null | undefined)[][]) =>
  downloadBytes(`${name}.csv`, toCSV(head, rows), 'text/csv;charset=utf-8')
export { DAY_STATUS_LABEL }
