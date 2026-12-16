import {EQUIPMENT_SLOTS,WEAPON_SLOTS,WEAPON_POSITIONS,validateItemReference} from './equipment.js';
export function equipmentKey(ref){const r=validateItemReference(ref);return JSON.stringify([r.source,r.itemId,r.appearanceId,r.displayId??null,r.modifierId??null]);}
function vector(value,n,defaults){if(value==null)return defaults;if(!Array.isArray(value)||value.length!==n||!value.every(Number.isFinite))throw Error('Invalid attachment transform');return [...value];}
function transform(t,paired=false) {
 if (typeof t?.node!=='string' || !t.node.trim() || Array.isArray(t)) throw Error('Invalid attachment pose');
 const rotation=vector(t.rotation,4,[0,0,0,1]),scale=vector(t.scale,3,[1,1,1]);
 if(Math.abs(Math.hypot(...rotation)-1)>0.001||scale.some(v=>v<=0))throw Error('Invalid attachment rotation or scale');
 const part=t.part;
 if ('part' in t && (!paired || typeof part!=='string' || !part || part!==part.trim()))
  throw Error('Invalid rigid part selector');
 return {node:t.node,...(part?{part}:{}),translation:vector(t.translation,3,[0,0,0]),rotation,scale};
}
function parseBinding(entry){
 const b=entry.binding;
 if(WEAPON_SLOTS.includes(entry.slot) || 'poses' in entry || 'compatibleBodies' in entry ||
    !entry.sha256 || entry.body!==entry.body.trim() || b?.space!=='model' ||
    !Array.isArray(b.joints) || !b.joints.length)throw Error('Invalid skinned binding');
 const sources=new Set(),targets=new Set();
 const joints=Array.from(b.joints,pair=>{
  const {joint,bone}=pair??{};
  if([joint,bone].some(n=>typeof n!=='string'||!n||n!==n.trim()) ||
     sources.has(joint)||targets.has(bone))throw Error('Invalid skinned joint mapping');
  sources.add(joint);targets.add(bone);
  return {joint,bone};
 });
 return {space:'model',joints};
}
export function parseEquipmentAssets(data,base){
 if(data?.version!==1||!Array.isArray(data.entries))throw Error('Invalid equipment manifest');
 const index=new Map();
 const inherited=new Map();
 for(const entry of data.entries){
  const key=equipmentKey(entry.item);
  if(typeof entry.body!=='string'||!entry.body||!EQUIPMENT_SLOTS.includes(entry.slot))throw Error('Invalid attachment body or slot');
  const id=JSON.stringify([entry.body,entry.slot,key]);
  if(index.has(id))throw Error('Duplicate equipment asset');
  if(typeof entry.url!=='string'||!entry.url)throw Error('Invalid equipment URL');
  const url=new URL(entry.url,base);
  const origin=new URL(base);
  if(url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&url.origin===origin.origin
    ||url.protocol==='file:'&&origin.protocol==='file:'))throw Error('Invalid equipment URL');
  if(entry.sha256!=null&&(typeof entry.sha256!=='string'||!/^[a-f0-9]{64}$/i.test(entry.sha256)))throw Error('Invalid equipment digest');
  const asset={url:url.href,sha256:entry.sha256};
  if('covers' in entry){
   const names=entry.covers;
   if(WEAPON_SLOTS.includes(entry.slot) || 'compatibleBodies' in entry || entry.body!==entry.body.trim() ||
      !Array.isArray(names) || !names.length || new Set(names).size!==names.length ||
      Array.from(names).some(name=>typeof name!=='string'||!name||name!==name.trim()))
    throw Error('Invalid body mesh coverage');
   asset.covers=[...names];
  }
  if('binding' in entry){
   index.set(id,{...asset,binding:parseBinding(entry)});
   continue;
  }
  const poses={};
  for(const [pose,t] of Object.entries(entry.poses??{})){
   if(![...WEAPON_POSITIONS,'default'].includes(pose)||pose==='hidden')throw Error('Invalid attachment pose');
   if (!Array.isArray(t)) poses[pose]=transform(t);
   else {
    if (pose!=='default' || WEAPON_SLOTS.includes(entry.slot) || t.length!==2)
     throw Error('Expected two default armor mounts');
    const pair=Array.from(t,mount=>transform(mount,true));
    const [left,right]=pair.map(mount=>mount.part);
    if(Boolean(left)!==Boolean(right) || (left && left===right))throw Error('Expected two distinct rigid parts');
    if(pair[0].node===pair[1].node)throw Error('Duplicate armor mount');
    poses[pose]=pair;
   }
  }
  if(!Object.keys(poses).length)throw Error('Missing attachment poses');
  asset.poses=poses;
  index.set(id,asset);
  const recipients=entry.compatibleBodies === undefined ? [] : entry.compatibleBodies;
  if(!Array.isArray(recipients) || recipients.some(body=>typeof body!=='string' || !body ||
    body!==body.trim() || body===entry.body) || new Set(recipients).size!==recipients.length) {
   throw Error('Invalid compatible attachment bodies');
  }
  for(const body of recipients){
   const recipient=JSON.stringify([body,entry.slot,key]);
   inherited.set(recipient,inherited.has(recipient)?null:asset);
  }
 }
 for(const [id,asset] of inherited){
  if(!index.has(id))index.set(id,asset);
 }
 return index;
}
function attachmentKey(body,slot,item) {
 return JSON.stringify([body,slot,equipmentKey(item)]);
}
export function resolveEquipmentAsset(index,body,slot,ref){return index.get(attachmentKey(body,slot,ref))??null;}

function savedPose(outfit,slot) {
 return WEAPON_SLOTS.includes(slot) ? outfit.weaponPositions[slot] : 'default';
}
function supportsStoredPose(asset,pose) {
 return Boolean(asset?.sha256 && (pose === 'hidden' || (asset.binding ? pose==='default' : asset.poses[pose])));
}

export function equipmentForOutfit(body,outfit,refreshed,installed,{repair=false}={}) {
 const result = new Map();
 for (const [slot,item] of Object.entries(outfit.items)) {
  if (!item || typeof item !== 'object') continue;
  const key = attachmentKey(body,slot,item);
  const old = installed?.get(key);
  const next = refreshed.get(key);
  const pose = savedPose(outfit,slot);
  const asset = repair
   ? (supportsStoredPose(old,pose) || !supportsStoredPose(next,pose) ? old : next)
   : (refreshed.has(key) ? next : old);
  if (asset) result.set(key,asset);
 }
 return result;
}


// Flatten inherited mappings to the exact body and reference used by the look.
export function snapshotEquipment(index, body, outfit) {
 const entries = [];
 const slots = [];
 for (const [slot,item] of Object.entries(outfit.items)) {
  if (item === null) continue;
  const pose = savedPose(outfit,slot);
  const visible = pose !== 'hidden' && !outfit.hiddenSlots.includes(slot);
  const asset = typeof item === 'object' ? resolveEquipmentAsset(index,body,slot,item) : null;
  const verified = !!asset?.sha256;
  if (verified) entries.push({body,slot,item,...asset});
  const status = typeof item !== 'object' ? 'manual' : !verified ? 'unavailable'
   : !supportsStoredPose(asset,pose) ? 'unsupported pose' : 'stored';
  slots.push({slot,pose,visible,status});
 }
 return {entries,slots};
}
