import {EQUIPMENT_SLOTS,WEAPON_SLOTS,normalizeWeaponPositions} from './equipment.js';
import {equipmentKey,resolveEquipmentAsset} from './equipment-assets.js';
import {Group,Matrix4} from 'three';

function validateWeights(weights,indices,count,joints){
 if(!count || [weights,indices].some(a=>a?.itemSize!==4 || a.count!==count))
  throw Error('Invalid skin attributes');
 for(let i=0;i<count;i++){
  let sum=0;
  for(let k=0;k<4;k++){
   const w=weights.getComponent(i,k),j=indices.getComponent(i,k);
   if(!Number.isFinite(w)||w<0||!Number.isInteger(j)||j<0||j>=joints)
    throw Error('Invalid skin influence');
   sum+=w;
  }
  if(Math.abs(sum-1)>1e-4)throw Error('Invalid skin weights');
 }
}

// GLTFLoader normalizes even zero-sum rows. Check the original accessors first.
export function garmentGuard(parser){
 return {name:'acs-garment',async beforeRoot(){
  const {meshes,skins}=parser.json;
  const primitive=meshes?.[0]?.primitives[0];
  const a=primitive?.attributes;
  if(meshes?.length!==1 || meshes[0].primitives.length!==1 || skins?.length!==1 ||
     !a || a.WEIGHTS_0==null || a.JOINTS_0==null || a.WEIGHTS_1!=null || a.JOINTS_1!=null ||
     skins[0].inverseBindMatrices==null)throw Error('Expected one four-influence skin');
  const get=id=>parser.getDependency('accessor',id);
  const [weights,indices,positions,inverses]=await Promise.all(
   [a.WEIGHTS_0,a.JOINTS_0,a.POSITION,skins[0].inverseBindMatrices].map(get));
  if(inverses.count!==skins[0].joints.length)throw Error('Missing inverse binds');
  validateWeights(weights,indices,positions.count,inverses.count);
 }};
}

const authored=node=>node.userData.name??node.name;
const identity=new Matrix4();
function sameMatrix(a,b){
 return a?.elements.every((v,i)=>Math.abs(v-b.elements[i])<=1e-5);
}

function bindGarment(source,binding,bodySkins){
 const meshes=[],names=new Map();
 source.updateMatrixWorld(true);
 source.traverse(node=>{
  if(node.isMesh||node.isLine||node.isPoints)meshes.push(node);
  if(node.isBone)names.set(authored(node),names.has(authored(node))?null:node);
 });
 const [mesh]=meshes;
 if(meshes.length!==1 || !mesh.isSkinnedMesh || !sameMatrix(mesh.matrixWorld,identity) ||
    !sameMatrix(mesh.bindMatrix,identity))throw Error('Expected one model-space garment');
 const skin=mesh.skeleton;
 const mapping=new Map(binding.joints.map(({joint,bone})=>[joint,bone]));
 if(!skin || skin.bones.length!==mapping.size || new Set(skin.bones).size!==mapping.size ||
    skin.boneInverses.length!==mapping.size)throw Error('Incomplete skin');
 const {position,skinWeight,skinIndex}=mesh.geometry.attributes;
 validateWeights(skinWeight,skinIndex,position?.count,mapping.size);
 const targets=skin.bones.map((joint,i)=>{
  const name=authored(joint),target=bodySkins.get(mapping.get(name));
  if(names.get(name)!==joint || !target)throw Error('Missing or ambiguous garment joint: '+name);
  const inverse=skin.boneInverses[i];
  if(!sameMatrix(inverse,target.inverse) || !sameMatrix(joint.matrixWorld.clone().multiply(inverse),identity))
   throw Error('Incompatible rest transform: '+name);
  return target.bone;
 });
 // The garment keeps its own palette, inverse binds and disposable bone texture.
 // Never call pose(), calculateInverses() or bind() against the animated body.
 skin.bones=targets;
 mesh.frustumCulled=false;
 return mesh;
}



// Keep the complete source detached for disposal, including unselected geometry.
// Mount wrappers receive provider offsets; the selected nodes retain local TRS.
function rigidParts(source,mounts){
 const parts=mounts.map(({part})=>{
  const matches=[];
  // GLTFLoader uniquifies runtime names; duplicate authored names must still fail.
  source.traverse(node=>{if((node.userData.name??node.name)===part)matches.push(node);});
  if(matches.length!==1)throw Error('Missing or ambiguous rigid part: '+part);
  return matches[0];
 });
 return parts.map((part,i)=>{
  let mesh=false;
  part.traverse(node=>{
   if(node===parts[1-i] || node.isSkinnedMesh || node.isBone)throw Error('Overlapping or non-rigid parts');
   if(node.isMesh)mesh=true;
  });
  if(!mesh)throw Error('Empty rigid part');
  const wrapper=new Group();
  wrapper.add(part.clone(true));
  return wrapper;
 });
}

