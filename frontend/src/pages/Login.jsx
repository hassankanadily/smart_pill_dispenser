import {useState} from 'react';
import {LockKeyhole,Eye,EyeOff} from 'lucide-react';
import {Brand,Button,Notice} from '../components/UI.jsx';
import {api} from '../api.js';
export default function Login({onLogin,expired}){
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e){e.preventDefault();if(busy)return;setBusy(true);setError('');try{const result=await api('/api/auth/session',{method:'POST',body:{username:username.trim(),password},timeout:75000});onLogin(result);}catch(e){setError(e.message)}finally{setBusy(false);}}
 return <main className="login-page"><Brand large/><form className="login-card" onSubmit={submit}><div className="login-icon"><LockKeyhole size={25}/></div><h2>Sign in</h2><p className="muted">Connect to your pill dispenser.</p>{expired&&<Notice>Your session expired. Sign in again.</Notice>}{error&&<Notice tone="error">{error}</Notice>}<label className="field">Username<input type="text" autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} required placeholder="Enter username" /></label><label className="field">Password<div className="password-input"><input type={show?'text':'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="Enter password"/><button className="icon-btn" type="button" onClick={()=>setShow(s=>!s)} aria-label={show?'Hide password':'Show password'}>{show?<EyeOff size={20}/>:<Eye size={20}/>}</button></div></label><Button type="submit" busy={busy}>Sign in</Button></form><p className="login-footer">Use the admin credentials configured on your backend.</p></main>;
}
