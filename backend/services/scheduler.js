import {env} from '../config/env.js';
import {transaction} from '../config/db.js';
import {Command,Medication} from '../models/index.js';
import {lockDevice} from './device-state.js';
import {occurrenceDates,unresolved} from './domain.js';
import {notify,runPush,stockAlert} from './notifications.js';

export async function scheduleTick(now=new Date()){
 await transaction(async session=>{
   const d=await lockDevice(session);
   if(d.online&&d.lastSeenAt&&now-d.lastSeenAt>=env.OFFLINE_AFTER_SECONDS*1000){
     d.online=false;await d.save({session});
     await notify('offline:'+d.lastSeenAt.toISOString(),'device_offline','Dispenser offline','No recent device connection. Check the dispenser.',{session});
   }
   // Only authorized starts can have an outstanding motor result.
   const closing=await Command.find({deviceId:d._id,state:{$in:['queued','offered','accepted','started','cancel_requested']},expiresAt:{$lte:now}}).session(session);
   for(const c of closing){
     if(!c.startedAt){
       c.state='expired';c.reason='No authorized start before expiry';c.finishedAt=now;
       await notify('expired:'+c._id,'dose_expired','Scheduled dose expired',c.bench?c.pillName+' • Window closed without a report. Offline results may arrive later.':c.pillName+' was not authorized at the device.',{session,commandId:String(c._id)});
     }else{
       c.state='uncertain';c.reason='Window ended without confirmed outcome';
       await notify('uncertain:'+c._id,'dose_unconfirmed','Dose outcome unconfirmed',c.pillName+' • No result arrived. Check the tray before answering.',{session,commandId:String(c._id)});
     }
     await c.save({session});
   }
   const meds=await Medication.find({deviceId:d._id,active:true}).session(session);
   const until=new Date(now.getTime()+env.COMMAND_LEAD_MINUTES*60000);
   // On restart, record recent missing occurrences without executing expired doses.
   const from=new Date(now.getTime()-48*3600000);
   for(const m of meds){
     // Look up existing occurrences once per medication, even for dense schedules.
     const start=m.bench?new Date(+now-m.windowMinutes*60000-60000):from;
     const last=m.bench?new Date(+now+300000):until;
     const seen=await Command.find({medicationId:m._id,scheduledAt:{$gte:start,$lte:last}}).select('occurrenceKey version state').session(session);
     const existing=new Map();
     for(const c of seen){
       if(!existing.has(c.occurrenceKey))existing.set(c.occurrenceKey,[]);
       existing.get(c.occurrenceKey).push(c);
     }
     for(const occ of occurrenceDates(m,start,last,env.TIME_ZONE)){
       const previous=existing.get(occ.doseKey)||[];
       if(previous.some(c=>c.version===m.version||c.state!=='cancelled'))continue;
       const past=occ.expiresAt<=now;
       const slot=d.slots.find(s=>s.compartment===m.compartment);
       const unsettled=!m.bench&&await Command.exists({deviceId:d._id,compartment:m.compartment,state:{$in:['queued','offered','accepted','started','cancel_requested']}}).session(session);
       const configurationReady=m.bench||slot?.active&&slot.acknowledgedVersion===m.version&&slot.version===m.version;
       const reason=occ.nonexistent?'Scheduled local time does not exist; check DST schedule':past?'Window already ended':unsettled?'Previous dose not resolved':!m.bench&&m.remaining<m.dose?'Insufficient recorded stock':!configurationReady?'Awaiting configuration synchronization':null;
       // Wait for configuration ack while the window remains open.
       if(!past&&!occ.nonexistent&&(!configurationReady||unsettled))continue;
       const state=past?'expired':reason?'blocked':'queued';
       const c=new Command({...occ,bench:m.bench,occurrenceKey:occ.doseKey,doseKey:occ.doseKey+'|v'+m.version,deviceId:d._id,medicationId:m._id,pillName:m.name,compartment:m.compartment,version:m.version,requested:m.dose,state,reason:reason||undefined,finishedAt:state==='queued'?undefined:now});
       await c.save({session});
       if(m.bench && state==='queued' && m.remaining<m.dose)
         await notify('short:'+c._id,'low_stock',m.remaining?'Insufficient test stock':'Empty compartment',m.name+' • '+m.remaining+' available for '+m.dose+' requested.',{session,commandId:String(c._id)});
       if(state==='queued'&&now<occ.scheduledAt)await notify('upcoming:'+c._id,'upcoming','Upcoming medication',m.name+' is scheduled soon.',{session,commandId:String(c._id),expiresAt:occ.scheduledAt});
       if(state==='blocked')await notify('blocked:'+c._id,'dose_blocked','Scheduled dose unavailable',m.name+': '+reason,{session,commandId:String(c._id)});
       if(state==='expired')await notify('expired:'+c._id,'dose_expired','Scheduled dose expired',m.name+' was not authorized before expiration.',{session,commandId:String(c._id)});
     }
     await stockAlert(m,session);
   }
   const active=await Command.find({deviceId:d._id,state:{$in:['queued','offered','accepted']},scheduledAt:{$lte:now},expiresAt:{$gt:now}}).session(session);
   for(const c of active){
     await notify('due:'+c._id,'dose_due','Scheduled medication due',c.bench?c.pillName+' • Dummy test due. Check the LCD before pressing the button.':c.pillName+' is due. Check dispenser availability and press its physical button when enabled.',{session,commandId:String(c._id),expiresAt:c.expiresAt});
     if(env.EXPIRY_REMINDER_MINUTES&&c.expiresAt-now<=env.EXPIRY_REMINDER_MINUTES*60000)
       await notify('expiry-reminder:'+c._id,'expiring','Medication window ending soon',c.pillName+' dispensing window ends soon.',{session,commandId:String(c._id),expiresAt:c.expiresAt});
   }
 });
}
export function startWorkers(){
 let running=false,pushing=false;
 const schedule=async()=>{if(running)return;running=true;try{await scheduleTick()}catch(e){console.error('Scheduler error:',e.name,e.code||'',e.message)}finally{running=false}};
 const push=async()=>{if(pushing)return;pushing=true;try{await runPush()}catch(e){console.error('Push worker error:',e.name,e.code||'')}finally{pushing=false}};
 const a=setInterval(schedule,env.SCHEDULER_INTERVAL_MS),b=setInterval(push,10000);
 void schedule();void push();
 return ()=>{clearInterval(a);clearInterval(b)};
}
