import {z} from 'zod';
import jwt from 'jsonwebtoken';
import {env} from '../config/env.js';
import {Medication,Command,Notification,Subscription,DeviceError} from '../models/index.js';
import {safeEqual,invariant} from '../middleware/http.js';
import {medInput,id} from '../services/validation.js';
import {createMedication,updateMedication,getOverview,lockDevice} from '../services/device-state.js';
import {transaction} from '../config/db.js';
import {notify,stockAlert,pushEnabled} from '../services/notifications.js';
import {unresolved} from '../services/domain.js';
export function login(req,res){
 const input=z.object({username:z.string().max(100),password:z.string().max(500)}).strict().parse(req.body);
 invariant(safeEqual(input.username,env.ADMIN_USERNAME)&&safeEqual(input.password,env.ADMIN_PASSWORD),401,'Incorrect credentials');
 const token=jwt.sign({},env.JWT_SECRET,{subject:env.ADMIN_USERNAME,issuer:'pill-dispenser',audience:'dashboard',algorithm:'HS256',expiresIn:'12h'});
 res.json({token,expiresInSeconds:43200,username:env.ADMIN_USERNAME});
}
export async function overview(_req,res){res.json(await getOverview())}
export async function listMedications(_req,res){res.json(await Medication.find({deviceId:env.DEVICE_ID,active:true}).sort({compartment:1}).lean())}
export async function getMedication(req,res){const m=await Medication.findOne({_id:id.parse(req.params.id),deviceId:env.DEVICE_ID,active:true}).lean();invariant(m,404,'Medication not found');res.json(m)}
const mutationResponse=(res,result,code=200)=>{
 if(result.waiting)return res.status(409).json({error:'Compartment has an outstanding dose. Cancellation requested if applicable; wait for device confirmation or reconcile before retrying.',commands:result.waiting});
 return res.status(code).json(result.medication);
};
export async function addMedication(req,res){mutationResponse(res,await createMedication(medInput.parse(req.body)),201)}
export async function editMedication(req,res){mutationResponse(res,await updateMedication(id.parse(req.params.id),medInput.parse(req.body)))}
export async function deleteMedication(req,res){const r=await updateMedication(id.parse(req.params.id),null,true);mutationResponse(res,r)}
const limitSchema=z.coerce.number().int().min(1).max(100).default(30);
export async function history(req,res){const limit=limitSchema.parse(req.query.limit);res.json(await Command.find({deviceId:env.DEVICE_ID}).sort({scheduledAt:-1}).limit(limit).lean())}
export async function errors(req,res){res.json(await DeviceError.find({deviceId:env.DEVICE_ID}).sort({createdAt:-1}).limit(limitSchema.parse(req.query.limit)).lean())}
export async function notifications(req,res){res.json(await Notification.find().sort({createdAt:-1}).limit(limitSchema.parse(req.query.limit)).lean())}
export async function readNotification(req,res){const n=await Notification.findByIdAndUpdate(id.parse(req.params.id),{$set:{readAt:new Date()}},{new:true});invariant(n,404,'Notification not found');res.json(n)}
export async function readAll(_req,res){await Notification.updateMany({readAt:null},{$set:{readAt:new Date()}});res.json({ok:true})}
export function pushKey(_req,res){res.json({enabled:pushEnabled,publicKey:pushEnabled?env.VAPID_PUBLIC_KEY:null})}
// Only accept HTTPS endpoints of known browser push providers; no arbitrary server-side URL fetching.
const pushEndpoint=z.string().url().max(2000).refine(s=>{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['fcm.googleapis.com','android.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','push.apple.com','notify.windows.com'].some(host=>u.hostname===host||u.hostname.endsWith('.'+host))},'Unsupported push provider');
export async function subscribe(req,res){
 invariant(pushEnabled,503,'Web Push is not configured');
 const input=z.object({endpoint:pushEndpoint,keys:z.object({p256dh:z.string().min(10).max(512),auth:z.string().min(8).max(256)}).strict()}).strict().parse(req.body);
 await Subscription.updateOne({endpoint:input.endpoint},{$set:{...input,active:true}},{upsert:true});res.status(201).json({ok:true});
}
export async function unsubscribe(req,res){const {endpoint}=z.object({endpoint:pushEndpoint}).parse(req.body);await Subscription.updateOne({endpoint},{$set:{active:false}});res.json({ok:true})}
export async function reconcile(req,res){
 const commandId=id.parse(req.params.id);
 const {remaining,verified}=z.object({remaining:z.number().int().min(0).max(100000),verified:z.literal(true)}).strict().parse(req.body);
 const result=await transaction(async session=>{
    const d=await lockDevice(session);
    const c=await Command.findOne({_id:commandId,deviceId:d._id}).session(session);
    invariant(c,404,'Command not found');invariant(c.state==='uncertain'&&c.expiresAt<=new Date(),409,'Only an expired uncertain command can be reconciled');
    const m=await Medication.findById(c.medicationId).session(session);invariant(m?.active&&d.slots.find(s=>s.compartment===m.compartment)?.pillId===String(m._id),409,'Medication missing or configuration inconsistent');
    // Manual reconciliation requires confirmed stopped device and physical counted stock; never a replacement command.
    invariant(d.telemetry?.status==='idle'&&d.telemetryReceivedAt&&Date.now()-d.telemetryReceivedAt.getTime()<env.OFFLINE_AFTER_SECONDS*1000,409,'Verify device is online and idle first');
    invariant(!await Command.exists({_id:{$ne:c._id},deviceId:d._id,compartment:c.compartment,state:{$in:unresolved}}).session(session),409,'Other unresolved commands must be handled first');
    c.state='reconciled';c.finishedAt=new Date();c.manualRemaining=remaining;c.reason='Manually counted and verified by user; outcome not confirmed';
    m.remaining=remaining;m.needsReconciliation=false;
    // Invalidate any locally retained command by advancing config version; future commands await fresh ack.
    const slot=d.slots.find(s=>s.compartment===m.compartment);slot.version++;slot.acknowledgedVersion=-1;m.version=slot.version;m.effectiveAt=new Date();
    await c.save({session});await m.save({session});await d.save({session});
    await notify('reconciled:'+c._id,'reconciled','Dose reconciled manually','Stock was updated from a manual count. Dispensing outcome remains unverified.',{session,commandId:String(c._id)});await stockAlert(m,session);
    return {command:c,medication:m};
 });
 res.json(result);
}
