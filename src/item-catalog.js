import {resolveEquipmentAsset} from './equipment-assets.js';
import { EQUIPMENT_SLOTS, filterItems } from './equipment.js';

export const ACQUISITION_LABELS = Object.freeze({bazaar:'Bazaar', 'trading-post':'Trading Post'});

function parseAcquisition(value) {
  if (value == null) return null;
  if (!Array.isArray(value) || value.some(origin => typeof origin !== 'string' || !Object.hasOwn(ACQUISITION_LABELS, origin))) {
    throw new Error('Invalid appearance acquisition');
  }
  return value.length ? [...new Set(value)] : null;
}

// Versioned provider contract: real native IDs, unknown metadata stays null.
export function parseItemCatalog(data) {
  if (data?.version !== 1 || typeof data.source !== 'string' || !data.source.trim() || !Array.isArray(data.items)) throw new Error('Invalid item catalog');
  const ids = new Set();
  const nativeID = v => Number.isSafeInteger(v) && v > 0;
  const optionalNumber = v => Number.isFinite(v) && v >= 0 ? v : null;
  const optionalText = v => typeof v === 'string' && v.trim() ? v.trim() : null;
  const items = data.items.map(item => {
    if (!nativeID(item.id) || ids.has(item.id) || !optionalText(item.name)) throw new Error('Invalid or duplicate item');
    ids.add(item.id);
    if (!Array.isArray(item.slots) || !item.slots.length || item.slots.some(slot => !EQUIPMENT_SLOTS.includes(slot))) throw new Error('Invalid item slot');
    if (!Array.isArray(item.appearances) || !item.appearances.length || item.appearances.some(a => !nativeID(a.displayId) || !nativeID(a.appearanceId))) throw new Error('Invalid native appearance');
    return { id:item.id, name:item.name.trim(), slots:[...new Set(item.slots)],
      appearances:item.appearances.map(a=>({displayId:a.displayId,appearanceId:a.appearanceId,modifierId:Number.isSafeInteger(a.modifierId)&&a.modifierId>=0?a.modifierId:null, acquisition:parseAcquisition(a.acquisition)})),
      expansionId:optionalNumber(item.expansionId),iconFileDataId:nativeID(item.iconFileDataId)?item.iconFileDataId:null,iconUrl:optionalText(item.iconUrl), expansion:optionalText(item.expansion), patch:optionalText(item.patch), year:optionalNumber(item.year),
      itemLevel:optionalNumber(item.itemLevel), requiredLevel:optionalNumber(item.requiredLevel),
      material:optionalText(item.material), weaponType:optionalText(item.weaponType), handedness:optionalText(item.handedness),
      quality:typeof item.quality==='string'?optionalText(item.quality):optionalNumber(item.quality) };
  });
  return {source:data.source, items, byId:new Map(items.map(item=>[item.id,item]))};
}
export function mappedAppearance(catalog,item,appearance,{index,body,slot}) {
  if(!index || !body || !slot)return false;
  const ref=itemReference(catalog,catalog.byId.get(item.id),appearance);
  return !!resolveEquipmentAsset(index,body,slot,ref);
}
export function queryItems(catalog, filters={}, offset=0, limit=100) {
  if (!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>500) throw new Error('Invalid page');
  const candidates = filters.patch == null ? catalog.items : catalog.items.filter(item=>item.patch===filters.patch);
  let matches = filterItems(candidates,filters);
  if (filters.acquisition != null || filters.mappedOnly) {
    matches = matches.flatMap(item => {
      const appearances = item.appearances.filter(appearance => {
        const acquired=filters.acquisition==null || (filters.acquisition==='unknown'
          ? appearance.acquisition===null : appearance.acquisition?.includes(filters.acquisition));
        return acquired && (!filters.mappedOnly || mappedAppearance(catalog,item,appearance,filters));
      });
      return appearances.length ? [{...item, appearances}] : [];
    });
  }
  return {total:matches.length,items:matches.slice(offset,offset+limit)};
}

export function itemReference(catalog,item,appearance) {
  if(catalog.byId.get(item.id)!==item || !item.appearances.includes(appearance)) throw new Error('Appearance is not part of this catalog item.');
  return {source:catalog.source,itemId:item.id,appearanceId:appearance.appearanceId,displayId:appearance.displayId,modifierId:appearance.modifierId};
}
