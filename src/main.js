import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createScene, disposeModel } from './scene.js';
import { AnimationPlayer } from './animation.js';
import { renderPng, savePng, screenshotName } from './export.js';
import { saveSettings, restoreSettings } from './settings.js';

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

function applySettings() {
  view.setBackground($('bg').value, $('transparent').checked);
  view.setLight(Number($('light').value));
  player?.setLoop($('loop').checked);
}

// Keep the current character visible if a replacement fails to load.
async function load(index) {
  const request = ++requestId;
  const file = files[index];
  if (!file) return;
  status('Loading model...');
  try {
    const gltf = await loader.parseAsync(await file.arrayBuffer(), '');
    // Ignore stale imports when the user selects another model mid-load.
    if (request !== requestId) {
      disposeModel(gltf.scene);
      return;
    }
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
    selectClip();
    view.frame(model);
    $('shot').disabled = exporting;
    status(file.name + ' · ' + gltf.animations.length + ' animations');
  } catch (error) {
    if (request !== requestId) return;
    $('variants').value = String(current);
    status('Import failed: ' + error.message);
  }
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
$('bg').oninput = applySettings;
$('transparent').onchange = applySettings;
$('light').oninput = applySettings;
$('camera').onclick = () => view.frame(model);

$('shot').onclick = async () => {
  if (!model || exporting) return;
  exporting = true;
  $('shot').disabled = true;
  try {
    const [width, height] = $('res').value.split(',').map(Number);
    const blob = await renderPng(view.scene, view.camera, width, height);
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
    status('Preferences restored.');
  } catch (error) { status(error.message); }
};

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
  view.controls.update();
  view.renderer.render(view.scene, view.camera);
});
