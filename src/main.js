import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createScene, disposeModel } from './scene.js';
import { PreviousLook, decodedBytes, LOOK_BUDGET } from './decoded-look.js';
import { AnimationPlayer } from './animation.js';
import { EffectClock, freezeAll } from './effect-clock.js';
import { bindMaterialEffects } from './material-effects.js';
import { PhotoResolutionError, renderPng, savePng, screenshotName, recordShowcase, createVideoSurface } from './export.js';
import { ASPECT_RATIOS, captureDimensions, photoDimensions, supportsPhoto } from './capture-config.js';
import { saveSettings, restoreSettings } from './settings.js';
import { isNpcEntry, mergeCatalog } from './catalog.js';
import { createNpcBrowser } from './npc-browser.js';
import { indexAppearances, resolveAppearance } from './appearance-resolution.js';
import { restoreCustomization, serializeCustomization, selectCustomization } from './customization.js';
import { readPresets, savePreset } from './character-presets.js';
import { initOutfitLibrary } from './outfit-library.js';
import { characterCatalogUrl, fetchModel, installOfflineCharacter, loadCharacterCatalog, matchesOfflineCharacter, parseManifest, offlineKey, readOfflineCharacters } from './assets.js';
import { BACKDROPS, makeBackdrop } from './studio-background.js';
import {EquipmentRenderer,garmentGuard} from './equipment-renderer.js';
import {itemSources,loadEquipmentCatalog} from './item-provider.js';
import {parseEquipmentAssets,snapshotEquipment,equipmentForOutfit} from './equipment-assets.js';
import equipmentManifest from '../public/assets/equipment-assets.json';
import initialManifest from '../public/assets/manifest.json';

const $ = id => document.getElementById(id);
const status = message => { $('status').textContent = message; };
const focusButton = $('focus-detail');
const photoSelect = $('res');
const failedPhotos = new Set();
const offlineStatus = $('offline-character-status');
const offlineInstall = $('offline-character-install');
let installed = new Map();
const picker = $('installed-body');
const selectedPack = () => {
  const race = selectedRace();
  return race && installed.get(offlineKey(race,{id:$('body').value}));
};
function presetPack(entry) {
  if (!entry) return;
  if (entry.raceId) return installed.get(offlineKey({source:entry.source,id:entry.raceId},{id:entry.bodyId}));
  const matches = [...installed.values()].filter(pack=>pack.race.source===entry.source &&
    pack.race.bodies[0].customization?.race===entry.race && pack.race.bodies[0].customization?.body===entry.body);
  return matches.find(pack=>pack.look?.preset.id===entry.id) ?? (matches.length===1 ? matches[0] : undefined);
}
function updatePicker() {
  $('installed-label').hidden = !installed.size;
  picker.replaceChildren(new Option('Choose an installed body',''));
  for (const [key,{race,look}] of installed) {
    picker.add(new Option([race.source,race.name,race.bodies[0].name,look?.preset.name].filter(Boolean).join(' · '),key));
  }
}
let installingCharacter = false;
let catalogProvider = '';
const view = createScene($('stage'));
const loader = new GLTFLoader();
const garmentLoader = new GLTFLoader().register(garmentGuard);
// The profiling candidate keeps one parser with the displayed model and
// decodes only the default clip eagerly. The standard loader remains available.
let deferredAnimationLoader;
function deferAnimationLoader() {
  deferredAnimationLoader ??= new GLTFLoader().register(parser => ({
    name:'ACS_deferred_animations',
    beforeRoot() {
      const getDependencies = parser.getDependencies.bind(parser);
      parser.getDependencies = type => type === 'animation'
        ? Promise.all(parser.json.animations?.length ? [parser.getDependency('animation',0)] : [])
        : getDependencies(type);
    },
  }));
  return deferredAnimationLoader;
}
let loadDeferredClip = null;
let clipSelection = 0;

const files = [];
let model = null;
const previousLook = new PreviousLook(disposeModel);
let activeLook = null;
function lookBudget() {
  const heap = performance.memory;
  if (document.hidden || navigator.deviceMemory <= 2 ||
      (heap && heap.usedJSHeapSize > heap.jsHeapSizeLimit * 0.7)) return 0;
  return navigator.deviceMemory < 4 ? LOOK_BUDGET / 2 : LOOK_BUDGET;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) previousLook.clear();
});
window.addEventListener('pagehide', () => previousLook.clear());
let displayedPlayable = null;
let framedBody = null;
let modelName = '';
let player = null;
const effectClock = new EffectClock();
let materialEffects = null;
let current = -1;
let activeWorkspace = 'appearance';
let requestId = 0;
let restoreRequest = null;
let exporting = false;
let stopRecording = null;
let recordingBusy = false;
let videoSurface = null;
let recordingRenderError = null;
let catalog = mergeCatalog([]);
let pendingDownload = null;
const bundledEquipment = parseEquipmentAssets(equipmentManifest,new URL('./assets/equipment-assets.json',location.href).href);
let hostedEquipment = false;
let onlineEquipmentIndex = bundledEquipment;
let offlineEquipmentBody = null;
const savedLookStatus = $('saved-look-status');
const equipment = new EquipmentRenderer({
 index:bundledEquipment,
 load:async(asset,signal)=>{
  const options = {signal,sha256:asset.sha256,storedOnly:Boolean(offlineEquipmentBody)};
  if (hostedEquipment && !asset.sha256) {
   options.cacheStorage = null;
   options.fetcher = (url, init) => fetch(url,{...init,cache:'no-cache'});
  }
  const reader=asset.binding?garmentLoader:loader;
  return (await reader.parseAsync(await fetchModel(asset.url,options),'')).scene;
 },
 dispose:disposeModel,
 onStatus:({requested,ready,errors,available,visible,visibleReady})=>{
  const summary = requested ? ready+' / '+requested+' equipment assets ready'+(errors?' · '+errors+' attachment errors':'')+
    (available<requested?' · some provider assets unavailable':'') : 'No equipment selected';
  $('equipment-render-status').textContent = summary+
    (offlineEquipmentBody ? ' · '+visibleReady+' / '+visible+' visible gear ready offline' : '');
 }
});

function syncAnimation() {
  $('play').textContent = player?.playing ? 'Pause' : 'Play';
  $('play').disabled = $('reset').disabled = $('time').disabled = !player?.action;
  $('time').max = player?.duration || 1;
  $('time').value = player?.time || 0;
  $('freeze-motion').disabled = !player?.action && !materialEffects?.duration;
}

