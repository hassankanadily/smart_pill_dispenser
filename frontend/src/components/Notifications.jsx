import {useEffect,useState} from 'react';
import {Bell,BellOff,CalendarDays,Check,CheckCircle2,ChevronRight,Clock3,Package,RefreshCw,TriangleAlert} from 'lucide-react';
import {Button,Dialog,Loading,Notice} from './UI.jsx';
import {disablePush,enablePush,getSubscription,supportsPush} from '../push.js';
import {prettyDate} from '../domain.js';
const typeIcon=type=>type==='dispensed'?CheckCircle2:['upcoming','dose_due','expiring'].includes(type)?Clock3:['low_stock','out_of_stock'].includes(type)?Package:['hardware_error','dispensing_problem','dose_unconfirmed','dose_expired','device_offline','configuration_error','temperature_high','dose_blocked'].includes(type)?TriangleAlert:Bell;
function TestStock({outcome,data,request,onSaved}){
 const med=data.medications.find(m=>m._id===outcome.medicationId && m.version===outcome.version);
 const [value,setValue]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 if(outcome.manualRemaining!=null)return <p role="status">Count saved. {outcome.manualRemaining} remaining.</p>;
 if(!med)return <p>Previous assignment. Current stock is unchanged.</p>;
 async function save(){
  setBusy(true);setError('');
  try{
   await request('/api/commands/'+outcome.id+'/stock',{method:'POST',body:{remaining:Number(value),expected:med.remaining}});
   await onSaved();
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 return <div className="receipt"><label>Correct remaining stock (currently {med.remaining})
  <input type="number" min="0" max="100000" inputMode="numeric" value={value} onChange={e=>setValue(e.target.value)}/></label>
  <div><button disabled={busy||!/^\d+$/.test(value)||Number(value)>100000} onClick={save}>Save count</button></div>
  {error&&<p role="alert">{error}</p>}</div>
}
function Receipt({outcome,request,onSaved,zone}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function answer(choice){
   if(busy)return;
   setBusy(true);setError('');
   try{
     await request('/api/commands/'+outcome.id+'/receipt',{method:'POST',body:{choice}});
     await onSaved();
   }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 if(outcome.choice)return <p role="status">{outcome.choice==='received'?'You confirmed receiving the full dose.':(outcome.choice==='missing'?'Missing pills reported.':'Uncertain result recorded.')+' Check the tray and ask the nurse to verify before taking any more. No repeat was sent.'}</p>;
 return <div className="receipt">
  <small>Compartment {outcome.compartment} · {prettyDate(outcome.scheduledAt,zone)}</small>
  <strong>Did you receive {outcome.requested===1?'the pill':'all '+outcome.requested+' pills'}?</strong>
  <div>{[['received','Yes'],['missing','No'],['unsure','Not sure']].map(([choice,label])=><button key={choice} disabled={busy} onClick={()=>answer(choice)}>{label}</button>)}</div>
  {error&&<p role="alert">{error}</p>}
 </div>
}
export default function Notifications({data,request,onClose,refresh,toast}){
 const [notes,setNotes]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[pushError,setPushError]=useState(''),[subscribed,setSubscribed]=useState(false),[pushBusy,setPushBusy]=useState(false),[markBusy,setMarkBusy]=useState(false);
 const enabled=Boolean(data?.settings?.pushEnabled),supported=supportsPush();
 async function load(){setLoading(true);setError('');try{setNotes(await request('/api/notifications?limit=100'));}catch(e){setError(e.message)}finally{setLoading(false)}}
 useEffect(()=>{void load();if(supported)getSubscription().then(s=>setSubscribed(Boolean(s))).catch(()=>{});const timer=setInterval(()=>{if(!document.hidden)void request('/api/notifications?limit=100').then(setNotes).catch(()=>{})},15000);return()=>clearInterval(timer)},[]);
 async function selectPush(){
   if(pushBusy)return;setPushBusy(true);setPushError('');
   try{if(subscribed){await disablePush(request);setSubscribed(false);toast('Push notifications disabled on this browser.')}else{await enablePush(request);setSubscribed(true);toast('Push subscription registered.');}}
   catch(e){setPushError(e.message);setSubscribed(Boolean(await getSubscription().catch(()=>null)));}
   finally{setPushBusy(false)}
 }
 async function mark(id){
  if(markBusy)return;setMarkBusy(true);setError('');
  try{await request(id?'/api/notifications/'+id+'/read':'/api/notifications/read-all',{method:'PATCH'});setNotes(n=>n.map(x=>!id||x._id===id?{...x,readAt:new Date().toISOString()}:x));await refresh();}
  catch(e){setError(e.message)}finally{setMarkBusy(false)}
 }
 return <Dialog title="Notifications" onClose={onClose} className="notifications-dialog">
  <div className="push-panel"><div className="push-head"><span className="push-icon">{subscribed?<Bell size={22}/>:<BellOff size={22}/>}</span><div><strong>Phone notifications</strong><p>{subscribed?'This browser has a push subscription.':'Receive reminders and dispenser alerts.'}</p></div></div>
   {!enabled?<p className="push-hint">Web Push is not configured on the backend yet. Notification history is still available.</p>:!supported?<p className="push-hint">Use HTTPS or localhost in a supported browser. On iPhone, add the website to your Home Screen.</p>:<Button kind="secondary" busy={pushBusy} onClick={selectPush}>{subscribed?'Disable push notifications':'Enable push notifications'}</Button>}
   {pushError&&<Notice tone="error">{pushError}</Notice>}
  </div>
  <div className="notification-toolbar"><button className="text-btn" disabled={loading} onClick={load}><RefreshCw size={15}/> Refresh</button><button className="text-btn" disabled={markBusy||!notes.some(n=>!n.readAt)} onClick={()=>mark(null)}><Check size={16}/> Mark all read</button></div>
  {error&&<Notice tone="error">{error}</Notice>}
  {loading?<Loading label="Loading notifications…"/>:!notes.length?<div className="notification-empty"><Bell size={30}/><strong>No notifications yet</strong></div>:<div className="notification-list">{notes.map(n=>{const Icon=typeIcon(n.type);return <article key={n._id} className={'notification-item'+(n.readAt?'':' unread')}><div className="notification-icon"><Icon size={21}/></div><div className="notification-copy"><div className="notification-title"><strong>{n.title}</strong>{!n.readAt&&<span className="unread-indicator"/>}</div><p>{n.body}</p><time>{prettyDate(n.createdAt||n.eligibleAt,data?.settings?.timezone||'Africa/Cairo')}</time>{n.outcome?.bench?<TestStock outcome={n.outcome} data={data} request={request} onSaved={async()=>{await load();await refresh()}}/>:n.outcome&&<Receipt outcome={n.outcome} request={request} zone={data?.settings?.timezone||'Africa/Cairo'} onSaved={async()=>{await load();await refresh()}}/>}{!n.readAt&&<button className="text-btn" disabled={markBusy} onClick={()=>mark(n._id)}>Mark read <ChevronRight size={13}/></button>}</div></article>})}</div>}
 </Dialog>;
}
