import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createScene, disposeModel } from './scene.js';
import { AnimationPlayer } from './animation.js';
import { renderPng, savePng, screenshotName, recordShowcase, createVideoSurface } from './export.js';
import { ASPECT_RATIOS, captureDimensions } from './capture-config.js';
import { saveSettings, restoreSettings } from './settings.js';
import { mergeCatalog } from './catalog.js';
import { indexAppearances, resolveAppearance } from './appearance-resolution.js';
import { restoreCustomization, serializeCustomization, selectCustomization, customizationGroups } from './customization.js';
import { initOutfitLibrary } from './outfit-library.js';
import { fetchModel, parseManifest } from './assets.js';
import { BACKDROPS, makeBackdrop } from './studio-background.js';
import {EquipmentRenderer} from './equipment-renderer.js';
import {parseEquipmentAssets} from './equipment-assets.js';
import equipmentManifest from '../public/assets/equipment-assets.json';
import {LiveCustomization} from './live-customization.js';
import {categoryIcon} from './customization-icons.js';
import {loadProvider,cachedProvider} from './provider-bootstrap.js';
import providerConfig from '../public/assets/provider.json';
import initialManifest from '../public/assets/manifest.json';

const $ = id => document.getElementById(id);
const status = message => { $('status').textContent = message; };
const view = createScene($('stage'));
const loader = new GLTFLoader();
const files = [];
let model = null;
let player = null;
let current = -1;
let requestId = 0;
let exporting = false;
let stopRecording = null;
let recordingBusy = false;
let videoSurface = null;
let recordingRenderError = null;
let catalog = mergeCatalog([]);
let pendingDownload = null;
let liveAppearance=null,liveBody=null;
const equipment = new EquipmentRenderer({
 index:parseEquipmentAssets(equipmentManifest,new URL('./assets/equipment-assets.json',location.href).href),
 load:async(asset,signal)=>(await loader.parseAsync(await fetchModel(asset.url,{signal,sha256:asset.sha256}),'')).scene,
 dispose:disposeModel,
 onStatus:({requested,ready,errors,available})=>{$('equipment-render-status').textContent=requested?ready+' / '+requested+' equipment assets ready'+(errors?' · '+errors+' attachment errors':'')+(available<requested?' · some provider assets unavailable':''):'No equipment selected';}
});

function syncAnimation() {
  $('play').textContent = player?.playing ? 'Pause' : 'Play';
  $('play').disabled = $('reset').disabled = $('time').disabled = !player?.action;
  $('time').max = player?.duration || 1;
  $('time').value = player?.time || 0;
}

