import test from 'node:test';
import assert from 'node:assert/strict';
import {DateTime} from 'luxon';
const uri=process.env.TEST_MONGODB_URI;
test('real Mongo replica set: authenticated API, configuration, scheduling, result idempotency and cancellation', {skip:!uri,timeout:120000},async()=>{
 // Test DB only. Refuse a URI without an explicitly isolated test database.
 const dbName=new URL(uri).pathname.slice(1);
 assert.match(dbName,/^pill_test_[a-zA-Z0-9_]+$/,'Use a disposable database named pill_test_<name>');
 Object.assign(process.env,{MONGODB_URI:uri,ADMIN_USERNAME:'test',ADMIN_PASSWORD:'test-password-not-for-production',JWT_SECRET:'test-jwt-secret-01234567890123456789',DEVICE_API_KEY:'test-device-key-01234567890123456789',DEVICE_ID:'test-dispenser',VAPID_PUBLIC_KEY:'',VAPID_PRIVATE_KEY:'',TIME_ZONE:'Africa/Cairo'});
 const {connectDB}=await import('../config/db.js');
 const {ensureDevice}=await import('../services/device-state.js');
 const {createApp}=await import('../app.js');
 const {scheduleTick}=await import('../services/scheduler.js');
 const {Medication,Command,Notification}=await import('../models/index.js');
 const mongoose=(await import('mongoose')).default;
 await connectDB();await mongoose.connection.dropDatabase();await Promise.all((await import('../models/index.js')).allModels.map(m=>m.createIndexes()));await ensureDevice();
 const server=createApp().listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const dev={Authorization:'Bearer '+process.env.DEVICE_API_KEY,'X-Device-Id':process.env.DEVICE_ID};
 let user={};
 async function request(path,method='GET',body,headers=user,expected=200){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});const json=await r.json();assert.equal(r.status,expected,JSON.stringify(json));return json;}
 const device=(path,method='GET',body,expected=200)=>request('/api/device/'+path,method,body,dev,expected);
 try{
  await request('/api/medications','GET',undefined,{},401);
  const login=await request('/api/auth/login','POST',{username:'test',password:process.env.ADMIN_PASSWORD},{});
  user={Authorization:'Bearer '+login.token};
  const local=DateTime.now().setZone('Africa/Cairo').startOf('minute');
  const medInput={name:'Test medication',compartment:1,remaining:20,frequency:1,dose:2,times:[local.toFormat('HH:mm')],windowMinutes:30};
  const med=await request('/api/medications','POST',medInput,user,201);
  await request('/api/medications','POST',medInput,user,409);
  const configs=(await device('commands')).configurations;
  for(const s of configs)await device('configuration/ack','POST',{compartment:s.compartment,configurationVersion:s.configurationVersion,pillId:s.pillId,active:s.active,status:'success'});
  await device('telemetry','POST',{temperature:24,humidity:45,fanOn:false,status:'idle',clockSynchronized:true,timestamp:new Date().toISOString()});
  // Backdate only the synthetic test medication so its just-due occurrence can be scheduled.
  await Medication.updateOne({_id:med._id},{$set:{effectiveAt:new Date(local.toMillis()-60000)}});
  await scheduleTick(new Date());
  let poll=await device('commands');assert.equal(poll.commands.length,1);
  const c=poll.commands[0];assert.equal(c.pillId,med._id);assert.equal(c.pillsToDispense,2);
  await device('acknowledgements','POST',{commandId:c.commandId,status:'accepted',timestamp:new Date().toISOString()});
  await device('acknowledgements','POST',{commandId:c.commandId,status:'started',timestamp:new Date().toISOString()});
  const result={commandId:c.commandId,pillId:c.pillId,compartment:c.compartment,configurationVersion:c.configurationVersion,detected:2,status:'success',timestamp:new Date().toISOString()};
  const applied=await device('results','POST',result);assert.equal(applied.remaining,18);
  assert.equal((await device('results','POST',result)).duplicate,true);
  const changed=await request('/api/medications/'+med._id);assert.equal(changed.remaining,18);
  assert.equal(await Notification.countDocuments({key:'result:'+c.commandId}),1);
  await scheduleTick(new Date());assert.equal(await Command.countDocuments({medicationId:med._id}),1);
  assert.equal((await device('commands')).commands.length,0);
  await device('results','POST',{...result,detected:1,status:'partial'},409);
  // Verify edit cancellation handshake and version bump with a future test occurrence.
  const next=DateTime.now().setZone('Africa/Cairo').plus({minutes:3}).startOf('minute');
  const changedInput={...medInput,remaining:18,times:[next.toFormat('HH:mm')]};
  const edited=await request('/api/medications/'+med._id,'PUT',changedInput);
  assert.ok(edited.version>med.version);
  for(const s of (await device('commands')).configurations)await device('configuration/ack','POST',{compartment:s.compartment,configurationVersion:s.configurationVersion,pillId:s.pillId,active:s.active,status:'success'});
  await scheduleTick(new Date());poll=await device('commands');assert.equal(poll.commands.length,1);const nextCommand=poll.commands[0];
  assert.equal((await request('/api/medications/'+med._id,'DELETE')).active,false);
  await device('acknowledgements','POST',{commandId:nextCommand.commandId,status:'started',timestamp:new Date().toISOString()},409);
  assert.equal((await device('commands')).cancellations[0].commandId,nextCommand.commandId);
  await device('acknowledgements','POST',{commandId:nextCommand.commandId,status:'cancelled',timestamp:new Date().toISOString()});
  assert.equal((await device('commands')).cancellations.length,0);
  assert.equal((await request('/api/dashboard')).medications.length,0);
 }finally{await new Promise(resolve=>server.close(resolve));await mongoose.connection.dropDatabase();await mongoose.disconnect();}
});
