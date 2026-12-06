import {EQUIPMENT_SLOTS,WEAPON_SLOTS,normalizeWeaponPositions} from './equipment.js';
import {equipmentKey,resolveEquipmentAsset} from './equipment-assets.js';
import {ArmorLayers} from './armor-layers.js';
import {captureCharacterBindMatrices,planSkinBinding,applySkinBinding} from './skinned-equipment.js';
// Provider-supplied named nodes and transforms only. Never guess a game's attachment offsets.
export class EquipmentRenderer{
 constructor({index,load,dispose,onStatus=()=>{}}){Object.assign(this,{index,load,dispose,onStatus});this.active=new Map();this.root=null;this.body=null;this.outfit=null;this.suppressed=false;this.nodes=new Map();}
 clear(){
  for(const slot of [...this.active.keys()])this.remove(slot);
  this.layers?.restore();this.layers=null;this.root=null;this.nodes.clear();
 }
 remove(slot){
  const record=this.active.get(slot);if(!record)return;
  this.active.delete(slot);record.controller.abort();
  for(const object of record.objects??[]){object.removeFromParent();this.dispose(object);}
 }
 setCharacter(root,body){this.clear();this.root=root;this.body=body;root?.traverse(node=>{const list=this.nodes.get(node.name)??[];list.push(node);this.nodes.set(node.name,list);});if(root){captureCharacterBindMatrices(root);this.layers=new ArmorLayers(this.nodes);}this.apply();}
 setIndex(index){for(const slot of [...this.active.keys()])this.remove(slot);this.index=index;this.apply();}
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
    record={key,asset,controller:new AbortController(),objects:null,pose,hidden};
    this.active.set(slot,record);this.start(slot,record);
   }else{record.pose=pose;record.hidden=hidden;this.place(record);}
  }
  this.refreshLayers();this.report();
 }
 async start(slot,record){
  try{
   const parts=record.asset.parts??[record.asset];
   const settled=await Promise.allSettled(parts.map(async part=>this.load(part,record.controller.signal)));
   const objects=settled.filter(r=>r.status==='fulfilled').map(r=>r.value);
   const failure=settled.find(r=>r.status==='rejected');
   if(this.active.get(slot)!==record||failure){
    for(const object of objects)this.dispose(object);
    if(failure&&this.active.get(slot)===record)throw failure.reason;
    return;
   }
   // Validate every skinned component before mutating the scene.
   let plans;
   try{this.layers?.plan(record.asset.layers??[]);plans=objects.map((object,i)=>parts[i].binding==='skinned'?planSkinBinding(object,this.nodes):null);}
   catch(error){for(const object of objects)this.dispose(object);throw error;}
   for(const plan of plans)if(plan)applySkinBinding(plan);
   record.objects=objects;this.place(record);
  }catch(error){if(this.active.get(slot)===record){record.error=error.message;}}
  this.refreshLayers();this.report();
 }
 refreshLayers(){
  if(!this.layers)return;
  this.layers.restore();
  const plans=[];
  for(const slot of EQUIPMENT_SLOTS){const record=this.active.get(slot);if(!record?.objects||record.error||record.hidden)continue;try{plans.push(this.layers.plan(record.asset.layers??[]));}catch(error){record.error=error.message;for(const object of record.objects)object.visible=false;}}
  this.layers.apply(plans);
 }
 beforeCustomization(){this.layers?.restore();}
 afterCustomization(){this.refreshLayers();this.report();}
 place(record){
  if(!record.objects)return;
  const parts=record.asset.parts??[record.asset];
  const placements=parts.map(part=>{
   const transform=part.poses[record.pose],matches=transform?(part.binding==='skinned'?[this.root]:this.nodes.get(transform.node)??[]):[];
   if(part.binding==='skinned'&&transform&&(transform.translation.some(v=>v!==0)||transform.rotation.some((v,i)=>v!==[0,0,0,1][i])||transform.scale.some(v=>v!==1)))return null;
   return matches.length===1?{node:matches[0],transform}:null;
  });
  if(placements.some(p=>!p)){
   for(const object of record.objects)object.visible=false;
   record.error=record.pose==='hidden'?null:'Missing or ambiguous attachment node for '+record.pose;
   return;
  }
  for(const [i,object] of record.objects.entries()){
   const {node,transform}=placements[i];
   if(object.parent!==node)node.add(object);
   object.position.fromArray(transform.translation);
   object.quaternion.fromArray(transform.rotation);
   object.scale.fromArray(transform.scale);
   object.visible=!record.hidden;
  }
  record.error=null;
 }
 report(){
  const requested=EQUIPMENT_SLOTS.filter(s=>typeof this.outfit?.items?.[s]==='object'&&this.outfit.items[s]!==null).length;
  const ready=[...this.active.values()].filter(r=>r.objects&&!r.error).length;
  const errors=[...this.active.values()].filter(r=>r.error).length;
  this.onStatus({requested,ready,errors,available:this.active.size});
 }
}
