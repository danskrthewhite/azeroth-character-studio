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
 assert.throws(()=>validatePreset({...fixture,outfit:{items:{head:{itemId:12}},weaponPosition:'back'}}));
});

test('v2 round-trips fixed catalog appearances alongside existing v1 records', () => {
  let raw = JSON.stringify({version:1, presets:[fixture]});
  const storage = {getItem:()=>raw, setItem:(_, value)=>{ raw=value; }};
  const fixed = {id:'b', name:'Fixed', source:'pack', raceId:'pack:elf', bodyId:'body-a',
    appearanceId:'variant-2', customization:[], outfit:fixture.outfit};
  savePreset(fixed, storage);
  assert.equal(JSON.parse(raw).version, 2);
  assert.deepEqual(readPresets(storage), [validatePreset(fixture), validatePreset(fixed)]);
  assert.equal(readPresets(storage)[1].appearanceId, 'variant-2');
  assert.throws(()=>validatePreset({...fixed, bodyId:undefined}));
});

test('manual planning IDs and exact references survive character storage together', () => {
  let raw;
  const storage = {getItem:()=>raw, setItem:(_, value)=>{ raw=value; }};
  const items = {...fixture.outfit.items, head:'12345', ranged:42};
  savePreset({...fixture, outfit:{...fixture.outfit, items}}, storage);
  const restored = readPresets(storage)[0].outfit.items;
  assert.equal(restored.head, '12345');
  assert.equal(restored.ranged, 42);
  assert.deepEqual(restored.mainHand, items.mainHand);
  for (const invalid of ['', '  ', false, -1, 0, 1.5, [], {itemId:42}]) {
    assert.throws(()=>validatePreset({...fixture, outfit:{...fixture.outfit, items:{head:invalid}}}));
  }
});

test('saved orbit, focus and zoom round-trip without requiring a camera on legacy or damaged looks', () => {
  const camera = {position:[1,2,3],target:[0.5,1,-1],fit:5};
  let raw = JSON.stringify({version:1,presets:[fixture]});
  const storage = {getItem:()=>raw,setItem:(_,value)=>{ raw=value; }};
  const saved = savePreset({...fixture,id:'b',camera},storage);
  assert.deepEqual(readPresets(storage),saved);
  assert.equal(saved[0].camera,undefined);
  assert.deepEqual(saved[1].camera,camera);
  camera.position[0] = 4;
  assert.equal(saved[1].camera.position[0],1);
  for (const bad of [null,{},'view',{fit:0},{fit:Infinity},{position:camera.target},
      {position:[0,1]},{position:[NaN,1,2]},{target:[1,2,'3']},{target:[1e9,0,0]},{fit:0.1}]) {
    const view = bad && typeof bad === 'object' && Object.keys(bad).length ? {...camera,...bad} : bad;
    assert.deepEqual(validatePreset({...fixture,camera:view}),validatePreset(fixture));
  }
});
