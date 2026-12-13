import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

// The probe is injected into the exporter rather than imported as a module.
const script = readFileSync(new URL('../tools/asset-probe/playable-runner.js',import.meta.url),'utf8');
const select = runInNewContext(script+'\nselectRequestedPlayableChoices');
const fixture = {sourceBuild:'fixture-build', options:[{id:9022,label:'Hair Style',
  choices:[{id:60817,label:'Default'},{id:60818,label:'A'},{id:60819,label:'B'}]}],
  defaults:[{optionID:9022,choiceID:60817}]};
const request = {build:'fixture-build',optionId:9022,defaultChoice:60817,primary:60818,additional:[60819],
  labels:{60817:'Default',60818:'A',60819:'B'}};

test('playable probe picks explicit native IDs and rejects invalid requests',()=>{
  assert.equal(Array.from(select(fixture,request),choice=>choice.alternate).join(','),'60818,60819');
  assert.throws(()=>select(fixture,{...request,additional:[99999]}),/Unknown native choice 99999/);
  assert.throws(()=>select(fixture,{...request,additional:[60818]}),/Duplicate requested native choice/);
  assert.throws(()=>select(fixture,{...request,additional:[60817]}),/is the native default/);
  assert.throws(()=>select(fixture,{...request,optionId:1}),/Unknown or inactive native option/);
  assert.throws(()=>select(fixture,{...request,build:'old-build'}),/differs from active build/);
  assert.throws(()=>select(fixture,{...request,defaultChoice:60818}),/Native default changed/);
  assert.throws(()=>select(fixture,{...request,labels:{...request.labels,60819:'Renamed'}}),/Native label changed/);
});

const resolve = runInNewContext(script+'\nresolvePlayableBodies');
const male = {label:'Type 1', id:19};
const female = {label:'Type 2', id:20};
const bodies = [
  {label:'Type 1', nativeBody:19, bodyId:'male', bodyName:'Male', requireAlternate:true},
  {label:'Type 2', nativeBody:20, bodyId:'female', bodyName:'Female', requireAlternate:true},
];

test('playable probe independently resolves both requested Blood Elf bodies',()=>{
  assert.equal(Array.from(resolve([female,male], 'all', {bodies}), entry=>entry.body.id).join(','),'19,20');
  assert.equal(resolve([male,female], 'Type 1', {nativeBody:19})[0].body,male);
  assert.equal(resolve([male,female], 'Type 2', {discoverNativeBody:true})[0].body,female);
  assert.equal(resolve([male,female], 'all', null).length,2);
  assert.throws(()=>resolve([male,female], 'Type 1', {bodies}),/ACS_BODY=all/);
  assert.throws(()=>resolve([male], 'all', {bodies}),/native body: Type 2/);
  assert.throws(()=>resolve([male,female,{...female}], 'all', {bodies}),/native body: Type 2/);
  assert.throws(()=>resolve([male,{...female,id:19}], 'all', {bodies}),/native body: Type 1/);
  assert.throws(()=>resolve([male,{...female,id:21}], 'all', {bodies}),/native body: Type 2/);
  assert.throws(()=>resolve([male,female], 'all', {bodies:[bodies[0],bodies[0]]}),/Duplicate requested/);
  assert.throws(()=>resolve([male,female], 'all', {bodies:[bodies[0],{...bodies[1],bodyId:'male'}]}),/Duplicate requested/);
  assert.throws(()=>resolve([male,female], 'all', {bodies:[{...bodies[0],requireAlternate:false}]}),/requires a native identity/);
});
