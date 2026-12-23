import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import {env} from './config/env.js';
import {api} from './routes/index.js';
import {errorHandler} from './middleware/http.js';
export function createApp(){
 const app=express();
 app.disable('x-powered-by');
 app.use(helmet());
 app.use(cors({origin:env.FRONTEND_ORIGIN,methods:['GET','POST','PUT','PATCH','DELETE','OPTIONS'],allowedHeaders:['Content-Type','Authorization','X-Device-Id']}));
 app.use(express.json({limit:'48kb'}));
 app.use(rateLimit({windowMs:60000,limit:600,standardHeaders:'draft-7',legacyHeaders:false}));
 app.get('/health',(_req,res)=>res.status(mongoose.connection.readyState===1?200:503).json({ok:mongoose.connection.readyState===1}));
 app.use('/api',api);
 app.use((_req,res)=>res.status(404).json({error:'Route not found'}));
 app.use(errorHandler);
 return app;
}
