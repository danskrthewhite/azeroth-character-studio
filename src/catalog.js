// Stable application IDs, not guessed game file IDs. Actual body types and
// customization choices must come from the corresponding client asset manifest.
const groups = {
  Alliance: ['Human','Dwarf','Night Elf','Gnome','Draenei','Worgen','Void Elf','Lightforged Draenei','Dark Iron Dwarf','Kul Tiran','Mechagnome'],
  Horde: ['Orc','Undead','Tauren','Troll','Blood Elf','Goblin','Nightborne','Highmountain Tauren',"Mag'har Orc",'Zandalari Troll','Vulpera'],
  Shared: ['Pandaren','Dracthyr','Earthen','Haranir'],
};
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
export const races = Object.freeze([
  ...Object.entries(groups).flatMap(([group, names]) => names.map(name => ({
    id: 'retail:' + slug(name), name, group, source: 'retail',
  }))),
  { id: 'forever:skyborne', name: 'High Order Skyborne', group: 'Forever', source: 'forever' },
  { id: 'forever:skyborne-windshaper', name: 'Windshaper Skyborne', group: 'Forever', source: 'forever' },
  { id: 'npc:taunka', name: 'Taunka', group: 'NPC', source: 'npc' },
]);

export function isNpcEntry(entry) {
  return entry.group === 'NPC' || entry.source === 'npc' || entry.id.startsWith('npc:');
}

// The provider can add playable races as new client data becomes available.
export function mergeCatalog(entries) {
  const result = new Map(races.map(race => [race.id, { ...race, bodies: [] }]));
  for (const entry of entries) {
    const known = result.get(entry.id);
    result.set(entry.id, { ...known, ...entry, group: known?.group || entry.group || 'Additional' });
  }
  return [...result.values()];
}
