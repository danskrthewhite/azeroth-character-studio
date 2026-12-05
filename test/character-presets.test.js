import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savePreset,readPresets,deletePreset,validatePreset } from '../src/character-presets.js';
const fixture={id:'a',name:'Skyborne',source:'wowf',race:96,body:218,customization:[{optionID:10,choiceID:21}],outfit:{items:{mainHand:{source:'wow',itemId:5,appearanceId:7}},weaponPosition:'back'}};
test('preset retains source-scoped choices and exact appearances',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 savePreset(fixture,storage);
 assert.deepEqual(readPresets(storage),[validatePreset(fixture)]);
 savePreset({...fixture,name:'Updated'},storage);
 assert.equal(readPresets(storage).length,1);
 assert.equal(readPresets(storage)[0].outfit.items.mainHand.appearanceId,7);
 assert.deepEqual(deletePreset('a',storage),[]);
});
test('reject ambiguous choices and incomplete equipment references',()=>{
 assert.throws(()=>validatePreset({...fixture,customization:[fixture.customization[0],fixture.customization[0]]}));
 assert.throws(()=>validatePreset({...fixture,outfit:{items:{head:12},weaponPosition:'back'}}));
});
