import { EQUIPMENT_SLOTS, WEAPON_POSITIONS, emptyOutfit, setSlotVisibility, readOutfits, saveOutfit, deleteOutfit } from './equipment.js';

export function initOutfitLibrary($) {
  const selector = $('outfit-library');
  const name = $('outfit-name');
  const weapon = $('outfit-weapon');
  const fields = new Map();
  const slotButtons = new Map();
  const eyeButtons = new Map();
  let hiddenSlots = [];
  const syncVisibility = () => {
    for (const [slot, eye] of eyeButtons) {
      const hidden = hiddenSlots.includes(slot);
      eye.setAttribute('aria-pressed',String(hidden));
      eye.setAttribute('aria-label',(hidden?'Show ':'Hide ')+slotButtons.get(slot).dataset.label);
      eye.title = eye.getAttribute('aria-label');
      eye.querySelector('.eye-slash').style.display = hidden ? '' : 'none';
      slotButtons.get(slot).dataset.hiddenItem = String(hidden);
    }
  };
  const left = new Set(['head','shoulders','back','chest','shirt','tabard','wrists']);
  const weapons = new Set(['mainHand','offHand','ranged']);
  const syncSlot = slot => {
    const field = fields.get(slot), button = slotButtons.get(slot);
    if (!field || !button) return;
    const value = field.value.trim();
    button.dataset.filled = String(!!value);
    button.querySelector('small').textContent = value || 'Empty';
    button.title = button.dataset.label + (value ? ': '+value : ': empty');
  };
  const status = text => { $('outfit-status').textContent = text; };
  for (const slot of EQUIPMENT_SLOTS) {
    const label = document.createElement('label');
    label.textContent = slot.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 100;
    input.placeholder = 'None';
    label.append(input);
    $('outfit-slots').append(label);
    fields.set(slot, input);
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'gear-slot';
    button.dataset.label = label.textContent;
    button.append(document.createTextNode(label.textContent),document.createElement('small'));
    button.onclick = () => {
      input.closest('details').open = true;
      input.scrollIntoView({block:'center',behavior:'smooth'});
      input.focus({preventScroll:true});
      status('Editing '+button.dataset.label+' item reference. Native item browser is not yet connected.');
    };
    const group = document.createElement('div');
    group.className = 'gear-entry';
    const eye = document.createElement('button');
    eye.type = 'button'; eye.className = 'gear-eye'; eye.dataset.slot = slot;
    eye.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/><path class="eye-slash" d="M3 3l18 18"/></svg>';
    eye.onclick = () => {
      hiddenSlots = setSlotVisibility({hiddenSlots},slot,hiddenSlots.includes(slot)).hiddenSlots;
      syncVisibility();
      status('Visibility preference changed. Native equipment rendering is not connected yet.');
    };
    group.append(button,eye);
    $(weapons.has(slot)?'gear-weapons':left.has(slot)?'gear-left':'gear-right').append(group);
    eyeButtons.set(slot,eye);
    slotButtons.set(slot,button);
    input.addEventListener('input',()=>syncSlot(slot));
    syncSlot(slot);
  }
  for (const position of WEAPON_POSITIONS) weapon.add(new Option(position, position));
  const readDraft = () => ({
    items: Object.fromEntries([...fields].map(([slot, field]) => [slot, field.value.trim() || null])),
    weaponPosition: weapon.value,
    hiddenSlots: [...hiddenSlots],
  });
  const showDraft = outfit => {
    for (const [slot, field] of fields) { field.value = outfit.items[slot] ?? ''; syncSlot(slot); }
    weapon.value = outfit.weaponPosition;
    hiddenSlots = [...(outfit.hiddenSlots || [])];
    syncVisibility();
  };
  const selected = () => readOutfits().find(entry => entry.name === selector.value);
  const refreshButtons = () => {
    const disabled = !selector.value;
    for (const id of ['outfit-load', 'outfit-delete', 'outfit-copy']) $(id).disabled = disabled;
  };
  function refresh(selection = '') {
    selector.replaceChildren(new Option('Choose an outfit', ''));
    for (const entry of readOutfits()) selector.add(new Option(entry.name, entry.name));
    selector.value = selection;
    refreshButtons();
  }
  function safely(action) {
    return () => { try { action(); } catch (error) { status(error.message); } };
  }
  selector.onchange = refreshButtons;
  $('outfit-save').onclick = safely(() => {
    const label = name.value.trim().slice(0, 100);
    if (!label) throw new Error('Enter an outfit name.');
    if (readOutfits().some(entry => entry.name === label) && !confirm('Replace the saved outfit "' + label + '"?')) return;
    saveOutfit(label, readDraft());
    refresh(label);
    status('Outfit plan saved locally.');
  });
  $('outfit-load').onclick = safely(() => {
    const entry = selected();
    if (!entry) return;
    name.value = entry.name;
    showDraft(entry.outfit);
    status('Outfit plan loaded. Item visuals are not yet available.');
  });
  $('outfit-copy').onclick = safely(() => {
    const entry = selected();
    if (!entry) return;
    const existing = new Set(readOutfits().map(item => item.name));
    let n = 1, copy;
    do { const suffix = n === 1 ? ' (copy)' : ' (copy ' + n + ')'; copy = entry.name.slice(0, 100 - suffix.length) + suffix; n++; } while (existing.has(copy));
    saveOutfit(copy, entry.outfit);
    refresh(copy);
    name.value = copy;
    showDraft(entry.outfit);
    status('Outfit plan duplicated.');
  });
  $('outfit-delete').onclick = safely(() => {
    const entry = selected();
    if (!entry || !confirm('Delete "' + entry.name + '"?')) return;
    deleteOutfit(entry.name);
    refresh();
    status('Saved outfit deleted.');
  });
  $('outfit-new').onclick = safely(() => {
    name.value = '';
    showDraft(emptyOutfit());
    refresh();
    status('New outfit draft.');
  });
  $('gear-show-all').onclick = () => {hiddenSlots=[];syncVisibility();status('All slots marked visible.');};
  $('gear-hide-all').onclick = () => {hiddenSlots=[...EQUIPMENT_SLOTS];syncVisibility();status('All slots marked hidden.');};
  showDraft(emptyOutfit());
  safely(() => refresh())();
}