function syncEffects() {
  const duration = materialEffects?.duration;
  $('effect-play').textContent = duration && effectClock.playing ? 'Pause effects' : 'Play effects';
  $('effect-play').disabled = $('effect-time').disabled = !duration;
  $('effect-time').max = duration || 1;
  $('effect-time').value = effectClock.time;
}

function disposePreview(budget = 0) {
  displayedPlayable = null;
  framedBody = null;
  setDetailPicking(false);
  equipment.clear();
  player?.dispose();
  player = null;
  if (__ACS_ASSET_PROBE__) {
    loadDeferredClip = null;
    $('clip').removeAttribute('aria-busy');
  }
  materialEffects?.dispose();
  materialEffects = null;
  if (model) {
    view.scene.remove(model);
    if (activeLook) previousLook.release(activeLook,budget);
    else disposeModel(model);
    activeLook = null;
    model = null;
  }
}

function clearPreview(title) {
  ++requestId;
  pendingDownload?.abort();
  previousLook.clear();
  disposePreview();
  outfits.setMapping(equipment.index,null);
  $('empty-title').textContent = title;
  $('empty').hidden = false;
  $('clip').replaceChildren();
  $('effect-status').textContent = 'No animated textures available.';
  effectClock.seek(0);
  syncAnimation();
  syncEffects();
  syncCaptureAvailability();
  status('No model loaded');
}

function syncCaptureAvailability() {
  const unavailable = !model || (activeWorkspace === 'npc' && pendingDownload !== null);
  $('shot').disabled = unavailable || exporting || $('custom-aspect').validity.customError || photoSelect.selectedOptions[0]?.disabled === true;
  if (!recordingBusy) {
    $('record').disabled = unavailable || !view.renderer.domElement.captureStream || !globalThis.MediaRecorder;
  }
}

async function selectClip() {
  const activePlayer = player;
  const index = Number($('clip').value);
  if (__ACS_ASSET_PROBE__ && loadDeferredClip && index >= 0 && !activePlayer.clips[index]) {
    const selection = ++clipSelection;
    $('clip').setAttribute('aria-busy','true');
    activePlayer.select(-1, $('loop').checked);
    syncAnimation();
    try {
      const clip = await loadDeferredClip(index);
      if (activePlayer !== player || selection !== clipSelection) return;
      activePlayer.clips[index] = clip;
    } catch (error) {
      if (activePlayer !== player || selection !== clipSelection) return;
      $('clip').removeAttribute('aria-busy');
      status('Animation load failed: ' + error.message);
      return;
    }
  } else if (__ACS_ASSET_PROBE__) {
    ++clipSelection;
  }
  if (__ACS_ASSET_PROBE__) $('clip').removeAttribute('aria-busy');
  activePlayer?.select(index, $('loop').checked);
  syncAnimation();
}

let backdropKey = null;
function applySettings() {
  const id = $('backdrop').value;
  const color = BACKDROPS[id]?.color || $('bg').value;
  const transparent = $('transparent').checked;
  const key = JSON.stringify([id, color, transparent]);
  // Avoid rebuilding background textures when animation speed or light changes.
  if (key !== backdropKey) {
    view.setBackground(color, transparent, transparent ? null : makeBackdrop(id));
    backdropKey = key;
  }
  view.renderer.domElement.style.filter = $('grayscale').checked ? 'grayscale(1)' : '';
  view.setLight(Number($('light').value));
  player?.setLoop($('loop').checked);
}

// Keep the current character visible if a replacement fails to load.
async function loadModel(name, getBytes, index = -1, bodyKey = null, effects = null, onReady = null, request = ++requestId, deferAnimations = false, restore = null) {
  const reportLoad = __ACS_ASSET_PROBE__ ? globalThis.reportModelLoad : null;
  const startedAt = reportLoad && performance.now();
  pendingDownload?.abort();
  const controller = new AbortController();
  pendingDownload = controller;
  syncCaptureAvailability();
  if (request !== restoreRequest) status('Loading model...');
  try {
    const bytes = await getBytes(controller.signal);
    const bytesAt = reportLoad && performance.now();
    const deferClips = __ACS_ASSET_PROBE__ && deferAnimations && bytes.byteLength <= 128 * 1024 * 1024;
    if (request !== requestId || controller.signal.aborted) return;
    // Only explicit restores of self-contained, digest-verified models participate.
    // Always read and hash the bytes first, including on an offline cache hit.
    const digest = restore?.digest;
    const reuse = digest && !effects && bytes.byteLength <= 128 * 1024 * 1024 &&
      !(__ACS_ASSET_PROBE__ && globalThis.disableLookReuse);
    const cached = previousLook.take(reuse && lookBudget() ? digest : null);
    const gltf = cached ?? await (__ACS_ASSET_PROBE__ && deferClips ? deferAnimationLoader() : loader).parseAsync(bytes, '');
    const parsedAt = reportLoad && performance.now();
    // Ignore stale imports when the user selects another model mid-load.
    if (request !== requestId) {
      disposeModel(gltf.scene);
      return;
    }
    const preserveFraming = model && bodyKey !== null && bodyKey === framedBody;
    const nextEffects = bindMaterialEffects(gltf, effects);
    const budget = reuse ? lookBudget() : 0;
    disposePreview(budget);
    model = gltf.scene;
    // Keep only resources needed by the next mixer. Retaining the parser also
    // retains the decoded document, dependency cache and original buffers.
    let decodedCost = cached?.cost ?? 0;
    if (budget) {
      const {images = [],buffers = []} = gltf.parser?.json ?? {};
      const embedded = resource => !resource.uri || resource.uri.startsWith('data:');
      if (cached) activeLook = cached;
      else if (images.every(embedded) && buffers.every(embedded)) {
        decodedCost = decodedBytes(model,gltf.animations);
        if (decodedCost <= budget) activeLook = {scene:model,animations:gltf.animations,digest,cost:decodedCost};
      }
    }
    // GLTFLoader can allocate materials in a different order as textures finish.
    // Keep opaque depth ties stable across reloads while retaining transparent depth sorting.
    let opaqueOrder = 0;
    model.traverse(mesh => {
      if (!mesh.isMesh || mesh.renderOrder !== 0) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (materials.every(material => !material.transparent && !(material.transmission > 0))) {
        mesh.renderOrder = ++opaqueOrder;
      }
    });
    modelName = name;
    materialEffects = nextEffects;
    effectClock.seek(0);
    materialEffects?.apply(0);
    const unavailable = materialEffects?.unavailable ?? 0;
    $('effect-status').textContent = unavailable
      ? `${unavailable} effect ${unavailable === 1 ? 'track has' : 'tracks have'} no matching texture.`
      : materialEffects?.duration ? '' : 'No animated textures available.';
    syncEffects();
    view.scene.add(model);
    player = new AnimationPlayer(model, gltf.animations, syncAnimation);
    const clips = __ACS_ASSET_PROBE__ && deferClips ? gltf.parser.json.animations ?? [] : gltf.animations;
    if (__ACS_ASSET_PROBE__ && deferClips) loadDeferredClip = index => gltf.parser.getDependency('animation',index);

    if (activeWorkspace !== 'npc') {
      current = index;
      $('variants').value = String(index);
    }
    $('clip').replaceChildren(...clips.map(
      (clip, i) => new Option(clip.name || (__ACS_ASSET_PROBE__ && deferClips ? 'animation_' + i : 'Animation ' + (i + 1)), i)
    ));
    if (!clips.length) $('clip').add(new Option('No animations', '-1'));
    $('empty').hidden = true;
    // A saved composition already has its fit and pose. Avoid binding a
    // throwaway animation and measuring skinned bounds just to overwrite both.
    if (!restore?.camera || !restore.pose) selectClip();
    framedBody = bodyKey;
    if (!preserveFraming && !restore?.camera) view.frame(model);
    status(name + ' · ' + clips.length + ' animations');
    onReady?.();
    if (activeWorkspace !== 'npc') equipment.setCharacter(model, bodyKey);
    outfits.setMapping(equipment.index,framedBody);
    reportLoad?.({startedAt, bytesAt, parsedAt, readyAt:performance.now(), deferredAnimations:deferClips,
      reused:!!cached,decodedCost,budget,idleCost:previousLook.entry?.cost ?? 0});
    return true;
  } catch (error) {
    if (request !== requestId) return;
    $('variants').value = String(current);
    status('Model load failed: ' + error.message);
    return false;
  } finally {
    if (pendingDownload === controller) {
      pendingDownload = null;
      syncCaptureAvailability();
    }
  }
}

