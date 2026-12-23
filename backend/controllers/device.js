import {env} from '../config/env.js';
import {transaction} from '../config/db.js';
import {Command,Medication,DeviceError} from '../models/index.js';
import {lockDevice,markSeen,slotPayload} from '../services/device-state.js';
import {commandPayload,resultState,isWithinWindow,finalStates,observedStates} from '../services/domain.js';
import {notify,stockAlert} from '../services/notifications.js';
import {invariant} from '../middleware/http.js';
import {telemetryInput,configAckInput,eventInput,resultInput,errorInput,startupInput} from '../services/validation.js';
const commandFor=(id,d,session)=>Command.findOne({_id:id,deviceId:d._id}).session(session);
const checkEventTime=t=>invariant(t.getTime()<=Date.now()+60000,400,'Device timestamp appears to be in the future');
async function withDevice(fn){
 return transaction(async session=>{const d=await lockDevice(session);await markSeen(d);const result=await fn(d,session);await d.save({session});return result;});
}
export async function poll(req,res){
 const result=await withDevice(async(d,session)=>{
   const now=new Date();
   const pending=await Command.find({deviceId:d._id,state:{$in:['queued','offered','accepted']},expiresAt:{$gt:now}}).sort({scheduledAt:1}).session(session);
   const commands=[];
   for(const c of pending){
     const slot=d.slots.find(s=>s.compartment===c.compartment);
     if(!slot?.active||slot.version!==c.version||slot.acknowledgedVersion!==c.version||slot.pillId!==String(c.medicationId))continue;
     if(c.state==='queued'){c.state='offered';c.offeredAt=now;await c.save({session});}
     commands.push(commandPayload(c));
   }
   const cancellations=await Command.find({deviceId:d._id,state:'cancel_requested'}).session(session);
   return {serverTime:now,deviceId:d._id,pollIntervalSeconds:env.POLL_INTERVAL_SECONDS,telemetryIntervalSeconds:env.TELEMETRY_INTERVAL_SECONDS,
     configurations:d.slots.filter(s=>s.acknowledgedVersion!==s.version).map(slotPayload),
     cancellations:cancellations.map(c=>({commandId:String(c._id),reason:'Configuration change requested'})),commands};
 });
 res.json(result);
}
export async function telemetry(req,res){
 const input=telemetryInput.parse(req.body);
 const result=await withDevice(async(d,session)=>{
   d.telemetry=input;d.telemetryReceivedAt=new Date();
   // A configured environmental threshold is an alert, not a universal storage recommendation.
   if(env.MAX_TEMPERATURE_C!==undefined&&input.temperature!==null&&input.temperature>env.MAX_TEMPERATURE_C){
      const bucket=Math.floor(Date.now()/3600000);
      await notify('temperature:'+d._id+':'+bucket,'temperature_high','Temperature above configured limit','Check medication storage conditions.',{session});
   }
   return {accepted:true,serverTime:new Date()};
 });
 res.json(result);
}
export async function configAck(req,res){
 const input=configAckInput.parse(req.body);
 const result=await withDevice(async(d,session)=>{
   const s=d.slots.find(s=>s.compartment===input.compartment);
   invariant(s.version===input.configurationVersion,409,'Configuration version is outdated; poll again');
   invariant(s.pillId===input.pillId&&s.active===input.active,409,'Configuration contents do not match');
   if(input.status==='success'){s.acknowledgedVersion=s.version;s.acknowledgedAt=new Date();}
   else {s.acknowledgedVersion=-1;await notify('config-error:'+d._id+':'+s.compartment+':'+s.version,'configuration_error','Compartment configuration failed',input.reason||'Check dispenser configuration.',{session});}
   return {accepted:true,configurationVersion:s.version};
 });
 res.json(result);
}
export async function commandEvent(req,res){
 const input=eventInput.parse(req.body);checkEventTime(input.timestamp);
 const result=await withDevice(async(d,session)=>{
   const c=await commandFor(input.commandId,d,session);invariant(c,404,'Command not found');
   if(finalStates.includes(c.state)){
     invariant(c.state===input.status||(input.status==='accepted'&&c.acceptedAt)||(input.status==='started'&&c.startedAt),409,'Command already finalized');
     return {accepted:true,duplicate:true,state:c.state};
   }
   if(input.status==='accepted'){
     if(c.acceptedAt)return {accepted:true,duplicate:true,state:c.state};
     invariant(c.offeredAt&&input.timestamp>=new Date(c.offeredAt.getTime()-60000)&&input.timestamp<c.expiresAt,409,'Command was not offered or acceptance was too late');
     invariant(observedStates.includes(c.state),409,'Invalid command state');
     c.acceptedAt=input.timestamp;if(c.state==='offered')c.state='accepted';
   }else if(input.status==='started'){
     if(c.startedAt)return {accepted:true,duplicate:true,state:c.state};
     invariant(c.acceptedAt&&input.timestamp>=c.acceptedAt&&isWithinWindow(c,input.timestamp),409,'Start requires accepted command within the dispensing window');
     // A local button press may race with a cancellation request. Record the real start; an edit is still blocked until resolved.
     const slot=d.slots.find(s=>s.compartment===c.compartment);
     invariant(slot.version===c.version&&slot.pillId===String(c.medicationId),409,'Configuration changed; reconcile device');
     c.startedAt=input.timestamp;c.state='started';
   }else{
     invariant(!c.startedAt&&c.offeredAt,409,'A started command requires a dispensing result');
     if(input.status==='expired')invariant(input.timestamp>=c.expiresAt,409,'Window has not expired');
     if(input.status==='cancelled')invariant(c.cancelRequestedAt,409,'Cancellation was not requested');
     if(input.status==='rejected')invariant(!c.acceptedAt,409,'Already accepted; send an appropriate terminal event');
     c.state=input.status;c.finishedAt=input.timestamp;c.reason=input.reason||input.status;
     const title=input.status==='expired'?'Scheduled dose expired':input.status==='cancelled'?'Dose command cancelled':'Dispensing command rejected';
     await notify(input.status+':'+c._id,input.status==='expired'?'dose_expired':'command_'+input.status,title,c.pillName+': '+c.reason,{session,commandId:String(c._id)});
   }
   await c.save({session});return {accepted:true,state:c.state};
 });
 res.json(result);
}
export async function dispensingResult(req,res){
 const input=resultInput.parse(req.body);checkEventTime(input.timestamp);
 const result=await withDevice(async(d,session)=>{
   const c=await commandFor(input.commandId,d,session);invariant(c,404,'Command not found');
   invariant(c.compartment===input.compartment&&String(c.medicationId)===input.pillId&&c.version===input.configurationVersion,409,'Result does not match command identity');
   invariant(resultState(c.requested,input.detected,input.status),400,'Detected count inconsistent with result status');
   const key=JSON.stringify([input.status,input.detected,input.timestamp.toISOString(),input.reason||'']);
   if(c.resultKey){invariant(c.resultKey===key,409,'Conflicting result for finalized command');return {accepted:true,duplicate:true,state:c.state};}
   invariant(c.startedAt&&input.timestamp>=c.startedAt&&['started','uncertain'].includes(c.state),409,'No matching started command; reconcile before adjusting stock');
   const m=await Medication.findById(c.medicationId).session(session);invariant(m,409,'Medication not found for result');
   // Never quietly clamp inconsistent counts or automatically issue a replacement dose.
   const stockUncertain=input.status==='unverified'||input.detected>m.remaining;
   if(!stockUncertain)m.remaining-=input.detected;
   if(input.status!=='success'||stockUncertain)m.needsReconciliation=true;
   c.stockUncertain=stockUncertain;
   c.state=input.status;c.detected=input.detected;c.finishedAt=input.timestamp;c.reason=input.reason;c.resultKey=key;
   await m.save({session});await c.save({session});
   await notify('result:'+c._id,input.status==='success'&&!stockUncertain?'dispensed':'dispensing_problem',input.status==='success'&&!stockUncertain?'Medication dispensed':'Dispensing problem',
     c.pillName+': '+input.detected+' of '+c.requested+' pills detected. '+(input.status==='success'&&!stockUncertain?'':'Check the dispenser and reconcile stock; no automatic retry.'),{session,commandId:String(c._id)});
   await stockAlert(m,session);
   return {accepted:true,state:c.state,remaining:m.remaining};
 });res.json(result);
}
export async function reportError(req,res){
 const input=errorInput.parse(req.body);
 const result=await withDevice(async(d,session)=>{
   const record=await DeviceError.findOneAndUpdate({deviceId:d._id,eventId:input.eventId},{$setOnInsert:{...input,deviceId:d._id}},{upsert:true,new:true,session});
   await notify('device-error:'+d._id+':'+input.eventId,'hardware_error','Dispenser reported an error',record.code+': '+record.description,{session});
   return {accepted:true,eventId:input.eventId};
 });res.json(result);
}
export async function startup(req,res){
 const input=startupInput.parse(req.body);
 const result=await withDevice(async(d,session)=>{
   d.bootId=input.bootId;d.reportedPending=input.pendingCommandIds;
   for(const slot of d.slots){
     const local=input.configurationVersions.find(v=>v.compartment===slot.compartment);
     if(local?.version!==slot.version)slot.acknowledgedVersion=-1;
   }
   const unresolved=await Command.find({deviceId:d._id,state:{$in:['offered','accepted','started','cancel_requested','uncertain']}}).session(session);
   return {accepted:true,serverTime:new Date(),configurations:d.slots.map(slotPayload),reconcile:unresolved.map(c=>({commandId:String(c._id),state:c.state,executionTime:c.scheduledAt,expirationTime:c.expiresAt})),pollIntervalSeconds:env.POLL_INTERVAL_SECONDS};
 });res.json(result);
}
