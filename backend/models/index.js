import mongoose from 'mongoose';
const {Schema,model}=mongoose;
const date=Date;
const slot=new Schema({
 compartment:{type:Number,required:true}, pillId:{type:String,default:null}, pillName:{type:String,default:null},
 active:{type:Boolean,default:false}, version:{type:Number,default:0}, acknowledgedVersion:{type:Number,default:-1},
 acknowledgedAt:date
},{_id:false});
const telemetry=new Schema({
 temperature:Number,humidity:Number,fanOn:Boolean,status:String,clockSynchronized:Boolean,timestamp:date
},{_id:false});
export const Device=model('Device',new Schema({
 _id:String, slots:[slot], telemetry:{type:telemetry,default:null},lastSeenAt:date,telemetryReceivedAt:date,online:{type:Boolean,default:false},
 bootId:String, reportedPending:[String], mutationSequence:{type:Number,default:0}
},{timestamps:true}));
const medicationSchema=new Schema({
 bench:Boolean,
 deviceId:{type:String,required:true}, name:{type:String,required:true},compartment:{type:Number,min:1,max:3,required:true},
 remaining:{type:Number,min:0,required:true},frequency:{type:Number,min:1,max:1440,required:true},dose:{type:Number,min:1,required:true},
 times:[String],windowMinutes:{type:Number,min:1,max:720,required:true},version:{type:Number,required:true},
 active:{type:Boolean,default:true},effectiveAt:{type:date,required:true},stockResetAt:date,needsReconciliation:{type:Boolean,default:false}
},{timestamps:true});
medicationSchema.index({deviceId:1,compartment:1},{unique:true,partialFilterExpression:{active:true}});
export const Medication=model('Medication',medicationSchema);
export const STATES=['queued','offered','accepted','started','cancel_requested','uncertain','success','partial','failed','overdispensed','unverified','expired','rejected','cancelled','blocked','reconciled'];
const commandSchema=new Schema({
 bench:Boolean,attempted:Number,interrupted:Boolean,
 deviceId:{type:String,required:true},doseKey:{type:String,required:true,unique:true},occurrenceKey:{type:String,required:true,index:true},medicationId:{type:Schema.Types.ObjectId,required:true},
 pillName:{type:String,required:true},compartment:{type:Number,required:true},version:{type:Number,required:true},
 requested:{type:Number,required:true},scheduledAt:{type:date,required:true},expiresAt:{type:date,required:true},
 state:{type:String,enum:STATES,required:true},offeredAt:date,acceptedAt:date,startedAt:date,finishedAt:date,
 cancelRequestedAt:date,cancelDeliveredAt:date,review:String,reviewedAt:date,debited:Number,detected:Number,reason:String,resultKey:String,manualRemaining:Number,stockUncertain:Boolean
},{timestamps:true});
commandSchema.index({deviceId:1,state:1,scheduledAt:1});
commandSchema.index({deviceId:1,compartment:1,state:1});
export const Command=model('Command',commandSchema);
const errorSchema=new Schema({
 deviceId:String,eventId:String,code:String,description:String,timestamp:date,compartment:Number
},{timestamps:true});
errorSchema.index({deviceId:1,eventId:1},{unique:true});
export const DeviceError=model('DeviceError',errorSchema);
export const Notification=model('Notification',new Schema({
 key:{type:String,unique:true,required:true},type:String,title:String,body:String,commandId:String,readAt:date,
 eligibleAt:{type:date,default:Date.now},expiresAt:date, deferredReason:String
},{timestamps:true}));
export const Subscription=model('Subscription',new Schema({
 endpoint:{type:String,unique:true},keys:{p256dh:String,auth:String},active:{type:Boolean,default:true}
},{timestamps:true}));
const deliverySchema=new Schema({
 notificationId:{type:Schema.Types.ObjectId,required:true},subscriptionId:{type:Schema.Types.ObjectId,required:true},
 state:{type:String,enum:['queued','sending','accepted','failed'],default:'queued'},attempts:{type:Number,default:0},nextAttemptAt:{type:date,default:Date.now},claimUntil:date,reason:String
},{timestamps:true});
deliverySchema.index({notificationId:1,subscriptionId:1},{unique:true});
export const Delivery=model('PushDelivery',deliverySchema);
// Only the hash of the opaque cookie is stored. MongoDB TTL is cleanup, not auth.
const browserSessionSchema=new Schema({
 tokenHash:{type:String,required:true,unique:true},
 credentialVersion:{type:String,required:true},
 expiresAt:{type:Date,required:true}
},{timestamps:true});
browserSessionSchema.index({expiresAt:1},{expireAfterSeconds:0});
export const BrowserSession=model('BrowserSession',browserSessionSchema);
export const allModels=[Device,Medication,Command,DeviceError,Notification,Subscription,Delivery,BrowserSession];
