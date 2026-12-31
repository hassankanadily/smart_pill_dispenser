import test from 'node:test';
import assert from 'node:assert/strict';
import {createForm,formPayload,resizeTimes,validateForm,dayLabel,upcoming} from '../src/domain.js';
const valid={name:'Test tablet',remaining:'30',frequency:'2',dose:'2',times:['08:00','20:00'],compartment:'1',windowMinutes:'',stockVerified:false};
test('matches backend medication schema and omits blank advanced option',()=>{
 assert.deepEqual(validateForm(valid),{});
 assert.deepEqual(formPayload(valid),{name:'Test tablet',remaining:30,frequency:2,dose:2,times:['08:00','20:00'],compartment:1});
});
test('dynamic schedule grows and shrinks to frequency',()=>{
 assert.deepEqual(resizeTimes(['08:00','20:00'],'3'),['08:00','20:00','']);
 assert.deepEqual(resizeTimes(['08:00','20:00'],'1'),['08:00']);
 assert.deepEqual(resizeTimes(['08:00'],'0'),[]);
});
test('permits replacement, merges duplicate times and validates the new limits',()=>{
 assert.deepEqual(validateForm(valid,{occupied:[1]}),{});
 const duplicate=formPayload({...valid,times:['08:00','08:00']});
 assert.deepEqual(duplicate.times,['08:00']);assert.equal(duplicate.frequency,1);
 assert.deepEqual(validateForm({...valid,times:['23:50','00:10'],windowMinutes:'30'}),{});
 assert.ok(validateForm({...valid,dose:'51'}).dose);
 assert.equal(resizeTimes([],25).length,25);
 assert.ok(validateForm({...valid,remaining:'1'}).remaining);
});
test('edit form retains stored data and refills need no checkbox',()=>{
 const f=createForm({name:'Test',remaining:0,frequency:1,dose:2,times:['08:00'],compartment:1,windowMinutes:30});
 assert.equal(f.remaining,'0');
 assert.deepEqual(validateForm({...f,remaining:'44'},{editing:true}),{});
});
test('pending current scheduled window is distinguished from future medication',()=>{
 const data={nextMedication:{pillName:'Later',scheduledAt:'2026-12-23T18:00:00Z',pillsPerDose:1},nextCommand:{pillName:'Current',pillsToDispense:2,executionTime:'2026-12-23T06:00:00Z',expirationTime:'2026-12-23T06:30:00Z'}};
 assert.equal(upcoming(data,Date.parse('2026-12-23T06:10:00Z')).isDue,true);
 assert.equal(upcoming(data,Date.parse('2026-12-23T06:40:00Z')).name,'Later');
});
test('date labels use configured Cairo timezone',()=>{
 assert.equal(dayLabel('2026-12-23T22:30:00Z','Africa/Cairo',Date.parse('2026-12-23T20:00:00Z')),'Tomorrow');
});
