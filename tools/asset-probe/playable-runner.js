// Injected into the pinned wowexport-batch runner, sharing its existing helpers.
// Only runs inside the isolated developer-side exporter.
const export_playable = async (job, result) => {
  const state = core.view;
  Object.assign(state.config, {
    chrIncludeBaseClothing: true,
    chrIsDemonHunter: false,
    exportCharacterFormat: 'GLB',
    modelsExportAnimations: true
  });
  modules.tab_characters.setActive();
  await wait_for('character customization tab', () =>
    state.chrCustRacesPlayable?.length && state.chrModelViewerContext?.getActiveRenderer?.() &&
    !state.chrModelLoading && !state.isBusy, 600000, 500);
  log('Playable races:', JSON.stringify(state.chrCustRacesPlayable));
  const race = state.chrCustRacesPlayable.find(r => /^human$/i.test(r.label));
  if (!race) throw new Error('Human race not found');
  state.chrCustRaceSelection = [race];
  await sleep(1000);
  await wait_for('Human body list', () => state.chrCustModels?.length >= 2 &&
    !state.chrModelLoading, 180000);
  const bodies = [...state.chrCustModels];
  log('Human bodies:', JSON.stringify(bodies));
  const ctx = make_ctx(modules.tab_characters);
  for (const body of bodies) {
    state.chrEquippedItems = {};
    state.chrEquippedItemSkins = {};
    state.chrCustModelSelection = [body];
    await sleep(1500);
    await wait_for('body ' + body.label, () => !state.chrModelLoading &&
      !state.isBusy && state.chrCustModelSelection[0]?.id === body.id &&
      state.chrModelViewerContext?.getActiveRenderer?.(), 180000);
    await sleep(2000);
    log('Customization metadata:', JSON.stringify({
      race: race.id, body: body.id, label: body.label,
      options: state.chrCustOptions.map(o => ({
        id: o.id, label: o.label ?? o.name,
        choices: (state.optionToChoices?.get(o.id) || []).map(c => ({ id: c.id, label: c.label ?? c.name }))
      })),
      defaults: state.chrCustActiveChoices
    }));
    const before = Date.now() - 500;
    // The pinned tab method starts an async export but does not return its promise.
    ctx.export_character();
    await sleep(1500);
    await wait_for('export ' + body.label, () => !state.isBusy &&
      files_since(job.export_dir, before).some(f => f.endsWith('.glb')), 180000, 500);
    const outputs = files_since(job.export_dir, before).filter(f => f.endsWith('.glb'));
    if (outputs.length !== 1) throw new Error('Expected one GLB for ' + body.label + ', got ' + outputs.length);
    const sexLabel = ({ 'Type 1': 'Male', 'Type 2': 'Female' })[body.label];
    if (!sexLabel) throw new Error('Unrecognized Human body label: ' + body.label);
    const target = path.join(job.export_dir, 'Human-' + sexLabel + '.glb');
    if (outputs[0] !== target) fs.renameSync(outputs[0], target);
    result.assets.push({ key: 'playable:human:' + body.id, file: path.basename(target), bodyName: sexLabel, modelId: body.id });
    log('Exported playable body:', sexLabel, body.id, path.basename(target));
  }
};
