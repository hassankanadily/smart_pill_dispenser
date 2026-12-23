import mongoose from 'mongoose';
import {env} from './env.js';
import {allModels} from '../models/index.js';
export async function connectDB(){
  await mongoose.connect(env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
  // Refuse to run against standalone Mongo: atomic command/stock writes require transactions.
  const hello=await mongoose.connection.db.admin().command({hello:1});
  if(!hello.setName&&hello.msg!=='isdbgrid')throw new Error('MongoDB replica set or Atlas cluster required.');
  await Promise.all(allModels.map(model=>model.init()));
}
export const transaction=fn=>mongoose.connection.transaction(fn);