function load(index) {
  const file = files[index];
  if (file) return loadModel(file.name, () => file.arrayBuffer(), index);
}

$('file').addEventListener('change', () => {
  const file = $('file').files[0];
  if (!file) return;
  files.push(file);
  $('variants').add(new Option(file.name, files.length - 1));
  load(files.length - 1);
  $('file').value = '';
});
$('variants').onchange = () => load(Number($('variants').value));
$('clip').onchange = selectClip;
$('reset').onclick = selectClip;
$('play').onclick = () => { player?.toggle(); syncAnimation(); };
$('time').oninput = () => { player?.seek(Number($('time').value)); syncAnimation(); };
$('effect-play').onclick = () => {
  effectClock.setPlaying(!effectClock.playing);
  syncEffects();
};
$('effect-time').oninput = () => {
  effectClock.setPlaying(false);
  materialEffects?.apply(effectClock.seek(Number($('effect-time').value)));
  syncEffects();
};
$('freeze-motion').onclick = () => {
  freezeAll(player, effectClock);
  syncAnimation();
  syncEffects();
};
$('loop').onchange = applySettings;
$('backdrop').onchange = applySettings;
$('grayscale').onchange = applySettings;
$('bg').oninput = () => { $('backdrop').value = 'custom'; applySettings(); };
$('transparent').onchange = applySettings;
$('light').oninput = applySettings;
function resetView() {
  $('spin').value = '0';
  setDetailPicking(false);
  view.resetView(model);
}
$('camera').onclick = resetView;
$('view-reset').onclick = resetView;
function setDetailPicking(active) {
  focusButton.setAttribute('aria-pressed',String(active));
  view.controls.enabled = !active;
  view.renderer.domElement.classList.toggle('picking-detail',active);
}
focusButton.onclick = () => {
  if (!model) return;
  const picking = focusButton.getAttribute('aria-pressed') !== 'true';
  setDetailPicking(picking);
  if (picking) status('Pick a visible detail in the preview.');
};
view.renderer.domElement.addEventListener('click',event => {
  if (!model || focusButton.getAttribute('aria-pressed') !== 'true') return;
  $('spin').value = '0';
  view.setSpin(0);
  if (!view.focus(model,event.clientX,event.clientY)) {
    status('Pick a visible surface in the preview.');
    return;
  }
  setDetailPicking(false);
  status('Detail focused. Zoom or orbit around it.');
});
window.addEventListener('keydown',event => {
  if (event.key === 'Escape') setDetailPicking(false);
});
$('spin').onchange = () => view.setSpin(Number($('spin').value));
$('drag-mode').onclick = () => {
  const pan = $('drag-mode').getAttribute('aria-pressed') !== 'true';
  $('drag-mode').setAttribute('aria-pressed', String(pan));
  $('drag-mode').textContent = pan ? 'Pan' : 'Rotate';
  view.setDragMode(pan ? 'pan' : 'rotate');
};
function finishRecording() {
  videoSurface?.dispose();
  videoSurface = null;
  recordingRenderError = null;
  $('video-res').disabled = $('record-duration').disabled = false;
  setRecordingControls(false);
  stopRecording = null;
  recordingBusy = false;
  $('record').textContent = 'Record showcase';
  syncCaptureAvailability();
}
function setRecordingControls(disabled) {
  for (const id of ['capture-aspect', 'custom-aspect', 'flip-aspect', 'mode-editor', 'mode-appearance', 'mode-npc', 'npc-picker']) {
    $(id).disabled = disabled;
  }
}
const captureName = () => activeWorkspace === 'npc' ? modelName : $('name').value;
$('record').onclick = () => {
  if (stopRecording) {
    stopRecording();
    stopRecording = null;
    $('record').disabled = true;
    return;
  }
  if (!model || recordingBusy) return;
  try {
    const preset = captureDimensions(captureRatio(),Number($('video-res').value));
    const outputName = screenshotName(captureName(), preset.width, preset.height);
    videoSurface = createVideoSurface(view.scene, view.camera, preset, $('grayscale').checked);
    recordingRenderError = null;
    stopRecording = recordShowcase(videoSurface.canvas, Number($('record-duration').value), async (blob, extension) => {
      videoSurface?.dispose();
      videoSurface = null;
      try {
        if (recordingRenderError) throw recordingRenderError;
        const name = outputName.replace(/\.png$/, '.' + extension);
        await savePng(blob, name);
        status('Showcase video saved.');
      } catch (error) { status('Video export failed: ' + error.message); }
      finally { finishRecording(); }
    }, error => { finishRecording(); status(error.message); }, preset.bitrate);
    $('video-res').disabled = $('record-duration').disabled = true;
    setRecordingControls(true);
    recordingBusy = true;
    $('record').textContent = 'Stop recording';
    status('Recording showcase...');
  } catch (error) { finishRecording(); status(error.message); }
};
$('zoom-in').onclick = () => view.zoomBy(0.8);
$('zoom-out').onclick = () => view.zoomBy(1.25);
$('move-up').onclick = () => view.panBy(0,-1);
$('move-down').onclick = () => view.panBy(0,1);
$('move-left').onclick = () => view.panBy(1,0);
$('move-right').onclick = () => view.panBy(-1,0);

