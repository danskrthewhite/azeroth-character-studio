export const ACQUISITION_SOURCES=Object.freeze(['Trading Post','Traveler\'s Log','Pandaria Remix Bazaar','Legion Remix Bazaar','Black Market Auction House','In-game Shop','Seasonal Event','PvP','Raid','Promotion']);
export function parseCosmeticCollections(data,source,items){
 if(data==null)return {collections:[],nativeSets:[],byItem:new Map(),missing:[]};
 if(data.version!==1||data.source!==source||!Array.isArray(data.collections))throw Error('Invalid cosmetic collection index');
 const ids=new Set(),byItem=new Map(),missing=[],collections=[];
 const nativeSets=[];
 for(const raw of [...data.collections,...(data.nativeSets??[]).map(s=>({...s,acquisition:null}))]){
  if(typeof raw.id!=='string'||!raw.id.trim()||ids.has(raw.id)||(raw.acquisition!==null&&!ACQUISITION_SOURCES.includes(raw.acquisition))||typeof raw.name!=='string'||!raw.name.trim()||!Array.isArray(raw.members)||!raw.members.length)throw Error('Invalid cosmetic collection');
  ids.add(raw.id);
  if(raw.acquisition===null&&raw.month!=null)throw Error('Native set cannot assert reward month');
  if(raw.month!=null&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw.month))throw Error('Invalid reward month');
  if(typeof raw.evidence!=='string'||!raw.evidence.trim())throw Error('Missing cosmetic provenance');
  const collection={id:raw.id,name:raw.name,acquisition:raw.acquisition,month:raw.month??null,evidence:raw.evidence,members:[]};
  const seen=new Set();
  for(const m of raw.members){
   if(!Number.isSafeInteger(m.itemId)||m.itemId<=0||(m.appearanceId!=null&&(!Number.isSafeInteger(m.appearanceId)||m.appearanceId<=0)))throw Error('Invalid cosmetic member');
   if(m.modifierId!=null&&(!Number.isSafeInteger(m.modifierId)||m.modifierId<0))throw Error('Invalid cosmetic modifier');
   const key=JSON.stringify([m.itemId,m.appearanceId??null,m.modifierId??null]);if(seen.has(key))throw Error('Duplicate cosmetic member');seen.add(key);
   const item=items.get(m.itemId);
   if(!item||m.appearanceId!=null&&!item.appearances.some(a=>a.appearanceId===m.appearanceId&&(m.modifierId==null||a.modifierId===m.modifierId))){missing.push({collection:raw.id,itemId:m.itemId,appearanceId:m.appearanceId??null});continue;}
   const member={itemId:m.itemId,appearanceId:m.appearanceId??null,modifierId:m.modifierId??null};collection.members.push(member);
   const tags=byItem.get(m.itemId)??[];tags.push({collection:raw.id,name:raw.name,acquisition:raw.acquisition,month:collection.month,appearanceId:member.appearanceId,modifierId:member.modifierId});byItem.set(m.itemId,tags);
  }
  (raw.acquisition===null?nativeSets:collections).push(collection);
 }
 return {collections,nativeSets,byItem,missing};
}
export function matchingCosmetics(item,filters={}){
 return (item.cosmetics??[]).filter(t=>(filters.acquisition==null||t.acquisition===filters.acquisition)&&(filters.rewardMonth==null||t.month===filters.rewardMonth)&&(filters.collection==null||t.collection===filters.collection));
}
export function cosmeticAppearanceMatches(item,appearance,filters={}){
 if(filters.acquisition==null&&filters.rewardMonth==null&&filters.collection==null)return true;
 return matchingCosmetics(item,filters).some(t=>(t.appearanceId==null||t.appearanceId===appearance.appearanceId)&&(t.modifierId==null||t.modifierId===appearance.modifierId));
}
