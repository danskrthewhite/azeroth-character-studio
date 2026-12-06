import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {ArmorLayers,parseArmorLayers} from '../src/armor-layers.js';
import {parseEquipmentAssets} from '../src/equipment-assets.js';
import {EquipmentRenderer} from '../src/equipment-renderer.js';
import {emptyOutfit,setSlotVisibility} from '../src/equipment.js';
test('armor layers restore latest customized material and visibility',async()=>{
 const root=new THREE.Group(),body=new THREE.Mesh(),donor=new THREE.Mesh();body.name='body';donor.name='armor';donor.visible=false;root.add(body,donor);
 const ref={source:'retail',itemId:1,appearanceId:2,displayId:3,modifierId:0};
 const index=parseEquipmentAssets({version:1,entries:[{body:'human:male',slot:'chest',item:ref,layers:[{kind:'material',node:'body',donor:'armor'}]}]},'https://example.test/assets/equipment.json');
 const renderer=new EquipmentRenderer({index,load:()=>{throw Error('Unexpected mesh load');},dispose:()=>{}});
 const outfit=emptyOutfit();outfit.items.chest=ref;renderer.setCharacter(root,'human:male');renderer.setOutfit(outfit);await new Promise(r=>setImmediate(r));assert.equal(body.material,donor.material);
 renderer.beforeCustomization();const changed=new THREE.MeshBasicMaterial();body.material=changed;renderer.afterCustomization();assert.equal(body.material,donor.material);
 renderer.setOutfit(setSlotVisibility(outfit,'chest',false));assert.equal(body.material,changed);
 renderer.setOutfit(outfit);assert.equal(body.material,donor.material);renderer.clear();assert.equal(body.material,changed);
});
test('invalid armor donor rejected without modifying character',()=>{
 const mesh=new THREE.Mesh(),layers=new ArmorLayers(new Map([['body',[mesh]]]));assert.throws(()=>layers.plan(parseArmorLayers([{kind:'material',node:'body',donor:'missing'}])),/Missing/);assert.equal(mesh.visible,true);
});
