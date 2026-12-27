// Test-only Arduino simulator. "press" simulates the physical button locally, never via a dashboard API.
import 'dotenv/config';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import readline from 'node:readline';
const url=process.env.SIMULATOR_URL||'http://127.0.0.1:5000';
const key=process.env.DEVICE_API_KEY,id=process.env.DEVICE_ID||'dispenser-001';
if(!key||key.startsWith('CHANGE_ME'))throw new Error('Configure DEVICE_API_KEY in .env');
const file='.simulator-state.json';
let state;
try{state=JSON.parse(readFileSync(file,'utf8'));if(state.deviceId!==id)throw new Error('Device ID mismatch; inspect previous simulator state.');}catch(e){if(e.code!=='ENOENT')throw e;state={deviceId:id,slots:{},commands:{},outbox:[]};}
const save=()=>{writeFileSync(file+'.tmp',JSON.stringify(state,null,2),{mode:0o600});renameSync(file+'.tmp',file)};
const bootId=randomUUID();
let dispensing=false,polling=false,flushing=false,online=false,telemetryTimer,pollTimer,clockOffset=0,clockValid=false,temperature=24,humidity=45,failed=false;
const deviceNow=()=>new Date(Date.now()+clockOffset);
const headers={'Content-Type':'application/json',Authorization:'Bearer '+key,'X-Device-Id':id};
async function api(path,body){
 const r=await fetch(url+'/api/device/'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
 const data=await r.json();
 if(!r.ok){const e=new Error(r.status+' '+data.error);e.status=r.status;throw e;}
 online=true;return data;
}
function queue(path,body){state.outbox.push({path,body});save()}
function event(c,status,reason){queue('acknowledgements',{commandId:c.commandId,status,timestamp:deviceNow().toISOString(),...(reason?{reason}:{})})}
function newError(code,description,compartment){queue('errors',{eventId:randomUUID(),code,description,timestamp:deviceNow().toISOString(),...(compartment?{compartment}:{})})}
async function flush(){
 if(flushing||failed)return;
 flushing=true;
 try{while(state.outbox.length){const item=state.outbox[0];await api(item.path,item.body);state.outbox.shift();save();}}
 catch(e){online=false;console.log('Outbox retained:',e.message);if(e.status&&e.status<500){failed=true;clockValid=false;console.error('Protocol conflict: simulator paused. Inspect journal and backend history.');}}
 finally{flushing=false}
}
function expire(){
 for(const c of Object.values(state.commands)){
  if(c.status==='accepted'&&deviceNow()>=new Date(c.expirationTime)){
    c.status='expired';event(c,'expired','Physical button not pressed before expiration');
  }
 }
 save();
}
async function poll(){
 if(polling||failed)return;
 polling=true;
 try{
   await flush();if(failed)return;
   const r=await api('commands');clockOffset=new Date(r.serverTime).getTime()-Date.now();clockValid=true;
   for(const s of r.configurations){
     // Do not overwrite a compartment while a dose may still be executing.
     if(Object.values(state.commands).some(c=>c.compartment===s.compartment&&c.status==='started'))continue;
     state.slots[s.compartment]=s;save();
     await api('configuration/ack',{compartment:s.compartment,configurationVersion:s.configurationVersion,pillId:s.pillId,active:s.active,status:'success'});
   }
   for(const cancel of r.cancellations){
     const c=state.commands[cancel.commandId];
     if(c?.status==='started'||c?.status==='finished'||c?.status==='expired')continue;
     if(c?.status==='cancelled')continue;
     state.commands[cancel.commandId]={...(c||{commandId:cancel.commandId}),status:'cancelled'};
     event(state.commands[cancel.commandId],'cancelled','Cancellation received before physical button activation');
   }
   for(const cmd of r.commands){
     if(state.commands[cmd.commandId])continue; // Persistent deduplication.
     const s=state.slots[cmd.compartment];let reason;
     if(!clockValid||deviceNow()>=new Date(cmd.expirationTime))reason='Expired or clock invalid';
     else if(!s?.active||s.pillId!==cmd.pillId||s.configurationVersion!==cmd.configurationVersion)reason='Configuration mismatch';
     const c={...cmd,status:reason?'rejected':'accepted'};state.commands[cmd.commandId]=c;event(c,c.status,reason);
     console.log(c.status,cmd.pillName,'due',cmd.executionTime);
   }
   expire();await flush();
 }catch(e){online=false;console.log('Poll unavailable:',e.message)}
 finally{polling=false}
}
function ready(){return Object.values(state.commands).filter(c=>c.status==='accepted'&&clockValid&&deviceNow()>=new Date(c.executionTime)&&deviceNow()<new Date(c.expirationTime)).sort((a,b)=>a.executionTime.localeCompare(b.executionTime)||a.compartment-b.compartment)}
async function telemetry(){try{await api('telemetry',{temperature,humidity,fanOn:false,status:failed?'error':dispensing?'dispensing':ready().length?'ready':'idle',clockSynchronized:clockValid,timestamp:deviceNow().toISOString()})}catch(e){online=false;console.log('Telemetry unavailable:',e.message)}}
async function press(injectedCount){
 if(dispensing||failed||!clockValid||!online){console.log('Button unavailable (busy, clock invalid, offline or protocol error).');return;}
 const eligible=ready();
 if(!eligible.length){console.log('No eligible dose.');return;}
 dispensing=true;
 try{
  for(const c of eligible.filter(x=>x.executionTime===eligible[0].executionTime)){
    if(c.status!=='accepted'||deviceNow()>=new Date(c.expirationTime))continue;
    const s=state.slots[c.compartment];if(!s?.active||s.configurationVersion!==c.configurationVersion||s.pillId!==c.pillId)continue;
    if(flushing||state.outbox.length)break;
    const auth=await api('acknowledgements',{commandId:c.commandId,status:'started',timestamp:deviceNow().toISOString()});
    if(!auth.accepted||auth.duplicate||auth.state!=='started')break;
    c.status='started';c.detected=0;save();void telemetry();
    const target=injectedCount===undefined?c.pillsToDispense:Math.min(c.pillsToDispense,Math.max(0,injectedCount));
    for(let n=0;n<target;n++){
      // Simulation only: no motor or real IR operation.
      c.detected++;save();console.log('Simulated pill detected:',c.detected,'/',c.pillsToDispense,c.pillName);
      if(n+1<target)await new Promise(r=>setTimeout(r,Number(process.env.SIMULATOR_PILL_DELAY_MS||20000)));
    }
    const status=c.detected===c.pillsToDispense?'success':c.detected?'partial':'failed';
    c.status='finished';
    queue('results',{commandId:c.commandId,pillId:c.pillId,compartment:c.compartment,configurationVersion:c.configurationVersion,detected:c.detected,status,timestamp:deviceNow().toISOString(),...(status==='success'?{}:{reason:'Simulated sensor/dispensing failure'})});
    await flush();if(status!=='success'||failed)break;
  }
 }catch(e){console.log('No simulated motor action after failed authorization',e.message)}finally{dispensing=false;void telemetry();}
}
// A process restart mid-dispense requires manual verification, not a replay of the motor sequence.
for(const c of Object.values(state.commands)){
 if(c.status==='started'){c.status='interrupted';newError('INTERRUPTED_DISPENSING','Simulator restarted during dispensing; manual verification required',c.compartment);}
}
save();
try{
 const boot=await api('startup',{bootId,pendingCommandIds:Object.values(state.commands).filter(c=>c.status==='accepted'||c.status==='interrupted').map(c=>c.commandId),status:'idle',configurationVersions:Object.values(state.slots).map(s=>({compartment:s.compartment,version:s.configurationVersion}))});
 clockOffset=new Date(boot.serverTime).getTime()-Date.now();clockValid=true;
 await flush();await poll();await telemetry();
}catch(e){console.log('Startup unavailable. Polling will retry:',e.message);}
pollTimer=setInterval(poll,5000);telemetryTimer=setInterval(telemetry,Number(process.env.TELEMETRY_INTERVAL_SECONDS||300)*1000);
console.log('Simulator ready: press | partial N | fail | temp N | error | status | quit');
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
rl.on('line',async line=>{
 const [action,value]=line.trim().split(/\s+/);
 if(action==='press')void press();
 else if(action==='partial'&&Number.isInteger(Number(value)))void press(Number(value));
 else if(action==='fail')void press(0);
 else if(action==='temp'&&Number.isFinite(Number(value))&&Number(value)>=-40&&Number(value)<=150){temperature=Number(value);void telemetry();}
 else if(action==='error'){newError('SIMULATED_SENSOR_FAILURE','Test-only sensor failure');void flush()}
 else if(action==='status')console.log({online,clockValid,dispensing,ready:ready().map(c=>c.pillName),outbox:state.outbox.length});
 else if(action==='quit'){if(dispensing)return console.log('Wait for simulated dispensing to finish.');clearInterval(pollTimer);clearInterval(telemetryTimer);rl.close();process.exit(0)}
 else console.log('Commands: press | partial N | fail | temp N | error | status | quit');
});
