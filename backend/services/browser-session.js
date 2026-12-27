import crypto from 'node:crypto';
import {env} from '../config/env.js';
import {BrowserSession} from '../models/index.js';

// Absolute remembered-login lifetime. Expiry is enforced on every request.
export const SESSION_MS=90*24*60*60*1000;
const secure=new URL(env.FRONTEND_ORIGIN).protocol==='https:';
export const cookieName=secure?'__Host-pill-session':'pill-session';
const cookieOptions={httpOnly:true,secure,sameSite:'strict',path:'/'};
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const credentialVersion=()=>crypto.createHmac('sha256',env.JWT_SECRET)
 .update(JSON.stringify([env.ADMIN_USERNAME,env.ADMIN_PASSWORD])).digest('hex');
const tokenPattern=/^[a-f0-9]{64}$/;

export function cookieToken(req){
 const cookies=String(req.get('cookie')||'').split(';').map(x=>x.trim());
 const matches=cookies.filter(x=>x.startsWith(cookieName+'='));
 if(matches.length!==1)return null;
 const token=matches[0].slice(cookieName.length+1);
 return tokenPattern.test(token)?token:null;
}
// All cookie-authenticated state changes must come from the configured web app.
export function trustedOrigin(req){return req.get('origin')===new URL(env.FRONTEND_ORIGIN).origin}
export async function findBrowserSession(req){
 const token=cookieToken(req);if(!token)return null;
 return BrowserSession.findOne({tokenHash:hash(token),credentialVersion:credentialVersion(),expiresAt:{$gt:new Date()}}).lean();
}
export async function revokeBrowserSession(req){
 const token=cookieToken(req);if(token)await BrowserSession.deleteOne({tokenHash:hash(token)});
}
export async function createBrowserSession(req,res){
 const token=crypto.randomBytes(32).toString('hex');
 const expiresAt=new Date(Date.now()+SESSION_MS);
 await BrowserSession.create({tokenHash:hash(token),credentialVersion:credentialVersion(),expiresAt});
 // Replacing a browser session also invalidates its previous credential.
 await revokeBrowserSession(req);
 res.cookie(cookieName,token,{...cookieOptions,maxAge:SESSION_MS});
 return {username:env.ADMIN_USERNAME,expiresAt:expiresAt.toISOString()};
}
export function clearBrowserSession(res){res.clearCookie(cookieName,cookieOptions)}
