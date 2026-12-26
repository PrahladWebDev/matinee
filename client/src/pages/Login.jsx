import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import ThemeSwitcher from '../components/ThemeSwitcher';
import Logo from '../components/Logo';
import { Awning, Pip, Snap } from '../components/Toon';

export default function Login() {
  const auth = useAuth();
  const nav = useNavigate();
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState(false); // password box in use: Pip covers his eyes

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await api.login(u, p); await auth.refresh(); nav('/'); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <div className="login">
      <div className="stage-rays" />
      <div className="curtain l" /><div className="curtain r" />
      <div className="stage-floor" />
      <div className="theme-fab"><ThemeSwitcher /></div>

      <main className="booth-wrap">
        <Pip mood={secret ? 'peek' : err ? 'sad' : 'happy'} />
        <div className="booth">
          <div className="booth-sign"><Logo variant="full" /></div>
          <Awning id="aw-booth" />
          <form onSubmit={submit} className="login-card">
            <h1>Grab a seat!</h1>
            <p className="muted">Sign in and the show starts.</p>
            <label>Username<input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoFocus /></label>
            <label>Password<input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password"
              onFocus={() => setSecret(true)} onBlur={() => setSecret(false)} /></label>
            {err && <div className="error" role="alert">{err}</div>}
            <button className="btn accent big wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
        </div>
        <Snap />
      </main>
    </div>
  );
}
