import mongoose from 'mongoose';
import {env} from './config/env.js';
import {connectDB} from './config/db.js';
import {ensureDevice} from './services/device-state.js';
import {startWorkers} from './services/scheduler.js';
import {createApp} from './app.js';
try{
 await connectDB();await ensureDevice();
 const server=createApp().listen(env.PORT,env.HOST,()=>console.log('Backend running at http://'+env.HOST+':'+env.PORT));
 const stop=startWorkers();
 let closing=false;
 async function shutdown(){if(closing)return;closing=true;stop();server.close(async()=>{await mongoose.disconnect();process.exit(0)});setTimeout(()=>process.exit(1),10000).unref()}
 process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
}catch(e){console.error('Startup failed:',e.name,e.message);await mongoose.disconnect();process.exitCode=1;}
