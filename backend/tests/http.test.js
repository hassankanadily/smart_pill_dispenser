import test from 'node:test';
import assert from 'node:assert/strict';
test('Express routes, authentication, input validation, and no remote dispense endpoint',async()=>{
 Object.assign(process.env,{MONGODB_URI:'mongodb://127.0.0.1:27017/pill_test_no_connect',ADMIN_USERNAME:'test',ADMIN_PASSWORD:'test-password-not-for-production',JWT_SECRET:'test-jwt-secret-01234567890123456789',DEVICE_API_KEY:'test-device-key-01234567890123456789',DEVICE_ID:'test-dispenser',VAPID_PUBLIC_KEY:'',VAPID_PRIVATE_KEY:''});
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