$('shot').onclick = async () => {
  if (!model || exporting) return;
  exporting = true;
  $('shot').disabled = true;
  let size;
  try {
    size = photoDimensions(captureRatio(),Number(photoSelect.value));
    const {width,height} = size;
    const name = screenshotName(captureName(), width, height);
    const blob = await renderPng(view.scene, view.camera, width, height, $('grayscale').checked);
    await savePng(blob, name);
    status('PNG generated: ' + width + ' × ' + height);
  } catch (error) {
    if (error instanceof PhotoResolutionError && size) {
      failedPhotos.add(photoKey(size));
      updateComposition();
      const available = !photoSelect.selectedOptions[0]?.disabled;
      status(error.message + (available ? ' A smaller photo size is selected. Export again to use it.' : ' No photo size is available.'));
    } else {
      status('Export failed: ' + error.message);
    }
  } finally {
    exporting = false;
    syncCaptureAvailability();
  }
};

$('save').onclick = () => {
  try {
    saveSettings($);
    status('Preferences saved; model files are not stored.');
  } catch (error) { status(error.message); }
};
$('restore').onclick = () => {
  try {
    if (!restoreSettings($)) return status('No saved preferences.');
    applySettings();
    updateComposition();
    status('Preferences restored.');
  } catch (error) { status(error.message); }
};


/** Catalog entries are visible even when the asset provider has no model yet. */
function populateRaceOptions(characters=catalog.filter(entry=>!isNpcEntry(entry)),selector=$('race')) {
  selector.replaceChildren();
  for (const race of characters) {
    let group = [...selector.children].find(node => node.label === race.group);
    if (!group) {
      group = document.createElement('optgroup');
      group.label = race.group;
      selector.append(group);
    }
    group.append(new Option(race.name + (race.bodies.length ? '' : ' — unavailable'), race.id));
  }
}
function populateRaces(preferredRace, preferredBody) {
  const characters = catalog.filter(entry => !isNpcEntry(entry));
  const selector = $('race');
  const previous = preferredRace ?? selector.value;
  const previousBody = preferredBody ?? $('body').value;
  const previousAppearance = $('appearance').value;
  populateRaceOptions(characters,selector);
  selector.value = characters.some(race => race.id === previous && race.bodies.length) ? previous :
    (characters.find(race => race.bodies.length) || characters[0]).id;
  if (selector.value === previous) selectRace(previousBody, previousAppearance);
  else selectRace();
}

function selectedRace() {
  return catalog.find(race => race.id === $('race').value);
}

function selectRace(preferredBody, preferredAppearance) {
  const race = selectedRace();
  populateBodies(race, preferredBody);
  selectBody(preferredAppearance);
}
function populateBodies(race, preferredBody) {
  $('body').replaceChildren(...(race?.bodies || []).map(body => new Option(body.name, body.id)));
  if (race?.bodies.some(body => body.id === preferredBody)) $('body').value = preferredBody;
  $('body').disabled = !race?.bodies.length;
}

let nativeSelection = new Map();
function showNativeOptions(body, appearance) {
  const panel = $('native-customization');
  const container = $('native-options');
  container.replaceChildren();
  panel.hidden = !body?.customization;
  if (!body?.customization) return;
  const schema = body.customization;
  nativeSelection = restoreCustomization(schema, appearance?.customization ?? []);
  for (const option of schema.options.values()) {
    const label = document.createElement('label');
    label.textContent = option.label || 'Option ' + option.id;
    const select = document.createElement('select');
    select.dataset.optionId = String(option.id);
    select.add(new Option('Not selected', ''));
    for (const choice of option.choices.values()) select.add(new Option(choice.label || 'Choice ' + choice.id, String(choice.id)));
    select.value = String(nativeSelection.get(option.id) ?? '');
    select.options[0].disabled = true;
    select.onchange = () => {
      nativeSelection = selectCustomization(schema,nativeSelection,option.id,Number(select.value));
      applyNativeSelection(body);
    };
    const stepper = document.createElement('div');
    stepper.className = 'native-stepper';
    const arrow = (direction) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = direction < 0 ? '‹' : '›';
      button.setAttribute('aria-label',(direction < 0 ? 'Previous ' : 'Next ') + (option.label || 'choice'));
      button.disabled = option.choices.size === 0;
      button.onclick = () => {
        const choices = [...option.choices.keys()];
        const index = choices.indexOf(nativeSelection.get(option.id));
        const next = index < 0 ? (direction < 0 ? choices.length-1 : 0) : (index+direction+choices.length)%choices.length;
        nativeSelection = selectCustomization(schema,nativeSelection,option.id,choices[next]);
        applyNativeSelection(body);
      };
      return button;
    };
    stepper.append(arrow(-1),select,arrow(1));
    label.append(stepper);
    container.append(label);
  }
  $('native-status').textContent = 'Only exported combinations can currently be rendered.';
  $('native-reset').onclick = () => {
    nativeSelection = new Map(schema.defaults);
    applyNativeSelection(body);
  };
}
function applyNativeSelection(body) {
  const result = resolveAppearance(body.customization,indexAppearances(body.customization,body.appearances),serializeCustomization(nativeSelection));
  for (const select of $('native-options').querySelectorAll('select')) {
    select.value = String(nativeSelection.get(Number(select.dataset.optionId)) ?? '');
  }
  if (!result.appearance) {
    ++requestId;
    pendingDownload?.abort();
    $('appearance').value = '';
    $('native-status').textContent = 'This combination has not been exported. Previous rendered model retained.';
    status('Requested customization unavailable — previous model retained.');
    return;
  }
  $('appearance').value = result.appearance.id;
  selectAppearance();
}
function selectBody(preferredAppearance) {
  const body = selectedRace()?.bodies.find(body => body.id === $('body').value);
  populateAppearances(body, preferredAppearance);
  selectAppearance();
}
function populateAppearances(body, preferredAppearance) {
  $('appearance').replaceChildren(...(body?.appearances || []).map(appearance => new Option(appearance.name, appearance.id)));
  if (body?.appearances.some(appearance => appearance.id === preferredAppearance)) $('appearance').value = preferredAppearance;
  $('appearance').disabled = !body?.appearances.length;
  syncOfflineCharacter();
}
function selectAppearance() {
  const race = selectedRace();
  const body = race?.bodies.find(body => body.id === $('body').value);
  const appearance = body?.appearances.find(item => item.id === $('appearance').value);
  showNativeOptions(body, appearance);
  if (activeWorkspace === 'npc') return;
  if (!appearance) {
    ++requestId;
    pendingDownload?.abort();
    $('asset-status').textContent = 'No asset available for ' + (race?.name || 'this race') + '.';
    status(model ? 'Previous model shown — selected race unavailable.' : 'No model available for selected race.');
    return;
  }
  $('asset-status').textContent = 'Automatic model loading enabled.';
  loadPlayable(race, body, appearance);
}
function nativeChoices(body, appearance) {
  return body.customization
    ? serializeCustomization(restoreCustomization(body.customization, appearance.customization))
    : [];
}
function loadPlayable(race, body, appearance, onReady, request, preset) {
  const pack = installed.get(offlineKey(race,body));
  const storedOnly = matchesOfflineCharacter(pack, race, body) || localBodies.has(body);
  return loadModel(race.name + ' · ' + body.name + ' · ' + appearance.name,
    async signal => {
      try {
        return await fetchModel(appearance.url, { signal, sha256: appearance.sha256, storedOnly });
      } catch (error) {
        if (storedOnly && !signal.aborted) void recheckOfflineCharacter();
        throw error;
      }
    }, -1, race.id+':'+body.id, appearance.effects, () => {
      displayedPlayable = {source:race.source, raceId:race.id, bodyId:body.id,
        appearanceId:appearance.id, customization:nativeChoices(body, appearance)};
      if (offlineEquipmentBody && offlineKey(race,body) !== offlineEquipmentBody) useLookEquipment(null);
      onReady?.();
    }, request, request === undefined && __ACS_ASSET_PROBE__ && storedOnly && globalThis.deferOfflineAnimations === true,
    preset ? {digest:appearance.sha256,camera:preset.camera,pose:preset.pose} : null);
}

