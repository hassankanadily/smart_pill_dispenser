import test from 'node:test';
import assert from 'node:assert/strict';
import {occurrenceDates,validateSchedule,isWithinWindow,resultState,commandPayload} from '../services/domain.js';
test('validates normalized times and permits shortened windows',()=>{
 assert.equal(validateSchedule(['08:00','20:00'],2,30),true);
 assert.equal(validateSchedule(['08:00','08:00'],2,30),false);
 assert.equal(validateSchedule(['23:50','00:05'],2,30),true);
 assert.equal(validateSchedule(['08:00'],2,30),false);
});
test('uses Cairo local date/time and excludes dates before medication activation',()=>{
 const med={_id:'m',times:['08:00','20:00'],windowMinutes:30,effectiveAt:new Date('2026-12-23T00:00:00Z')};
 const doses=occurrenceDates(med,new Date('2026-12-22T00:00:00Z'),new Date('2026-12-23T23:59:00Z'),'Africa/Cairo');
 assert.deepEqual(doses.map(x=>x.scheduledAt.toISOString()),['2026-12-23T06:00:00.000Z','2026-12-23T18:00:00.000Z']);
 assert.equal(doses[0].expiresAt.toISOString(),'2026-12-23T06:30:00.000Z');
});
test('DST missing hour marked invalid and repeated hour creates one occurrence',()=>{
 const med={_id:'m',times:['02:30'],windowMinutes:30,effectiveAt:new Date('2026-01-01Z')};
 const missing=occurrenceDates(med,new Date('2026-03-08T00:00Z'),new Date('2026-03-09T00:00Z'),'America/New_York');
 assert.equal(missing.length,1);assert.equal(missing[0].nonexistent,true);
 med.times=['01:30'];const repeated=occurrenceDates(med,new Date('2026-11-01T00:00Z'),new Date('2026-11-02T00:00Z'),'America/New_York');assert.equal(repeated.length,1);
});
test('physical start allowed only inside window, including lower and excluding upper boundary',()=>{
 const c={scheduledAt:new Date('2026-12-23T06:00:00Z'),expiresAt:new Date('2026-12-23T06:30:00Z')};
 assert.equal(isWithinWindow(c,'2026-12-23T05:59:59Z'),false);
 assert.equal(isWithinWindow(c,c.scheduledAt),true);
 assert.equal(isWithinWindow(c,c.expiresAt),false);
});
test('result statuses must match observed pill count',()=>{
 assert.equal(resultState(3,3,'success'),true);assert.equal(resultState(3,2,'partial'),true);assert.equal(resultState(3,0,'failed'),true);assert.equal(resultState(3,4,'overdispensed'),true);assert.equal(resultState(3,3,'unverified'),true);
 for(const [detected,status] of [[4,'success'],[2,'success'],[0,'partial'],[1,'failed'],[-1,'failed']])assert.equal(resultState(3,detected,status),false);
});
test('Arduino payload includes identifiers, config version, quantity and window, not full medication schedule',()=>{
 const c={_id:'cmd',medicationId:'med',pillName:'Test',compartment:3,version:7,requested:2,scheduledAt:'due',expiresAt:'end'};
 assert.deepEqual(commandPayload(c),{commandId:'cmd',pillId:'med',pillName:'Test',compartment:3,configurationVersion:7,pillsToDispense:2,executionTime:'due',expirationTime:'end'});
});
test('clip only the earlier window, including across midnight',()=>{
 const med={_id:'a',windowMinutes:30,times:['00:10','08:00','08:15','23:50'],effectiveAt:new Date('2026-01-01Z')};
 const jobs=occurrenceDates(med,new Date('2026-01-01Z'),new Date('2026-01-01T23:59Z'),'UTC');
 assert.deepEqual(jobs.map(j=>(j.expiresAt-j.scheduledAt)/60000),[30,15,30,20]);
});
test('daily times beyond 24 remain independent',()=>{
 const times=Array.from({length:25},(_,n)=>'08:'+String(n).padStart(2,'0'));
 const med={_id:'a',windowMinutes:30,times,effectiveAt:new Date('2026-01-01Z')};
 const jobs=occurrenceDates(med,new Date('2026-01-01Z'),new Date('2026-01-01T23:59Z'),'UTC');
 assert.equal(jobs.length,25);
 assert.equal(+jobs[0].expiresAt,+jobs[1].scheduledAt);
});
