// Native IDs are scoped to a source, race and body. Never synthesize choices.
export function parseCustomization(data) {
  if (!data || !Array.isArray(data.options) || !Array.isArray(data.defaults)) throw new Error('Invalid customization metadata');
  const id = v => { if (!Number.isSafeInteger(v) || v < 0) throw new Error('Invalid native ID'); return v; };
  const options = new Map();
  for (const option of data.options) {
    const key = id(option.id);
    if (options.has(key) || !Array.isArray(option.choices)) throw new Error('Duplicate or invalid option');
    const choices = new Map();
    for (const choice of option.choices) {
      const cid = id(choice.id);
      if (choices.has(cid)) throw new Error('Duplicate choice');
      choices.set(cid, { id: cid, label: typeof choice.label === 'string' ? choice.label : null });
    }
    options.set(key, { id: key, label: typeof option.label === 'string' ? option.label : null, choices });
  }
  const defaults = new Map();
  for (const entry of data.defaults) {
    if (!options.get(entry.optionID)?.choices.has(entry.choiceID) || defaults.has(entry.optionID)) throw new Error('Invalid default choice');
    defaults.set(entry.optionID, entry.choiceID);
  }
  return { race: id(data.race), body: id(data.body), options, defaults };
}
export function selectCustomization(schema, selection, optionID, choiceID) {
  if (!schema.options.get(optionID)?.choices.has(choiceID)) throw new Error('Unavailable native choice');
  const next = new Map(selection);
  next.set(optionID, choiceID);
  return next;
}
export function serializeCustomization(selection) {
  return [...selection].sort(([a],[b]) => a-b).map(([optionID,choiceID]) => ({optionID,choiceID}));
}
