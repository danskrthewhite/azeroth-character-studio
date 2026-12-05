import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCustomization, selectCustomization, serializeCustomization, indexCustomizationMetadata, restoreCustomization, customizationGroups } from '../src/customization.js';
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

test('shared geometry retains distinct race customization records',()=>{
 const index=indexCustomizationMetadata('wowf',[{...fixture,race:95,body:218},{...fixture,race:96,body:218}]);
 assert.equal(index.size,2);
 const schema=index.get(JSON.stringify(['wowf',96,218]));
 assert.equal(restoreCustomization(schema,[{optionID:10,choiceID:21}]).get(10),21);
 assert.throws(()=>restoreCustomization(schema,[{optionID:10,choiceID:99}]));
 assert.throws(()=>indexCustomizationMetadata('wowf',[fixture,fixture]));
});

test('native category wins, legacy labels group without changing IDs',()=>{
 const schema=parseCustomization({...fixture,options:[fixture.options[0],{id:11,label:'Hair ornament',category:'Jewelry',choices:[{id:30,label:'Gold'}]},{id:12,label:'Tattoo',choices:[{id:40,label:'None'}]}]});
 const groups=customizationGroups(schema);
 assert.deepEqual([...groups.keys()],['Hair','Jewelry','Markings']);
 assert.equal(groups.get('Jewelry')[0].id,11);
 assert.equal(groups.get('Markings')[0].choices.get(40).label,'None');
});

import {categoryIconName} from '../src/customization-icons.js';
test('category icons preserve readable native labels and use safe fallback',()=>{assert.equal(categoryIconName('Jewelry'),'jewelry');assert.equal(categoryIconName('Hair'),'hair');assert.equal(categoryIconName('Tattoos'),'markings');assert.equal(categoryIconName('Unknown native group'),'other');});
