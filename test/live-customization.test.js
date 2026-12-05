import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {parseCustomization} from '../src/customization.js';
import {parseLiveCustomization,LiveCustomization} from '../src/live-customization.js';
const schema=parseCustomization({race:1,body:2,options:[{id:10,choices:[{id:20},{id:21},{id:22}]},{id:11,choices:[{id:30},{id:31}]}],defaults:[{optionID:10,choiceID:20},{optionID:11,choiceID:30}]});
const data={version:1,baseAppearance:'base',options:[{optionID:10,choices:[{choiceID:20,operations:[]},{choiceID:21,operations:[{kind:'material',node:'skin',donor:'blue'}]}]},{optionID:11,choices:[{choiceID:30,operations:[{kind:'visibility',node:'earring',visible:false}]},{choiceID:31,operations:[{kind:'visibility',node:'earring',visible:true}]}]}]};
const contract=parseLiveCustomization(data,schema,[{id:'base'}]);
function fixture(){const root=new THREE.Group(),skin=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:'red'})),blue=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:'blue'})),earring=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());skin.name='skin';blue.name='blue';blue.visible=false;earring.name='earring';root.add(skin,blue,earring);return {root,skin,blue,earring};}
test('independent live options compose without replacing model or material resources',()=>{
 const {root,skin,blue,earring}=fixture(),original=skin.material;
 const live=new LiveCustomization(root,schema,contract);assert.ok(live.apply(schema.defaults));assert.equal(earring.visible,false);
 const selection=new Map([[10,21],[11,31]]);assert.ok(live.apply(selection));assert.equal(skin.material,blue.material);assert.equal(earring.visible,true);assert.equal(root.children[0],skin);
 assert.equal(live.apply(new Map([[10,22],[11,30]])),false);assert.equal(skin.material,blue.material);assert.equal(earring.visible,true);
 assert.ok(live.apply(schema.defaults));assert.equal(skin.material,original);assert.equal(earring.visible,false);
 live.dispose();assert.equal(earring.visible,true);assert.equal(skin.material,original);
});
test('reject conflicting targets and ambiguous nodes before mutation',()=>{
 const bad=structuredClone(data);bad.options[1].choices[0].operations=[{kind:'material',node:'skin',donor:'blue'}];assert.throws(()=>parseLiveCustomization(bad,schema,[{id:'base'}]),/Conflicting/);
 const {root,skin}=fixture();const extra=new THREE.Group();extra.name='skin';root.add(extra);assert.throws(()=>new LiveCustomization(root,schema,contract),/ambiguous/);assert.equal(skin.visible,true);
});
