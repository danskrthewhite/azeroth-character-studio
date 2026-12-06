// Native display records contain resource identifiers, not necessarily file IDs.
// Preserve arrays and signed values; never treat an ID as a mesh path.
export const DISPLAY_FIELDS=Object.freeze(['ModelResourcesID','ModelMaterialResourcesID','ModelType','GeosetGroup','AttachmentGeosetGroup','HelmetGeosetVis','GeosetGroupOverride','SheatheTransformMatrixID','ItemVisual','ParticleColorID','ItemRangedDisplayInfoID','StateSpellVisualKitID','SheathedSpellVisualKitID','UnsheathedSpellVisualKitID']);
export function parseNativeDisplays(data){
 if(data?.version!==1||!['retail','forever','fixture'].includes(data.source)||!Array.isArray(data.displays))throw Error('Invalid native display index');
 const displays=new Map();
 for(const row of data.displays){
  if(!Number.isSafeInteger(row.id)||row.id<=0||displays.has(row.id))throw Error('Invalid or duplicate native display');
  const record={id:row.id};
  for(const field of DISPLAY_FIELDS){
   if(row[field]===undefined)continue;
   const value=row[field];
   if(Number.isSafeInteger(value))record[field]=value;
   else if(Array.isArray(value)&&value.every(Number.isSafeInteger))record[field]=Object.freeze([...value]);
   else throw Error('Invalid native display field '+field);
  }
  displays.set(row.id,Object.freeze(record));
 }
 return {source:data.source,displays};
}
export function resolveNativeDisplay(index,reference){
 if(reference?.source!==index.source||!Number.isSafeInteger(reference.displayId))return null;
 return index.displays.get(reference.displayId)??null;
}
export function describeNativeDisplay(record){
 const has=field=>[record[field]].flat().some(v=>Number.isSafeInteger(v)&&v>0);
 return {model:has('ModelResourcesID'),material:has('ModelMaterialResourcesID'),geoset:has('GeosetGroup')||has('GeosetGroupOverride'),attachmentGeoset:has('AttachmentGeosetGroup'),helmetVisibility:has('HelmetGeosetVis'),sheatheTransform:has('SheatheTransformMatrixID'),visual:has('ItemVisual'),particle:has('ParticleColorID'),ranged:has('ItemRangedDisplayInfoID'),spellVisual:has('StateSpellVisualKitID')||has('SheathedSpellVisualKitID')||has('UnsheathedSpellVisualKitID')};
}