$('race').onchange = () => selectRace();
$('body').onchange = () => selectBody();
$('appearance').onchange = selectAppearance;
populateRaces();

const npcBrowser = createNpcBrowser($, variant => {
  if (!variant) {
    clearPreview('Choose an NPC or pet model');
    return;
  }
  const { appearance } = variant;
  loadModel(variant.name, signal => fetchModel(appearance.url, { signal, sha256: appearance.sha256 }),
    -1, null, appearance.effects);
});

function syncOfflineCharacter() {
  const race = selectedRace();
  const body = race?.bodies.find(item => item.id === $('body').value);
  const supported = Boolean(globalThis.caches && body?.appearances.every(item => item.sha256));
  const installedCharacter = selectedPack();
  const ready = matchesOfflineCharacter(installedCharacter, race, body);
  picker.value = ready ? offlineKey(race,body) : '';
  offlineInstall.textContent = installedCharacter?.look ? 'Replace installed look with body only' : 'Install for offline use';
  offlineInstall.disabled = installingCharacter || ready || !supported;
  syncSavedLook();
  if (installingCharacter) return;
  offlineStatus.textContent = ready
    ? 'Ready offline · ' + (installedCharacter.modelBytes + installedCharacter.metadataBytes).toLocaleString() + ' bytes stored for '+body.name+' (includes shared files)'
    : supported ? 'Install all exported appearances for this body.'
      : body ? 'Offline installation requires local storage and verified model hashes.' : '';
}

async function recheckOfflineCharacter() {
  if (!installed.size || installingCharacter) return;
  const previous = installed;
  const current = await readOfflineCharacters();
  if (installed !== previous || installingCharacter) return;
  const lost = selectedPack();
  installed = current;
  updatePicker();
  syncOfflineCharacter();
  if (lost && !selectedPack()) offlineStatus.textContent = 'Installed files are missing. Reinstall this character pack.';
}
window.addEventListener('focus', recheckOfflineCharacter);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void recheckOfflineCharacter();
});

async function installCharacter(race,body,look) {
  if (installingCharacter) return;
  const progress = look ? savedLookStatus : offlineStatus;
  const provider = localBodies.has(body) ? installed.get(offlineKey(race,body))?.catalogUrl : catalogProvider;
  installingCharacter = true;
  offlineInstall.disabled = true;
  syncSavedLook();
  progress.textContent = 'Preparing offline installation…';
  let failure;
  try {
    const pack = await installOfflineCharacter(race, body, {
      catalogUrl: provider, look, equipmentIndex:look && equipmentForInstall(race.id+':'+body.id,look),
      onProgress: ({completed, total}) => {
        progress.textContent = `Installing ${race.name} · ${body.name} (${completed}/${total} model files)…`;
      },
    });
    const key = offlineKey(race,body);
    installed = new Map(installed);
    installed.delete(key);
    installed.set(key,pack);
    updatePicker();
  } catch (error) {
    failure = error;
  } finally {
    installingCharacter = false;
    syncOfflineCharacter();
    if (failure) progress.textContent = 'Could not install: ' + failure.message +
      (look && presetPack(look)?.look ? ' Previous installed look is still available.' : '');
  }
}
offlineInstall.onclick = () => {
  const race = selectedRace();
  return installCharacter(race,race?.bodies.find(item=>item.id===$('body').value));
};

const catalogUrlKey = 'acs-character-catalog-url-v1';
const catalogInput = $('character-catalog-url');
const catalogStatus = $('character-catalog-status');
let bundledEntries = [];
const localBodies = new WeakSet();
function localCatalog(preferred) {
  const byId = new Map();
  // Catalog race IDs are unique. A colliding source remains reachable via the picker.
  for (const {race} of [...installed.values(),preferred]) {
    const prior = byId.get(race.id);
    const bundled = bundledEntries.find(entry=>entry.id===race.id && entry.source===race.source);
    const bodies = prior?.source === race.source ? prior.bodies : new Map(bundled?.bodies.map(b=>[b.id,b]));
    const body = race.bodies[0];
    localBodies.add(body);
    bodies.set(body.id,body);
    byId.set(race.id,{...race,bodies});
  }
  return mergeCatalog([...bundledEntries,...Array.from(byId.values(),race=>({...race,bodies:[...race.bodies.values()]}))]);
}
picker.onchange = () => {
  const pack = installed.get(picker.value);
  if (!pack) return;
  catalog = localCatalog(pack);
  populateRaces(pack.race.id,pack.race.bodies[0].id);
};

