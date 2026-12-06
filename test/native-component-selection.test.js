import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chooseNativeComponent,candidateRaceForBody} from '../src/native-component-selection.js';
const c=(fileId,RaceID,GenderIndex,PositionIndex=0,ClassID=0)=>({fileId,component:{RaceID,GenderIndex,PositionIndex,ClassID}});
test('race sex and shoulder position resolve without arbitrary fallback',()=>{
 const rows=[c(1,10,0),c(2,10,1),c(3,10,2,1),c(4,1,0)];
 assert.equal(chooseNativeComponent(rows,{race:10,gender:1,position:0}).fileId,2);
 assert.equal(chooseNativeComponent(rows,{race:10,gender:0,position:1}).fileId,3);
 assert.equal(chooseNativeComponent(rows,{race:95,gender:0}).status,'unavailable');
 assert.equal(chooseNativeComponent([...rows,c(5,10,1)],{race:10,gender:1,position:0}).status,'ambiguous');
 assert.deepEqual(candidateRaceForBody(96,'retail'),{race:10,requiresFitVerification:true});
 assert.deepEqual(candidateRaceForBody(96,'forever'),{race:96,requiresFitVerification:false});
});
test('class model choice is explicit, never an eligibility gate',()=>{
 assert.equal(chooseNativeComponent([c(7,10,0,0,6)],{race:10,gender:0,classId:6}).fileId,7);
});
