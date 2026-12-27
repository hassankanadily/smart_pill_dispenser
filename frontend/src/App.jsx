import {useCallback,useEffect,useRef,useState} from 'react';
import {CheckCircle2,Download,X} from 'lucide-react';
import {api,clearLegacySession} from './api.js';
import Login from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import MedicationForm from './pages/MedicationForm.jsx';
import Notifications from './components/Notifications.jsx';
import {Brand,Loading,Notice,PageHeader,Retry} from './components/UI.jsx';

const readRoute=()=>window.location.hash.slice(1)||'/';
function useRoute(){
 const [route,setRoute]=useState(readRoute);
 useEffect(()=>{function change(){setRoute(readRoute());window.scrollTo({top:0,behavior:'instant'})}window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change)},[]);
 const navigate=useCallback(path=>{if(readRoute()===path){window.scrollTo(0,0);return;}window.location.hash=path;},[]);
 return [route,navigate];
}
function useDashboard(request){
 const [data,setData]=useState(null),[error,setError]=useState(''),[stale,setStale]=useState(false);
 const running=useRef(null),generation=useRef(0),active=useRef(true);
 const refresh=useCallback(async()=>{
   const g=++generation.current;running.current?.abort();const controller=new AbortController();running.current=controller;
   try{const value=await request('/api/dashboard',{signal:controller.signal});if(active.current&&g===generation.current){setData(value);setError('');setStale(false);}return value;}
   catch(e){if(active.current&&!controller.signal.aborted&&g===generation.current){setError(e.message);setStale(true);}return null;}
   finally{if(running.current===controller)running.current=null;}
 },[request]);
 useEffect(()=>{active.current=true;void refresh();const interval=setInterval(()=>{if(!document.hidden&&!running.current)void refresh()},5000);
  function visible(){if(!document.hidden)void refresh()}window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
  return()=>{active.current=false;running.current?.abort();clearInterval(interval);window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)}
 },[refresh]);
 return {data,error,stale,refresh};
}
function DashboardApp({logout,sessionExpired,route,navigate,installPrompt,setInstallPrompt,logoutError}){
 const request=useCallback(async(path,opts={})=>{
   try{return await api(path,opts)}
   catch(e){if(e.status===401)sessionExpired();throw e;}
 },[sessionExpired]);
 const {data,error,stale,refresh}=useDashboard(request);
 const [message,setMessage]=useState('');
 const toastTimer=useRef(null);
 const toast=useCallback(text=>{clearTimeout(toastTimer.current);setMessage(text);toastTimer.current=setTimeout(()=>setMessage(''),5000)},[]);
 useEffect(()=>()=>clearTimeout(toastTimer.current),[]);
 const notifications=route==='/notifications';
 const add=route.split('?')[0]==='/medications/new';
 const edit=route.match(/^\/medications\/([a-f\d]{24})\/edit$/i);
 const selected=new URLSearchParams(route.split('?')[1]||'').get('compartment')||'';
 const isHome=!add&&!edit;
 return <div className="app-shell">
  {logoutError&&<div style={{padding:'12px 22px 0'}}><Notice tone="error">{logoutError}</Notice></div>}
  {isHome?<Home data={data} error={error} stale={stale} refresh={refresh} request={request} navigate={navigate} logout={logout} toast={toast}/>:data?<MedicationForm key={route} id={edit?.[1]} preselect={selected} data={data} request={request} navigate={navigate} refresh={refresh} toast={toast}/>:<main className="form-page"><PageHeader title={edit?'Edit Medication':'Add Medication'} onBack={()=>navigate('/')}/>{error?<Notice tone="error" action={<Retry onClick={refresh}/>}>{error}</Notice>:<Loading/>}</main>}
  {isHome&&installPrompt&&<button className="install-btn text-btn" onClick={async()=>{try{await installPrompt.prompt();await installPrompt.userChoice;}finally{setInstallPrompt(null)}}}><Download size={15}/> Install app</button>}
  {notifications&&<Notifications data={data} request={request} onClose={()=>navigate('/')} refresh={refresh} toast={toast}/>}
  {message&&<div className="toast" role="status"><CheckCircle2 size={20}/><span>{message}</span><button className="toast-close" onClick={()=>setMessage('')} aria-label="Dismiss message"><X size={16}/></button></div>}
 </div>;
}
export default function App(){
 const [session,setSession]=useState(null),[expired,setExpired]=useState(false),[route,navigate]=useRoute();
 const [checking,setChecking]=useState(true),[checkError,setCheckError]=useState(''),[logoutError,setLogoutError]=useState('');
 const generation=useRef(0),loggingOut=useRef(false);
 const [installPrompt,setInstallPrompt]=useState(null);
 useEffect(()=>{const cb=e=>{e.preventDefault();setInstallPrompt(e)};window.addEventListener('beforeinstallprompt',cb);const installed=()=>setInstallPrompt(null);window.addEventListener('appinstalled',installed);return()=>{window.removeEventListener('beforeinstallprompt',cb);window.removeEventListener('appinstalled',installed)}},[]);
 const checkSession=useCallback(async()=>{
   const attempt=++generation.current;setChecking(true);setCheckError('');
   try{
     const value=await api('/api/auth/session',{timeout:75000});
     if(attempt===generation.current){setSession(value);setExpired(false)}
   }catch(e){
     if(attempt===generation.current){
       if(e.status===401){setSession(null)}
       else setCheckError(e.message);
     }
   }finally{if(attempt===generation.current)setChecking(false)}
 },[]);
 useEffect(()=>{clearLegacySession();void checkSession();return()=>{generation.current++}},[checkSession]);
 const sessionExpired=useCallback(()=>{if(loggingOut.current)return;setSession(null);setExpired(true);setLogoutError('')},[]);
 const logout=useCallback(async()=>{
   if(loggingOut.current)return;loggingOut.current=true;setLogoutError('');
   try{
     await api('/api/auth/session',{method:'DELETE',timeout:75000});
     generation.current++;clearLegacySession();setSession(null);setExpired(false);window.location.hash='/';
   }catch(e){setLogoutError('Sign-out was not confirmed. Reconnect and try again. '+e.message)}
   finally{loggingOut.current=false}
 },[]);
 const login=useCallback(s=>{generation.current++;clearLegacySession();setSession(s);setExpired(false);setLogoutError('')},[]);
 if(checking||checkError)return <div className="app-shell"><main className="login-page"><Brand large/><div className="login-card">{checking?<Loading label="Connecting to your dispenser…"/>:<Notice tone="error" action={<Retry onClick={checkSession}/>}>{checkError}</Notice>}</div></main></div>;
 return session?<DashboardApp logout={logout} sessionExpired={sessionExpired} route={route} navigate={navigate} installPrompt={installPrompt} setInstallPrompt={setInstallPrompt} logoutError={logoutError}/>:<div className="app-shell"><Login onLogin={login} expired={expired}/></div>;
}
