const KEY = 'acs-settings';
const FIELDS = ['name', 'bg', 'light', 'res', 'speed'];

/** Persist preferences only; imported game files are not stored. */
export function saveSettings(element, storage = localStorage) {
  const values = Object.fromEntries(FIELDS.map(key => [key, element(key).value]));
  storage.setItem(KEY, JSON.stringify({
    version: 1,
    values,
    loop: element('loop').checked,
    transparent: element('transparent').checked,
  }));
}

export function restoreSettings(element, storage = localStorage) {
  const raw = storage.getItem(KEY);
  if (!raw) return false;
  const settings = JSON.parse(raw);
  if (!settings || typeof settings.values !== 'object' || !settings.values) {
    throw new Error('Saved settings are invalid.');
  }
  for (const key of FIELDS) {
    if (typeof settings.values[key] === 'string') element(key).value = settings.values[key];
  }
  element('loop').checked = settings.loop !== false;
  element('transparent').checked = settings.transparent === true;
  return true;
}
