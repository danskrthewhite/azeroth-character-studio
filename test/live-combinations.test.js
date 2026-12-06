import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {parseCustomization} from '../src/customization.js';
import {parseLiveCustomization,LiveCustomization} from '../src/live-customization.js';
test('exact native state overrides independently overlapping material rules',()=>{
 const schema=parseCustomization({race:1,body:2,options:[{id:1,choices:[{id:1},{id:2}]},{id:2,choices:[{id:3},{id:4}]}],defaults:[{optionID:1,choiceID:1},{optionID:2,choiceID:3}]});
 const root=new THREE.Group(),original=new THREE.MeshBasicMaterial({color:'red'}),combined=new THREE.MeshBasicMaterial({color:'green'});
 const target=new THREE.Mesh(new THREE.BoxGeometry(),original);target.name='target';const donor=new THREE.Mesh(new THREE.BoxGeometry(),combined);donor.name='donor';donor.visible=false;root.add(target,donor);
 const c=parseLiveCustomization({version:1,baseAppearance:'base',options:[{optionID:1,choices:[{choiceID:1,operations:[]}]}],states:[{choices:[{optionID:1,choiceID:2},{optionID:2,choiceID:4}],operations:[{kind:'material',node:'target',donor:'donor'}]}]},schema,[{id:'base'}]);
 const live=new LiveCustomization(root,schema,c);assert.ok(live.apply(new Map([[1,2],[2,4]])));assert.equal(target.material,combined);assert.equal(live.apply(new Map([[1,1],[2,4]])),false);assert.equal(target.material,combined);assert.ok(live.apply(schema.defaults));assert.equal(target.material,original);
});
