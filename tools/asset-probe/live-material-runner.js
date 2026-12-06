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
  const availableTargets = [{ id: 1, name: 'Human' }, { id: 10, name: 'Blood Elf' }, { id: 4, name: 'Night Elf' }, { id: 86, name: 'Haranir' }, { id: 2, name: 'Orc' }, { id: 5, name: 'Undead' }, { id: 11, name: 'Draenei' }, { id: 3, name: 'Dwarf' }, { id: 7, name: 'Gnome' }, { id: 8, name: 'Troll' }, { id: 6, name: "Tauren" }, { id: 9, name: "Goblin" }, { id: 22, name: "Worgen" }, { id: 24, name: "Pandaren" }, { id: 27, name: "Nightborne" }, { id: 28, name: "Highmountain Tauren" }, { id: 29, name: "Void Elf" }, { id: 30, name: "Lightforged Draenei" }, { id: 31, name: "Zandalari Troll" }, { id: 32, name: "Kul Tiran" }, { id: 34, name: "Dark Iron Dwarf" }, { id: 35, name: "Vulpera" }, { id: 36, name: "Mag'har Orc" }, { id: 37, name: "Mechagnome" }, { id: 84, name: "Earthen" }, { id: 52, name: "Dracthyr" }, { id: 75, name: "Visage" }, { id: 23, name: "Gilnean" }, { id: 95, name: "High Order Skyborne" }, { id: 96, name: "Windshaper Skyborne" }];
  const ids = (process.env.ACS_RACE_BATCH || '1,10,4,86').split(',').map(Number);
  const targets = ids.map(id => {
    const target = availableTargets.find(r => r.id === id);
    if (!target) throw new Error('Unsupported requested race ID: ' + id);
    return target;
  });
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate requested race ID');
  const metadata = [];
  for (const targetRace of targets) {
  const race = state.chrCustRacesPlayable.find(r => r.id === targetRace.id);
  if (!race) throw new Error(targetRace.name + ' race not found');
  const stem = targetRace.name.replace(/[^a-zA-Z0-9]+/g, '-');
  state.chrCustRaceSelection = [race];
  await sleep(1000);
  await wait_for(targetRace.name + ' body list', () => state.chrCustModels?.length >= 2 &&
    !state.chrModelLoading, 180000);
  const allBodies = [...state.chrCustModels];
  if ([95, 96].includes(race.id)) {
    const expected = new Map([['Type 1', 218], ['Type 2', 219]]);
    for (const [label, id] of expected) if (!allBodies.some(b => b.label === label && b.id === id)) throw new Error('Skyborne native HD model mismatch: ' + JSON.stringify(allBodies));
  }
  // Dracthyr dragon bodies share the same native model ID. Export it once.
  const uniqueBodies = race.id === 52 ? allBodies.filter((b, i, a) => a.findIndex(x => x.id === b.id) === i) : allBodies;
  const requestedBody = process.env.ACS_BODY || 'all';
  const bodies = uniqueBodies.filter(b => requestedBody === 'all' || b.label === requestedBody);
  if (!bodies.length) throw new Error('Requested body unavailable: ' + requestedBody);
  log(targetRace.name + ' bodies:', JSON.stringify(bodies));
  const ctx = make_ctx(modules.tab_characters);
  for (const body of bodies) {
    state.chrEquippedItems = {};
    state.chrEquippedItemSkins = {};
    state.chrCustModelSelection = [body];
    await sleep(1500);
    await wait_for('body ' + body.label, () => !state.chrModelLoading &&
      !state.isBusy && state.chrCustModelSelection[0]?.id === body.id && state.chrCustModelSelection[0]?.label === body.label &&
      state.chrModelViewerContext?.getActiveRenderer?.(), 180000);
    await sleep(2000);
    // Extract the native attachment points and their parent bone pivots in
    // the same renderer coordinate convention as getAttachmentTransform.
    const renderer=state.chrModelViewerContext.getActiveRenderer();
    const attachments=[];
    for(const id of [0,1,2,5,6,9,10,11,12,26,27,28,30,31,32,33,53,54]){
      const attachment=renderer.m2?.getAttachmentById?.(id)??renderer.skelLoader?.getAttachmentById?.(id);
      if(!attachment)continue;
      const bone=renderer.bones?.[attachment.bone];
      const position=Array.from(attachment.position??[]),pivot=Array.from(bone?.pivot??[]);
      if(!Number.isSafeInteger(attachment.bone)||attachment.bone<0||position.length!==3||pivot.length!==3||![...position,...pivot].every(Number.isFinite))throw Error('Invalid native attachment '+id);
      attachments.push({id,bone:attachment.bone,position,pivot});
    }
    const customization = {
      race: race.id, body: body.id, label: body.label, attachments,
      options: state.chrCustOptions.map(o => ({
        id: o.id, label: o.label ?? o.name,
        choices: (state.optionToChoices?.get(o.id) || []).map(c => ({ id: c.id, label: c.label ?? c.name }))
      })),
      defaults: state.chrCustActiveChoices.map(c => ({optionID:c.optionID, choiceID:c.choiceID}))
    };
    metadata.push(customization);
    fs.writeFileSync(path.join(job.export_dir, 'customization-metadata.json'), JSON.stringify(metadata, null, 2));
    log('Customization metadata:', JSON.stringify(customization));
    const exportVariant = async (suffix, choices) => {
    const before = Date.now() - 500;
    log('Starting export:', targetRace.name, body.label, body.id);
    // The pinned tab method starts an async export but does not return its promise.
    // ExportHelper.mark writes caught exception stacks to the developer console.
    // Forward those stacks into the batch report without altering native data.
    const originalConsoleLog = console.log;
    const nativeStacks = [];
    console.log = function (...args) {
      for (const arg of args) {
        const message = String(arg?.stack || arg);
        if (/\b(?:TypeError|RangeError|ReferenceError|Error):[\s\S]*\bat\s/.test(message)) {
          nativeStacks.push(message);
        }
      }
      return originalConsoleLog.apply(this, args);
    };
    try {
      ctx.export_character();
      await sleep(1500);
      await wait_for('export completion ' + body.label, () => !state.isBusy, 600000, 500);
    } finally {
      console.log = originalConsoleLog;
      for (const stack of nativeStacks) log('Native exception stack:', stack);
    }
    if (!files_since(job.export_dir, before).some(f => f.endsWith('.glb'))) {
      log('Exporter completed without GLB; inspecting native runtime log');
      try {
        if (typeof getErrorDump === 'function') log('Native exporter log tail:', String(await getErrorDump()).slice(-18000));
      } catch (e) { log('Runtime log unavailable:', e.message); }
      throw new Error('Native exporter returned without creating a GLB for ' + targetRace.name + ' ' + body.label);
    }
    const outputs = files_since(job.export_dir, before).filter(f => f.endsWith('.glb'));
    if (outputs.length !== 1) throw new Error('Expected one GLB for ' + body.label + ', got ' + outputs.length);
    const sexLabel = race.id === 52 ? 'Dragon' : ({ 'Type 1': 'Male', 'Type 2': 'Female' })[body.label];
    if (!sexLabel) throw new Error('Unrecognized body label: ' + body.label);
    const target = path.join(job.export_dir, stem + '-' + sexLabel + suffix + '.glb');
    if (outputs[0] !== target) fs.renameSync(outputs[0], target);
    result.assets.push({ key: 'playable:' + race.id + ':' + body.id + suffix, file: path.basename(target), bodyName: sexLabel, modelId: body.id, customization: choices });
    log('Exported playable body:', targetRace.name, sexLabel, body.id, path.basename(target));
    };
    await exportVariant('', customization.defaults);
    const requested = process.env.ACS_VARIANT_OPTION;
    if (requested) {
      const option = customization.options.find(o => o.label === requested);
      const old = customization.defaults.find(c => c.optionID === option?.id);
      const next = option?.choices.find(c => c.id !== old?.choiceID);
      if (!old || !next) throw new Error('No alternative native choice for ' + requested);
      if (typeof ctx.update_choice_for_option !== 'function') throw new Error('Native selection adapter unavailable');
      ctx.update_choice_for_option(option.id, next.id);
      // The pinned exporter refreshes texture/geoset data asynchronously.
      // Wait for the selected value and a quiet period before exporting.
      await sleep(5000);
      await wait_for('native variant selected', () => !state.chrModelLoading && !state.isBusy &&
        state.chrCustActiveChoices.some(c => c.optionID === option.id && c.choiceID === next.id), 180000, 500);
      await sleep(5000);
      const actual = state.chrCustActiveChoices.map(c => ({optionID:c.optionID, choiceID:c.choiceID}));
      log('Native variant:', JSON.stringify({race:race.id,body:body.id,option:option.label,previous:old.choiceID,selected:next.id,choices:actual}));
      customization.variant = {option:option.label,optionID:option.id,choiceID:next.id,choices:actual};
      fs.writeFileSync(path.join(job.export_dir, 'customization-metadata.json'), JSON.stringify(metadata, null, 2));
      await exportVariant('-Variant', actual);
      const secondLabel=process.env.ACS_SECOND_OPTION;
      if(secondLabel){
        const second=customization.options.find(o=>o.label===secondLabel);
        const defaultSecond=customization.defaults.find(c=>c.optionID===second?.id);
        const alternate=second?.choices.find(c=>c.id!==defaultSecond?.choiceID);
        if(!defaultSecond||!alternate||second.id===option.id)throw Error('Missing second native option');
        const choose=async(id,value)=>{
          ctx.update_choice_for_option(id,value);
          await sleep(5000);
          await wait_for('native combination choice',()=>!state.chrModelLoading&&!state.isBusy&&state.chrCustActiveChoices.some(c=>c.optionID===id&&c.choiceID===value),180000,500);
          await sleep(5000);
        };
        await choose(option.id,old.choiceID);
        await choose(second.id,alternate.id);
        const b=state.chrCustActiveChoices.map(c=>({optionID:c.optionID,choiceID:c.choiceID}));
        await exportVariant('-VariantB',b);
        await choose(option.id,next.id);
        const ab=state.chrCustActiveChoices.map(c=>({optionID:c.optionID,choiceID:c.choiceID}));
        await exportVariant('-VariantAB',ab);
        customization.combinations=[{suffix:'-VariantB',choices:b},{suffix:'-VariantAB',choices:ab}];
        fs.writeFileSync(path.join(job.export_dir,'customization-metadata.json'),JSON.stringify(metadata,null,2));
      }
    }
  }
  }
};
