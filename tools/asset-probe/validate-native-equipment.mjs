import fs from 'node:fs';
import path from 'node:path';
import {parseItemCatalog,itemReference} from '../../src/item-catalog.js';
import {parseNativeDisplays,resolveNativeDisplay,describeNativeDisplay} from '../../src/native-equipment.js';
import {parseNativeResources,resolveResourceCandidates} from '../../src/native-resource-index.js';
import {chooseNativeComponent,candidateRaceForBody} from '../../src/native-component-selection.js';
const directory=process.argv[2];
const read=name=>JSON.parse(fs.readFileSync(path.join(directory,name),'utf8'));
const catalog=parseItemCatalog(read('item-catalog.json')),index=parseNativeDisplays(read('native-displays.json'));
if(catalog.source!==index.source)throw Error('Native source mismatch');
const report={source:catalog.source,items:catalog.items.length,appearances:0,resolved:0,missing:0,uniqueDisplays:0,capabilities:{}};
const seen=new Set();
const armorDisplays=new Set(catalog.items.filter(i=>i.slots.includes('head')||i.slots.includes('shoulders')).flatMap(i=>i.appearances.map(a=>a.displayId)));
report.armorCandidates={};
const targets=catalog.source==='retail'?[{race:10,gender:0},{race:10,gender:1},{race:95,gender:0},{race:96,gender:1}]:[{race:95,gender:0},{race:95,gender:1},{race:96,gender:0},{race:96,gender:1}];
for(const target of targets)report.armorCandidates[target.race+':'+target.gender]={resolved:0,ambiguous:0,unavailable:0};
const resources=parseNativeResources(read('native-resources.json'));
report.resources={modelComponents:0,modelResolved:0,modelAmbiguous:0,textureComponents:0,textureResolved:0,textureAmbiguous:0};
for(const item of catalog.items)for(const appearance of item.appearances){
 report.appearances++;
 const display=resolveNativeDisplay(index,itemReference(catalog,item,appearance));
 if(!display){report.missing++;continue;}
 report.resolved++;
 if(seen.has(display.id))continue;
 seen.add(display.id);
 const candidates=resolveResourceCandidates(resources,display,catalog.source);
 if(armorDisplays.has(display.id))for(const target of targets){const policy=candidateRaceForBody(target.race,catalog.source);for(const component of candidates.models.filter(c=>c.resourceId>0)){const result=chooseNativeComponent(component.candidates,{race:policy.race,gender:target.gender});report.armorCandidates[target.race+':'+target.gender][result.status]++;}}
 for(const [kind,entries] of [['model',candidates.models],['texture',candidates.textures]])for(const entry of entries){
  if(entry.resourceId<=0)continue;
  report.resources[kind+'Components']++;
  if(entry.candidates.length)report.resources[kind+'Resolved']++;
  if(new Set(entry.candidates.map(c=>c.fileId)).size>1)report.resources[kind+'Ambiguous']++;
 }
 for(const [key,value] of Object.entries(describeNativeDisplay(display)))if(value)report.capabilities[key]=(report.capabilities[key]??0)+1;
}
report.uniqueDisplays=seen.size;
report.cosmetics={tradingPostCollections:catalog.cosmetics.collections.filter(c=>c.acquisition==='Trading Post').length,nativeSets:catalog.cosmetics.nativeSets.length,missingMembers:catalog.cosmetics.missing.length};
if(catalog.source==='retail'&&(!report.cosmetics.tradingPostCollections||!report.cosmetics.nativeSets))throw Error('Native cosmetic membership missing');
fs.writeFileSync(path.join(directory,'display-validation.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if(report.missing||!report.resolved||!report.capabilities.model)throw Error('Incomplete native display resolution');
