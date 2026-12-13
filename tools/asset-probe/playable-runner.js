// Injected into the pinned wowexport-batch runner, sharing its existing helpers.
// Only runs inside the isolated developer-side exporter.
function selectRequestedPlayableChoices(native, request) {
  const {build, optionId, defaultChoice, primary, additional, labels} = request;
  if (!build || native.sourceBuild !== build) {
    throw new Error('Requested native choice build '+build+' differs from active build '+native.sourceBuild);
  }
  const option = native.options.find(option => option.id === optionId);
  const original = native.defaults.find(choice => choice.optionID === optionId)?.choiceID;
  if (!option || original === undefined) throw new Error('Unknown or inactive native option '+optionId);
  if (original !== defaultChoice) throw new Error('Native default changed for option '+optionId+': '+original);
  if (!Array.isArray(additional)) throw new Error('Additional native choices must be an array');
  const ids = [primary,...additional];
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate requested native choice for option '+optionId);
  for (const id of [original,...ids]) {
    const choice = option.choices.find(choice => choice.id === id);
    if (!choice) throw new Error('Unknown native choice '+id+' for option '+optionId);
    if (choice.label !== labels?.[id]) throw new Error('Native label changed for choice '+id+': '+choice.label);
  }
  return ids.map(id => {
    if (id === original) throw new Error('Requested choice '+id+' is the native default for option '+optionId);
    return {label:option.label, optionID:optionId, original, alternate:id, choiceName:labels[id]};
  });
}

function resolvePlayableBodies(available, requestedLabel, pack) {
  const requests = pack?.bodies;
  if (requests !== undefined) {
    if (!Array.isArray(requests) || !requests.length || requestedLabel !== 'all') {
      throw new Error('An explicit body list requires at least one body and ACS_BODY=all');
    }
    const unique = key => new Set(requests.map(body => body[key])).size === requests.length;
    if (requests.some(body => !body?.label || !body.bodyId || !body.bodyName ||
        !Number.isSafeInteger(body.nativeBody) || body.nativeBody <= 0 ||
        body.discoverNativeBody || body.requireAlternate !== true)) {
      throw new Error('Each listed body requires a native identity, catalog identity and alternate');
    }
    if (!['label', 'nativeBody', 'bodyId'].every(unique)) throw new Error('Duplicate requested body identity');
    return requests.map(request => {
      const matches = available.filter(body => body.label === request.label);
      if (matches.length !== 1 || matches[0].id !== request.nativeBody ||
          available.filter(body => body.id === request.nativeBody).length !== 1) {
        throw new Error('Missing, duplicate or mismatched native body: ' + request.label + ' / ' + request.nativeBody);
      }
      return {body:matches[0], request};
    });
  }

  const bodies = available.filter(body => requestedLabel === 'all' || body.label === requestedLabel);
  if (!bodies.length) throw new Error('Requested body unavailable: ' + requestedLabel);
  if (pack && (bodies.length !== 1 || !Number.isSafeInteger(bodies[0].id) || bodies[0].id <= 0 ||
      (!pack.discoverNativeBody && bodies[0].id !== pack.nativeBody))) {
    throw new Error('Export body does not match requested native body ' + pack.nativeBody);
  }
  return bodies.map(body => ({body, request:pack}));
}

