import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from '../components/ui'

export default function Login() {
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
    setBusy(false); if (error) toast('登入失敗：帳號或密碼不正確')
  }
  return (
    <form className="login" onSubmit={submit}>
      <h1>VisitFlow</h1><p className="sub">個人版參訪企畫助理</p>
      <label className="fld">Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" /></label>
      <label className="fld" style={{ marginTop: 8 }}>密碼<input type="password" required value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" /></label>
      <div className="acts"><button className="btn p" disabled={busy}>{busy ? '登入中…' : '登入'}</button></div>
    </form>
  )
}
