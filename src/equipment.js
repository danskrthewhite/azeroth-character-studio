/**
 * Pure equipment metadata and outfit state. Rendering is deliberately separate:
 * real game display IDs, mesh layers and skeleton attachments are still needed.
 * No class, faction or level restriction is applied to an outfit.
 */
export const EQUIPMENT_SLOTS = Object.freeze([
  'head', 'shoulders', 'back', 'chest', 'shirt', 'tabard', 'wrists',
  'hands', 'waist', 'legs', 'feet', 'mainHand', 'offHand', 'ranged',
]);

export const WEAPON_SLOTS = Object.freeze(['mainHand','offHand','ranged']);

export const WEAPON_POSITIONS = Object.freeze([
  'drawn', 'sheathed', 'back', 'waist', 'resting', 'hidden',
]);

export function emptyOutfit() {
  return {
    items: Object.fromEntries(EQUIPMENT_SLOTS.map(slot => [slot, null])),
    weaponPosition: 'sheathed',
    hiddenSlots: [],
    weaponPositions: normalizeWeaponPositions(),
  };
}

export function equip(outfit, slot, item) {
  if (!EQUIPMENT_SLOTS.includes(slot)) throw new Error('Unknown appearance slot.');
  if (item && !item.slots?.includes(slot)) throw new Error('Incompatible appearance slot.');
  return { ...outfit, items: { ...outfit.items, [slot]: item?.id ?? null } };
}

export function setSlotVisibility(outfit, slot, visible) {
  if (!EQUIPMENT_SLOTS.includes(slot) || typeof visible !== 'boolean') throw new Error('Invalid slot visibility.');
  const hidden = new Set(outfit.hiddenSlots || []);
  if (visible) hidden.delete(slot); else hidden.add(slot);
  return {...outfit, hiddenSlots:EQUIPMENT_SLOTS.filter(s=>hidden.has(s))};
}
export function normalizeHiddenSlots(value = []) {
  if (!Array.isArray(value) || value.some(slot=>!EQUIPMENT_SLOTS.includes(slot))) throw new Error('Invalid hidden equipment slots.');
  return EQUIPMENT_SLOTS.filter(slot=>value.includes(slot));
}

export function normalizeWeaponPositions(positions = {}, fallback = 'sheathed') {
  if (!positions || typeof positions !== 'object' || Array.isArray(positions) || !WEAPON_POSITIONS.includes(fallback)) throw new Error('Invalid weapon positions.');
  for (const [slot,position] of Object.entries(positions)) if (!WEAPON_SLOTS.includes(slot) || !WEAPON_POSITIONS.includes(position)) throw new Error('Invalid weapon position.');
  return Object.fromEntries(WEAPON_SLOTS.map(slot=>[slot,positions[slot]??fallback]));
}
export function setIndividualWeaponPosition(outfit, slot, position) {
  if (!WEAPON_SLOTS.includes(slot)||!WEAPON_POSITIONS.includes(position)) throw new Error('Invalid weapon slot or position.');
  return {...outfit,weaponPositions:{...normalizeWeaponPositions(outfit.weaponPositions,outfit.weaponPosition??'sheathed'),[slot]:position}};
}
export function setWeaponPosition(outfit, position) {
  if (!WEAPON_POSITIONS.includes(position)) throw new Error('Unknown weapon position.');
  return { ...outfit, weaponPosition: position, weaponPositions:normalizeWeaponPositions({},position) };
}

/**
 * Filtering describes item metadata, not character eligibility.
 * Missing level/year metadata stays unknown; it is never fabricated.
 */
