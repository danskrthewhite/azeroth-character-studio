import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {EquipmentRenderer} from '../src/equipment-renderer.js';
import {parseEquipmentAssets} from '../src/equipment-assets.js';
import {emptyOutfit,setIndividualWeaponPosition,setSlotVisibility} from '../src/equipment.js';
const ref={source:'retail',itemId:42,appearanceId:101,displayId:201,modifierId:1};
const base='https://example.test/assets/equipment-assets.json';
const index=parseEquipmentAssets({version:1,entries:[{item:ref,body:'human:male',slot:'mainHand',url:'weapon.glb',poses:{drawn:{node:'hand'},sheathed:{node:'back'},back:{node:'back',translation:[0,1,0]}}}]},base);
function model(){const root=new THREE.Group(),hand=new THREE.Bone(),back=new THREE.Bone();hand.name='hand';back.name='back';root.add(hand,back);return {root,hand,back};}
test('real scene nodes follow animated skeleton, hide independently and move without reload',async()=>{
 const {root,hand,back}=model();let loads=0,disposed=0;
 const r=new EquipmentRenderer({index,load:async()=>{loads++;return new THREE.Group();},dispose:()=>disposed++});
 const outfit=emptyOutfit();outfit.items.mainHand=ref;
 r.setCharacter(root,'human:male');r.setOutfit(setIndividualWeaponPosition(outfit,'mainHand','drawn'));
 await new Promise(r=>setImmediate(r));const object=hand.children[0];assert.ok(object);
 hand.position.x=2;root.updateMatrixWorld(true);assert.equal(object.getWorldPosition(new THREE.Vector3()).x,2);
 r.setOutfit(setSlotVisibility(setIndividualWeaponPosition(outfit,'mainHand','drawn'),'mainHand',false));assert.equal(object.visible,false);
 r.setOutfit(setIndividualWeaponPosition(outfit,'mainHand','back'));assert.equal(object.parent,back);assert.equal(object.position.y,1);assert.equal(object.visible,true);
 r.setSuppressed(true);assert.equal(object.visible,false);r.setSuppressed(false);assert.equal(object.visible,true);assert.equal(loads,1);
 r.clear();assert.equal(disposed,1);assert.equal(back.children.length,0);
});
test('late asset loads never attach to a replacement character',async()=>{
 let resolve,disposed=0;const r=new EquipmentRenderer({index,load:()=>new Promise(res=>resolve=res),dispose:()=>disposed++});
 const a=model(),b=model(),outfit=emptyOutfit();outfit.items.mainHand=ref;
 r.setCharacter(a.root,'human:male');r.setOutfit(outfit);const old=resolve;
 r.setCharacter(b.root,'other:male');old(new THREE.Group());await new Promise(r=>setImmediate(r));
 assert.equal(disposed,1);assert.equal(a.back.children.length,0);assert.equal(b.back.children.length,0);
});
test('unknown attachment node is not guessed',async()=>{
 const root=new THREE.Group();let status;
 const r=new EquipmentRenderer({index,load:async()=>new THREE.Group(),dispose:()=>{},onStatus:s=>status=s});
 const outfit=emptyOutfit();outfit.items.mainHand=ref;r.setCharacter(root,'human:male');r.setOutfit(outfit);await new Promise(r=>setImmediate(r));
 assert.equal(status.errors,1);assert.equal(root.children.length,0);
});

test('multipart shoulders attach atomically to independent bones and hide together',async()=>{
 const {root,hand,back}=model();const asset=parseEquipmentAssets({version:1,entries:[{item:ref,body:'human:male',slot:'shoulders',parts:[{url:'left.glb',poses:{default:{node:'hand'}}},{url:'right.glb',poses:{default:{node:'back'}}}]}]},base);
 const pending=[];let disposed=0,status;
 const r=new EquipmentRenderer({index:asset,load:()=>new Promise(res=>pending.push(res)),dispose:()=>disposed++,onStatus:s=>status=s});
 const outfit=emptyOutfit();outfit.items.shoulders=ref;r.setCharacter(root,'human:male');r.setOutfit(outfit);
 pending[0](new THREE.Group());await new Promise(r=>setImmediate(r));assert.equal(hand.children.length,0);
 pending[1](new THREE.Group());await new Promise(r=>setImmediate(r));assert.equal(hand.children.length,1);assert.equal(back.children.length,1);assert.equal(status.ready,1);
 r.setOutfit(setSlotVisibility(outfit,'shoulders',false));assert.equal(hand.children[0].visible,false);assert.equal(back.children[0].visible,false);
 r.clear();assert.equal(disposed,2);
});
test('failed multipart load never displays partial armor',async()=>{
 const {root,hand,back}=model();const asset=parseEquipmentAssets({version:1,entries:[{item:ref,body:'human:male',slot:'shoulders',parts:[{url:'left.glb',poses:{default:{node:'hand'}}},{url:'right.glb',poses:{default:{node:'back'}}}]}]},base);
 let disposed=0,status;const r=new EquipmentRenderer({index:asset,load:async part=>{if(part.url.endsWith('right.glb'))throw Error('failed');return new THREE.Group();},dispose:()=>disposed++,onStatus:s=>status=s});
 const outfit=emptyOutfit();outfit.items.shoulders=ref;r.setCharacter(root,'human:male');r.setOutfit(outfit);await new Promise(r=>setImmediate(r));
 assert.equal(disposed,1);assert.equal(status.errors,1);assert.equal(hand.children.length,0);assert.equal(back.children.length,0);
});
