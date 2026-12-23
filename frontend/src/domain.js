export const COMPARTMENTS=[1,2,3];
export function resizeTimes(times,value){const n=Math.min(24,Math.max(0,Math.floor(Number(value)||0)));return Array.from({length:n},(_,i)=>times[i]||'')}
const validTime=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
export function validateForm(form,{defaultWindow=30,occupied=[],editing=false,requiresStockVerification=false}={}){
 const err={},validInt=(v,min,max)=>v!==''&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
 if(!form.name.trim()||form.name.trim().length>100)err.name='Enter a medication name (up to 100 characters).';
 if(!validInt(form.remaining,editing?0:1,100000))err.remaining=editing?'Enter a whole number of 0–100,000.':'Enter a positive whole number.';
 if(!validInt(form.frequency,1,24))err.frequency='Enter 1–24 doses per day.';
 if(!validInt(form.dose,1,1000))err.dose='Enter a whole number of 1–1,000 pills.';
 if(!editing&&!err.remaining&&!err.dose&&Number(form.remaining)<Number(form.dose))err.remaining='The initial quantity must cover at least one dose.';
 const window=form.windowMinutes===''?defaultWindow:Number(form.windowMinutes);
 if(form.windowMinutes!==''&&!validInt(form.windowMinutes,1,720))err.windowMinutes='Enter 1–720 minutes, or leave blank for the default.';
 if(form.times.length!==Number(form.frequency)||form.times.some(t=>!validTime(t)))err.times='Enter a time for every dose.';
 else if(new Set(form.times).size!==form.times.length)err.times='Each time must be different.';
 else if(!err.windowMinutes&&form.times.length){
   const t=form.times.map(mins).sort((a,b)=>a-b);
   if(!t.every((v,i)=>((i===t.length-1?t[0]+1440:t[i+1])-v)>=window))err.times='Dispensing windows cannot overlap, including across midnight.';
 }
 if(!COMPARTMENTS.includes(Number(form.compartment))||occupied.includes(Number(form.compartment)))err.compartment='Select an available compartment.';
 if(requiresStockVerification&&!form.stockVerified)err.stockVerified='Confirm the actual physical pill count.';
 return err;
}
export function formPayload(form){
 return {name:form.name.trim(),remaining:Number(form.remaining),frequency:Number(form.frequency),dose:Number(form.dose),times:[...form.times].sort(),compartment:Number(form.compartment),...(form.windowMinutes===''?{}:{windowMinutes:Number(form.windowMinutes)}),...(form.stockVerified?{stockVerified:true}:{})};
}
export function createForm(m,preselect=''){
 return m?{name:m.name,remaining:String(m.remaining),frequency:String(m.frequency),dose:String(m.dose),times:[...m.times],compartment:String(m.compartment),windowMinutes:m.windowMinutes==null?'':String(m.windowMinutes),stockVerified:false}
 :{name:'',remaining:'',frequency:'1',dose:'1',times:[''],compartment:String(preselect),windowMinutes:'',stockVerified:false};
}
export function prettyTime(date,zone='Africa/Cairo'){try{return new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(date))}catch{return '—'}}
export function prettyDate(date,zone='Africa/Cairo'){try{return new Intl.DateTimeFormat('en-GB',{timeZone:zone,day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(date))}catch{return '—'}}
const dayKey=(date,zone)=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(date));return ['year','month','day'].map(t=>p.find(x=>x.type===t).value).join('-')};
export function dayLabel(date,zone,now=Date.now()){
 try{const target=dayKey(date,zone),today=dayKey(now,zone);if(target===today)return 'Today';const tomorrow=new Date(today+'T00:00:00Z');tomorrow.setUTCDate(tomorrow.getUTCDate()+1);if(target===tomorrow.toISOString().slice(0,10))return 'Tomorrow';return new Intl.DateTimeFormat('en-GB',{timeZone:zone,day:'numeric',month:'short'}).format(new Date(date));}catch{return ''}
}
export function upcoming(data,now=Date.now()){
 const c=data?.nextCommand, m=data?.nextMedication;
 if(c&&new Date(c.expirationTime).getTime()>now&&(!m||new Date(c.executionTime)<=new Date(m.scheduledAt))){
   return {name:c.pillName,quantity:c.pillsToDispense,time:c.executionTime,expires:c.expirationTime,isDue:now>=new Date(c.executionTime).getTime(),command:true};
 }
 if(m)return {name:m.pillName,quantity:m.pillsPerDose,time:m.scheduledAt,expires:m.expiresAt,isDue:false,command:false};
 return null;
}
export const stateLabel={queued:'Scheduled',offered:'Sent to device',accepted:'Accepted by device',started:'Dispensing',cancel_requested:'Cancellation pending',uncertain:'Outcome unconfirmed',success:'Dispensed',partial:'Partially dispensed',failed:'Failed',overdispensed:'Extra pill detected',unverified:'Count unverified',expired:'Expired',rejected:'Rejected',cancelled:'Cancelled',blocked:'Blocked',reconciled:'Manually reconciled'};
export function statusTone(state){return state==='success'?'success':['partial','failed','overdispensed','unverified','uncertain','blocked','rejected'].includes(state)?'warning':['expired','cancelled'].includes(state)?'neutral':'blue'}
