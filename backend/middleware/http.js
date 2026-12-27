import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {ZodError} from 'zod';
import {env} from '../config/env.js';
import {findBrowserSession,trustedOrigin,clearBrowserSession} from '../services/browser-session.js';
export class HttpError extends Error{constructor(status,message,details){super(message);this.status=status;this.details=details}}
export function invariant(condition,status,message){if(!condition)throw new HttpError(status,message)}
export function safeEqual(a,b){const digest=v=>crypto.createHash('sha256').update(String(v??'')).digest();return crypto.timingSafeEqual(digest(a),digest(b))}
export function bearer(req){return req.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]}
export async function userAuth(req,res,next){
 // Retain the bearer API for existing API clients; the web app uses a revocable cookie.
 if(req.get('authorization')){
   try{const t=jwt.verify(bearer(req)||'',env.JWT_SECRET,{algorithms:['HS256'],issuer:'pill-dispenser',audience:'dashboard'});
     invariant(t.sub===env.ADMIN_USERNAME,401,'Invalid session');req.user=t.sub;return next()}
   catch{return next(new HttpError(401,'Sign in required'))}
 }
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!trustedOrigin(req))return next(new HttpError(403,'Request origin not allowed'));
 try{
   const session=await findBrowserSession(req);
   if(!session){clearBrowserSession(res);return next(new HttpError(401,'Sign in required'))}
   req.user=env.ADMIN_USERNAME;return next();
 }catch(error){return next(error)}
}
export function deviceAuth(req,_res,next){
  if(!safeEqual(bearer(req),env.DEVICE_API_KEY)||!safeEqual(req.get('x-device-id'),env.DEVICE_ID))return next(new HttpError(401,'Invalid device credentials'));
  req.deviceId=env.DEVICE_ID;next();
}
export function errorHandler(err,_req,res,_next){
  if(err instanceof ZodError)return res.status(400).json({error:'Invalid request',details:err.issues.map(i=>({path:i.path.join('.'),message:i.message}))});
  if(err.code===11000)return res.status(409).json({error:'Record already exists or compartment is occupied'});
  if(err.name==='CastError')return res.status(400).json({error:'Invalid identifier'});
  if(err instanceof HttpError)return res.status(err.status).json({error:err.message,...(err.details?{details:err.details}:{})});
  if(err.status===400||err.status===413)return res.status(err.status).json({error:err.status===413?'Request too large':'Malformed request'});
  console.error('Request error:',err.name,err.code||'');return res.status(500).json({error:'Internal server error'});
}