function inventoryNativeAnimations(renderer) {
  if ((renderer.m2.skeletonFileID > 0 && !renderer.skelLoader) ||
      renderer.skelLoader?.parent_skel_file_id > 0) {
    throw new Error('Cannot establish the complete native skeleton ancestry');
  }
  const sources = renderer.skelLoader
    ? [['skeleton',renderer.skelLoader],['override',renderer.childSkelLoader],['model',renderer.m2]]
    : [['model',renderer.m2]];
  return sources.filter(([,source])=>source?.animations).map(([role,source])=>({
    role, skeletonFileId:renderer.m2.skeletonFileID ?? null, parentFileId:renderer.childSkelLoader?.parent_skel_file_id ?? null,
    bones:(source.bones ?? []).map(bone=>({key:bone.boneID,crc:bone.boneNameCRC,parent:bone.parentBone,pivot:Array.from(bone.pivot)})),
    sequences:source.animations.map((animation,index)=>{
      const visited = new Set([index]);
      let resolved = animation;
      while (resolved.flags & 0x40) {
        const target = resolved.aliasNext;
        if (visited.has(target) || !source.animations[target]) throw new Error('Unresolved native animation alias '+index);
        visited.add(target);
        resolved = source.animations[target];
      }
      const tracks = [0,0,0];
      for (const bone of source.bones ?? []) {
        ['translation','rotation','scale'].forEach((channel,i)=>{
          if (bone[channel]?.timestamps?.[index]?.length) tracks[i]++;
        });
      }
      const files = (source.animFileIDs ?? []).filter(file=>file.animID === resolved.id &&
        file.subAnimID === resolved.variationIndex && file.fileDataID > 0).map(file=>file.fileDataID);
      return {id:animation.id,variation:animation.variationIndex,flags:animation.flags,
        variationNext:animation.variationNext,alias:[...visited].slice(1),resolved:[resolved.id,resolved.variationIndex],
        tracks,files};
    }),
  }));
}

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
  const pack = process.env.ACS_PLAYABLE_PACK ? JSON.parse(process.env.ACS_PLAYABLE_PACK) : null;
  if (pack && (targets.length !== 1 || job.install.product !== process.env.ACS_PRODUCT)) {
    throw new Error('Customization pack requires one race on the requested product');
  }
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
  const bodies = resolvePlayableBodies(uniqueBodies, requestedBody, pack);
  log(targetRace.name + ' bodies:', JSON.stringify(bodies.map(({body}) => body)));
  const ctx = make_ctx(modules.tab_characters);
  for (const {body, request} of bodies) {
    state.chrEquippedItems = {};
    state.chrEquippedItemSkins = {};
    state.chrCustModelSelection = [body];
    await sleep(1500);
    await wait_for('body ' + body.label, () => !state.chrModelLoading &&
      !state.isBusy && state.chrCustModelSelection[0]?.id === body.id && state.chrCustModelSelection[0]?.label === body.label &&
      state.chrModelViewerContext?.getActiveRenderer?.(), 180000);
    await sleep(2000);
    const requested = [process.env.ACS_VARIANT_OPTION, process.env.ACS_SECOND_VARIANT_OPTION].filter(Boolean);
    if (requested.length && !result.build) throw new Error('Missing native source build');
    const customization = {
      product: job.install.product,
      sourceBuild: result.build,
      race: race.id, body: body.id, label: body.label,
      options: state.chrCustOptions.map(o => ({
        id: o.id, label: o.label ?? o.name,
        choices: (state.optionToChoices?.get(o.id) || []).map(c => ({ id: c.id, label: c.label ?? c.name }))
      })),
      defaults: state.chrCustActiveChoices.map(c => ({optionID:c.optionID, choiceID:c.choiceID})),
      exports: [], unavailable: []
    };
    if (process.env.ACS_ATTACHMENT_PROBE === '1') {
      const renderer = state.chrModelViewerContext.getActiveRenderer();
      const attachments = [];
      for (const id of [0,1,2,5,6,9,10,11,12,26,27,28,30,31,32,33,53,54]) {
        const point = renderer.m2?.getAttachmentById?.(id) ?? renderer.skelLoader?.getAttachmentById?.(id);
        if (!point) continue;
        const bone = renderer.bones?.[point.bone];
        const position = Array.from(point.position ?? []);
        const pivot = Array.from(bone?.pivot ?? []);
        if (!Number.isSafeInteger(point.bone) || point.bone<0 || position.length!==3 ||
            pivot.length!==3 || ![...position,...pivot].every(Number.isFinite)) {
          throw new Error('Invalid native attachment '+id);
        }
        attachments.push({id,bone:point.bone,position,pivot});
      }
      customization.attachments = attachments;
      customization.bones = renderer.bones.map((bone,index)=>({index,
        pivot:Array.from(bone.pivot ?? []), parent:bone.parentBone ?? bone.parent,
        key:bone.keyBoneId ?? bone.keyBoneID}));
    }
    if (process.env.ACS_ANIMATION_PROBE === '1') {
      customization.animationSources = inventoryNativeAnimations(state.chrModelViewerContext.getActiveRenderer());
    }
    const configured = request?.nativeChoices;
    if (configured) {
      const option = customization.options.find(option => option.id === configured.optionId);
      log('Requested native option evidence:', JSON.stringify({
        sourceBuild:customization.sourceBuild, race:race.id, body:body.id, option, defaults:customization.defaults
      }));
    }
    const declared = configured && selectRequestedPlayableChoices(customization, configured);
    if (declared && (requested.length !== 1 || requested[0] !== declared[0].label)) {
      throw new Error('Exact choice requests require the matching single native option');
    }
    metadata.push(customization);
    const saveMetadata = () => fs.writeFileSync(path.join(job.export_dir, 'customization-metadata.json'), JSON.stringify(metadata, null, 2));
    saveMetadata();
    const {animationSources,...summary} = customization;
    log('Customization metadata:', JSON.stringify(summary));
    const exportVariant = async (id, name, choices) => {
      const suffix = id === 'default' ? '' : '-' + id;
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
      customization.exports.push({id, name, file:path.basename(target), choices});
      saveMetadata();
      log('Exported playable body:', targetRace.name, sexLabel, body.id, path.basename(target));
    };
    await exportVariant('default', 'Default', customization.defaults);
    if (!requested.length) {
      if (request?.requireAlternate) throw new Error('Missing native alternate request for ' + body.label);
      continue;
    }
    if (pack && customization.options.length && customization.options.every(option => option.choices.length <= 1)) {
      if (request.requireAlternate) throw new Error('Required native alternate unavailable for ' + body.label);
      customization.fixedReason = 'The active client lists no native option with multiple choices';
      saveMetadata();
      log('Fixed appearance evidence:', JSON.stringify(customization));
      continue;
    }
    if (typeof ctx.update_choice_for_option !== 'function') throw new Error('Native selection adapter unavailable');

    const defaults = new Map(customization.defaults.map(c => [c.optionID, c.choiceID]));
    const targets = declared ? [declared[0]] : requested.map(label => {
      const option = customization.options.find(o => o.label === label);
      const original = defaults.get(option?.id);
      const alternate = option?.choices.find(c => c.id !== original);
      if (original === undefined || !alternate) throw new Error('No alternative native choice for ' + label);
      return {label, optionID:option.id, original, alternate:alternate.id};
    });
    customization.targets = targets;
    const cases = targets.map((target, index) => ({
      id:'variant-' + (index + 1), name:target.label, selected:[target]
    }));
    if (targets.length === 2) cases.push({id:'combined', name:'Combined native choices', selected:targets});

    if (declared) {
      customization.additionalCases = declared.slice(1).map(target => ({
        id:'choice-' + target.optionID + '-' + target.alternate,
        name:target.choiceName,
        selected:[target]
      }));
      cases.push(...customization.additionalCases);
    }

    const readChoices = () => state.chrCustActiveChoices.map(c => ({optionID:c.optionID, choiceID:c.choiceID}));
    for (const {id, name, selected} of cases) {
      const expected = new Map(defaults);
      for (const {optionID, alternate} of selected) expected.set(optionID, alternate);
      // Restore changed choices from the preceding case before selecting alternates.
      const current = new Map(readChoices().map(c => [c.optionID, c.choiceID]));
      const updates = [...defaults].filter(([optionID, choiceID]) =>
        current.get(optionID) !== choiceID && expected.get(optionID) === choiceID);
      for (const {optionID, alternate} of selected) updates.push([optionID, alternate]);
      for (const [optionID, choiceID] of updates) {
        if (readChoices().some(c => c.optionID === optionID && c.choiceID === choiceID)) continue;
        ctx.update_choice_for_option(optionID, choiceID);
        // Texture and geoset updates can outlive the selection event.
        await sleep(5000);
        await wait_for('native customization settled', () => !state.chrModelLoading && !state.isBusy, 180000, 500);
        await sleep(5000);
      }
      const choices = readChoices();
      const actual = new Map(choices.map(c => [c.optionID, c.choiceID]));
      const differences = [...new Set([...expected.keys(), ...actual.keys()])]
        .filter(optionID => expected.get(optionID) !== actual.get(optionID))
        .map(optionID => ({optionID, expected:expected.get(optionID) ?? null, actual:actual.get(optionID) ?? null}));
      log('Native export selection:', JSON.stringify({sourceBuild:result.build,race:race.id,body:body.id,id,selected,choices,differences}));
      if (differences.length || actual.size !== choices.length) {
        customization.unavailable.push({id, choices, differences});
        saveMetadata();
        continue;
      }
      await exportVariant(id, name, choices);
    }
    if (request?.requireAlternate && !customization.exports.some(record => record.id === 'variant-1')) {
      throw new Error('Required native alternate could not be exported for ' + body.label);
    }
  }
  }
};