function applyCatalog(entries = []) {
  catalog = mergeCatalog([...bundledEntries, ...entries]);
  populateRaces();
  npcBrowser.setCatalog(catalog, activeWorkspace === 'npc');
}

async function updateCharacterCatalog() {
  $('character-catalog-load').disabled = $('character-catalog-reset').disabled = catalogInput.disabled = true;
  catalogStatus.textContent = 'Loading character catalog…';
  try {
    const url = characterCatalogUrl(catalogInput.value.trim());
    const { entries, cached } = await loadCharacterCatalog(url);
    catalogProvider = url;
    applyCatalog(entries);
    catalogInput.value = url;
    catalogStatus.textContent = cached ? 'Using the last saved copy of this catalog.' : 'Character catalog loaded.';
    try { localStorage.setItem(catalogUrlKey, url); } catch { /* The catalog still works for this session. */ }
  } catch (error) {
    catalogStatus.textContent = 'Could not load catalog: ' + error.message;
  } finally {
    $('character-catalog-load').disabled = $('character-catalog-reset').disabled = catalogInput.disabled = false;
  }
}

$('character-catalog-form').onsubmit = event => {
  event.preventDefault();
  updateCharacterCatalog();
};
$('character-catalog-reset').onclick = () => {
  try { localStorage.removeItem(catalogUrlKey); } catch { /* The bundled catalog is still available. */ }
  catalogInput.value = '';
  catalogProvider = '';
  applyCatalog();
  catalogStatus.textContent = 'Using the bundled catalog.';
};

async function restoreCharacterCatalog() {
  // Vite embeds the initial manifest so Electron file:// does not require fetch.
  try {
    bundledEntries = parseManifest(initialManifest, new URL('./assets/manifest.json', location.href).href);
  } catch (error) {
    $('asset-status').textContent = error.message;
  }
  try { catalogInput.value = localStorage.getItem(catalogUrlKey) ?? ''; } catch { /* Optional preference. */ }
  $('character-catalog-load').disabled = $('character-catalog-reset').disabled = catalogInput.disabled = true;
  installed = await readOfflineCharacters();
  updatePicker();
  const installedCharacter = [...installed.values()].at(-1);
  $('character-catalog-load').disabled = $('character-catalog-reset').disabled = catalogInput.disabled = false;
  if (!installedCharacter) {
    applyCatalog();
    if (catalogInput.value) void updateCharacterCatalog();
    return;
  }
  const {race, catalogUrl} = installedCharacter;
  catalogProvider = catalogUrl;
  if (!catalogInput.value) catalogInput.value = catalogUrl;
  catalog = localCatalog(installedCharacter);
  npcBrowser.setCatalog(catalog, activeWorkspace === 'npc');
  // Select the installed body before loading; the provider is optional until manually refreshed.
  populateRaces(race.id, race.bodies[0].id);
  catalogStatus.textContent = 'Using the installed character pack. Load a catalog to refresh from its provider.';
}
const characterCatalogRestored = restoreCharacterCatalog();

