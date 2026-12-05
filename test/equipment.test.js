import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyOutfit, equip, setSlotVisibility, setWeaponPosition, filterItems, saveOutfit, readOutfits, deleteOutfit } from '../src/equipment.js';

const items = [
  { id: 1, name: 'Test sword', year: 2007, expansion: 'tbc', itemLevel: 20, slots: ['mainHand'], weaponType: 'sword', requiredLevel: 10 },
  { id: 2, name: 'Test robe', year: 2026, expansion: 'midnight', material: 'cloth', itemLevel: 100, slots: ['chest'], requiredLevel: 80 },
  { id: 3, name: 'Unknown date', slots: ['chest'] },
];

test('filter by year, item level and weapon subtype', () => {
  assert.deepEqual(filterItems(items, { year: 2007, weaponType: 'sword' }).map(i => i.id), [1]);
  assert.deepEqual(filterItems(items, { minItemLevel: 50 }).map(i => i.id), [2]);
  assert.deepEqual(filterItems(items, { sort: 'newest' }).map(i => i.id), [2, 1, 3]);
});

test('outfits have no class restrictions and support weapon positions', () => {
  const outfit = equip(emptyOutfit(), 'mainHand', items[0]);
  assert.equal(outfit.items.mainHand, 1);
  assert.equal(setWeaponPosition(outfit, 'back').weaponPosition, 'back');
  assert.throws(() => equip(outfit, 'head', items[0]));
  assert.equal(equip(outfit, 'mainHand', null).items.mainHand, null);
});

test('named outfits survive storage round trip, update and deletion', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const outfit = setWeaponPosition(equip(emptyOutfit(), 'mainHand', items[0]), 'back');
  assert.deepEqual(readOutfits(storage), []);
  saveOutfit('My transmog', outfit, storage);
  assert.deepEqual(readOutfits(storage), [{ name: 'My transmog', outfit }]);
  saveOutfit('My transmog', emptyOutfit(), storage);
  assert.equal(readOutfits(storage).length, 1);
  assert.equal(readOutfits(storage)[0].outfit.items.mainHand, null);
  assert.throws(() => saveOutfit('  ', outfit, storage));
  assert.throws(() => saveOutfit('Invalid', { ...outfit, weaponPosition: 'unknown' }, storage));
  assert.deepEqual(deleteOutfit('My transmog', storage), []);
});

test('ranged and melee references coexist and hidden slots round-trip independently',()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 const original=equip(equip(emptyOutfit(),'mainHand',items[0]),'ranged',{id:99,slots:['ranged']});
 const hidden=setSlotVisibility(original,'ranged',false);
 assert.equal(hidden.items.ranged,99);
 assert.equal(hidden.items.mainHand,1);
 assert.deepEqual(original.hiddenSlots,[]);
 assert.deepEqual(hidden.hiddenSlots,['ranged']);
 saveOutfit('Arsenal',hidden,storage);
 assert.deepEqual(readOutfits(storage)[0].outfit,hidden);
 assert.deepEqual(setSlotVisibility(hidden,'ranged',true).hiddenSlots,[]);
 assert.throws(()=>setSlotVisibility(hidden,'invalid',false));
 values.set('acs-outfits-v1',JSON.stringify({version:1,entries:[{name:'Old',outfit:{items:{head:1},weaponPosition:'sheathed'}}]}));
 const old=readOutfits(storage)[0].outfit;
 assert.equal(old.items.head,1);assert.equal(old.items.ranged,null);assert.deepEqual(old.hiddenSlots,[]);
});
