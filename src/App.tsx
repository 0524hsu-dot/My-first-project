import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './lib/supabase'
import { Ctx } from './lib/ctx'
import { Toaster, run, useLoad } from './components/ui'
import type { Row } from './lib/workbench'
import Login from './pages/Login'
import Home from './pages/Home'
import Itinerary from './pages/Itinerary'
import Schools from './pages/Schools'
import Companies from './pages/Companies'
import Projects from './pages/Projects'

const NAV: [string, string][] = [['home', '工作首頁'], ['itinerary', '參訪行程'], ['schools', '學校與科系'], ['companies', '企業資料庫'], ['projects', '專案設定']]

export default function App() {
  if (!configured) return (
    <main><h1>尚未設定 Supabase</h1>
      <p>請複製 <code>.env.example</code> 為 <code>.env.local</code>，填入 <code>VITE_SUPABASE_URL</code> 與 <code>VITE_SUPABASE_ANON_KEY</code> 後重新啟動。詳見 README。</p></main>)
  return <Gate />
}

function Gate() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return <main>載入中…</main>
  if (!session) return <><Login /><Toaster /></>
  return <Shell userId={session.user.id} />
}

function Shell({ userId }: { userId: string }) {
  const [page, setPage] = useState('home')
  const [focusDay, setFocusDay] = useState<string | null>(null)
  const [roc, setRocState] = useState(() => localStorage.getItem('vf_roc') !== '0')
  const [projectId, setPid] = useState<string | null>(() => localStorage.getItem('vf_project'))
  const prof = useLoad(async () => (await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()).data as Row | null, [userId])
  const projs = useLoad(async () => ((await supabase.from('projects').select('*').is('archived_at', null).order('created_at')).data ?? []) as Row[], [])
  const projects = projs.data ?? []
  const project = projects.find(p => p.id === projectId) ?? projects[0] ?? null
  const setProjectId = useCallback((id: string) => { localStorage.setItem('vf_project', id); setPid(id) }, [])
  const setRoc = (v: boolean) => { localStorage.setItem('vf_roc', v ? '1' : '0'); setRocState(v) }
  const role = (prof.data?.role as string) ?? 'viewer'

  const ctx = {
    projects, project, setProjectId, reloadProjects: async () => projs.reload(), roc, setRoc, role, focusDay,
    go: (p: string, day?: string) => { setPage(p); setFocusDay(day ?? null) },
  }
  const body = !project && page !== 'projects'
    ? <main><h1>歡迎使用</h1><p className="sub">先建立第一個專案，例如「嘉義116年度」。</p>
        <button className="btn p" onClick={() => setPage('projects')}>建立專案</button></main>
    : page === 'home' ? <Home /> : page === 'itinerary' ? <Itinerary /> : page === 'schools' ? <Schools /> : page === 'companies' ? <Companies /> : <Projects />
  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
        <nav aria-label="主選單">
          <div className="brand">VisitFlow<small>個人版參訪企畫助理</small></div>
          {project && <select aria-label="目前專案" value={project.id} onChange={e => setProjectId(e.target.value)} style={{ margin: '0 4px 8px', padding: 6, borderRadius: 8 }}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {NAV.map(([k, v]) => <button key={k} className={page === k ? 'on' : ''} onClick={() => ctx.go(k)}>{v}</button>)}
          <div className="sp" />
          <button onClick={() => setRoc(!roc)}>{roc ? '民國年' : '西元年'}（切換）</button>
          <button onClick={() => run(supabase.auth.signOut().then(() => ({ data: true, error: null })))}>登出</button>
        </nav>
        {role === 'viewer' && <div className="note" style={{ position: 'fixed', right: 12, top: 8, zIndex: 5 }}>此帳號為唯讀</div>}
        {body}
      </div>
      <Toaster />
    </Ctx.Provider>
  )
}
