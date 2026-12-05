const KEY = 'acs-settings';
const FIELDS = ['name', 'bg', 'light', 'res', 'speed', 'backdrop', 'video-res', 'capture-aspect', 'custom-aspect'];

/** Persist preferences only; imported game files are not stored. */
export function saveSettings(element, storage = localStorage) {
  const values = Object.fromEntries(FIELDS.map(key => [key, element(key).value]));
  storage.setItem(KEY, JSON.stringify({
    version: 2,
    values,
    loop: element('loop').checked,
    transparent: element('transparent').checked,
    grayscale: element('grayscale').checked,
    thirds: element('thirds').checked,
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
    if (typeof settings.values[key] !== 'string') continue;
    const field = element(key);
    let value = settings.values[key];
    if (key === 'res' && /^\d+,\d+$/.test(value)) {
      const [w,h] = value.split(',').map(Number);
      value = String(Math.max(w,h));
      if (!settings.values['capture-aspect']) element('capture-aspect').value = w<h?'9:16':'16:9';
    }
    if (field.tagName === 'SELECT' && ![...field.options].some(o=>o.value===value)) continue;
    field.value = value;
  }
  element('loop').checked = settings.loop !== false;
  element('transparent').checked = settings.transparent === true;
  element('grayscale').checked = settings.grayscale === true;
  element('thirds').checked = settings.thirds === true;
  // Older saves used the custom color without a preset selector.
  if (!settings.values.backdrop) element('backdrop').value = 'custom';
  return true;
}
