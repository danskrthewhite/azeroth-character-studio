// Explicit source-scoped resource-to-file mappings. Multiple candidates remain
// distinct until native race/sex/component selectors resolve them.
const positive=v=>Number.isSafeInteger(v)&&v>0;
export function parseNativeResources(data){
 if(data?.version!==1||!['retail','forever','fixture'].includes(data.source))throw Error('Invalid native resource index');
 const result={source:data.source};
 for(const kind of ['models','textures']){
  if(!Array.isArray(data[kind]))throw Error('Missing native resource table '+kind);
  const index=new Map(),seen=new Set();
  for(const row of data[kind]){
   if(!positive(row.resourceId)||!positive(row.fileId))throw Error('Invalid native resource mapping');
   const selector=row.selector??{};
   if(typeof selector!=='object'||Array.isArray(selector)||Object.values(selector).some(v=>!Number.isSafeInteger(v)))throw Error('Invalid native selector');
   const canonical=Object.fromEntries(Object.entries(selector).sort(([a],[b])=>a.localeCompare(b)));
   const component=row.component??null;
   if(component!==null&&(!['RaceID','GenderIndex','ClassID','PositionIndex'].every(k=>Number.isSafeInteger(component[k]))))throw Error('Invalid native component metadata');
   const key=JSON.stringify([row.resourceId,row.fileId,canonical,component]);
   if(seen.has(key))continue;seen.add(key);
   const list=index.get(row.resourceId)??[];
   list.push({fileId:row.fileId,selector:canonical,component});index.set(row.resourceId,list);
  }
  result[kind]=index;
 }
 return result;
}
export function resolveResourceCandidates(index,display,source){
 if(index.source!==source)return null;
 const resolve=(values,table)=>[values??[]].flat().map((resourceId,component)=>({component,resourceId,candidates:resourceId>0?(table.get(resourceId)??[]):[]}));
 return {models:resolve(display.ModelResourcesID,index.models),textures:resolve(display.ModelMaterialResourcesID,index.textures)};
}
export function selectUniqueFile(candidates,selector={}){
 const matches=candidates.filter(c=>Object.entries(c.selector).every(([key,value])=>Object.hasOwn(selector,key)&&selector[key]===value));
 const ids=[...new Set(matches.map(c=>c.fileId))];
 return ids.length===1?ids[0]:null;
}
