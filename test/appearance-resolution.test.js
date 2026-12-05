import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCustomization } from '../src/customization.js';
import { indexAppearances, resolveAppearance } from '../src/appearance-resolution.js';
const schema=parseCustomization({race:1,body:2,options:[{id:10,choices:[{id:20},{id:21}]},{id:11,choices:[{id:30},{id:31}]}],defaults:[{optionID:10,choiceID:20},{optionID:11,choiceID:30}]});
const variants=[{id:'default',customization:[]},{id:'hair',customization:[{optionID:10,choiceID:21}]}];
test('exact appearance matching is order independent and preserves defaults',()=>{
 const index=indexAppearances(schema,variants);
 assert.equal(resolveAppearance(schema,index,[]).appearance.id,'default');
 assert.equal(resolveAppearance(schema,index,[{optionID:11,choiceID:30},{optionID:10,choiceID:21}]).appearance.id,'hair');
 assert.equal(resolveAppearance(schema,index,[{optionID:11,choiceID:31}]).appearance,null);
});
test('unknown selections and duplicate combinations are rejected',()=>{
 const index=indexAppearances(schema,variants);
 assert.throws(()=>resolveAppearance(schema,index,[{optionID:10,choiceID:99}]));
 assert.throws(()=>indexAppearances(schema,[...variants,{id:'duplicate',customization:[{optionID:10,choiceID:20}]}]));
});
