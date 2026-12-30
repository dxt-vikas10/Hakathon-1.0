import { useEffect, useState, type FormEvent } from 'react';
import { Activity, ArrowRight, BatteryCharging, Eye, EyeOff, LockKeyhole, Network, ShieldCheck, Zap } from 'lucide-react';
import App from '../App';
import RecoveryPortal from '../maintenance/RecoveryPortal';
import { ApiError, getSession, signIn, signOut, signUp, type User } from './client';
import './auth.css';

export default function AuthGate(){
  const [user,setUser]=useState<User|null>(null);
  const [checking,setChecking]=useState(true);
  const [mode,setMode]=useState<'login'|'signup'>('login');
  const [username,setUsername]=useState('');
  const [name,setName]=useState('');
  const [password,setPassword]=useState('');
  const [show,setShow]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setChecking(true);
    getSession(controller.signal).then(setUser).catch(e=>{
      if(!controller.signal.aborted && !(e instanceof ApiError&&e.status===401))setError('Backend unavailable. Start the SwapNexus backend and retry.');
    }).finally(()=>{if(!controller.signal.aborted)setChecking(false)});
    const expired=()=>{setUser(null);setPassword('');setError('Session expired. Please sign in again.');};
    window.addEventListener('swapnexus-session-expired',expired);
    return()=>{controller.abort();window.removeEventListener('swapnexus-session-expired',expired)};
  },[retry]);
  async function submit(e:FormEvent){
    e.preventDefault();setBusy(true);setError('');
    try{const result=mode==='signup'?await signUp(name,username,password):await signIn(username,password);setUser(result);setPassword('');}
    catch(e){setError(e instanceof ApiError?e.message:'Could not contact authentication service. Check the backend and try again.');}
    finally{setBusy(false);}
  }
  async function logout(){
    setBusy(true);setError('');
    try{await signOut();setUser(null);setPassword('');setMode('login');}
    catch{setError('Sign out failed. Please retry to revoke your session.');}
    finally{setBusy(false);}
  }
  if(checking)return <div className="auth-loading" role="status"><Zap size={28}/> Checking session…</div>;
  if(user && (user.role === 'technician' || user.role === 'partner')) return <RecoveryPortal user={user} onLogout={()=>void logout()}/>;
  if(user)return <><App user={user} onLogout={()=>void logout()} logoutBusy={busy}/>{error&&<div className="auth-session-error" role="alert">{error}</div>}</>;
  return <main className="auth-shell">
    <section className="auth-brand-panel">
      <div className="auth-brand"><Zap size={25} fill="currentColor"/> SWAP<span>NEXUS</span> AI</div>
      <div className="auth-hero">
        <div className="auth-system"><span/> Intelligent EV infrastructure</div>
        <h1>Power the next<br/>move<span>.</span></h1>
        <p>One connected workspace for battery swapping, station intelligence and network operations.</p>
        <div className="auth-grid">
          <div><BatteryCharging/><strong>Battery availability</strong><small>Inventory insights</small></div>
          <div><Network/><strong>Station network</strong><small>Geographic visibility</small></div>
          <div><Activity/><strong>Intelligent routing</strong><small>Driver experience</small></div>
        </div>
      </div>
      <div className="auth-brand-foot">SwapNexus AI · Hackathon prototype</div>
    </section>
    <section className="auth-form-panel">
      <div className="auth-form-card">
        <div className="auth-mobile-brand"><Zap size={23}/> SWAPNEXUS AI</div>
        <div className="auth-lock"><LockKeyhole size={24}/></div>
        <h2>{mode==='login'?'Welcome back':'Create your driver account'}</h2>
        <p>{mode==='login'?'Sign in to your workspace.':'Get access to station discovery and driver routing.'}</p>
        <form onSubmit={submit}>
          {mode==='signup'&&<label>Display name<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required maxLength={80}/></label>}
          <label>Username<input autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} required minLength={3} maxLength={32} pattern={String.raw`[A-Za-z0-9_][A-Za-z0-9_.\-]{2,31}`}/></label>
          <label>Password<div className="auth-password"><input type={show?'text':'password'} autoComplete={mode==='login'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)} required minLength={12} maxLength={256}/><button type="button" className="auth-eye" onClick={()=>setShow(!show)} aria-label={show?'Hide password':'Show password'}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button></div></label>
          {mode==='signup'&&<small className="auth-helper">Use at least 12 characters.</small>}
          {error&&<div className="auth-error" role="alert">{error}<button type="button" onClick={()=>{setError('');setRetry(v=>v+1)}}>Retry connection</button></div>}
          <button type="submit" className="auth-submit" disabled={busy}>{busy?'Please wait…':mode==='login'?'Sign in':'Create account'}<ArrowRight size={18}/></button>
        </form>
        <div className="auth-switch">{mode==='login'?'New to SwapNexus?':'Already have an account?'} <button type="button" disabled={busy} onClick={()=>{setMode(mode==='login'?'signup':'login');setPassword('');setError('')}}>{mode==='login'?'Create driver account':'Sign in'}</button></div>
        <div className="auth-foot"><ShieldCheck size={16}/> Operator, admin, technician and partner accounts are provisioned by the team.</div>
      </div>
    </section>
  </main>;
}
