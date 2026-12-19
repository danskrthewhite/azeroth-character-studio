import { isNpcEntry } from './catalog.js';

export function createNpcBrowser($, onSelect) {
  const select = $('npc-model');
  const next = $('npc-next');
  const previous = $('npc-previous');
  const search = $('npc-search');
  let groups = [];
  let matches = [];
  let selection = '';

  function render() {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    matches = [];
    select.replaceChildren(new Option('Choose a model', ''));
    select.options[0].disabled = true;
    for (const { race, variants } of groups) {
      const group = document.createElement('optgroup');
      group.label = race.name;
      for (const variant of variants) {
        if (!terms.every(term => variant.searchText.includes(term))) continue;
        group.append(new Option(variant.label, variant.id));
        matches.push(variant);
      }
      if (group.children.length) select.append(group);
    }
    syncSelection();
  }

  function syncSelection() {
    const position = matches.findIndex(variant => variant.id === selection);
    select.value = position === -1 ? '' : selection;
    select.disabled = !matches.length;
    previous.disabled = next.disabled = matches.length <= (position === -1 ? 0 : 1);
    $('npc-status').textContent = position >= 0 ? `${position + 1} of ${matches.length}`
      : matches.length ? `${matches.length} matching appearances`
      : groups.length ? 'No matching models.' : 'No NPC or pet models are available in this catalog.';
  }

  function choose(variant) {
    selection = variant?.id ?? '';
    syncSelection();
    onSelect(variant);
  }

  function step(direction) {
    if (!matches.length) return;
    const position = matches.findIndex(variant => variant.id === selection);
    const start = position === -1 && direction === -1 ? 0 : position;
    choose(matches[(start + direction + matches.length) % matches.length]);
  }

  function open() {
    const variants = groups.flatMap(group => group.variants);
    choose(variants.find(variant => variant.id === selection) ?? matches[0] ?? variants[0]);
  }

  search.oninput = render;
  select.onchange = () => choose(matches.find(variant => variant.id === select.value));
  previous.onclick = () => step(-1);
  next.onclick = () => step(1);

  return {
    open,
    setCatalog(catalog, active) {
      groups = catalog.filter(isNpcEntry).map(race => ({
        race,
        variants: race.bodies.flatMap(body => body.appearances.map(appearance => {
          const label = `${body.name} · ${appearance.name}`;
          return {
            id: JSON.stringify([race.id, body.id, appearance.id]),
            label,
            name: `${race.name} · ${label}`,
            searchText: `${race.name} ${race.source} ${body.name} ${appearance.name}`.toLowerCase(),
            appearance,
          };
        })),
      })).filter(group => group.variants.length);
      render();
      if (active) open();
    },
  };
}
