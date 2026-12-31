import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const id='676000000000000000000001';
const noteId='676000000000000000000002';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
test('production React bundle handles authenticated dashboard and medication/notification workflows',async()=>{
 const html=readFileSync('dist/index.html','utf8');
 const script=html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
 const dom=new JSDOM(html,{url:'http://localhost:5173/',runScripts:'outside-only',pretendToBeVisual:true});
 const {window:w}=dom,d=w.document;
 const errors=[];w.addEventListener('error',e=>errors.push(e.message));
 w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
 if(!w.HTMLDialogElement.prototype.showModal)w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
 if(!w.HTMLDialogElement.prototype.close)w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
 let choice=null,med=null,read=false,auth=false,fail=false,payload=null;
 const now=()=>new Date().toISOString();
 w.fetch=async(path,options={})=>{
  const method=options.method||'GET';const body=options.body?JSON.parse(options.body):null;
  const response=(value,status=200)=>({ok:status<400,status,json:async()=>value});
  if(path==='/api/auth/session'){
   const session={username:'test',expiresAt:new Date(Date.now()+90*86400000).toISOString()};
   assert.equal(options.credentials,'same-origin');
   if(method==='GET')return auth?response(session):response({error:'Sign in required'},401);
   if(method==='DELETE'){auth=false;return response({ok:true})}
   assert.deepEqual(body,{username:'test',password:'test-password'});auth=true;return response(session);
  }
  assert(auth);
  if(path==='/api/dashboard'){
   if(fail)return response({error:'Backend unavailable'},503);
   return response({device:{id:'test-device',online:true,lastSeenAt:now(),telemetryReceivedAt:now(),telemetry:{temperature:24,humidity:45,status:'idle',clockSynchronized:true},slots:[]},medications:med?[med]:[],history:[],unreadNotifications:read?0:1,settings:{benchProtocol:1,timezone:'Africa/Cairo',defaultWindowMinutes:30,pushEnabled:false}});
  }
  if(path==='/api/medications'&&method==='POST'){payload=body;med={...body,_id:id,version:1,windowMinutes:body.windowMinutes||30,updatedAt:now(),active:true};return response(med,201);}
  if(path==='/api/medications/'+id){
   if(method==='GET')return response(med);
   if(method==='PUT'){med={...med,...body,version:med.version+1,updatedAt:now()};return response(med)}
   if(method==='DELETE'){med=null;return response({ok:true})}
  }
  if(path==='/api/commands/'+id+'/receipt'&&method==='POST'){choice=body.choice;return response({choice})}
  if(path.startsWith('/api/notifications?'))return response([{_id:id,type:'dispensing_problem',readAt:read?now():null,title:'Check dose',body:'One detected',createdAt:now(),outcome:{id,choice,requested:2,scheduledAt:now(),compartment:3}},{_id:noteId,type:'upcoming',title:'Upcoming medication',body:'Test reminder',createdAt:now(),readAt:read?now():null}]);
  if(path==='/api/notifications/read-all'&&method==='PATCH'){read=true;return response({ok:true})}
  return response({error:'Unexpected request '+path},404);
 };
 const find=(sel)=>d.querySelector(sel);
 async function until(fn,message){for(let n=0;n<150;n++){if(fn())return;await pause(10)}throw Error(message+'\nUI: '+d.body.textContent.slice(0,600))}
 function input(sel,value){const e=find(sel);assert(e,sel);Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new w.Event('input',{bubbles:true}));e.dispatchEvent(new w.Event('change',{bubbles:true}));}
 function button(text,scope=d){return [...scope.querySelectorAll('button')].find(b=>b.textContent.trim()===text)}
 try{
  w.eval(readFileSync('dist'+script,'utf8'));
  await until(()=>find('input[autocomplete=username]'),'Login should render');
  input('input[autocomplete=username]','test');input('input[autocomplete=current-password]','test-password');button('Sign in').click();
  await until(()=>d.body.textContent.includes('My medications'),'Dashboard should render');
  assert.match(d.body.textContent,/24°C/);assert.match(d.body.textContent,/45%/);
  find('[aria-label="Add medication to compartment 3"]').click();
  await until(()=>find('#name'),'Add form should render');
  button('Add Medication').click();await until(()=>d.body.textContent.includes('Enter a medication name'),'Validation should render');
  input('#name','Test tablet');input('#remaining','30');input('#frequency','2');input('#dose','2');
  await until(()=>find('#time-1'),'Two schedule fields should render');
  input('#time-0','08:00');input('#time-1','20:00');assert(find('input[name=compartment][value="3"]').checked);
  button('Add Medication').click();
  await until(()=>d.body.textContent.includes('1 of 3 used'),'Saved medication should render');
  assert.deepEqual(payload,{bench:true,replaceId:null,name:'Test tablet',remaining:30,frequency:2,dose:2,times:['08:00','20:00'],compartment:3});
  find('[aria-label="Edit Test tablet, compartment 3"]').click();
  await until(()=>find('#name')?.value==='Test tablet','Edit form must prefill');
  assert.equal(find('#time-1').value,'20:00');input('#remaining','44');input('#name','Updated tablet');button('Save Changes').click();
  await until(()=>find('[aria-label="Edit Updated tablet, compartment 3"]'),'Edited name must appear');
  assert.equal(med.remaining,44);assert.equal(med.keepStock,false);
  find('[aria-label="Edit Updated tablet, compartment 3"]').click();
  await until(()=>button('Delete Medication'),'Delete option should render');button('Delete Medication').click();
  await until(()=>find('dialog[open]'),'Confirmation should open');button('Yes',find('dialog')).click();
  await until(()=>d.body.textContent.includes('0 of 3 used'),'Deleted medication should disappear');
  find('[aria-label^="Notifications"]').click();
  await until(()=>d.body.textContent.includes('Upcoming medication'),'Notification should render');button('Not sure').click();
  await until(()=>d.body.textContent.includes('No repeat was sent'),'Receipt must be displayed');
  assert.equal(choice,'unsure');button('Mark all read').click();
  await until(()=>button('Mark all read')?.disabled&&read,'Notification should be marked read');
  find('dialog [aria-label="Close"]').click();
  await until(()=>!find('dialog'),'Dialog should close');fail=true;find('[aria-label="Refresh dashboard"]').click();
  await until(()=>d.body.textContent.includes('Backend unavailable'),'Failure must be displayed');
  assert.match(d.body.textContent,/Unknown/);button('Sign out').click();
  await until(()=>find('input[autocomplete=username]'),'Sign out should return to login');assert.equal(w.sessionStorage.getItem('pill-dispenser-session'),null);assert.equal(auth,false);
  assert.deepEqual(errors,[]);
 }finally{w.close()}
});
