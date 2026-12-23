const API_BASE=(import.meta.env.VITE_API_BASE_URL||'').replace(/\/$/,'');
export class ApiError extends Error{
 constructor(message,status=0,data=null){super(message);this.name='ApiError';this.status=status;this.data=data;}
}
export async function api(path,{method='GET',body,token,signal,timeout=15000}={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 const onAbort=()=>controller.abort();if(signal){if(signal.aborted)controller.abort();else signal.addEventListener('abort',onAbort,{once:true});}
 try{
  const response=await fetch(API_BASE+path,{method,headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:controller.signal,cache:'no-store',credentials:'omit'});
  let data;try{data=await response.json();}catch{throw new ApiError('The backend returned an invalid response. Check the server URL.',response.status);}
  if(!response.ok)throw new ApiError(data.error||'Request failed.',response.status,data);
  return data;
 }catch(e){
   if(e instanceof ApiError)throw e;
   if(signal?.aborted)throw e;
   if(controller.signal.aborted)throw new ApiError('The server did not respond in time. Check the connection and refresh before retrying.');
   throw new ApiError('Could not connect to the backend. Make sure the server is running.');
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
}
const KEY='pill-dispenser-session';
export function readSession(){
 try{const raw=sessionStorage.getItem(KEY);if(!raw)return null;const s=JSON.parse(raw);if(typeof s.token!=='string'||s.expiresAt<=Date.now()){sessionStorage.removeItem(KEY);return null;}return s;}catch{return null;}
}
export function writeSession(session){try{if(session)sessionStorage.setItem(KEY,JSON.stringify(session));else sessionStorage.removeItem(KEY);}catch{}}
