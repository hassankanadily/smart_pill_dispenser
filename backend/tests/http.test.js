import test from 'node:test';
import assert from 'node:assert/strict';
test('Express routes, authentication, input validation, and no remote dispense endpoint',async()=>{
 Object.assign(process.env,{MONGODB_URI:'mongodb://127.0.0.1:27017/pill_test_no_connect',FRONTEND_ORIGIN:'https://app.example.test',ADMIN_USERNAME:'test',ADMIN_PASSWORD:'test-password-not-for-production',JWT_SECRET:'test-jwt-secret-01234567890123456789',DEVICE_API_KEY:'test-device-key-01234567890123456789',DEVICE_ID:'test-dispenser',VAPID_PUBLIC_KEY:'',VAPID_PRIVATE_KEY:''});
 const {createApp}=await import('../app.js');
 const server=createApp().listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 const url='http://127.0.0.1:'+server.address().port;
 async function req(path,method='GET',body,headers={},status=200){
   const response=await fetch(url+path,{method,headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
   assert.equal(response.status,status);return response.json();
 }
 try{
   await req('/health','GET',undefined,{},503);
   await req('/api/dashboard','GET',undefined,{},401);
   await req('/api/auth/login','POST',{username:'test',password:'wrong'}, {},401);
   const login=await req('/api/auth/login','POST',{username:'test',password:process.env.ADMIN_PASSWORD});
   const user={Authorization:'Bearer '+login.token};
   await req('/api/medications','POST',{name:'missing fields'},user,400);
   await req('/api/device/commands','GET',undefined,user,401);
   const device={Authorization:'Bearer '+process.env.DEVICE_API_KEY,'X-Device-Id':process.env.DEVICE_ID};
   await req('/api/device/telemetry','POST',{temperature:24},device,400);
   await req('/api/device/results','POST',{detected:5},device,400);
   await req('/api/dispense','POST',{},user,404);
   await req('/api/push/public-key','GET',undefined,user,200);
 }finally{await new Promise(resolve=>server.close(resolve))}
});

test('90-day browser cookie survives reopen, rejects untrusted origins, expires and is revoked',async()=>{
 const {createApp}=await import('../app.js');
 const {BrowserSession}=await import('../models/index.js');
 const {env}=await import('../config/env.js');
 const records=new Map();
 const old={create:BrowserSession.create,findOne:BrowserSession.findOne,deleteOne:BrowserSession.deleteOne};
 BrowserSession.create=async doc=>{records.set(doc.tokenHash,doc);return doc};
 BrowserSession.findOne=query=>({lean:async()=>{
   const d=records.get(query.tokenHash);
   return d&&d.credentialVersion===query.credentialVersion&&d.expiresAt>query.expiresAt.$gt?d:null;
 }});
 BrowserSession.deleteOne=async query=>({deletedCount:records.delete(query.tokenHash)?1:0});
 const server=createApp().listen(0,'127.0.0.1');
 await new Promise((r,j)=>{server.once('listening',r);server.once('error',j)});
 const url='http://127.0.0.1:'+server.address().port;
 const origin=env.FRONTEND_ORIGIN;
 const fetchApi=(path,options={})=>fetch(url+path,options);
 async function signIn(){
   const r=await fetchApi('/api/auth/session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({username:env.ADMIN_USERNAME,password:env.ADMIN_PASSWORD})});
   assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
   const value=r.headers.get('set-cookie');
   assert.match(value,/^__Host-pill-session=[a-f0-9]{64};/);
   assert.match(value,/Max-Age=7776000/);assert.match(value,/HttpOnly/);assert.match(value,/Secure/);assert.match(value,/SameSite=Strict/);
   const result=await r.json();assert.equal(result.username,env.ADMIN_USERNAME);assert.equal(result.token,undefined);
   assert.ok(Math.abs(new Date(result.expiresAt).getTime()-Date.now()-90*86400000)<10000);
   return value.split(';')[0];
 }
 try{
   assert.equal((await fetchApi('/api/auth/session')).status,401);
   assert.equal((await fetchApi('/api/auth/session',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json'},body:JSON.stringify({username:env.ADMIN_USERNAME,password:env.ADMIN_PASSWORD})})).status,403);
   const cookie=await signIn();
   assert.equal(records.size,1);assert.notEqual([...records.keys()][0],cookie.split('=')[1]);
   // Reopening the app requires only the persistent cookie, not a JWT.
   const restore=await fetchApi('/api/auth/session',{headers:{Cookie:cookie}});assert.equal(restore.status,200);
   assert.equal((await fetchApi('/api/push/public-key',{headers:{Cookie:cookie}})).status,200);
   assert.equal((await fetchApi('/api/medications',{method:'POST',headers:{Cookie:cookie,Origin:'https://evil.example','Content-Type':'application/json'},body:'{}'})).status,403);
   assert.equal((await fetchApi('/api/auth/session',{method:'DELETE',headers:{Cookie:cookie,Origin:'https://evil.example'}})).status,403);
   const signout=await fetchApi('/api/auth/session',{method:'DELETE',headers:{Cookie:cookie,Origin:origin}});
   assert.equal(signout.status,200);assert.equal(records.size,0);assert.match(signout.headers.get('set-cookie'),/1970/);
   assert.equal((await fetchApi('/api/auth/session',{headers:{Cookie:cookie}})).status,401);
   const expired=await signIn();[...records.values()][0].expiresAt=new Date(Date.now()-1000);
   assert.equal((await fetchApi('/api/auth/session',{headers:{Cookie:expired}})).status,401);
   const changed=await signIn();const oldPassword=env.ADMIN_PASSWORD;
   try{env.ADMIN_PASSWORD='new-test-password-not-production';assert.equal((await fetchApi('/api/auth/session',{headers:{Cookie:changed}})).status,401)}finally{env.ADMIN_PASSWORD=oldPassword}
 }finally{Object.assign(BrowserSession,old);await new Promise(resolve=>server.close(resolve))}
});

test('controllers with simulated storage handle immediate cancellation, late reports, and all receipt choices',async t=>{
 const {default:mongoose}=await import('mongoose');
 const {Device,Medication,Command,Notification}=await import('../models/index.js');
 const dashboard=await import('../controllers/dashboard.js');
 const board=await import('../controllers/device.js');
 const id='676000000000000000000001',pill='676000000000000000000002';
 const saved=async()=>{};
 const slot={pillId:pill,active:true,version:1,acknowledgedVersion:1,compartment:1};
 const device={_id:'test-dispenser',slots:[slot],save:saved};
 const med={_id:pill,active:true,remaining:20,frequency:1,dose:2,version:1,compartment:1,save:saved};
 const command={_id:id,medicationId:pill,state:'accepted',compartment:1,version:1,requested:2,scheduledAt:new Date(Date.now()-5000),expiresAt:new Date(Date.now()+60000),offeredAt:new Date(),acceptedAt:new Date(),save:saved};
 const query=item=>({session:async()=>item});
 t.mock.method(mongoose.connection,'transaction',fn=>fn({}));
 t.mock.method(Device,'findOneAndUpdate',async()=>device);
 t.mock.method(Medication,'findOne',()=>query(med));
 t.mock.method(Medication,'findById',()=>query(med));
 t.mock.method(Command,'findOne',()=>query(command));
 t.mock.method(Command,'find',()=>query([command]));
 t.mock.method(Notification,'updateMany',saved);
 t.mock.method(Notification,'findOneAndUpdate',saved);
 const res={status(){return this},json(x){this.data=x}};
 const req={params:{id:pill}};
 await dashboard.deleteMedication(req,res);
 assert.equal(med.active,false);assert.equal(command.state,'cancelled');assert.equal(slot.active,false);
 const ack=status=>board.commandEvent({body:{commandId:id,status,timestamp:new Date().toISOString()}},res);
 await assert.rejects(ack('started'),/finalized/);
 await ack('cancelled');assert.ok(command.cancelDeliveredAt);
 const result={commandId:id,pillId:pill,compartment:1,configurationVersion:1,status:'partial',detected:1,timestamp:new Date().toISOString()};
 await assert.rejects(board.dispensingResult({body:result},res),/matching start/);
 command.state='accepted';
 await board.dispensingResult({body:result},res);
 assert.equal(command.state,'unverified');assert.equal(med.remaining,20);
 for(const choice of ['missing','unsure','received']){
   med.remaining=20;
   Object.assign(command,{state:'started',startedAt:new Date(Date.now()-500),resultKey:null,review:null});
   await board.dispensingResult({body:result},res);
   assert.equal(med.remaining,19);
   const answer=choice=>dashboard.receipt({params:{id},body:{choice}},res);
   await answer(choice);await answer(choice);
   assert.equal(res.data.duplicate,true);
   await assert.rejects(answer(choice==='received'?'missing':'received'),/Already answered/);
   await board.dispensingResult({body:result},res);
   assert.equal(med.remaining,choice==='received'?18:19);
   assert.equal(command.state,'partial');
 }
});
