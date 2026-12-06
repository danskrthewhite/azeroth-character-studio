import {Matrix4,Skeleton} from 'three';
// Rebind only explicit matching bind-space joints. A name match alone is
// insufficient: incompatible body proportions must never silently deform armor.
export function planSkinBinding(object,characterNodes){
 const plans=[];
 object.updateMatrixWorld(true);
 object.traverse(mesh=>{
  if(!mesh.isSkinnedMesh)return;
  const original=mesh.skeleton;
  const bones=original.bones.map(b=>{
   const matches=characterNodes.get(b.name)??[];
   if(matches.length!==1||!matches[0].isBone)throw Error('Missing or ambiguous armor joint: '+b.name);
   return matches[0];
  });
  const targets=bones.map(b=>{
   const inverse=b.userData.acsBindInverse;
   if(!inverse)throw Error('Character bind matrix unavailable: '+b.name);
   return inverse;
  });
  if(targets.some((m,i)=>m.elements.some((v,j)=>Math.abs(v-original.boneInverses[i].elements[j])>1e-4)))throw Error('Armor bind geometry incompatible with character');
  plans.push({mesh,bones,inverses:targets.map(m=>m.clone())});
 });
 if(!plans.length)throw Error('No skinned armor meshes');
 return plans;
}
export function captureCharacterBindMatrices(root){
 const matrices=new Map(),conflicts=new Set();
 root.traverse(n=>{
  if(!n.isSkinnedMesh)return;
  n.skeleton.bones.forEach((bone,i)=>{
   const inverse=n.skeleton.boneInverses[i];
   const existing=matrices.get(bone);
   if(existing&&existing.elements.some((v,j)=>Math.abs(v-inverse.elements[j])>1e-4))conflicts.add(bone);
   else matrices.set(bone,inverse);
  });
 });
 for(const [bone,inverse] of matrices){delete bone.userData.acsBindInverse;if(!conflicts.has(bone))bone.userData.acsBindInverse=inverse.clone();}
}
export function applySkinBinding(plans){
 for(const {mesh,bones,inverses} of plans){
  const bind=mesh.bindMatrix.clone();
  mesh.bind(new Skeleton(bones,inverses),bind);
  mesh.bindMode='attached';
  mesh.frustumCulled=false;
 }
}
