import {DateTime} from 'luxon';
export const unresolved=['queued','offered','accepted','started','cancel_requested','uncertain'];
export const finalStates=['success','partial','failed','overdispensed','unverified','expired','rejected','cancelled','blocked','reconciled'];
export const observedStates=['offered','accepted','started','cancel_requested','uncertain'];
export const localTimeMinutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
export function validateSchedule(times,frequency,windowMinutes){
 if(times.length!==frequency||new Set(times).size!==times.length)return false;
 return times.every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) && windowMinutes>0;
}
export function occurrenceDates(med,from,to,zone){
 const start=DateTime.fromJSDate(from,{zone}).startOf('day');
 const end=DateTime.fromJSDate(to,{zone}).startOf('day');
 const records=[];
 const times=[...new Set(med.times)].sort();
 for(let day=start;day.toMillis()<=end.toMillis();day=day.plus({days:1})){
   for(const [i,time] of times.entries()){
     const [hour,minute]=time.split(':').map(Number);
     const candidate=day.set({hour,minute,second:0,millisecond:0});
     // Nonexistent DST local time must never be shifted silently. Return a blocked occurrence.
     const nonexistent=candidate.hour!==hour||candidate.minute!==minute;
     const possible=candidate.getPossibleOffsets().sort((a,b)=>a.toMillis()-b.toMillis());
     const scheduled=possible[0]||candidate;
     const due=scheduled.toJSDate();
     if(due<from||due>to||due<new Date(med.effectiveAt))continue;
     const next=times[(i+1)%times.length];
     const [h,m]=next.split(':').map(Number);
     const nextDay=i+1===times.length?day.plus({days:1}):day;
     const nextTime=nextDay.set({hour:h,minute:m,second:0,millisecond:0}).getPossibleOffsets().sort((a,b)=>a-b)[0];
     const endMs=Math.min(+due+med.windowMinutes*60000,+nextTime>+due?+nextTime:Infinity);
     records.push({doseKey:String(med._id)+'|'+day.toISODate()+'|'+time,scheduledAt:due,
       expiresAt:new Date(endMs),nonexistent});
   }
 }
 return records.sort((a,b)=>a.scheduledAt-b.scheduledAt);
}
export function commandPayload(c){return {commandId:String(c._id),pillId:String(c.medicationId),pillName:c.pillName,compartment:c.compartment,configurationVersion:c.version,pillsToDispense:c.requested,executionTime:c.scheduledAt,expirationTime:c.expiresAt}}
export function resultState(requested,detected,reported){
 if(detected<0||!Number.isInteger(detected))return false;
 if(reported==='overdispensed')return detected>requested;
 if(reported==='unverified')return true;
 if(detected>requested)return false;
 if(reported==='success')return detected===requested;
 if(reported==='partial')return detected>0&&detected<requested;
 if(reported==='failed')return detected===0;
 return false;
}
export function isWithinWindow(c,at){return new Date(at)>=new Date(c.scheduledAt)&&new Date(at)<new Date(c.expiresAt)}