export function filterItems(items, filters = {}) {
  const search = String(filters.search || '').trim().toLowerCase();
  const matches = items.filter(item => {
    if (search && !String(item.name).toLowerCase().includes(search) &&
        String(item.id) !== search) return false;
    for (const key of ['expansion', 'expansionId', 'year', 'material', 'weaponType', 'handedness', 'quality']) {
      if (filters[key] != null && item[key] !== filters[key]) return false;
    }
    if (filters.slot && !item.slots?.includes(filters.slot)) return false;
    for (const [key, field, direction] of [
      ['minItemLevel', 'itemLevel', 1], ['maxItemLevel', 'itemLevel', -1],
      ['minRequiredLevel', 'requiredLevel', 1], ['maxRequiredLevel', 'requiredLevel', -1],
    ]) {
      if (filters[key] != null && (!Number.isFinite(item[field]) ||
        (item[field] - filters[key]) * direction < 0)) return false;
    }
    return true;
  });
  const sort = filters.sort || 'name';
  const numeric = (a, b, field, direction) => {
    const av = a[field], bv = b[field];
    if (!Number.isFinite(av)) return Number.isFinite(bv) ? 1 : 0;
    if (!Number.isFinite(bv)) return -1;
    return (av - bv) * direction;
  };
  return matches.sort((a, b) => {
    let result = 0;
    if (sort === 'newest') result = numeric(a, b, 'year', -1);
    if (sort === 'oldest') result = numeric(a, b, 'year', 1);
    if (sort === 'level-high') result = numeric(a, b, 'itemLevel', -1);
    if (sort === 'level-low') result = numeric(a, b, 'itemLevel', 1);
    return result || String(a.name).localeCompare(String(b.name)) ||
      String(a.id).localeCompare(String(b.id));
  });
}

const OUTFIT_KEY = 'acs-outfits-v1';
export function validateItemReference(item) {
  if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.source!=='string'||!item.source.trim()||item.source.length>100) throw new Error('Invalid equipment source.');
  const id=v=>Number.isSafeInteger(v)&&v>0;
  if(!id(item.itemId)||!id(item.appearanceId)||(item.displayId!=null&&!id(item.displayId))||(item.modifierId!=null&&(!Number.isSafeInteger(item.modifierId)||item.modifierId<0))) throw new Error('Invalid equipment appearance.');
  return {source:item.source.trim(),itemId:item.itemId,appearanceId:item.appearanceId,...(item.displayId==null?{}:{displayId:item.displayId}),...(item.modifierId==null?{}:{modifierId:item.modifierId})};
}
export function validateOutfit(outfit) {
  if (!outfit || !WEAPON_POSITIONS.includes(outfit.weaponPosition)) throw new Error('Invalid saved outfit.');
  const items = Object.fromEntries(EQUIPMENT_SLOTS.map(slot => {
    const id = outfit.items?.[slot] ?? null;
    if (id && typeof id === 'object') return [slot,validateItemReference(id)];
    if (id !== null && !(typeof id === 'string' && id.trim()) && !(Number.isSafeInteger(id) && id > 0))
      throw new Error('Invalid item ID.');
    return [slot, id];
  }));
  return {items, weaponPosition: outfit.weaponPosition, hiddenSlots: normalizeHiddenSlots(outfit.hiddenSlots),
    weaponPositions:normalizeWeaponPositions(outfit.weaponPositions,outfit.weaponPosition)};
}
function validateSavedOutfit(entry) {
  if (typeof entry?.name !== 'string' || !entry.name.trim()) throw new Error('Invalid saved outfit.');
  return {name:entry.name.trim().slice(0, 100), outfit:validateOutfit(entry.outfit)};
}
export function readOutfits(storage = localStorage) {
  const raw = storage.getItem(OUTFIT_KEY);
  if (!raw) return [];
  const data = JSON.parse(raw);
  if (data.version !== 1 || !Array.isArray(data.entries)) throw new Error('Invalid outfit library.');
  return data.entries.map(validateSavedOutfit);
}
export function saveOutfit(name, outfit, storage = localStorage) {
  const entry = validateSavedOutfit({ name, outfit });
  const entries = readOutfits(storage).filter(item => item.name !== entry.name);
  entries.push(entry);
  storage.setItem(OUTFIT_KEY, JSON.stringify({ version: 1, entries }));
  return entries;
}
export function deleteOutfit(name, storage = localStorage) {
  const entries = readOutfits(storage).filter(entry => entry.name !== name);
  storage.setItem(OUTFIT_KEY, JSON.stringify({ version: 1, entries }));
  return entries;
}