const outfits = initOutfitLibrary($,outfit=>equipment.setOutfit(outfit));
const savedCharacters = $('character-library');
const characterStatus = message => { $('character-status').textContent = message; };
function savedSelectionChanged() {
  if (restoreRequest === requestId) {
    ++requestId;
    pendingDownload?.abort();
  }
  $('character-load').disabled = !savedCharacters.value;
  syncSavedLook();
  characterStatus('');
}
function selectedPreset() {
  return readPresets().find(p=>p.id === savedCharacters.value);
}
function exactInstalledLook(entry) {
  const look = presetPack(entry)?.look;
  return look && JSON.stringify(look.preset) === JSON.stringify(entry) ? look : null;
}
function equipmentForInstall(bodyKey,entry) {
  return equipmentForOutfit(bodyKey,entry.outfit,onlineEquipmentIndex,presetPack(entry)?.look?.index,
    {repair:Boolean(exactInstalledLook(entry))});
}
function canInstallLook(entry) {
  if (!entry || !globalThis.caches || installingCharacter) return false;
  const look = exactInstalledLook(entry);
  if (!look) return true;
  const {race} = presetPack(entry);
  const bodyKey = race.id+':'+race.bodies[0].id;
  const {slots} = snapshotEquipment(equipmentForInstall(bodyKey,entry),bodyKey,entry.outfit);
  return look.slots.some(saved=>saved.status !== 'stored' &&
    slots.some(slot=>slot.slot===saved.slot && slot.status === 'stored'));
}
function syncSavedLook() {
  const installedCharacter = selectedPack();
  $('saved-look-restore').disabled = installingCharacter || !installedCharacter?.look;
  let entry;
  try { entry = selectedPreset(); } catch { /* The preset library reports validation errors separately. */ }
  $('saved-look-install').disabled = !canInstallLook(entry);
  const old = presetPack(entry)?.look;
  $('saved-look-install').textContent = old && !exactInstalledLook(entry)
    ? 'Replace installed look “'+old.preset.name+'”' : 'Install saved look offline';
  if (installingCharacter) return;
  const look = installedCharacter?.look;
  if (!look) {
    savedLookStatus.textContent = entry ? 'Install this saved character with its gear and pose.' : '';
    return;
  }
  const visible = look.slots.filter(slot=>slot.visible);
  const ready = visible.filter(slot=>slot.status==='stored').length;
  const missing = look.slots.filter(slot=>slot.status!=='stored').map(slot=>slot.slot+' ('+slot.status+')');
  savedLookStatus.textContent = 'Installed: '+look.preset.name+' · '+ready+' / '+visible.length+' visible gear files stored' +
    (missing.length ? ' · '+missing.join(', ') : '');
}
$('saved-look-install').onclick = () => {
  try {
    const entry = selectedPreset();
    if (!canInstallLook(entry)) return;
    const {race,body} = resolvePlayable(entry);
    return installCharacter(race,body,entry);
  } catch (error) { savedLookStatus.textContent = error.message; }
};
function refreshCharacters(selected = '') {
  savedCharacters.replaceChildren(new Option('Choose a character', ''));
  for (const entry of readPresets()) savedCharacters.add(new Option(entry.name, entry.id));
  savedCharacters.value = selected;
  savedSelectionChanged();
}
try { refreshCharacters(); } catch (error) { characterStatus(error.message); }
savedCharacters.onchange = savedSelectionChanged;
$('character-save').onclick = () => {
  try {
    if (!displayedPlayable || activeWorkspace === 'npc') throw new Error('Load a playable appearance first.');
    const name = $('name').value.trim();
    if (!name) throw new Error('Enter a character name.');
    const existing = readPresets().find(p => p.name === name);
    if (existing && !confirm('Replace the saved character "'+name+'"?')) return;
    const id = existing?.id ?? crypto.randomUUID();
    savePreset({...displayedPlayable, id, name, outfit:outfits.readDraft(),camera:view.saveComposition(),
      pose:{clip:player?.action ? $('clip').selectedOptions[0].textContent : null,
        time:player?.time ?? 0,effectTime:effectClock.time}});
    refreshCharacters(id);
    characterStatus('Character saved locally.');
  } catch (error) { characterStatus(error.message); }
};
function resolvePlayable(entry, entries = catalog) {
  const matches = [];
  for (const race of entries) {
    if (isNpcEntry(race) || race.source !== entry.source || (entry.raceId && race.id !== entry.raceId)) continue;
    for (const body of race.bodies) {
      if (entry.bodyId ? body.id !== entry.bodyId :
          body.customization?.race !== entry.race || body.customization?.body !== entry.body) continue;
      for (const appearance of body.appearances) {
        if (entry.appearanceId && appearance.id !== entry.appearanceId) continue;
        const choices = entry.raceId ? entry.customization :
          serializeCustomization(restoreCustomization(body.customization, entry.customization));
        if (JSON.stringify(nativeChoices(body, appearance)) === JSON.stringify(choices)) matches.push({race,body,appearance});
      }
    }
  }
  if (matches.length !== 1) throw new Error('Saved appearance unavailable in the current catalog.');
  return matches[0];
}
function useLookEquipment(look) {
  offlineEquipmentBody = look ? offlineKey(presetPack(look.preset).race) : null;
  const index = look?.index ?? onlineEquipmentIndex;
  if (equipment.index !== index) equipment.setIndex(index);
  outfits.setMapping(index,framedBody);
}
function applySavedPose(pose) {
  if (!pose) return true;
  const matches = [...$('clip').options].filter(option=>option.textContent===pose.clip);
  const clip = matches.length === 1 ? matches[0] : null;
  $('clip').value = clip?.value ?? '-1';
  void selectClip();
  if (clip) player.seek(pose.time);
  effectClock.setPlaying(false);
  materialEffects?.apply(effectClock.seek(pose.effectTime));
  syncEffects();
  syncAnimation();
  return pose.clip === null || !!clip && player.time === pose.time;
}
async function restoreCharacter(entry, look) {
  if (!entry) return;
  const request = ++requestId;
  restoreRequest = request;
  pendingDownload?.abort();
  try {
    const {race,body,appearance} = resolvePlayable(entry,look ? [presetPack(entry).race] : catalog);
    if (!look) await outfits.verifyItems(entry.outfit.items);
    if (request !== requestId) return;
    const loaded = await loadPlayable(race, body, appearance, () => {
      if (look && !catalog.some(r=>r.id===race.id && r.source===race.source &&
        r.bodies.some(b=>matchesOfflineCharacter(presetPack(entry),r,b)))) {
        catalog = localCatalog(presetPack(entry));
        populateRaceOptions();
      }
      $('race').value = race.id;
      populateBodies(selectedRace(), body.id);
      populateAppearances(body, appearance.id);
      showNativeOptions(body, appearance);
      useLookEquipment(look);
      $('preview-hide-equipment').checked = false;
      equipment.setSuppressed(false);
      outfits.showDraft(entry.outfit);
      $('name').value = entry.name;
      const poseReady = applySavedPose(entry.pose);
      if (entry.camera) {
        $('spin').value = '0';
        view.restoreComposition(entry.camera);
      }
      characterStatus(!poseReady ? 'Character restored. Saved animation pose unavailable.'
        : look ? 'Installed look restored offline.' : 'Character restored.');
    }, request, entry);
    if (request === requestId && loaded === false) characterStatus('Saved model unavailable. '+$('status').textContent);
  } catch (error) {
    if (request === requestId) characterStatus(error.message);
  } finally {
    if (restoreRequest === request) restoreRequest = null;
  }
}
$('character-load').onclick = () => {
  try {
    const entry = selectedPreset();
    return restoreCharacter(entry,exactInstalledLook(entry));
  } catch (error) { characterStatus(error.message); }
};
$('saved-look-restore').onclick = () => {
  const look = selectedPack()?.look;
  return restoreCharacter(look?.preset,look);
};
const equipmentCatalogKey = 'acs-equipment-catalog-url-v1';
const equipmentCatalogInput = $('equipment-catalog-url');
const equipmentCatalogStatus = $('equipment-catalog-status');
let equipmentCatalogRequest;
function applyEquipmentCatalog(sources, attachments, hosted) {
  if (restoreRequest === requestId) savedSelectionChanged();
  hostedEquipment = hosted;
  onlineEquipmentIndex = attachments;
  outfits.setSources(sources);
  useLookEquipment(null);
  syncSavedLook();
}
async function refreshEquipmentCatalog() {
  equipmentCatalogRequest?.abort();
  const controller = new AbortController();
  equipmentCatalogRequest = controller;
  equipmentCatalogStatus.textContent = 'Loading equipment catalog…';
  try {
    const next = await loadEquipmentCatalog(equipmentCatalogInput.value.trim(),{signal:controller.signal});
    if (controller.signal.aborted) return;
    applyEquipmentCatalog(next.sources,next.equipment,true);
    equipmentCatalogInput.value = next.url;
    equipmentCatalogStatus.textContent = 'Equipment catalog loaded · '+next.revision;
    try { localStorage.setItem(equipmentCatalogKey,next.url); } catch { /* Optional preference. */ }
  } catch (error) {
    if (!controller.signal.aborted) equipmentCatalogStatus.textContent = 'Could not load catalog: '+error.message;
  }
}
$('equipment-catalog-form').onsubmit = event => {
  event.preventDefault();
  refreshEquipmentCatalog();
};
$('equipment-catalog-reset').onclick = () => {
  equipmentCatalogRequest?.abort();
  applyEquipmentCatalog(itemSources(),bundledEquipment,false);
  equipmentCatalogInput.value = '';
  equipmentCatalogStatus.textContent = 'Using the bundled equipment catalog.';
  try { localStorage.removeItem(equipmentCatalogKey); } catch { /* Optional preference. */ }
};
try { equipmentCatalogInput.value = localStorage.getItem(equipmentCatalogKey) ?? ''; } catch { /* Optional preference. */ }
void characterCatalogRestored.then(()=>{
  if (equipmentCatalogInput.value && !installed.size) return refreshEquipmentCatalog();
  if (equipmentCatalogInput.value) equipmentCatalogStatus.textContent = 'Load the equipment catalog to refresh from its provider.';
});

