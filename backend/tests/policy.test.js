import test from 'node:test';
import assert from 'node:assert/strict';
import {cancelPending,editableCount,canStart,confirmReceipt,devicePayload} from '../services/policy.js';
const slot={active:true,version:2,acknowledgedVersion:2,pillId:'abc'};
const dose=()=>({state:'accepted',offeredAt:new Date(1),acceptedAt:new Date(2),medicationId:'abc',version:2,scheduledAt:new Date(10),expiresAt:new Date(30),requested:2});
test('delete cancels pending commands immediately but preserves a started run',()=>{
 for(const state of ['queued','offered','accepted','cancel_requested']){
   const c={...dose(),state};assert.ok(cancelPending(c,new Date(3)));assert.equal(c.state,'cancelled');assert.ok(!canStart(c,slot,new Date(15)));
 }
 const started={state:'started'};assert.equal(cancelPending(started,new Date()),false);
});
test('authorized start requires current settings and the open time window',()=>{
 for(const [t,valid] of [[9,false],[10,true],[29,true],[30,false]])assert.equal(canStart(dose(),slot,new Date(t)),valid);
 assert.equal(canStart(dose(),{...slot,acknowledgedVersion:1},new Date(15)),false);
 assert.equal(devicePayload(dose()).groupId,devicePayload({...dose(),compartment:3}).groupId);
});
test('confirmation counts only missing units, even if retried',()=>{
 const c={...dose(),detected:1};const med={remaining:19};
 assert.ok(confirmReceipt(c,med));assert.equal(med.remaining,18);confirmReceipt(c,med);assert.equal(med.remaining,18);
 assert.equal(confirmReceipt(dose(),{remaining:4,stockResetAt:new Date(11)}),false);
 assert.equal(confirmReceipt({...dose(),detected:3},med),false);
});
test('edits preserve live stock and reject stale overwrites',()=>{
 const m={remaining:7,version:1};
 assert.equal(editableCount(m,{keepStock:true,remaining:9}),7);
 assert.equal(editableCount(m,{remaining:50,expectedRemaining:8}),null);
 assert.equal(editableCount(m,{remaining:50,expectedRemaining:7}),50);
 assert.equal(editableCount(m,{expectedVersion:0,keepStock:true}),null);
});
