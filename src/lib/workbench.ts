import { dueState } from './dates'
export type Row = Record<string, any>
export const PRE_CONFIRM = ['draft', 'negotiating', 'date_tentative']
export const EXECUTING = ['confirmed', 'preparing', 'executed', 'awaiting_results']
/** 接洽中：未結案，且尚未排入參訪日或參訪日尚未正式確認 */
export function negotiatingCases(engagements: Row[]): Row[] {
  return engagements.filter(e => !e.closed_at && (!e.visit_days || PRE_CONFIRM.includes(e.visit_days.status)))
}
/** 執行中：已正式確認以後的參訪日，一個參訪日一列 */
export function executingDays(days: Row[]): Row[] { return days.filter(d => EXECUTING.includes(d.status)) }
export function sortByDue(list: Row[]): Row[] {
  const rank = (e: Row) => (e.next_followup_on ? e.next_followup_on : '9999-12-31')
  return [...list].sort((a, b) => rank(a).localeCompare(rank(b)))
}
export const isDueNow = (e: Row) => { const s = dueState(e.next_followup_on).state; return s === 'overdue' || s === 'today' }
export const one = <T,>(x: T | T[] | null | undefined): T | undefined => (Array.isArray(x) ? x[0] : x ?? undefined)
