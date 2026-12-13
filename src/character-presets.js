import { validateOutfit } from './equipment.js';
const KEY = 'acs-character-presets-v1';
function text(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new Error('Invalid '+field);
  return value.trim();
}
function nativeID(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid native ID');
  return value;
}
function identity(preset) {
  if (!('raceId' in preset || 'bodyId' in preset || 'appearanceId' in preset)) {
    return {race:nativeID(preset.race), body:nativeID(preset.body)};
  }
  const result = {};
  for (const key of ['raceId', 'bodyId', 'appearanceId']) {
    if (typeof preset[key] !== 'string' || !preset[key]) throw new Error('Invalid '+key);
    result[key] = preset[key];
  }
  return result;
}
function validatePose(pose) {
  if (!pose || (pose.clip !== null && (typeof pose.clip !== 'string' || pose.clip.length > 200)) ||
      !Number.isFinite(pose.time) || pose.time < 0 ||
      !Number.isFinite(pose.effectTime) || pose.effectTime < 0) throw new Error('Invalid saved pose');
  return {clip:pose.clip,time:pose.time,effectTime:pose.effectTime};
}
// Camera data is optional. A damaged view must never hide an otherwise valid look.
function validateCamera(camera) {
  const vector = v => Array.isArray(v) && v.length === 3 &&
    [...v].every(n => Number.isFinite(n) && Math.abs(n) <= 1e5);
  const {position,target,fit} = camera ?? {};
  if (!vector(position) || !vector(target) || !Number.isFinite(fit) || fit < 0.01 || fit > 1e5) return;
  const distance = Math.hypot(...position.map((n,i) => n-target[i]));
  if (distance < Math.max(0.0001,fit*0.001)-1e-9 || distance > fit*8+1e-9) return;
  return {position:[...position],target:[...target],fit};
}
export function validatePreset(preset) {
  const camera = validateCamera(preset?.camera);
  if (!preset || !Array.isArray(preset.customization)) throw new Error('Invalid character preset');
  const seen = new Set();
  const customization = preset.customization.map(choice => {
    const optionID=nativeID(choice.optionID),choiceID=nativeID(choice.choiceID);
    if (seen.has(optionID)) throw new Error('Duplicate option');
    seen.add(optionID);
    return {optionID,choiceID};
  }).sort((a,b)=>a.optionID-b.optionID);
  return {id:text(preset.id,'preset ID'),name:text(preset.name,'name'),source:text(preset.source,'source'),
    ...identity(preset),customization,
    ...(preset.pose === undefined ? {} : {pose:validatePose(preset.pose)}),
    ...(camera ? {camera} : {}),
    outfit:validateOutfit(preset.outfit)};
}
export function readPresets(storage=localStorage) {
  const raw=storage.getItem(KEY);
  if (!raw) return [];
  const data=JSON.parse(raw);
  if (![1,2].includes(data.version) || !Array.isArray(data.presets)) throw new Error('Unsupported preset library');
  const presets=data.presets.map(validatePreset);
  if (new Set(presets.map(p=>p.id)).size!==presets.length) throw new Error('Duplicate preset IDs');
  return presets;
}
export function savePreset(preset,storage=localStorage) {
  const entry=validatePreset(preset);
  const presets=readPresets(storage).filter(p=>p.id!==entry.id);
  presets.push(entry);
  storage.setItem(KEY,JSON.stringify({version:2,presets}));
  return presets;
}
export function deletePreset(id,storage=localStorage) {
  const presets=readPresets(storage).filter(p=>p.id!==id);
  storage.setItem(KEY,JSON.stringify({version:2,presets}));
  return presets;
}
