import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyOutfit, equip, setWeaponPosition, filterItems } from '../src/equipment.js';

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
