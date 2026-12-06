import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {captureCharacterBindMatrices,planSkinBinding,applySkinBinding} from '../src/skinned-equipment.js';
function rig(offset=0){
 const root=new THREE.Group(),bone=new THREE.Bone();bone.name='arm';bone.position.x=offset;root.add(bone);
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,1],3));geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute([0,0,0,0,0,0,0,0,0,0,0,0],4));geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4));
 const mesh=new THREE.SkinnedMesh(geometry,new THREE.MeshBasicMaterial());root.add(mesh);root.updateMatrixWorld(true);mesh.bind(new THREE.Skeleton([bone]));return {root,bone,mesh};
}
test('fitted mesh follows native target bone without copying animation',()=>{
 const character=rig(),armor=rig();captureCharacterBindMatrices(character.root);
 const plans=planSkinBinding(armor.root,new Map([['arm',[character.bone]]]));
 applySkinBinding(plans);assert.equal(armor.mesh.skeleton.bones[0],character.bone);
 character.bone.position.x=3;character.root.updateMatrixWorld(true);armor.root.updateMatrixWorld(true);
 const vertex=armor.mesh.getVertexPosition(0,new THREE.Vector3());assert.equal(vertex.x,4);
});
test('reject incompatible bind geometry and ambiguous bones',()=>{
 const character=rig(),armor=rig(2);captureCharacterBindMatrices(character.root);
 assert.throws(()=>planSkinBinding(armor.root,new Map([['arm',[character.bone]]])),/incompatible/);
 assert.throws(()=>planSkinBinding(armor.root,new Map([['arm',[character.bone,character.bone]]])),/ambiguous/);
});
