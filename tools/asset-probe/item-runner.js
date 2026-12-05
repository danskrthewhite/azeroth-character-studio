// Developer-side probe; retains metadata only, never exports item meshes.
const export_item_catalog = async (job, result) => {
  if (typeof require_db2 !== 'function') throw new Error('Pinned DB2 module factory unavailable');
  const db = require_db2();
  const [sparse, items, modified, appearances, displays] = await Promise.all([
    db.ItemSparse.getAllRows(), db.Item.getAllRows(), db.ItemModifiedAppearance.getAllRows(),
    db.ItemAppearance.getAllRows(), db.ItemDisplayInfo.getAllRows()
  ]);
  const slots = {1:['head'],3:['shoulders'],4:['shirt'],5:['chest'],6:['waist'],7:['legs'],8:['feet'],9:['wrists'],10:['hands'],13:['mainHand','offHand'],14:['offHand'],15:['mainHand'],16:['back'],17:['mainHand'],19:['tabard'],20:['chest'],21:['mainHand'],22:['offHand'],23:['offHand'],25:['mainHand'],26:['mainHand']};
  const materials = {1:'cloth',2:'leather',3:'mail',4:'plate'};
  const weapons = {0:'axe',1:'axe',2:'bow',3:'gun',4:'mace',5:'mace',6:'polearm',7:'sword',8:'sword',9:'warglaive',10:'staff',13:'fist weapon',14:'miscellaneous',15:'dagger',16:'thrown',18:'crossbow',19:'wand',20:'fishing pole'};
  const byItem = new Map();
  let unresolved = 0;
  for (const row of modified.values()) {
    const appearance = appearances.get(row.ItemAppearanceID);
    if (!appearance || !displays.has(appearance.ItemDisplayInfoID)) { unresolved++; continue; }
    const a = {appearanceId:row.ItemAppearanceID,displayId:appearance.ItemDisplayInfoID,modifierId:Number.isSafeInteger(row.ItemAppearanceModifierID)?row.ItemAppearanceModifierID:null};
    if (!Number.isSafeInteger(a.appearanceId)||a.appearanceId<=0||!Number.isSafeInteger(a.displayId)||a.displayId<=0) {unresolved++;continue;}
    if (!byItem.has(row.ItemID)) byItem.set(row.ItemID,new Map());
    byItem.get(row.ItemID).set(JSON.stringify(a),a);
  }
  const catalog=[];
  for(const [id,row] of sparse) {
    const slot=slots[row.InventoryType], native=items.get(id), variants=byItem.get(id);
    if(!slot||!variants?.size||typeof row.Display_lang!=='string'||!row.Display_lang.trim()) continue;
    const cls=native?.ClassID, sub=native?.SubclassID;
    const nonnegative=v=>Number.isFinite(v)&&v>=0?v:null;
    catalog.push({id,name:row.Display_lang,slots:slot,appearances:[...variants.values()],
      itemLevel:nonnegative(row.ItemLevel),requiredLevel:nonnegative(row.RequiredLevel),
      material:cls===4?materials[sub]??null:null,weaponType:cls===2?weapons[sub]??null:null,
      handedness:[17].includes(row.InventoryType)?'two-handed':[13,21,22].includes(row.InventoryType)&&cls===2?'one-handed':null,
      quality:nonnegative(row.OverallQualityID),expansion:null,patch:null,year:null});
  }
  if(!catalog.length||!catalog.some(i=>i.appearances.length>1))throw new Error('Native appearance catalog incomplete');
  const output={version:1,source:process.env.ACS_PRODUCT==='wowf'?'forever':'retail',items:catalog};
  fs.writeFileSync(path.join(job.export_dir,'item-catalog.json'),JSON.stringify(output));
  const summary={items:catalog.length,appearances:catalog.reduce((n,i)=>n+i.appearances.length,0),multipleAppearances:catalog.filter(i=>i.appearances.length>1).length,unresolved,fieldNames:Object.keys(sparse.values().next().value||{})};
  log('Native item catalog summary:',JSON.stringify(summary));
  fs.writeFileSync(path.join(job.export_dir,'item-summary.json'),JSON.stringify(summary,null,2));
  result.assets.push({key:'item-catalog',file:'item-catalog.json'});
};
