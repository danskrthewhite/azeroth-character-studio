// Developer-side probe; retains metadata only, never exports item meshes.
const export_item_catalog = async (job, result) => {
  if (typeof require_db2 !== 'function') throw new Error('Pinned DB2 module factory unavailable');
  const db = require_db2();
  const [sparse, items, modified, appearances, displays] = await Promise.all([
    db.ItemSparse.getAllRows(), db.Item.getAllRows(), db.ItemModifiedAppearance.getAllRows(),
    db.ItemAppearance.getAllRows(), db.ItemDisplayInfo.getAllRows()
  ]);
  const slots = {1:['head'],3:['shoulders'],4:['shirt'],5:['chest'],6:['waist'],7:['legs'],8:['feet'],9:['wrists'],10:['hands'],13:['mainHand','offHand'],14:['offHand'],15:['mainHand','ranged'],16:['back'],17:['mainHand'],19:['tabard'],20:['chest'],21:['mainHand'],22:['offHand'],23:['offHand'],25:['mainHand','ranged'],26:['mainHand','ranged']};
  const materials = {1:'cloth',2:'leather',3:'mail',4:'plate'};
  const weapons = {0:'axe',1:'axe',2:'bow',3:'gun',4:'mace',5:'mace',6:'polearm',7:'sword',8:'sword',9:'warglaive',10:'staff',13:'fist weapon',14:'miscellaneous',15:'dagger',16:'thrown',18:'crossbow',19:'wand',20:'fishing pole'};
  const byItem = new Map();
  let unresolved = 0;
  const diagnostics = {source:process.env.ACS_PRODUCT,tableCounts:{sparse:sparse.size,items:items.size,modified:modified.size,appearances:appearances.size,displays:displays.size},fields:Object.fromEntries(Object.entries({sparse,items,modified,appearances,displays}).map(([name,table])=>[name,Object.keys(table.values().next().value||{})])),unresolvedReasons:{missingAppearance:0,missingDisplay:0,invalidId:0},inventoryTypes:{},expansionIds:{},skipped:{slot:0,appearance:0,name:0}};
  for (const row of modified.values()) {
    const appearance = appearances.get(row.ItemAppearanceID);
    if (!appearance || !displays.has(appearance.ItemDisplayInfoID)) { unresolved++; diagnostics.unresolvedReasons[!appearance?'missingAppearance':'missingDisplay']++; continue; }
    const a = {appearanceId:row.ItemAppearanceID,displayId:appearance.ItemDisplayInfoID,modifierId:Number.isSafeInteger(row.ItemAppearanceModifierID)?row.ItemAppearanceModifierID:null};
    if (!Number.isSafeInteger(a.appearanceId)||a.appearanceId<=0||!Number.isSafeInteger(a.displayId)||a.displayId<=0) {unresolved++;diagnostics.unresolvedReasons.invalidId++;continue;}
    if (!byItem.has(row.ItemID)) byItem.set(row.ItemID,new Map());
    byItem.get(row.ItemID).set(JSON.stringify(a),a);
  }
  // Inspect native display records rather than treating a display ID as a mesh file ID.
  const displayFields = new Set();
  const fieldCoverage = {};
  const usedDisplays = new Set();
  for(const variants of byItem.values())for(const variant of variants.values())usedDisplays.add(variant.displayId);
  for(const id of usedDisplays){
    const row=displays.get(id);
    for(const [field,value] of Object.entries(row??{})){
      displayFields.add(field);
      const values=Array.isArray(value)?value:[value];
      if(values.some(v=>Number.isSafeInteger(v)&&v>0))fieldCoverage[field]=(fieldCoverage[field]||0)+1;
    }
  }
  diagnostics.nativeDisplayCoverage={uniqueDisplays:usedDisplays.size,fields:[...displayFields].sort(),nonzeroIntegerFields:fieldCoverage};
  const catalog=[];
  const nativeFields=['ModelResourcesID','ModelMaterialResourcesID','ModelType','GeosetGroup','AttachmentGeosetGroup','HelmetGeosetVis','GeosetGroupOverride','SheatheTransformMatrixID','ItemVisual','ParticleColorID','ItemRangedDisplayInfoID','StateSpellVisualKitID','SheathedSpellVisualKitID','UnsheathedSpellVisualKitID'];
  const nativeDisplays=[];
  for(const id of usedDisplays){
    const row=displays.get(id),record={id};
    for(const field of nativeFields){
      const value=row[field];
      if(Number.isSafeInteger(value))record[field]=value;
      else if(Array.isArray(value)||ArrayBuffer.isView(value)){const values=Array.from(value);if(values.every(Number.isSafeInteger))record[field]=values;}
    }
    nativeDisplays.push(record);
  }
  fs.writeFileSync(path.join(job.export_dir,'native-displays.json'),JSON.stringify({version:1,source:process.env.ACS_PRODUCT==='wowf'?'forever':'retail',displays:nativeDisplays}));
  for(const [id,row] of sparse) {
    const native=items.get(id), variants=byItem.get(id);
    const baseSlots=slots[row.InventoryType];
    const slot=baseSlots && [...new Set([...baseSlots,...(native?.ClassID===2&&[2,3,16,18,19].includes(native.SubclassID)?['ranged']:[])])];
    diagnostics.inventoryTypes[row.InventoryType]=(diagnostics.inventoryTypes[row.InventoryType]||0)+1;
    if(!slot){diagnostics.skipped.slot++;continue;}
    if(!variants?.size){diagnostics.skipped.appearance++;continue;}
    if(typeof row.Display_lang!=='string'||!row.Display_lang.trim()){diagnostics.skipped.name++;continue;}
    if(Number.isSafeInteger(row.ExpansionID)&&row.ExpansionID>=0)diagnostics.expansionIds[row.ExpansionID]=(diagnostics.expansionIds[row.ExpansionID]||0)+1;
    const cls=native?.ClassID, sub=native?.SubclassID;
    const nonnegative=v=>Number.isFinite(v)&&v>=0?v:null;
    catalog.push({id,name:row.Display_lang,slots:slot,appearances:[...variants.values()],
      itemLevel:nonnegative(row.ItemLevel),requiredLevel:nonnegative(row.RequiredLevel),
      material:cls===4?materials[sub]??null:null,weaponType:cls===2?weapons[sub]??null:null,
      handedness:[17].includes(row.InventoryType)?'two-handed':[13,21,22].includes(row.InventoryType)&&cls===2?'one-handed':null,
      quality:nonnegative(row.OverallQualityID),expansionId:nonnegative(row.ExpansionID),iconFileDataId:nonnegative(native?.IconFileDataID),expansion:null,patch:null,year:null});
  }
  // Older products need not have multiple modifier rows per item. Require actual resolved equipment, not a Retail-specific distribution.
  // Discover collection schemas without guessing vendor membership from names.
  const collectionTables={},collectionRows={};
  for(const table of ['TransmogSet','TransmogSetItem','TransmogSetGroup','ItemXItemEffect','ItemEffect','SpellEffect','PerksVendorItem','PerksVendorCategory','PerksActivity','PerksActivityTag','PlayerCondition']){
    try{if(!db[table]?.getAllRows){collectionTables[table]={available:false};continue;}const rows=await db[table].getAllRows();if(['TransmogSet','TransmogSetItem','PerksVendorItem'].includes(table))collectionRows[table]=rows;collectionTables[table]={available:true,count:rows.size,fields:Object.keys(rows.values().next().value??{})};}catch(error){collectionTables[table]={available:false,error:String(error.message).slice(0,200)};}
  }
  diagnostics.cosmeticCollectionTables=collectionTables;
  // Resolve only the explicit DB2 resource/file relationship. File IDs are
  // primary row IDs in ModelFileData and TextureFileData; never substitute
  // a resource ID for a file ID. Preserve component selectors as candidates.
  const resourceTables={},resourceRows={models:[],textures:[]};
  for(const [kind,table,field] of [['models','ModelFileData','ModelResourcesID'],['textures','TextureFileData','MaterialResourcesID']]){
    try{
      if(!db[table]?.getAllRows){resourceTables[table]={available:false};continue;}
      const rows=await db[table].getAllRows();
      const fields=Object.keys(rows.values().next().value??{});
      const report={available:true,count:rows.size,fields,mapped:0,skipped:0};
      for(const [key,row] of rows){
        const resourceId=row[field],fileId=row.FileDataID??row.ID??key;
        if(!Number.isSafeInteger(resourceId)||resourceId<=0||!Number.isSafeInteger(fileId)||fileId<=0){report.skipped++;continue;}
        const selector={};
        for(const [name,value] of Object.entries(row))if(![field,'ID','FileDataID'].includes(name)&&Number.isSafeInteger(value))selector[name]=value;
        resourceRows[kind].push({resourceId,fileId,selector});report.mapped++;
      }
      resourceTables[table]=report;
    }catch(error){resourceTables[table]={available:false,error:String(error.message).slice(0,200)};}
  }
  const componentReport={available:false,count:0,linked:0,fields:[]};
  try{
    const rows=await db.ComponentModelFileData.getAllRows();
    componentReport.available=true;componentReport.count=rows.size;
    componentReport.fields=Object.keys(rows.values().next().value??{});
    for(const entry of resourceRows.models){
      const row=rows.get(entry.fileId);
      if(!row)continue;
      const fields=['RaceID','GenderIndex','ClassID','PositionIndex'];
      if(!fields.every(k=>Number.isSafeInteger(row[k])))continue;
      entry.component=Object.fromEntries(fields.map(k=>[k,row[k]]));componentReport.linked++;
    }
  }catch(error){componentReport.error=String(error.message).slice(0,200);}
  diagnostics.componentModelMetadata=componentReport;
  // Display-specific texture resource records complement the component
  // material IDs on ItemDisplayInfo. Preserve their original relation.
  const displayMaterials=[];
  try{
    const rows=await db.ItemDisplayInfoModelMatRes.getAllRows();
    const counts={rows:rows.size,linked:0,fields:Object.keys(rows.values().next().value??{})};
    for(const row of rows.values()){
      if(!usedDisplays.has(row.ItemDisplayInfoID)||!Number.isSafeInteger(row.MaterialResourcesID)||row.MaterialResourcesID<=0)continue;
      displayMaterials.push({displayId:row.ItemDisplayInfoID,resourceId:row.MaterialResourcesID});counts.linked++;
    }
    diagnostics.displayMaterialMetadata=counts;
  }catch(error){diagnostics.displayMaterialMetadata={error:String(error.message).slice(0,200)};}
  fs.writeFileSync(path.join(job.export_dir,'native-display-materials.json'),JSON.stringify(displayMaterials));
  diagnostics.nativeResourceTables=resourceTables;
  fs.writeFileSync(path.join(job.export_dir,'native-resources.json'),JSON.stringify({version:1,source:process.env.ACS_PRODUCT==='wowf'?'forever':'retail',...resourceRows}));
  const source=process.env.ACS_PRODUCT==='wowf'?'forever':'retail';
  const byCatalogId=new Map(catalog.map(i=>[i.id,i]));
  const collections=[],nativeSets=[],coverage={vendorRecords:0,directWearableRecords:0,nonwearableRecords:0,zeroItemRecords:0,sets:0,setMembershipRows:0,resolvedSetMembers:0,unresolvedSetMembers:0};
  for(const [id,row] of collectionRows.PerksVendorItem??[]){
    coverage.vendorRecords++;
    if(!Number.isSafeInteger(row.ItemID)||row.ItemID<=0){coverage.zeroItemRecords++;continue;}
    const item=byCatalogId.get(row.ItemID);
    if(!item){coverage.nonwearableRecords++;continue;}
    coverage.directWearableRecords++;
    // A vendor record proves the source, not a particular reward month.
    collections.push({id:'perks:'+id,name:item.name,acquisition:'Trading Post',month:null,evidence:'PerksVendorItem:'+id,members:[{itemId:item.id}]});
  }
  const membersBySet=new Map();
  for(const row of collectionRows.TransmogSetItem?.values()??[]){
    coverage.setMembershipRows++;
    const mod=modified.get(row.ItemModifiedAppearanceID);
    const item=byCatalogId.get(mod?.ItemID);
    const appearance=item?.appearances.find(a=>a.appearanceId===mod.ItemAppearanceID&&a.modifierId===(Number.isSafeInteger(mod.ItemAppearanceModifierID)?mod.ItemAppearanceModifierID:null));
    if(!appearance){coverage.unresolvedSetMembers++;continue;}
    coverage.resolvedSetMembers++;
    const members=membersBySet.get(row.TransmogSetID)??new Map();
    const member={itemId:item.id,appearanceId:appearance.appearanceId,modifierId:appearance.modifierId};
    members.set(JSON.stringify(member),member);membersBySet.set(row.TransmogSetID,members);
  }
  for(const [id,row] of collectionRows.TransmogSet??[]){
    coverage.sets++;
    const members=[...(membersBySet.get(id)?.values()??[])];
    if(!members.length||typeof row.Name_lang!=='string'||!row.Name_lang.trim())continue;
    nativeSets.push({id:'set:'+id,name:row.Name_lang,evidence:'TransmogSet:'+id,members});
  }
  diagnostics.cosmeticCoverage={...coverage,wearableCollections:collections.length,resolvedNativeSets:nativeSets.length};
  const output={version:1,source,items:catalog,cosmetics:{version:1,source,collections,nativeSets}};
  fs.writeFileSync(path.join(job.export_dir,'item-catalog.json'),JSON.stringify(output));
  if(process.env.ACS_WEAPON_PROBE==='1'){
    // Choose only an unambiguous single-component native sword, with one
    // resolved texture resource. The pinned model adapter applies its exact
    // ItemDisplayInfo skin; no default skin substitution is permitted.
    const modelIndex=new Map(),textureIndex=new Map();
    for(const [rows,index] of [[resourceRows.models,modelIndex],[resourceRows.textures,textureIndex]])for(const r of rows){
      const ids=index.get(r.resourceId)??new Set();ids.add(r.fileId);index.set(r.resourceId,ids);
    }
    const displayIndex=new Map(nativeDisplays.map(r=>[r.id,r]));
    const trading=new Set(collections.flatMap(c=>c.members.map(m=>m.itemId)));
    const candidates=[];
    for(const item of catalog){
      if(item.weaponType!=='sword'||item.handedness!=='one-handed')continue;
      for(const a of item.appearances){
        const row=displayIndex.get(a.displayId);
        const models=[row?.ModelResourcesID??[]].flat().filter(x=>x>0);
        const textures=[row?.ModelMaterialResourcesID??[]].flat().filter(x=>x>0);
        if(models.length!==1||textures.length!==1)continue;
        const m=modelIndex.get(models[0]),t=textureIndex.get(textures[0]);
        if(m?.size!==1||t?.size!==1)continue;
        candidates.push({itemId:item.id,appearanceId:a.appearanceId,modifierId:a.modifierId,displayId:a.displayId,modelResourceId:models[0],textureResourceId:textures[0],modelFileId:[...m][0],textureFileId:[...t][0],tradingPost:trading.has(item.id)});
      }
    }
    candidates.sort((a,b)=>Number(b.tradingPost)-Number(a.tradingPost)||a.itemId-b.itemId||a.appearanceId-b.appearanceId);
    if(!candidates.length)throw Error('No unambiguous native sword candidate');
    modules.tab_models.setActive();
    await wait_for('native weapon model list',()=>core.view.modelViewerContext&&core.view.listfileModels?.length>0&&!core.view.isBusy,600000,500);
    const entries=new Set(core.view.listfileModels.map(e=>Number(String(e).match(/\[(\d+)\]$/)?.[1])).filter(Number.isSafeInteger));
    // The preview adapter sometimes deduplicates several display IDs into
    // a single representative skin. Only permit an alias when the full
    // model/material component arrays and other native display fields match.
    // Prefer exact IDs and record every rejected candidate.
    const rejected=[],checked=new Set();
    const signature=row=>JSON.stringify(Object.entries(row).filter(([k])=>k!=='ID').sort(([a],[b])=>a.localeCompare(b)));
    let selected=null;
    for(const candidate of candidates){
      if(!entries.has(candidate.modelFileId))continue;
      const key=candidate.modelFileId+':'+candidate.displayId;
      if(checked.has(key))continue;checked.add(key);
      if(checked.size>30)break;
      const entry=core.view.listfileModels.find(e=>String(e).endsWith('['+candidate.modelFileId+']'));
      core.view.selectionModels=[entry];
      await wait_preview('native weapon candidate '+candidate.modelFileId);
      const skinIds=(core.view.modelViewerSkins??[]).map(s=>Number(String(s.label).match(/\((\d+)\)$/)?.[1])).filter(Number.isSafeInteger);
      let exportDisplayId=skinIds.includes(candidate.displayId)?candidate.displayId:null;
      if(exportDisplayId===null){
        const original=displays.get(candidate.displayId);
        if(original)exportDisplayId=skinIds.find(id=>displays.has(id)&&signature(displays.get(id))===signature(original))??null;
      }
      if(exportDisplayId!==null){selected={...candidate,exportDisplayId,exactDisplay:exportDisplayId===candidate.displayId};break;}
      rejected.push({modelFileId:candidate.modelFileId,displayId:candidate.displayId,availableSkinIds:skinIds});
    }
    fs.writeFileSync(path.join(job.export_dir,'weapon-candidate-diagnostics.json'),JSON.stringify({checked:checked.size,rejected,selected},null,2));
    log('Native weapon candidate audit:',JSON.stringify({checked:checked.size,rejected:rejected.length,selected}));
    if(!selected)throw Error('No verified native sword skin in inspected candidates');
    fs.writeFileSync(path.join(job.export_dir,'weapon-selection.json'),JSON.stringify({source,eligible:candidates.length,selected},null,2));
    log('Native weapon selection:',JSON.stringify(selected));
    job.models=[{fdid:selected.modelFileId,display:selected.exportDisplayId,format:'GLB'}];
    job.creatures=[];
  }
  if(process.env.ACS_SHOULDER_PROBE==='1'){
    // A strict first proof: two distinct native side-specific files, with
    // exact preview display IDs on both. Do not mirror a single mesh.
    const modelIndex=new Map();
    for(const entry of resourceRows.models){
      const list=modelIndex.get(entry.resourceId)??[];list.push(entry);modelIndex.set(entry.resourceId,list);
    }
    const race=Number(process.env.ACS_RACE_BATCH),gender=process.env.ACS_BODY==='Type 2'?1:0;
    const select=(rows,side)=>{
      const eligible=rows.filter(r=>r.component?.PositionIndex===side&&r.component.ClassID===0);
      for(const [r,g] of [[race,gender],[race,2],[0,gender],[0,2]]){
        const ids=[...new Set(eligible.filter(x=>x.component.RaceID===r&&x.component.GenderIndex===g).map(x=>x.fileId))];
        if(ids.length)return ids.length===1?ids[0]:null;
      }
      return null;
    };
    const candidates=[],seen=new Set();
    for(const item of catalog){
      if(!item.slots.includes('shoulders')||(process.env.ACS_SHOULDER_ITEM&&item.id!==Number(process.env.ACS_SHOULDER_ITEM)))continue;
      for(const a of item.appearances){
        if(seen.has(a.displayId))continue;seen.add(a.displayId);
        const row=displays.get(a.displayId);
        const ids=[row?.ModelResourcesID??[]].flat().filter(x=>x>0);
        if(ids.length!==2)continue;
        const rows=ids.flatMap(id=>modelIndex.get(id)??[]);
        const left=select(rows,0),right=select(rows,1);
        if(!left||!right||left===right)continue;
        // Both components must originate from the display's resource list.
        candidates.push({itemId:item.id,...a,parts:[{side:'left',attachmentId:6,fileId:left},{side:'right',attachmentId:5,fileId:right}]});
      }
    }
    modules.tab_models.setActive();
    await wait_for('native shoulder model list',()=>core.view.modelViewerContext&&core.view.listfileModels?.length>0&&!core.view.isBusy,600000,500);
    const entries=new Map(core.view.listfileModels.map(e=>[Number(String(e).match(/\[(\d+)\]$/)?.[1]),e]));
    let selected=null,checked=0;
    for(const c of candidates){
      if(!c.parts.every(p=>entries.has(p.fileId)))continue;
      if(++checked>40)break;
      let valid=true;
      for(const part of c.parts){
        core.view.selectionModels=[entries.get(part.fileId)];
        await wait_preview('native shoulder '+part.fileId);
        if(!(core.view.modelViewerSkins??[]).some(s=>String(s.label).endsWith('('+c.displayId+')'))){valid=false;break;}
      }
      if(valid){selected=c;break;}
    }
    const audit={source,race,gender,eligible:candidates.length,checked,selected};
    fs.writeFileSync(path.join(job.export_dir,'shoulder-selection.json'),JSON.stringify(audit,null,2));
    log('Native shoulder selection:',JSON.stringify(audit));
    if(!selected)throw Error('No exact two-sided shoulder skin available in inspected candidates');
    job.models=selected.parts.map(p=>({fdid:p.fileId,display:selected.displayId,format:'GLB'}));job.creatures=[];
  }
  const summary={...diagnostics,ranged:catalog.filter(i=>i.slots.includes('ranged')).length,items:catalog.length,appearances:catalog.reduce((n,i)=>n+i.appearances.length,0),multipleAppearances:catalog.filter(i=>i.appearances.length>1).length,unresolved,fieldNames:Object.keys(sparse.values().next().value||{})};
  log('Native item catalog summary:',JSON.stringify(summary));
  fs.writeFileSync(path.join(job.export_dir,'item-summary.json'),JSON.stringify(summary,null,2));
  if(!catalog.length)throw new Error('No resolved native equipment items; inspect item-summary.json');
  if(process.env.ACS_PRODUCT==='wow'&&!catalog.some(i=>i.appearances.length>1))throw new Error('Retail modifier coverage missing');
  result.assets.push({key:'item-catalog',file:'item-catalog.json'});
};
