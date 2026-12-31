// Dummy-piece protocol. A poll supplies a complete snapshot. There is no remote start route.
import {z} from 'zod';
import {env} from '../config/env.js';
import {transaction} from '../config/db.js';
import {Command,Medication,Notification} from '../models/index.js';
import {lockDevice,markSeen} from '../services/device-state.js';
import {notify,stockAlert} from '../services/notifications.js';
import {invariant} from '../middleware/http.js';
import {id,telemetryInput} from '../services/validation.js';

const syncInput=z.object({
  versions:z.array(z.number().int()).length(3),
  received:z.array(id).max(24),
  climate:telemetryInput.optional()
}).strict();

export async function sync(req,res){
  const input=syncInput.parse(req.body);
  const output=await transaction(async session=>{
    const d=await lockDevice(session);
    const offline=await markSeen(d);
    if(offline)await notify('back:'+Number(offline),'device_online','Dispenser back online','Test controller reconnected.',{session});
    if(input.climate){
      d.telemetry=input.climate;
      d.telemetryReceivedAt=new Date();
      const temp=input.climate.temperature;
      if(temp!=null&&temp>=env.MAX_TEMPERATURE_C)
        await notify('temperature:'+d._id+':'+Math.floor(Date.now()/3600000),'temperature_high','High temperature',temp+' °C measured.',{session});
    }
    const now=new Date();
    const meds=await Medication.find({deviceId:d._id,bench:true,active:true}).session(session);
    const slots=[1,2,3].map(n=>{
      const s=d.slots.find(x=>x.compartment===n);
      const m=meds.find(x=>x.compartment===n && String(x._id)===s.pillId && x.version===s.version);
      if(m && input.versions[n-1]===s.version && s.acknowledgedVersion!==s.version){
        s.acknowledgedVersion=s.version;s.acknowledgedAt=now;
      }
      return [m?s.version:-1,m?.remaining??0];
    });
    if(input.received.length)await Command.updateMany({deviceId:d._id,bench:true,_id:{$in:input.received},state:'offered'},
       {$set:{state:'accepted',acceptedAt:now}},{session});
    const pending=await Command.find({deviceId:d._id,bench:true,state:{$in:['queued','offered','accepted']},expiresAt:{$gt:now},
      scheduledAt:{$lte:new Date(+now+300000)}}).sort({scheduledAt:1,compartment:1}).session(session);
    const jobs=[];
    for(const c of pending){
      if(slots[c.compartment-1][0]!==c.version)continue;
      if(c.state==='queued'){c.offeredAt=now;c.state='offered';await c.save({session});}
      jobs.push([String(c._id),c.compartment,c.version,+c.scheduledAt/1000,+c.expiresAt/1000,c.requested]);
    }
    await d.save({session});
    return {protocol:1,device:d._id,clock:Math.floor(Date.now()/1000),slots,jobs};
  });
  res.json(output);
}

const report=z.object({id,attempts:z.number().int().min(0).max(50),detected:z.number().int().min(0).max(65535),
  interrupted:z.boolean(),start:z.number().int().positive()}).strict();

export async function result(req,res){
  const data=report.parse(req.body);
  const answer=await transaction(async session=>{
    const d=await lockDevice(session);
    const c=await Command.findOne({_id:data.id,deviceId:d._id,bench:true}).session(session);
    invariant(c,404,'Test command missing');
    if(c.resultKey)return {saved:true,duplicate:true};
    const start=new Date(data.start*1000);
    invariant(c.offeredAt && data.attempts<=c.requested && start>=c.scheduledAt && start<c.expiresAt,409,'Invalid test record');
    const m=await Medication.findById(c.medicationId).session(session);
    const current=m?.active && m.version===c.version && c.state!=='cancelled';
    c.startedAt=start;c.finishedAt=new Date();c.resultKey='bench:'+data.id;
    c.interrupted=data.interrupted;c.attempted=data.attempts;c.detected=data.detected;
    c.debited=current?Math.min(m.remaining,data.detected):0;
    if(current){
      m.remaining-=c.debited;
      await m.save({session});await stockAlert(m,session);
    }
    const short=data.attempts<c.requested;
    const mismatch=data.detected!==c.requested;
    const issue=!current||short||mismatch||data.interrupted;
    c.state=issue?'unverified':'success';
    c.stockUncertain=issue;
    c.reason=!current?'Previous assignment. Current stock unchanged.':data.interrupted?'Interrupted. Check the tray.':
      !data.attempts?'Empty compartment skipped.':short?'Insufficient stock. Check the tray.':mismatch?'Check the tray.':'Test complete.';
    await c.save({session});
    await Notification.updateMany({commandId:data.id,type:{$in:['dose_due','expiring','upcoming','dose_expired']}},{$set:{readAt:new Date(),expiresAt:new Date()}},{session});
    await notify('result:'+data.id,issue?'dispensing_problem':'dispensed',
      data.interrupted?'Test interrupted':!current?'Late test report':!data.attempts?'Empty compartment':short?'Insufficient test stock':mismatch?'Check test count':'Test finished',
      c.pillName+' • Expected '+c.requested+', detected '+data.detected+'. '+c.reason,{session,commandId:data.id});
    return {saved:true};
  });
  res.json(answer);
}

export async function correct(req,res){
  const {remaining,expected}=z.object({remaining:z.number().int().min(0).max(100000),expected:z.number().int().min(0).max(100000)}).strict().parse(req.body);
  const commandId=id.parse(req.params.id);
  const answer=await transaction(async session=>{
    const d=await lockDevice(session);
    const c=await Command.findOne({_id:commandId,deviceId:d._id,bench:true,state:'unverified'}).session(session);
    invariant(c,404,'Test result unavailable');
    if(c.reviewedAt)return {saved:true};
    const m=await Medication.findOne({_id:c.medicationId,active:true,version:c.version,deviceId:d._id,bench:true}).session(session);
    invariant(m && m.remaining===expected,409,'Stock changed. Reopen notifications and check the current count.');
    m.remaining=remaining;m.stockResetAt=new Date();
    c.manualRemaining=remaining;c.reviewedAt=new Date();c.review='counted';
    await m.save({session});await c.save({session});await stockAlert(m,session);
    await Notification.updateMany({commandId},{$set:{readAt:new Date()}},{session});
    return {saved:true};
  });
  res.json(answer);
}
