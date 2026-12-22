import { useCallback, useEffect, useState, type ReactNode } from 'react'

type Listener = (m: string) => void
const listeners = new Set<Listener>()
export const toast = (m: string) => listeners.forEach(l => l(m))
export function Toaster() {
  const [msg, setMsg] = useState('')
  useEffect(() => {
    let t: number
    const l: Listener = m => { setMsg(m); window.clearTimeout(t); t = window.setTimeout(() => setMsg(''), 3200) }
    listeners.add(l); return () => { listeners.delete(l); window.clearTimeout(t) }
  }, [])
  return msg ? <div className="toast" role="status">{msg}</div> : null
}

/** 執行 Supabase 呼叫；失敗時顯示中文錯誤並回傳 null */
export async function run<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>, ok?: string): Promise<T | null> {
  try {
    const { data, error } = await p
    if (error) { toast(`操作失敗：${error.message}`); return null }
    if (ok) toast(ok)
    return (data ?? true) as T
  } catch (e) { toast(`操作失敗：${(e as Error).message}`); return null }
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stable = useCallback(fn, deps)
  useEffect(() => {
    let alive = true; setLoading(true)
    stable().then(d => { if (alive) { setData(d); setLoading(false) } })
      .catch(e => { if (alive) { toast(`讀取失敗：${(e as Error).message}`); setLoading(false) } })
    return () => { alive = false }
  }, [stable, tick])
  return { data, loading, reload: () => setTick(t => t + 1) }
}

export const Tag = ({ kind, children }: { kind?: 'od' | 'ok'; children: ReactNode }) => <span className={`tag ${kind ?? ''}`}>{children}</span>
export const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="fld">{label}{children}</label>
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>
export function Opts({ list }: { list: [string, string][] | string[] }) {
  return <>{(list as (string | [string, string])[]).map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{t}</option> })}</>
}
export const nz = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null)
export const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v))
