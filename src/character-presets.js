import { EQUIPMENT_SLOTS, WEAPON_POSITIONS, normalizeHiddenSlots, normalizeWeaponPositions, validateItemReference } from './equipment.js';
const KEY = 'acs-character-presets-v1';
function text(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new Error('Invalid '+field);
  return value.trim();
}
function nativeID(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid native ID');
  return value;
}
function identity(preset) {
  if (!('raceId' in preset || 'bodyId' in preset || 'appearanceId' in preset)) {
    return {race:nativeID(preset.race), body:nativeID(preset.body)};
  }
  const result = {};
  for (const key of ['raceId', 'bodyId', 'appearanceId']) {
    if (typeof preset[key] !== 'string' || !preset[key]) throw new Error('Invalid '+key);
    result[key] = preset[key];
  }
  return result;
}
export function validatePreset(preset) {
  if (!preset || !Array.isArray(preset.customization) || !preset.outfit || !WEAPON_POSITIONS.includes(preset.outfit.weaponPosition)) throw new Error('Invalid character preset');
  const seen = new Set();
  const customization = preset.customization.map(choice => {
    const optionID=nativeID(choice.optionID),choiceID=nativeID(choice.choiceID);
    if (seen.has(optionID)) throw new Error('Duplicate option');
    seen.add(optionID);
    return {optionID,choiceID};
  }).sort((a,b)=>a.optionID-b.optionID);
  const items = Object.fromEntries(EQUIPMENT_SLOTS.map(slot=>{
    const item=preset.outfit.items?.[slot]??null;
    if (item===null) return [slot,null];
    if (typeof item !== 'object') throw new Error('Missing native equipment reference');
    return [slot,validateItemReference(item)];
  }));
  return {id:text(preset.id,'preset ID'),name:text(preset.name,'name'),source:text(preset.source,'source'),
    ...identity(preset),customization,
    outfit:{items,weaponPosition:preset.outfit.weaponPosition,hiddenSlots:normalizeHiddenSlots(preset.outfit.hiddenSlots),weaponPositions:normalizeWeaponPositions(preset.outfit.weaponPositions,preset.outfit.weaponPosition)}};
}
export function readPresets(storage=localStorage) {
  const raw=storage.getItem(KEY);
  if (!raw) return [];
  const data=JSON.parse(raw);
  if (![1,2].includes(data.version) || !Array.isArray(data.presets)) throw new Error('Unsupported preset library');
  const presets=data.presets.map(validatePreset);
  if (new Set(presets.map(p=>p.id)).size!==presets.length) throw new Error('Duplicate preset IDs');
  return presets;
}
export function savePreset(preset,storage=localStorage) {
  const entry=validatePreset(preset);
  const presets=readPresets(storage).filter(p=>p.id!==entry.id);
  presets.push(entry);
  storage.setItem(KEY,JSON.stringify({version:2,presets}));
  return presets;
}
export function deletePreset(id,storage=localStorage) {
  const presets=readPresets(storage).filter(p=>p.id!==id);
  storage.setItem(KEY,JSON.stringify({version:2,presets}));
  return presets;
}
