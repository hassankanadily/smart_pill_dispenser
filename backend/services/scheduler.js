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
   // Once a command has been offered we cannot assume it was never executed.
   const closing=await Command.find({deviceId:d._id,state:{$in:['queued','offered','accepted','started','cancel_requested']},expiresAt:{$lte:now}}).session(session);
   for(const c of closing){
     if(c.state==='queued'&&!c.offeredAt){
       c.state='expired';c.reason='Never offered';c.finishedAt=now;
       await notify('expired:'+c._id,'dose_expired','Scheduled dose expired',c.pillName+' was not authorized at the device.',{session,commandId:String(c._id)});
     }else{
       c.state='uncertain';c.reason='Window ended without confirmed outcome';
       await notify('uncertain:'+c._id,'dose_unconfirmed','Dose outcome unconfirmed',c.pillName+' requires confirmation from the dispenser. Do not request an automatic replacement.',{session,commandId:String(c._id)});
     }
     await c.save({session});
   }
   const meds=await Medication.find({deviceId:d._id,active:true}).session(session);
   const until=new Date(now.getTime()+env.COMMAND_LEAD_MINUTES*60000);
   // On restart, record recent missing occurrences without executing expired doses.
   const from=new Date(now.getTime()-48*3600000);
   for(const m of meds){
     for(const occ of occurrenceDates(m,from,until,env.TIME_ZONE)){
       const previous=await Command.find({occurrenceKey:occ.doseKey}).session(session);
       if(previous.some(c=>c.version===m.version||c.state!=='cancelled'))continue;
       const past=occ.expiresAt<=now;
       const slot=d.slots.find(s=>s.compartment===m.compartment);
       const unsettled=await Command.exists({deviceId:d._id,compartment:m.compartment,state:{$in:unresolved}}).session(session);
       const configurationReady=slot?.active&&slot.acknowledgedVersion===m.version&&slot.version===m.version;
       const reason=occ.nonexistent?'Scheduled local time does not exist; check DST schedule':past?'Window already ended':m.needsReconciliation?'Stock requires reconciliation':unsettled?'Previous dose not resolved':m.remaining<m.dose?'Insufficient recorded stock':!configurationReady?'Awaiting configuration synchronization':null;
       // Wait for configuration ack until scheduled time rather than permanently blocking at lead time.
       if(reason==='Awaiting configuration synchronization'&&now<occ.scheduledAt)continue;
       const state=past?'expired':reason?'blocked':'queued';
       const c=new Command({...occ,occurrenceKey:occ.doseKey,doseKey:occ.doseKey+'|v'+m.version,deviceId:d._id,medicationId:m._id,pillName:m.name,compartment:m.compartment,version:m.version,requested:m.dose,state,reason:reason||undefined,finishedAt:state==='queued'?undefined:now});
       await c.save({session});
       if(state==='queued'&&now<occ.scheduledAt)await notify('upcoming:'+c._id,'upcoming','Upcoming medication',m.name+' is scheduled soon.',{session,commandId:String(c._id),expiresAt:occ.scheduledAt});
       if(state==='blocked')await notify('blocked:'+c._id,'dose_blocked','Scheduled dose unavailable',m.name+': '+reason,{session,commandId:String(c._id)});
       if(state==='expired')await notify('expired:'+c._id,'dose_expired','Scheduled dose expired',m.name+' was not authorized before expiration.',{session,commandId:String(c._id)});
     }
     await stockAlert(m,session);
   }
   const active=await Command.find({deviceId:d._id,state:{$in:['queued','offered','accepted']},scheduledAt:{$lte:now},expiresAt:{$gt:now}}).session(session);
   for(const c of active){
     await notify('due:'+c._id,'dose_due','Scheduled medication due',c.pillName+' is due. Check dispenser availability and press its physical button when enabled.',{session,commandId:String(c._id),expiresAt:c.expiresAt});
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
