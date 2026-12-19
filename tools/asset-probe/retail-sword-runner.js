// Injected beside the pinned batch adapter. Verify the previously proven reference in the active client.
const select_retail_sword = async (job, result) => {
  const ref = {source:'retail',itemId:190093,appearanceId:69614,displayId:194795,modifierId:0};
  const db = require_db2();
  const [sparse, items, modified, appearances, displays, models, textures] = await Promise.all(
    ['ItemSparse','Item','ItemModifiedAppearance','ItemAppearance','ItemDisplayInfo','ModelFileData','TextureFileData']
      .map(table=>db[table].getAllRows()));
  const item = sparse.get(ref.itemId);
  const fields = items.get(ref.itemId);
  const display = displays.get(ref.displayId);
  if (!result.build || !item?.Display_lang || fields?.ClassID !== 2 || fields.SubclassID !== 7 ||
      ![13,21].includes(item.InventoryType) ||
      ![...modified.values()].some(row=>row.ItemID===ref.itemId && row.ItemAppearanceID===ref.appearanceId &&
        row.ItemAppearanceModifierID===ref.modifierId) ||
      appearances.get(ref.appearanceId)?.ItemDisplayInfoID!==ref.displayId || !display) {
    throw new Error('Exact Retail sword reference unavailable in build '+result.build);
  }
  function fileFor(rows, resources, resourceField) {
    const ids = Array.from(resources ?? []).filter(id=>id>0);
    if (ids.length!==1) throw new Error('Expected one '+resourceField);
    const files = new Set([...rows].filter(([,row])=>row[resourceField]===ids[0])
      .map(([key,row])=>row.FileDataID??row.ID??key));
    if (files.size!==1) throw new Error('Ambiguous '+resourceField);
    return [...files][0];
  }
  const modelFileId = fileFor(models, display.ModelResourcesID, 'ModelResourcesID');
  const textureFileId = fileFor(textures, display.ModelMaterialResourcesID, 'MaterialResourcesID');
  const sheathFields = row => Object.fromEntries(Object.entries(row).filter(([key])=>/sheath/i.test(key)));
  const evidence = {build:result.build,ref,name:item.Display_lang,modelFileId,textureFileId,
    sheath:{item:sheathFields(fields),sparse:sheathFields(item),display:sheathFields(display)}};
  fs.writeFileSync(path.join(job.export_dir,'weapon-selection.json'),JSON.stringify(evidence,null,2));
  log('Verified Retail weapon:',JSON.stringify(evidence));
  // The pinned batch export rejects absent exact display skins.
  job.models = [{fdid:modelFileId,display:ref.displayId,format:'GLB'}];
};
