import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseNativeDisplays,resolveNativeDisplay,describeNativeDisplay} from '../src/native-equipment.js';
test('exact source-scoped display records preserve resource IDs and arrays',()=>{
 const index=parseNativeDisplays({version:1,source:'retail',displays:[{id:100,ModelResourcesID:[12,34],GeosetGroup:[0,-1,2],SheatheTransformMatrixID:5}]});
 const record=resolveNativeDisplay(index,{source:'retail',displayId:100});
 assert.deepEqual(record.ModelResourcesID,[12,34]);assert.deepEqual(record.GeosetGroup,[0,-1,2]);assert.equal(describeNativeDisplay(record).sheatheTransform,true);
 assert.equal(resolveNativeDisplay(index,{source:'forever',displayId:100}),null);
 assert.equal(resolveNativeDisplay(index,{source:'retail',displayId:101}),null);
});
test('reject ambiguous display records and invalid native resource fields',()=>{
 assert.throws(()=>parseNativeDisplays({version:1,source:'retail',displays:[{id:1},{id:1}]}));
 assert.throws(()=>parseNativeDisplays({version:1,source:'retail',displays:[{id:1,ModelResourcesID:['12']}]}));
});