// Exclude definite non-draws only. Match Three's material-array group handling;
// do not sample textures, project geometry or read the GPU during dressing.
function drawable(mesh,originalVisibility){
 if(!mesh.isMesh || (mesh.isInstancedMesh && !mesh.count))return false;
 for(let p=mesh;p;p=p.parent){
  if(!(originalVisibility.get(p)??p.visible))return false;
 }
 const {attributes,index,drawRange,groups}=mesh.geometry;
 const vertices=attributes.position?.count;
 if(!(vertices>=3))return false;
 const end=Math.min(index?.count??vertices,drawRange.start+drawRange.count);
 const draws=(material,start=0,count=Infinity)=>{
  if(!material?.visible || !material.colorWrite ||
     (material.transparent && material.opacity<=0))return false;
  return Math.min(end,start+count)-Math.max(0,drawRange.start,start)>=3;
 };
 return Array.isArray(mesh.material)
  ? groups.some(g=>draws(mesh.material[g.materialIndex],g.start,g.count))
  : draws(mesh.material);
}

// Provider-supplied named nodes and transforms only. Never guess a game's attachment offsets.
export class EquipmentRenderer{
 constructor({index,load,dispose,onStatus=()=>{}}){Object.assign(this,{index,load,dispose,onStatus});this.active=new Map();this.root=null;this.body=null;this.outfit=null;this.suppressed=false;this.nodes=new Map();this.covered=new Map();}
 clear(){
  for(const slot of [...this.active.keys()])this.remove(slot);
  this.regions=new Map();this.bodyMeshes=new Set();
  this.root=null;this.nodes.clear();this.bodySkins=new Map();
 }
 remove(slot){
  const record=this.active.get(slot);if(!record)return;
  this.active.delete(slot);record.controller.abort();
  record.twin?.removeFromParent(); // Shared geometry/materials belong to the loaded original.
  record.object?.removeFromParent();
  if(record.regions)this.refreshCoverage();
  if(record.source)this.dispose(record.source);
 }
 setCharacter(root,body){
  this.clear();this.root=root;this.body=body;
  const unique=new Map();
  root?.traverse(node=>{
   const list=this.nodes.get(node.name)??[];list.push(node);this.nodes.set(node.name,list);
   if(node.isBone)unique.set(authored(node),unique.has(authored(node))?null:node);
  });
  // Snapshot before any equipment joins the scene, including on cached reuse.
  root?.traverse(node=>{
   const name=authored(node);
   const safe=node!==root && node.isMesh && !node.isBone && !node.children.length;
   this.regions.set(name,safe && !this.regions.has(name)?node:null);
  });
  root?.traverseVisible(node=>{if(node.isMesh)this.bodyMeshes.add(node);});
  // Inverse binds, unlike live matrices, are stable across seeks and cached looks.
  root?.traverse(mesh=>{
   if(!mesh.isSkinnedMesh || !sameMatrix(mesh.bindMatrix,identity))return;
   mesh.skeleton.bones.forEach((bone,i)=>{
    const name=authored(bone),inverse=mesh.skeleton.boneInverses[i];
    if(unique.get(name)!==bone)return;
    const prev=this.bodySkins.get(name);
    this.bodySkins.set(name,!inverse || prev===null || (prev&&!sameMatrix(prev.inverse,inverse))
     ? null : {bone,inverse});
   });
  });
  this.apply();
 }
 setIndex(index){
  this.index=index;
  for(const slot of this.active.keys())this.remove(slot);
  this.apply();
 }
 setOutfit(outfit){this.outfit=outfit;this.apply();}
 setSuppressed(value){this.suppressed=!!value;this.apply();}
 apply(){
  if(!this.root||!this.outfit)return;
  const positions=normalizeWeaponPositions(this.outfit.weaponPositions,this.outfit.weaponPosition);
  for(const slot of EQUIPMENT_SLOTS){
   const ref=this.outfit.items?.[slot];
   if(!ref||typeof ref!=='object'){this.remove(slot);continue;}
   const key=equipmentKey(ref),asset=resolveEquipmentAsset(this.index,this.body,slot,ref);
   if(!asset){this.remove(slot);continue;}
   const pose=WEAPON_SLOTS.includes(slot)?positions[slot]:'default';
   const hidden=this.suppressed||this.outfit.hiddenSlots?.includes(slot)||pose==='hidden';
   let record=this.active.get(slot);
   if(record?.key!==key){this.remove(slot);record=null;}
   if(!record){
    record={key,asset,controller:new AbortController(),object:null,pose,hidden};
    this.active.set(slot,record);this.start(slot,record);
   }else{record.pose=pose;record.hidden=hidden;this.place(record);}
  }
  this.report();
 }
 async start(slot,record){
  try{
   if(record.asset.covers){
    record.regions=record.asset.covers.map(name=>{
     const mesh=this.regions.get(name);
     if(!mesh)throw Error('Missing, ambiguous or unsafe body mesh: '+name);
     return mesh;
    });
   }
   const object=await this.load(record.asset,record.controller.signal);
   if(this.active.get(slot)!==record){this.dispose(object);return;}
   record.source=object;
   if(record.asset.binding){
    const mesh=bindGarment(object,record.asset.binding,this.bodySkins);
    // Keep the source hierarchy detached; a leaf clone shares garment resources only.
    record.object=mesh.clone(false);
    record.object.position.set(0,0,0);
    record.object.quaternion.identity();
    record.object.scale.setScalar(1);
    this.root.add(record.object);
   }else{
    const pair=record.asset.poses.default;
    if(pair?.[0]?.part)[record.object,record.twin]=rigidParts(object,pair);
    else record.object=object;
   }
   this.place(record);
  }catch(error){
   if(this.active.get(slot)!==record)return;
   if(record.source&&!record.object){this.dispose(record.source);record.source=null;}
   record.error=error.message;
  }
  this.report();
 }
 place(record){
  if(!record.object)return;
  if(record.asset.binding){record.object.visible=!record.hidden;return;}
  const transform=record.asset.poses[record.pose];
  const mounts=Array.isArray(transform)?transform:[transform];
  const parents=mounts.map(t=>t && this.nodes.get(t.node));
  if(parents.some(nodes=>nodes?.length!==1)){
   record.object.visible=false;
   if(record.twin)record.twin.visible=false;
   record.error=record.pose==='hidden'?null:'Missing or ambiguous attachment node for '+record.pose;
   return;
  }
  // Validate both parents before changing the scene. Rigid clones share GPU resources.
  if(mounts.length===2)record.twin??=record.object.clone(true);
  mounts.forEach((mount,i)=>{
   const object=i===0?record.object:record.twin;
   const [node]=parents[i];
   if(object.parent!==node)node.add(object);
   object.position.fromArray(mount.translation);
   object.quaternion.fromArray(mount.rotation);
   object.scale.fromArray(mount.scale);
   object.visible=!record.hidden;
  });
  record.error=null;
 }
 refreshCoverage(){
  const next=new Set();
  // Check established owners first, so a late load cannot evict other gear.
  const owners=[...this.active.values()].filter(r=>r.regions && r.object);
  owners.sort((a,b)=>Number(!!b.coverageActive)-Number(!!a.coverageActive));
  for(const record of owners){
   record.coverageActive=false;
   if(record.coverageError){
    record.coverageError=false;
    record.error=null;
    this.place(record);
   }
   if(record.error || record.hidden)continue;
   // A concurrent rigid mount may have acquired a region as its parent.
   const union=new Set([...next,...record.regions]);
   const safe=record.regions.every(mesh=>!mesh.children.length) &&
    [...this.bodyMeshes].some(mesh=>!union.has(mesh) && drawable(mesh,this.covered));
   const objects=record.twin?[record.object,record.twin]:[record.object];
   const shown=objects.every(object=>{
    let visible=false;
    object.traverseVisible(node=>{
     if(!visible && drawable(node,this.covered))visible=true;
    });
    return visible;
   });
   if(!safe || !shown){
    record.error='Unsafe coverage or no visible armor mesh';
    record.coverageError=true;
    for(const object of objects)object.visible=false;
    continue;
   }
   record.coverageActive=true;
   for(const mesh of record.regions)next.add(mesh);
  }
  for(const [mesh,visible] of this.covered){
   if(!next.has(mesh)){mesh.visible=visible;this.covered.delete(mesh);}
  }
  for(const mesh of next){
   if(!this.covered.has(mesh))this.covered.set(mesh,mesh.visible);
   mesh.visible=false;
  }
 }
 report(){
  this.refreshCoverage();
  const requested=EQUIPMENT_SLOTS.filter(s=>typeof this.outfit?.items?.[s]==='object'&&this.outfit.items[s]!==null).length;
  const ready=[...this.active.values()].filter(r=>r.object&&!r.error).length;
  const errors=[...this.active.values()].filter(r=>r.error).length;
  const visible = EQUIPMENT_SLOTS.filter(slot=>!this.suppressed && this.outfit?.items[slot] != null &&
    !this.outfit.hiddenSlots?.includes(slot) && this.outfit.weaponPositions?.[slot] !== 'hidden').length;
  const visibleReady = [...this.active.values()].filter(r=>r.object?.visible&&!r.error).length;
  this.onStatus({requested,ready,errors,available:this.active.size,visible,visibleReady});
 }
}