$('preview-hide-equipment').onchange=()=>equipment.setSuppressed($('preview-hide-equipment').checked);
const aspectSelect=$('capture-aspect');
for(const ratio of ASPECT_RATIOS) aspectSelect.add(new Option(ratio,ratio));
aspectSelect.add(new Option('Custom','custom'));
aspectSelect.value='16:9';
function captureRatio(){return aspectSelect.value==='custom'?$('custom-aspect').value.trim():aspectSelect.value;}
const photoKey = ({width,height}) => width+'x'+height;
function updateComposition(){
  $('custom-aspect-row').hidden=aspectSelect.value!=='custom';
  try {
    const ratio = captureRatio();
    const video = captureDimensions(ratio,Number($('video-res').value));
    const requested = Number(photoSelect.value);
    const sizes = new Map(Array.from(photoSelect.options,option => {
      const size = photoDimensions(ratio,Number(option.value));
      option.disabled = !supportsPhoto(size,view.limits) || failedPhotos.has(photoKey(size));
      return [option.value,size];
    }));
    const supported = Array.from(photoSelect.options).filter(option=>!option.disabled);
    if (photoSelect.selectedOptions[0]?.disabled) {
      const fallback = supported.filter(option=>Number(option.value)<=requested).at(-1) || supported[0];
      if (fallback) photoSelect.value = fallback.value;
    }
    const photo = sizes.get(photoSelect.value);
    $('photo-dimensions').textContent = supported.length
      ? photo.width+' × '+photo.height+' pixels'+(Number(photoSelect.value)!==requested?' · Available size selected':'')
      : 'This device cannot export photos at this ratio.';
    $('video-dimensions').textContent=video.width+' × '+video.height+' pixels';
    $('custom-aspect').setCustomValidity('');
    view.setCompositionAspect(document.body.classList.contains('studio-mode')?video.width/video.height:null);
  }catch(error){
    $('custom-aspect').setCustomValidity(error.message);
    $('photo-dimensions').textContent=$('video-dimensions').textContent=error.message;
  }
  $('composition-grid').hidden=!document.body.classList.contains('studio-mode')||!$('thirds').checked;
  syncCaptureAvailability();
}
for(const id of ['capture-aspect','custom-aspect','res','video-res','thirds']) $(id).addEventListener('change',updateComposition);
$('flip-aspect').onclick=()=>{
  const ratio=captureRatio().split(':').reverse().join(':');
  if(ASPECT_RATIOS.includes(ratio)) aspectSelect.value=ratio;
  else{aspectSelect.value='custom';$('custom-aspect').value=ratio;}
  updateComposition();
};
function switchWorkspace(mode) {
  const wasNpc = activeWorkspace === 'npc';
  const npc = mode === 'npc';
  const studio = mode === 'studio' || npc;
  const appearance = mode === 'appearance';
  activeWorkspace = mode;
  document.body.classList.toggle('appearance-mode',appearance);
  $('appearance-settings').hidden = !appearance;
  $('equipment-settings').hidden = mode !== 'equipment';
  $('npc-settings').hidden = !npc;
  $('mode-appearance').setAttribute('aria-pressed',String(appearance));
  document.body.classList.toggle('studio-mode',studio);
  document.body.classList.toggle('studio-controls-open', npc);
  $('mode-editor').setAttribute('aria-pressed',String(mode === 'equipment'));
  $('mode-studio').setAttribute('aria-pressed',String(mode === 'studio'));
  $('mode-npc').setAttribute('aria-pressed',String(npc));
  $('studio-actions').hidden = !studio;
  $('studio-controls').setAttribute('aria-expanded',String(npc));
  updateComposition();
  if (npc === wasNpc) return;
  clearPreview(npc ? 'Choose an NPC or pet model' : 'Choose a character race');
  if (npc) npcBrowser.open();
  else if (current >= 0) load(current);
  else selectAppearance();
}
$('mode-editor').onclick = () => switchWorkspace('equipment');
$('mode-appearance').onclick = () => switchWorkspace('appearance');
$('mode-studio').onclick = () => switchWorkspace('studio');
$('mode-npc').onclick = () => switchWorkspace('npc');
$('studio-controls').onclick = () => {
  const open = document.body.classList.toggle('studio-controls-open');
  $('studio-controls').setAttribute('aria-expanded',String(open));
};
$('studio-shot').onclick = () => $('shot').click();
$('studio-record').onclick = () => $('record').click();
const syncStudioActions = () => {
  $('studio-shot').disabled = $('shot').disabled;
  $('studio-record').disabled = $('record').disabled;
  $('studio-record').textContent = recordingBusy ? 'Stop' : 'Record';
};
const studioObserver = new MutationObserver(syncStudioActions);
for (const id of ['shot','record']) studioObserver.observe($(id),{attributes:true,attributeFilter:['disabled'],childList:true});
syncStudioActions();
updateComposition();
applySettings();
syncAnimation();
$('shot').disabled = true;

// Clamp time deltas after backgrounding the mobile app.
let previous = null;
view.renderer.setAnimationLoop(time => {
  const delta = previous === null ? 0 : Math.min((time - previous) / 1000, 0.1);
  previous = time;
  player?.update(delta, Number($('speed').value));
  if (player?.playing) $('time').value = player.time;
  if (materialEffects?.duration && effectClock.playing && delta > 0) {
    const time = effectClock.update(delta) % materialEffects.duration;
    effectClock.seek(time);
    materialEffects.apply(time);
    $('effect-time').value = time;
  }
  view.controls.update(delta);
  view.updateProjection();
  view.renderer.render(view.scene, view.camera);
  if (videoSurface && !recordingRenderError) {
    try { videoSurface.render(); }
    catch (error) { recordingRenderError = error; stopRecording?.(); }
  }
});
