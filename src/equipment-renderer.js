import {EQUIPMENT_SLOTS,WEAPON_SLOTS,normalizeWeaponPositions} from './equipment.js';
import {equipmentKey,resolveEquipmentAsset} from './equipment-assets.js';
import {Group} from 'three';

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

// Provider-supplied named nodes and transforms only. Never guess a game's attachment offsets.
export class EquipmentRenderer{
 constructor({index,load,dispose,onStatus=()=>{}}){Object.assign(this,{index,load,dispose,onStatus});this.active=new Map();this.root=null;this.body=null;this.outfit=null;this.suppressed=false;this.nodes=new Map();}
 clear(){
  for(const slot of [...this.active.keys()])this.remove(slot);
  this.root=null;this.nodes.clear();
 }
 remove(slot){
  const record=this.active.get(slot);if(!record)return;
  this.active.delete(slot);record.controller.abort();
  record.twin?.removeFromParent(); // Shared geometry/materials belong to the loaded original.
  record.object?.removeFromParent();
  if(record.source)this.dispose(record.source);
 }
 setCharacter(root,body){this.clear();this.root=root;this.body=body;root?.traverse(node=>{const list=this.nodes.get(node.name)??[];list.push(node);this.nodes.set(node.name,list);});this.apply();}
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
   const object=await this.load(record.asset,record.controller.signal);
   if(this.active.get(slot)!==record){this.dispose(object);return;}
   record.source=object;
   const pair=record.asset.poses.default;
   if(pair?.[0]?.part)[record.object,record.twin]=rigidParts(object,pair);
   else record.object=object;
   this.place(record);
  }catch(error){
   if(this.active.get(slot)!==record)return;
   record.error=error.message;
  }
  this.report();
 }
 place(record){
  if(!record.object)return;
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
 report(){
  const requested=EQUIPMENT_SLOTS.filter(s=>typeof this.outfit?.items?.[s]==='object'&&this.outfit.items[s]!==null).length;
  const ready=[...this.active.values()].filter(r=>r.object&&!r.error).length;
  const errors=[...this.active.values()].filter(r=>r.error).length;
  const visible = EQUIPMENT_SLOTS.filter(slot=>!this.suppressed && this.outfit?.items[slot] != null &&
    !this.outfit.hiddenSlots?.includes(slot) && this.outfit.weaponPositions?.[slot] !== 'hidden').length;
  const visibleReady = [...this.active.values()].filter(r=>r.object?.visible&&!r.error).length;
  this.onStatus({requested,ready,errors,available:this.active.size,visible,visibleReady});
 }
}
