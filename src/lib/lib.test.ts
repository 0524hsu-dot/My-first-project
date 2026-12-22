import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { addDays, diffDays, dueState, fmtDate } from './dates'
import { executingDays, negotiatingCases, sortByDue } from './workbench'
import { buildDocx, dayDocBody, dayTimeline, engagementsDocBody, toCSV } from './docx'
import { NEXT_STEPS } from './labels'

describe('dates', () => {
  it('到期狀態', () => {
    expect(dueState(null).state).toBe('unset')
    expect(dueState('2026-12-14', '2026-12-16')).toEqual({ state: 'overdue', label: '逾期 2 天' })
    expect(dueState('2026-12-16', '2026-12-16').state).toBe('today')
    expect(dueState('2026-12-21', '2026-12-16').label).toBe('5 天後')
  })
  it('日期運算與民國年', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(diffDays('2027-01-02', '2026-12-30')).toBe(3)
    expect(fmtDate('2026-12-16', true)).toBe('115/12/16'); expect(fmtDate('2026-12-16', false)).toBe('2026/12/16'); expect(fmtDate(null)).toBe('未設定')
  })
})
describe('workbench', () => {
  const eng = [
    { id: 1, closed_at: null, visit_days: null, next_followup_on: '2026-12-20' },
    { id: 2, closed_at: null, visit_days: { status: 'date_tentative' }, next_followup_on: null },
    { id: 3, closed_at: null, visit_days: { status: 'confirmed' }, next_followup_on: '2026-12-01' },
    { id: 4, closed_at: '2026-12-01', visit_days: null, next_followup_on: '2026-12-01' },
  ]
  it('接洽中只含未結案且未正式確認的', () => { expect(negotiatingCases(eng).map(e => e.id)).toEqual([1, 2]) })
  it('逾期排前面、未設定排最後', () => { expect(sortByDue([eng[1], eng[0]]).map(e => e.id)).toEqual([1, 2]) })
  it('執行中以參訪日為單位', () => {
    expect(executingDays([{ id: 'a', status: 'confirmed' }, { id: 'b', status: 'negotiating' }, { id: 'c', status: 'awaiting_results' }]).map(d => d.id)).toEqual(['a', 'c'])
  })
  it('狀態轉換表與資料庫一致：不能跳級、結案後不可再改', () => {
    expect(NEXT_STEPS.executed).toEqual(['awaiting_results']); expect(NEXT_STEPS.closed).toEqual([]); expect(NEXT_STEPS.date_tentative).not.toContain('confirmed')
  })
})
describe('Word 匯出', () => {
  const day = {
    title: '嘉義測試參訪日', confirmed_date: '2027-03-10', tentative_date: null, expected_headcount: 30, bus_status: 'booked', leader_teacher: '王老師', assembly_point: null,
    visit_company_stops: [{ companies: { legal_name: '示範企業A' } }], visit_school_participants: [{ schools: { name: '吳鳳科技大學' }, departments: { name: '資訊管理系' } }],
    itinerary_items: [{ id: 'i2', start_time: '15:30:00', title: '返程', content: null, owner_name: null, note: null }, { id: 'i1', start_time: '09:40:00', title: '企業參訪 <A&B>', content: '導覽', owner_name: '企業窗口', note: '穿包鞋' }],
    visit_lunches: { mode: 'box', meal_time: '12:00:00', venue: '示範便當店', meals: 30, special_diet_meals: 2, budget_per_person: 100, status: 'ordered' },
    visit_day_attendees: [{ name: '林主任', org_title: '示範機關', role: '長官', attendance: 'confirmed', note: '致詞' }],
  }
  it('時間軸依時間排序並自動排入午餐', () => { expect(dayTimeline(day).map(x => x.t)).toEqual(['09:40', '12:00', '15:30']) })
  it('產生合法 docx：特殊字元已跳脫、空欄位顯示「未定」', async () => {
    const bytes = await buildDocx(dayDocBody(day, true))
    const zip = await JSZip.loadAsync(bytes); const xml = await zip.file('word/document.xml')!.async('string')
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['[Content_Types].xml', 'word/document.xml', 'word/styles.xml']))
    expect(xml).toContain('企業參訪 &lt;A&amp;B&gt;'); expect(xml).not.toContain('<A&B>')
    expect(xml).toContain('116/3/10'); expect(xml).toContain('集合地點'); expect(xml).toContain('未定'); expect(xml).toContain('林主任')
  })
  it('接洽清單 Word 不含內部欄位', () => {
    const body = engagementsDocBody([{ schools: { name: '某校' }, companies: null, company_status: 'asked', next_followup_on: null, internal_notes: '機密' }], true)
    expect(body).toContain('某校'); expect(body).not.toContain('機密')
  })
  it('CSV 帶 BOM 並正確跳脫引號', () => { expect(toCSV(['a'], [['he said "hi", ok']])).toBe('\ufeff"a"\r\n"he said ""hi"", ok"') })
})
