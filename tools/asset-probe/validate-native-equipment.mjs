import fs from 'node:fs';
import path from 'node:path';
import {parseItemCatalog,itemReference} from '../../src/item-catalog.js';
import {parseNativeDisplays,resolveNativeDisplay,describeNativeDisplay} from '../../src/native-equipment.js';
const directory=process.argv[2];
const read=name=>JSON.parse(fs.readFileSync(path.join(directory,name),'utf8'));
const catalog=parseItemCatalog(read('item-catalog.json')),index=parseNativeDisplays(read('native-displays.json'));
if(catalog.source!==index.source)throw Error('Native source mismatch');
const report={source:catalog.source,items:catalog.items.length,appearances:0,resolved:0,missing:0,uniqueDisplays:0,capabilities:{}};
const seen=new Set();
for(const item of catalog.items)for(const appearance of item.appearances){
 report.appearances++;
 const display=resolveNativeDisplay(index,itemReference(catalog,item,appearance));
 if(!display){report.missing++;continue;}
 report.resolved++;
 if(seen.has(display.id))continue;
 seen.add(display.id);
 for(const [key,value] of Object.entries(describeNativeDisplay(display)))if(value)report.capabilities[key]=(report.capabilities[key]??0)+1;
}
report.uniqueDisplays=seen.size;
report.cosmetics={tradingPostCollections:catalog.cosmetics.collections.filter(c=>c.acquisition==='Trading Post').length,nativeSets:catalog.cosmetics.nativeSets.length,missingMembers:catalog.cosmetics.missing.length};
if(catalog.source==='retail'&&(!report.cosmetics.tradingPostCollections||!report.cosmetics.nativeSets))throw Error('Native cosmetic membership missing');
fs.writeFileSync(path.join(directory,'display-validation.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if(report.missing||!report.resolved||!report.capabilities.model)throw Error('Incomplete native display resolution');