function selectClip() {
  player?.select(Number($('clip').value), $('loop').checked);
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
async function loadModel(name, getBytes, index = -1, bodyKey = null, dynamic = null) {
  const request = ++requestId;
  pendingDownload?.abort();
  const controller = new AbortController();
  pendingDownload = controller;
  status('Loading model...');
  try {
    const gltf = await loader.parseAsync(await getBytes(controller.signal), '');
    // Ignore stale imports when the user selects another model mid-load.
    if (request !== requestId) {
      disposeModel(gltf.scene);
      return;
    }
    let candidate=null;
    if(dynamic){
      try{candidate=new LiveCustomization(gltf.scene,dynamic.body.customization,dynamic.body.liveCustomization);if(!candidate.apply(dynamic.selection))throw Error('Default live choices unavailable');}
      catch(error){candidate?.dispose();disposeModel(gltf.scene);throw error;}
    }
    const preserve=!!model&&bodyKey!=null&&bodyKey===renderedBodyKey;
    const previousClip=preserve?player?.action?.getClip().name:null;
    const previousTime=preserve?player?.time??0:0;
    const previousPlaying=preserve&&player?.playing;
    equipment.clear();
    liveAppearance?.dispose();liveAppearance=candidate;liveBody=candidate?dynamic.body:null;
    player?.dispose();
    if (model) {
      view.scene.remove(model);
      disposeModel(model);
    }
    model = gltf.scene;
    view.scene.add(model);
    player = new AnimationPlayer(model, gltf.animations, syncAnimation);
    current = index;
    $('variants').value = String(index);
    $('clip').replaceChildren(...gltf.animations.map(
      (clip, i) => new Option(clip.name || 'Animation ' + (i + 1), i)
    ));
    if (!gltf.animations.length) $('clip').add(new Option('No animations', '-1'));
    $('empty').hidden = true;
    const matching=previousClip==null?-1:gltf.animations.findIndex(clip=>clip.name===previousClip);
    if(matching>=0)$('clip').value=String(matching);
    selectClip();
    if(matching>=0){player.seek(previousTime);if(previousPlaying&&player.time<player.duration)player.toggle();syncAnimation();}
    if(!preserve)view.frame(model);
    renderedBodyKey=bodyKey;
    equipment.setCharacter(model,bodyKey);
    $('shot').disabled = exporting;
    $('record').disabled = recordingBusy || !view.renderer.domElement.captureStream || !globalThis.MediaRecorder;
    status(name + ' · ' + gltf.animations.length + ' animations');
    if(candidate)$('native-status').textContent='Live customization ready · base character loaded once.';
  } catch (error) {
    if (request !== requestId) return;
    $('variants').value = String(current);
    status('Model load failed: ' + error.message);
  } finally {
    if (pendingDownload === controller) pendingDownload = null;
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
$('loop').onchange = applySettings;
$('backdrop').onchange = applySettings;
$('grayscale').onchange = applySettings;
$('bg').oninput = () => { $('backdrop').value = 'custom'; applySettings(); };
$('transparent').onchange = applySettings;
$('light').oninput = applySettings;
function resetView() {
  $('spin').value = '0';
  view.resetView();
}
$('camera').onclick = resetView;
$('view-reset').onclick = resetView;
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
  for(const id of ['capture-aspect','custom-aspect','flip-aspect','mode-editor','mode-appearance']) $(id).disabled=false;
  stopRecording = null;
  recordingBusy = false;
  $('record').textContent = 'Record showcase';
  $('record').disabled = !model;
}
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
    videoSurface = createVideoSurface(view.scene, view.camera, preset, $('grayscale').checked);
    recordingRenderError = null;
    stopRecording = recordShowcase(videoSurface.canvas, Number($('record-duration').value), async (blob, extension) => {
      videoSurface?.dispose();
      videoSurface = null;
      try {
        if (recordingRenderError) throw recordingRenderError;
        const name = screenshotName($('name').value, preset.width, preset.height).replace(/\.png$/, '.' + extension);
        await savePng(blob, name);
        status('Showcase video saved.');
      } catch (error) { status('Video export failed: ' + error.message); }
      finally { finishRecording(); }
    }, error => { finishRecording(); status(error.message); }, preset.bitrate);
    $('video-res').disabled = $('record-duration').disabled = true;
    for(const id of ['capture-aspect','custom-aspect','flip-aspect','mode-editor','mode-appearance']) $(id).disabled=true;
    recordingBusy = true;
    $('record').textContent = 'Stop recording';
    status('Recording showcase...');
  } catch (error) { finishRecording(); status(error.message); }
};
$('zoom-in').onclick = () => view.zoomBy(0.8);
$('zoom-out').onclick = () => view.zoomBy(1.25);
$('move-up').onclick = () => view.moveVertical(1);
$('move-down').onclick = () => view.moveVertical(-1);

