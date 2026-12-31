import {test,expect} from '@playwright/test';
const ONE='676000000000000000000001',TWO='676000000000000000000002',THREE='676000000000000000000003',NOTE='676000000000000000000004';
const session={username:'test',expiresAt:new Date(Date.now()+90*86400000).toISOString()};
function fixture(){
 const now=new Date().toISOString();
 return {
  medications:[
   {_id:ONE,name:'Medication A',compartment:1,remaining:24,frequency:2,dose:2,times:['08:00','20:00'],windowMinutes:30,version:1,active:true,updatedAt:now,needsReconciliation:false},
   {_id:TWO,name:'Medication B',compartment:2,remaining:30,frequency:1,dose:1,times:['09:00'],windowMinutes:30,version:1,active:true,updatedAt:now,needsReconciliation:false}
  ],
  notes:[{_id:NOTE,type:'upcoming',title:'Upcoming medication',body:'Medication A is scheduled soon.',createdAt:now,readAt:null}],
  history:[],online:true,fail:false,mutations:[],conflict:false,signedIn:false
 };
}
async function mockApi(page,state){
 await page.route('**/api/**',async route=>{
  const r=route.request(),u=new URL(r.url()),path=u.pathname,method=r.method();
  const respond=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(path==='/api/auth/session'){
   if(method==='GET')return state.signedIn?respond(200,session):respond(401,{error:'Sign in required'});
   if(method==='DELETE'){state.signedIn=false;return respond(200,{ok:true})}
   const b=r.postDataJSON();if(b.username==='test'&&b.password==='test-password'){state.signedIn=true;return respond(200,session)}
   return respond(401,{error:'Incorrect credentials'});
  }
  if(!state.signedIn)return respond(401,{error:'Sign in required'});
  if(state.fail)return respond(503,{error:'Backend unavailable'});
  if(path==='/api/dashboard'){
   const now=new Date(),due=new Date(now.getTime()+600000);
   return respond(200,{device:{id:'dispenser-001',online:state.online,lastSeenAt:now.toISOString(),telemetryReceivedAt:now.toISOString(),telemetry:{temperature:24,humidity:45,fanOn:false,status:'idle',clockSynchronized:true,timestamp:now.toISOString()},slots:[1,2,3].map(n=>({compartment:n,version:1,acknowledgedVersion:1}))},medications:state.medications,history:state.history,unreadNotifications:state.notes.filter(n=>!n.readAt).length,nextMedication:state.medications.length?{pillId:state.medications[0]._id,pillName:state.medications[0].name,scheduledAt:due.toISOString(),expiresAt:new Date(due.getTime()+1800000).toISOString(),pillsPerDose:2}:null,nextCommand:null,settings:{benchProtocol:1,timezone:'Africa/Cairo',defaultWindowMinutes:30,pushEnabled:false}});
  }
  if(path==='/api/medications'&&method==='POST'){
   const b=r.postDataJSON();state.mutations.push(b);
   const m={...b,_id:THREE,version:1,updatedAt:new Date().toISOString(),windowMinutes:b.windowMinutes||30,active:true};
   state.medications=state.medications.filter(x=>x._id!==b.replaceId);state.medications.push(m);return respond(201,m);
  }
  const med=path.match(/^\/api\/medications\/(\w+)$/);
  if(med){const idx=state.medications.findIndex(m=>m._id===med[1]);if(idx<0)return respond(404,{error:'Medication not found'});const m=state.medications[idx];
   if(method==='GET')return respond(200,m);
   if(state.conflict)return respond(409,{error:'Compartment has an outstanding dose. Wait for device confirmation before retrying.',commands:[]});
   if(method==='DELETE'){state.medications.splice(idx,1);return respond(200,{...m,active:false})}
   if(method==='PUT'){const b=r.postDataJSON();state.mutations.push(b);const v={...m,...b,version:m.version+1,updatedAt:new Date().toISOString()};state.medications[idx]=v;return respond(200,v)}
  }
  if(path==='/api/commands/'+ONE+'/stock'&&method==='POST'){
    const {remaining,expected}=r.postDataJSON();
    if(expected!==state.medications[0].remaining)return respond(409,{error:'Stale stock'});
    state.notes[0].outcome.manualRemaining=remaining;state.medications[0].remaining=remaining;
    return respond(200,{saved:true});
  }
  if(path==='/api/commands/'+ONE+'/receipt'&&method==='POST'){
   const {choice}=r.postDataJSON();state.notes[0].outcome.choice=choice;state.notes[0].readAt=new Date().toISOString();return respond(200,{choice});
  }
  if(path==='/api/commands')return respond(200,state.history);
  if(path==='/api/notifications'&&method==='GET')return respond(200,state.notes);
  if(path.startsWith('/api/notifications/')&&method==='PATCH'){state.notes=state.notes.map(n=>({...n,readAt:new Date().toISOString()}));return respond(200,{ok:true})}
  if(path==='/api/push/public-key')return respond(200,{enabled:false,publicKey:null});
  return respond(404,{error:'Unknown mock endpoint'});
 });
}
async function login(page){await page.goto('/');await page.getByLabel('Username').fill('test');await page.getByLabel('Password',{exact:true}).fill('test-password');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('heading',{name:'My medications'})).toBeVisible();}
test('mobile dashboard, create/edit/delete, dynamic times, notification history and sign out',async({page})=>{
 const s=fixture();await mockApi(page,s);await login(page);
 await page.reload();await expect(page.getByRole('heading',{name:'My medications'})).toBeVisible();
 await expect(page.getByText('24°C')).toBeVisible();await expect(page.getByText('45%')).toBeVisible();await expect(page.getByText('2 of 3 used')).toBeVisible();
 await expect(page.getByRole('button',{name:'Edit Medication A, compartment 1'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Add medication to compartment 3'})).toBeVisible();
 await page.screenshot({path:'test-results/mobile-home.png',fullPage:true});
 await page.getByRole('button',{name:'Add medication to compartment 3'}).click();
 await expect(page.getByRole('heading',{name:'Add Medication'})).toBeVisible();
 await page.getByRole('button',{name:'Add Medication',exact:true}).click();await expect(page.getByText('Enter a medication name')).toBeVisible();
 await page.getByLabel('Pill name').fill('Test tablet');await page.getByLabel('Total number of pills').fill('30');await page.getByLabel('Times per day').fill('3');await page.getByLabel('Pills per dose').fill('2');
 await expect(page.locator('input[type=time]')).toHaveCount(3);
 await page.getByLabel('Dose 1',{exact:true}).fill('08:00');await page.getByLabel('Dose 2',{exact:true}).fill('14:00');await page.getByLabel('Dose 3',{exact:true}).fill('20:00');
 await expect(page.locator('input[name=compartment][value="1"]')).toBeEnabled();await expect(page.locator('input[name=compartment][value="3"]')).toBeChecked();
 await page.getByRole('button',{name:'Advanced settings'}).click();await page.getByLabel('Dispensing window (minutes)').fill('45');
 await page.screenshot({path:'test-results/mobile-add.png',fullPage:true});
 await page.getByRole('button',{name:'Add Medication',exact:true}).click();await expect(page.getByText('3 of 3 used')).toBeVisible();
 expect(s.mutations[0]).toEqual({bench:true,replaceId:null,name:'Test tablet',remaining:30,frequency:3,dose:2,times:['08:00','14:00','20:00'],compartment:3,windowMinutes:45});
 await expect(page.getByRole('button',{name:'Add Medication',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'Edit Test tablet, compartment 3'}).click();await expect(page.getByLabel('Pill name')).toHaveValue('Test tablet');await expect(page.getByLabel('Times per day')).toHaveValue('3');
 await page.getByLabel('Remaining number of pills').fill('45');await page.getByLabel('Pill name').fill('Updated tablet');await page.getByRole('button',{name:'Save Changes'}).click();
 await page.getByRole('button',{name:'Edit Updated tablet, compartment 3'}).click();await expect(page.getByLabel('Pill name')).toHaveValue('Updated tablet');
 await page.getByRole('button',{name:'Delete Medication'}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'Yes',exact:true}).click();
 await expect(page.getByText('2 of 3 used')).toBeVisible();
 await page.getByRole('button',{name:/Notifications/}).click();await expect(page.getByText('Upcoming medication',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Mark all read'}).click();await expect(page.getByRole('button',{name:'Mark all read'})).toBeDisabled();
 await page.getByRole('button',{name:'Close',exact:true}).click();await page.getByRole('button',{name:'Sign out'}).click();await expect(page.getByRole('heading',{name:'Sign in'})).toBeVisible();
});
test('failed backend mutation is not falsely presented as saved; offline and stale status',async({page})=>{
 const s=fixture();await mockApi(page,s);await login(page);
 await page.getByRole('button',{name:'Edit Medication A, compartment 1'}).click();await expect(page.getByLabel('Pill name')).toHaveValue('Medication A');
 await page.getByLabel('Pill name').fill('Changed name');s.conflict=true;await page.getByRole('button',{name:'Save Changes'}).click();await expect(page.getByText('Compartment has an outstanding dose.',{exact:false})).toBeVisible();await expect(page.getByRole('heading',{name:'Edit Medication'})).toBeVisible();
 await page.getByRole('button',{name:'Cancel',exact:true}).click();s.online=false;await page.getByRole('button',{name:'Refresh dashboard'}).click();await expect(page.getByText('Offline',{exact:true})).toBeVisible();s.fail=true;await page.getByRole('button',{name:'Refresh dashboard'}).click();await expect(page.getByText('Unknown',{exact:true})).toBeVisible();await expect(page.getByText(/Backend unavailable/)).toBeVisible();
});
test('reviewing a partial result records one answer',async({page})=>{
 const s=fixture();
 Object.assign(s.notes[0],{type:'dispensing_problem',title:'Check dose',body:'One pill detected.',outcome:{id:ONE,requested:2,compartment:1,scheduledAt:new Date().toISOString()}});
 await mockApi(page,s);await login(page);
 await page.getByRole('button',{name:/Notifications/}).click();
 await expect(page.getByText('Did you receive all 2 pills?')).toBeVisible();
 await page.getByRole('button',{name:'Not sure',exact:true}).click();
 await expect(page.getByText(/No repeat was sent/)).toBeVisible();
 expect(s.notes[0].outcome.choice).toBe('unsure');
});
test('test stock corrections, duplicate times and replacing an occupied compartment',async({page})=>{
 const s=fixture();
 Object.assign(s.notes[0],{type:'dispensing_problem',title:'Check test count',outcome:{bench:true,id:ONE,medicationId:ONE,version:1}});
 await mockApi(page,s);await login(page);
 await expect(page.getByText('Dispensing history')).toHaveCount(0);
 await page.getByRole('button',{name:/Notifications/}).click();
 await page.getByLabel(/Correct remaining stock/).fill('18');
 await page.getByRole('button',{name:'Save count'}).click();
 await expect(page.getByText('Count saved. 18 remaining.')).toBeVisible();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'Add Medication',exact:true}).click();
 await page.getByLabel('Pill name').fill('Wheel B');
 await page.getByLabel('Total number of pills').fill('30');
 await page.getByLabel('Times per day').fill('2');
 await page.getByLabel('Dose 1',{exact:true}).fill('08:00');
 await page.getByLabel('Dose 2',{exact:true}).fill('08:00');
 await page.locator('label.compartment-option').first().click();
 await expect(page.getByText(/Saving replaces Medication A/)).toBeVisible();
 await page.getByRole('button',{name:'Add Medication',exact:true}).click();
 await expect(page.getByRole('button',{name:'Edit Wheel B, compartment 1'})).toBeVisible();
 expect(s.mutations[0]).toMatchObject({bench:true,replaceId:ONE,times:['08:00'],frequency:1});
});
