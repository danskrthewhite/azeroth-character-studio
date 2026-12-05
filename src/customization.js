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
    options.set(key, { id: key, label: typeof option.label === 'string' ? option.label : null, category: typeof option.category === 'string' && option.category.trim() ? option.category.trim() : null, choices });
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

export function indexCustomizationMetadata(source, records) {
  if (typeof source !== 'string' || !source.trim() || !Array.isArray(records)) throw new Error('Invalid customization source');
  const index = new Map();
  for (const record of records) {
    const schema = parseCustomization(record);
    const key = JSON.stringify([source, schema.race, schema.body]);
    if (index.has(key)) throw new Error('Duplicate race/body customization metadata');
    index.set(key, schema);
  }
  return index;
}
export function restoreCustomization(schema, saved) {
  if (!Array.isArray(saved)) throw new Error('Invalid saved customization');
  let selection = new Map(schema.defaults);
  const seen = new Set();
  for (const {optionID, choiceID} of saved) {
    if (seen.has(optionID)) throw new Error('Duplicate saved option');
    seen.add(optionID);
    selection = selectCustomization(schema, selection, optionID, choiceID);
  }
  return selection;
}

export function customizationGroups(schema){
 const groups=new Map();
 for(const option of schema.options.values()){
  if(!option.choices.size)continue;
  const label=option.label??'';
  // Explicit native/provider category always wins. Legacy labels are UI-only
  // grouping heuristics; never change native option or choice IDs.
  const category=option.category??(/tattoo|marking|scar|paint|pattern/i.test(label)?'Markings':/jewel|pierc|earring|necklace|ring|bracelet/i.test(label)?'Jewelry':/hair|beard|mustache|moustache|eyebrow|sideburn/i.test(label)?'Hair':/skin|face|eye|body|complexion/i.test(label)?'Face & body':'Other');
  if(!groups.has(category))groups.set(category,[]);
  groups.get(category).push(option);
 }
 const rank=name=>{const i=['Face & body','Hair','Jewelry','Markings','Other'].indexOf(name);return i<0?4:i;};
 return new Map([...groups].sort(([a],[b])=>rank(a)-rank(b)));
}
