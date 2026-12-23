export const supportsPush=()=>typeof window!=='undefined'&&window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
export function vapidBytes(value){const base64=(value+'='.repeat((4-value.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(base64),c=>c.charCodeAt(0));}
let regPromise=null;
export function registerWorker(){
 if(!('serviceWorker'in navigator)||!window.isSecureContext)return Promise.resolve(null);
 if(!regPromise)regPromise=navigator.serviceWorker.register('/sw.js').catch(e=>{regPromise=null;throw e});
 return regPromise;
}
async function worker(){
 await registerWorker();
 return Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Notification worker is not ready. Reload and try again.')),10000))]);
}
export async function getSubscription(){
 if(!supportsPush())return null;const r=await navigator.serviceWorker.getRegistration('/');return r?.pushManager.getSubscription()||null;
}
export async function enablePush(request){
 if(!supportsPush())throw new Error('Push notifications require a supported browser and HTTPS (or localhost). On iPhone, add the website to Home Screen first.');
 // Permission requested directly from the click handler, before awaiting server calls.
 const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('Notification permission was not granted. Check browser or device settings.');
 const {publicKey,enabled}=await request('/api/push/public-key');if(!enabled||!publicKey)throw new Error('Web Push is not configured on the backend. Generate VAPID keys first.');
 const r=await worker();let sub=await r.pushManager.getSubscription();const newKey=vapidBytes(publicKey);
 if(sub?.options?.applicationServerKey){const old=new Uint8Array(sub.options.applicationServerKey);if(old.length!==newKey.length||old.some((x,i)=>x!==newKey[i])){await request('/api/push/subscriptions',{method:'DELETE',body:{endpoint:sub.endpoint}});await sub.unsubscribe();sub=null;}}
 let created=false;
 if(!sub){sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:newKey});created=true;}
 try{const {endpoint,keys}=sub.toJSON();await request('/api/push/subscriptions',{method:'POST',body:{endpoint,keys}});return sub;}
 catch(e){if(created)await sub.unsubscribe().catch(()=>{});throw e;}
}
export async function disablePush(request){
 const sub=await getSubscription();if(!sub)return;
 await request('/api/push/subscriptions',{method:'DELETE',body:{endpoint:sub.endpoint}});
 await sub.unsubscribe();
}
