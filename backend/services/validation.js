import { z } from 'zod';
import {validateSchedule} from './domain.js';
import {env} from '../config/env.js';
export const id=z.string().regex(/^[a-f\d]{24}$/i);
export const compartment=z.number().int().min(1).max(3);
export const timestamp=z.string().datetime({offset:true}).transform(v=>new Date(v));
const medication=z.object({
 bench:z.literal(true).optional(),replaceId:id.nullable().optional(),name:z.string().trim().min(1).max(100),compartment,remaining:z.number().int().min(0).max(100000),
 frequency:z.number().int().min(1).max(1440),dose:z.number().int().min(1).max(50),
 times:z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).min(1).max(1440),
 windowMinutes:z.number().int().min(1).max(720).nullish(),stockVerified:z.boolean().optional()
}).strict();
const validateMedication=schema=>schema.refine(v=>v.frequency===v.times.length,{path:["times"],message:"Enter a time for every dose"}).transform(v=>({...v,windowMinutes:v.windowMinutes??env.DEFAULT_WINDOW_MINUTES,times:[...new Set(v.times)].sort(),frequency:new Set(v.times).size})).superRefine((m,ctx)=>{
 if(!validateSchedule(m.times,m.frequency,m.windowMinutes))ctx.addIssue({code:'custom',path:['times'],message:'Provide a valid time for every dose.'});
});
export const medInput=validateMedication(medication);
export const editInput=validateMedication(medication.extend({keepStock:z.boolean().optional(),expectedRemaining:z.number().int().nonnegative().optional(),expectedVersion:z.number().int().nonnegative().optional()}));
export const telemetryInput=z.object({temperature:z.number().min(-40).max(150).nullable(),humidity:z.number().min(0).max(100).nullable(),
 fanOn:z.boolean(),status:z.enum(['idle','ready','dispensing','error']),clockSynchronized:z.boolean(),timestamp}).strict();
export const configAckInput=z.object({compartment,configurationVersion:z.number().int().min(0),pillId:id.nullable(),active:z.boolean(),status:z.enum(['success','failed']),reason:z.string().max(500).optional()}).strict();
export const eventInput=z.object({commandId:id,status:z.enum(['accepted','rejected','started','cancelled','expired']),timestamp,reason:z.string().max(500).optional()}).strict();
export const resultInput=z.object({commandId:id,pillId:id,compartment,configurationVersion:z.number().int().min(0),detected:z.number().int().min(0).max(1000),status:z.enum(['success','partial','failed','overdispensed','unverified']),timestamp,reason:z.string().max(500).optional()}).strict();
export const errorInput=z.object({eventId:z.string().min(1).max(100),code:z.string().regex(/^[A-Z0-9_]{1,80}$/),description:z.string().max(500),timestamp,compartment:compartment.optional()}).strict();
export const startupInput=z.object({bootId:z.string().min(1).max(100),pendingCommandIds:z.array(id).max(100),status:z.enum(['idle','ready','dispensing','error']),configurationVersions:z.array(z.object({compartment,version:z.number().int().min(0)})).max(3)}).strict();
