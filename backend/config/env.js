import 'dotenv/config';
import { z } from 'zod';
const num=(defaultValue,min,max)=>z.coerce.number().int().min(min).max(max).default(defaultValue);
const schema=z.object({
  MONGODB_URI:z.string().min(1),
  PORT:num(5000,1,65535), HOST:z.string().default('127.0.0.1'),
  FRONTEND_ORIGIN:z.string().url().default('http://localhost:5173'),
  TIME_ZONE:z.string().default('Africa/Cairo').refine(v=>{try{new Intl.DateTimeFormat('en',{timeZone:v});return true}catch{return false}},'Invalid IANA timezone'),
  ADMIN_USERNAME:z.string().min(1), ADMIN_PASSWORD:z.string().min(12).refine(v=>!v.startsWith('CHANGE_ME'),'Replace placeholder'),
  JWT_SECRET:z.string().min(32).refine(v=>!v.startsWith('CHANGE_ME'),'Replace placeholder'),
  DEVICE_ID:z.string().min(1).max(80).default('dispenser-001'),
  DEVICE_API_KEY:z.string().min(32).refine(v=>!v.startsWith('CHANGE_ME'),'Replace placeholder'),
  DEFAULT_WINDOW_MINUTES:num(30,1,720), COMMAND_LEAD_MINUTES:num(5,1,60),
  SCHEDULER_INTERVAL_MS:num(5000,1000,60000), OFFLINE_AFTER_SECONDS:num(90,30,3600),
  LOW_STOCK_DAYS:num(3,1,30), POLL_INTERVAL_SECONDS:num(5,1,60), TELEMETRY_INTERVAL_SECONDS:num(300,5,300),
  EXPIRY_REMINDER_MINUTES:num(5,0,60),
  MAX_TEMPERATURE_C:z.preprocess(v=>v===''||v===undefined?undefined:v,z.coerce.number().min(-40).max(100).default(30)),
  VAPID_SUBJECT:z.string().default(''), VAPID_PUBLIC_KEY:z.string().default(''), VAPID_PRIVATE_KEY:z.string().default('')
});
const result=schema.safeParse(process.env);
if(!result.success)throw new Error('Invalid environment: '+result.error.issues.map(i=>i.path.join('.')+': '+i.message).join('; '));
export const env=result.data;
if(env.DEVICE_API_KEY===env.JWT_SECRET||env.DEVICE_API_KEY===env.ADMIN_PASSWORD)throw new Error('Use separate secrets.');
if(Boolean(env.VAPID_PUBLIC_KEY)!==Boolean(env.VAPID_PRIVATE_KEY))throw new Error('Set both VAPID keys or leave both blank.');
