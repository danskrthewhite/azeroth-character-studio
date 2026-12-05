import { restoreCustomization, serializeCustomization } from './customization.js';

// An exported appearance is eligible only for its exact full native choice set.
// This contract supports precomposed variants while a dynamic native renderer is developed.
function key(selection) {
  return JSON.stringify(serializeCustomization(selection));
}
export function indexAppearances(schema, appearances) {
  if (!Array.isArray(appearances)) throw new Error('Invalid appearance list');
  const index = new Map();
  for (const appearance of appearances) {
    if (typeof appearance.id !== 'string' || !appearance.id || !Array.isArray(appearance.customization)) throw new Error('Invalid appearance');
    const selection = restoreCustomization(schema, appearance.customization);
    const canonical = key(selection);
    if (index.has(canonical)) throw new Error('Duplicate appearance selection');
    index.set(canonical, appearance);
  }
  return index;
}
export function resolveAppearance(schema, index, choices) {
  const selection = restoreCustomization(schema, choices);
  return {selection:serializeCustomization(selection), appearance:index.get(key(selection)) ?? null};
}