$('shot').onclick = async () => {
  if (!model || exporting) return;
  exporting = true;
  $('shot').disabled = true;
  try {
    const {width,height} = captureDimensions(captureRatio(),Number($('res').value));
    const blob = await renderPng(view.scene, view.camera, width, height, $('grayscale').checked);
    await savePng(blob, screenshotName($('name').value, width, height));
    status('PNG generated: ' + width + ' × ' + height);
  } catch (error) {
    status('Export failed: ' + error.message);
  } finally {
    exporting = false;
    $('shot').disabled = !model;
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
function populateRaces(preferredBody=null) {
  const selector = $('race');
  const previous = selector.value;
  selector.replaceChildren();
  for (const race of catalog) {
    let group = [...selector.children].find(node => node.label === race.group);
    if (!group) {
      group = document.createElement('optgroup');
      group.label = race.group;
      selector.append(group);
    }
    group.append(new Option(race.name + (race.bodies.length ? '' : ' — unavailable'), race.id));
  }
  selector.value = catalog.some(race => race.id === previous && race.bodies.length) ? previous :
    (catalog.find(race => race.bodies.length) || catalog[0]).id;
  selectRace(preferredBody);
}

function selectedRace() {
  return catalog.find(race => race.id === $('race').value);
}

function selectRace(preferredBody=null) {
  const race = selectedRace();
  $('body').replaceChildren(...(race?.bodies || []).map(body => new Option(body.name, body.id)));
  $('body').disabled = !race?.bodies.length;
  if(typeof preferredBody==='string'&&race?.bodies.some(b=>b.id===preferredBody))$('body').value=preferredBody;
  selectBody();
}

let nativeSelection = new Map();
let nativeBody=null,nativeCategory=null,renderedBodyKey=null;
function showNativeOptions(body, appearance) {
  const panel = $('native-customization');
  const container = $('native-options'), tabs=$('native-categories');
  container.replaceChildren();tabs.replaceChildren();
  panel.hidden = !body?.customization;
  if (!body?.customization){nativeBody=null;nativeCategory=null;return;}
  const schema = body.customization;
  if(nativeBody!==body){nativeBody=body;nativeCategory=null;}
  nativeSelection = restoreCustomization(schema, appearance?.customization ?? []);
  const groups=customizationGroups(schema);
  if(!groups.has(nativeCategory))nativeCategory=groups.keys().next().value??null;
  const rows=new Map();
  function activate(category,focus=false){
   nativeCategory=category;
   for(const tab of tabs.children){const selected=tab.dataset.category===category;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;if(selected&&focus)tab.focus();}
   for(const [name,list] of rows)for(const row of list)row.hidden=name!==category;
  }
  for(const category of groups.keys()){
   const tab=document.createElement('button');tab.type='button';const caption=document.createElement('span');caption.textContent=category;tab.append(categoryIcon(category),caption);tab.dataset.category=category;tab.setAttribute('role','tab');tab.setAttribute('aria-controls','native-options');tab.onclick=()=>activate(category);
   tab.onkeydown=event=>{const names=[...groups.keys()],i=names.indexOf(category);let next;if(event.key==='ArrowRight')next=(i+1)%names.length;else if(event.key==='ArrowLeft')next=(i-1+names.length)%names.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=names.length-1;else return;event.preventDefault();activate(names[next],true);};
   tabs.append(tab);
  }
  for (const [category,options] of groups) for(const option of options) {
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
    const slider=document.createElement('input');slider.type='range';slider.className='native-choice-range';slider.min='0';slider.max=String(option.choices.size-1);slider.step='1';slider.dataset.rangeOptionId=String(option.id);slider.setAttribute('aria-label',(option.label||'Choice')+' slider');const values=[...option.choices.keys()];slider.value=String(Math.max(0,values.indexOf(nativeSelection.get(option.id))));slider.disabled=values.length<2;slider.oninput=()=>{nativeSelection=selectCustomization(schema,nativeSelection,option.id,values[Number(slider.value)]);select.value=String(nativeSelection.get(option.id));if(liveAppearance&&liveBody===body)applyNativeSelection(body);};slider.onchange=()=>applyNativeSelection(body);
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
    label.append(stepper,slider);
    container.append(label);label.className='native-choice';
    if(!rows.has(category))rows.set(category,[]);rows.get(category).push(label);
  }
  activate(nativeCategory);
  $('native-status').textContent = body.liveCustomization?'Loading live customization base…':'Only exported combinations can currently be rendered.';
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
  for(const slider of $('native-options').querySelectorAll('[data-range-option-id]')){const id=Number(slider.dataset.rangeOptionId);const choices=[...body.customization.options.get(id).choices.keys()];slider.value=String(Math.max(0,choices.indexOf(nativeSelection.get(id))));}
  if(body.liveCustomization&&liveAppearance&&liveBody===body){
    equipment.beforeCustomization();
    const applied=liveAppearance.apply(nativeSelection);
    equipment.afterCustomization();
    if(applied){
      $('native-status').textContent='Live customization applied · no model reload.';
      return;
    }
    $('native-status').textContent='This live combination is unavailable. Previous rendered appearance retained.';
    return;
  }
  if(body.liveCustomization){
    $('native-status').textContent='Live character base is not ready yet.';
    return;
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
function selectBody() {
  const body = selectedRace()?.bodies.find(body => body.id === $('body').value);
  $('appearance').replaceChildren(...(body?.appearances || []).map(appearance => new Option(appearance.name, appearance.id)));
  $('appearance').disabled = !body?.appearances.length;
  $('exported-appearance-row').hidden=!!body?.liveCustomization;
  if(body?.liveCustomization)$('appearance').value=body.liveCustomization.baseAppearance;
  selectAppearance();
}
function selectAppearance() {
  const race = selectedRace();
  const body = race?.bodies.find(body => body.id === $('body').value);
  const appearance = body?.appearances.find(item => item.id === $('appearance').value);
  showNativeOptions(body, appearance);
  if (!appearance) {
    ++requestId;
    pendingDownload?.abort();
    $('asset-status').textContent = 'No asset available for ' + (race?.name || 'this race') + '.';
    status(model ? 'Previous model shown — selected race unavailable.' : 'No model available for selected race.');
    return;
  }
  $('asset-status').textContent = 'Automatic model loading enabled.';
  loadModel(race.name + ' · ' + body.name + ' · ' + appearance.name,
    signal => fetchModel(appearance.url, { signal, sha256: appearance.sha256 }), -1, race.id+':'+body.id, body.liveCustomization?{body,selection:new Map(nativeSelection)}:null);
}

$('race').onchange = selectRace;
$('body').onchange = selectBody;
$('appearance').onchange = selectAppearance;
populateRaces();
// Vite embeds the initial manifest so Electron file:// does not require fetch.
const bundledReady=Promise.resolve().then(() => parseManifest(initialManifest, new URL('./assets/manifest.json', window.location.href).href)).then(entries => {
  catalog = mergeCatalog(entries);
  populateRaces();
}).catch(error => {
  $('asset-status').textContent = error.message;
});

const outfitLibrary=initOutfitLibrary($,outfit=>equipment.setOutfit(outfit));
let installedRevision=null;
function installSnapshot(snapshot){
 const body=$('body').value;
 const next=mergeCatalog(snapshot.races);
 // A changed revision must update the visible catalog and its asset references.
 equipment.setIndex(snapshot.equipment);
 outfitLibrary.setSources(snapshot.sources);
 catalog=next;
 populateRaces(body);
 installedRevision=snapshot.revision;
 $('provider-status').textContent='Content revision '+snapshot.revision+(snapshot.offline?' · cached offline':' · connected');
}
async function refreshProvider(){
 if(!providerConfig.url)return;
 $('provider-status').textContent='Checking content provider…';
 try{
  const cached=await cachedProvider(providerConfig.url,location.href);
  if(cached)installSnapshot(cached);
  const snapshot=await loadProvider(providerConfig.url,location.href);
  if(snapshot.revision!==installedRevision)installSnapshot(snapshot);
  else $('provider-status').textContent='Content revision '+snapshot.revision+(snapshot.offline?' · cached offline':' · connected');
 }catch(error){$('provider-status').textContent='Content provider unavailable: '+error.message+(installedRevision?' · cached content retained':' · bundled content retained');}
}
bundledReady.then(refreshProvider);
$('preview-hide-equipment').onchange=()=>equipment.setSuppressed($('preview-hide-equipment').checked);
const aspectSelect=$('capture-aspect');
for(const ratio of ASPECT_RATIOS) aspectSelect.add(new Option(ratio,ratio));
aspectSelect.add(new Option('Custom','custom'));
aspectSelect.value='16:9';
function captureRatio(){return aspectSelect.value==='custom'?$('custom-aspect').value.trim():aspectSelect.value;}
function updateComposition(){
  $('custom-aspect-row').hidden=aspectSelect.value!=='custom';
  try {
    const photo=captureDimensions(captureRatio(),Number($('res').value));
    const video=captureDimensions(captureRatio(),Number($('video-res').value));
    $('photo-dimensions').textContent=photo.width+' × '+photo.height+' pixels';
    $('video-dimensions').textContent=video.width+' × '+video.height+' pixels';
    $('custom-aspect').setCustomValidity('');
    view.setCompositionAspect(document.body.classList.contains('studio-mode')?photo.width/photo.height:null);
  }catch(error){
    $('custom-aspect').setCustomValidity(error.message);
    $('photo-dimensions').textContent=$('video-dimensions').textContent=error.message;
  }
  $('composition-grid').hidden=!document.body.classList.contains('studio-mode')||!$('thirds').checked;
}
for(const id of ['capture-aspect','custom-aspect','res','video-res','thirds']) $(id).addEventListener('change',updateComposition);
$('flip-aspect').onclick=()=>{
  const ratio=captureRatio().split(':').reverse().join(':');
  if(ASPECT_RATIOS.includes(ratio)) aspectSelect.value=ratio;
  else{aspectSelect.value='custom';$('custom-aspect').value=ratio;}
  updateComposition();
};
function switchWorkspace(mode) {
  const studio = mode === 'studio';
  const appearance = mode === 'appearance';
  document.body.classList.toggle('appearance-mode',appearance);
  $('appearance-settings').hidden = !appearance;
  $('equipment-settings').hidden = mode !== 'equipment';
  $('mode-appearance').setAttribute('aria-pressed',String(appearance));
  document.body.classList.toggle('studio-mode',studio);
  document.body.classList.remove('studio-controls-open');
  $('mode-editor').setAttribute('aria-pressed',String(mode === 'equipment'));
  $('mode-studio').setAttribute('aria-pressed',String(studio));
  $('studio-actions').hidden = !studio;
  $('studio-controls').setAttribute('aria-expanded','false');
  updateComposition();
}
$('mode-editor').onclick = () => switchWorkspace('equipment');
$('mode-appearance').onclick = () => switchWorkspace('appearance');
$('mode-studio').onclick = () => switchWorkspace('studio');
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
  view.controls.update(delta);
  view.renderer.render(view.scene, view.camera);
  if (videoSurface && !recordingRenderError) {
    try { videoSurface.render(); }
    catch (error) { recordingRenderError = error; stopRecording?.(); }
  }
});
