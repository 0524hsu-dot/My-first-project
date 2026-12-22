export type DueState = 'unset' | 'overdue' | 'today' | 'upcoming'
const pad = (n: number) => String(n).padStart(2, '0')
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const todayISO = () => toISO(new Date())
export function parseISO(s: string): Date { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d) }
export function addDays(iso: string, n: number): string { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d) }
export function diffDays(iso: string, base = todayISO()): number { return Math.round((parseISO(iso).getTime() - parseISO(base).getTime()) / 86400000) }
export function fmtDate(iso?: string | null, roc = true): string {
  if (!iso) return '未設定'
  const d = parseISO(iso); return `${roc ? d.getFullYear() - 1911 : d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}
export function dueState(iso?: string | null, base = todayISO()): { state: DueState; label: string } {
  if (!iso) return { state: 'unset', label: '未設定' }
  const n = diffDays(iso, base)
  if (n < 0) return { state: 'overdue', label: `逾期 ${-n} 天` }
  if (n === 0) return { state: 'today', label: '今天' }
  return { state: 'upcoming', label: `${n} 天後` }
}
export const fmtTime = (t?: string | null) => (t ? t.slice(0, 5) : '')
