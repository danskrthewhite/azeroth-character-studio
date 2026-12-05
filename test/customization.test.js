import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCustomization, selectCustomization, serializeCustomization } from '../src/customization.js';
const fixture = { race: 1, body: 2, options: [{id: 10,label:'Hair',choices:[{id:20,label:'Short'},{id:21,label:'Long'}]}], defaults:[{optionID:10,choiceID:20}] };
test('native choices and defaults survive selection without mutation', () => {
 const schema = parseCustomization(fixture);
 const next = selectCustomization(schema,schema.defaults,10,21);
 assert.deepEqual(serializeCustomization(next),[{optionID:10,choiceID:21}]);
 assert.equal(schema.defaults.get(10),20);
 assert.throws(()=>selectCustomization(schema,next,10,99));
});
test('invalid defaults and duplicate choices fail',()=>{
 assert.throws(()=>parseCustomization({...fixture,defaults:[{optionID:10,choiceID:99}]}));
 assert.throws(()=>parseCustomization({...fixture,options:[fixture.options[0],fixture.options[0]]}));
});
