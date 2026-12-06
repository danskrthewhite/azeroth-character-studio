import {EQUIPMENT_SLOTS,WEAPON_POSITIONS,validateItemReference} from './equipment.js';
import {parseArmorLayers} from './armor-layers.js';
export function equipmentKey(ref){const r=validateItemReference(ref);return JSON.stringify([r.source,r.itemId,r.appearanceId,r.displayId??null,r.modifierId??null]);}
function vector(value,n,defaults){if(value==null)return defaults;if(!Array.isArray(value)||value.length!==n||!value.every(Number.isFinite))throw Error('Invalid attachment transform');return [...value];}
export function parseEquipmentAssets(data,base){
 if(data?.version!==1||!Array.isArray(data.entries))throw Error('Invalid equipment manifest');
 const index=new Map();
 for(const entry of data.entries){
  const key=equipmentKey(entry.item);
  if(typeof entry.body!=='string'||!entry.body||!EQUIPMENT_SLOTS.includes(entry.slot))throw Error('Invalid attachment body or slot');
  const id=JSON.stringify([entry.body,entry.slot,key]);
  if(index.has(id))throw Error('Duplicate equipment asset');
  const layers=parseArmorLayers(entry.layers);
  const rawParts=entry.parts??(entry.url?[entry]:[]);
  if(!Array.isArray(rawParts)||(!rawParts.length&&!layers.length)||rawParts.length>16)throw Error('Invalid equipment parts');
  if(entry.parts!=null&&(entry.url!=null||entry.poses!=null))throw Error('Mixed equipment manifest formats');
  const parts=rawParts.map(part=>{
  if(typeof part.url!=='string'||!part.url)throw Error('Invalid equipment URL');
  const url=new URL(part.url,base);
  if(!(url.protocol==='https:'||url.origin===new URL(base).origin&&['http:','https:','file:'].includes(url.protocol)))throw Error('Invalid equipment URL');
  if(part.sha256!=null&&!/^[a-f0-9]{64}$/i.test(part.sha256))throw Error('Invalid equipment digest');
  const binding=part.binding??'rigid';
  if(!['rigid','skinned'].includes(binding))throw Error('Invalid equipment binding');
  if(binding==='skinned'&&WEAPON_POSITIONS.some(p=>Object.hasOwn(part.poses??{},p)))throw Error('Skinned armor requires default pose');
  const poses={};
  for(const [pose,t] of Object.entries(part.poses??{})){
   if(![...WEAPON_POSITIONS,'default'].includes(pose)||pose==='hidden'||typeof t.node!=='string'||!t.node)throw Error('Invalid attachment pose');
   const rotation=vector(t.rotation,4,[0,0,0,1]),scale=vector(t.scale,3,[1,1,1]);
   if(Math.abs(Math.hypot(...rotation)-1)>0.001||scale.some(v=>v<=0))throw Error('Invalid attachment rotation or scale');
   poses[pose]={node:t.node,translation:vector(t.translation,3,[0,0,0]),rotation,scale};
  }
  if(!Object.keys(poses).length)throw Error('Missing attachment poses');
  return {url:url.href,sha256:part.sha256,poses,binding};
  });
  const poseNames=parts.length?Object.keys(parts[0].poses).sort().join(','):'';
  if(parts.some(p=>Object.keys(p.poses).sort().join(',')!==poseNames))throw Error('Incomplete multipart pose');
  index.set(id,{...parts[0],parts,layers});
 }
 return index;
}
export function resolveEquipmentAsset(index,body,slot,ref){return index.get(JSON.stringify([body,slot,equipmentKey(ref)]))??null;}
