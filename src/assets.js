import { isNpcEntry } from './catalog.js';
import { parseCustomization, restoreCustomization, serializeCustomization } from './customization.js';
import { indexAppearances } from './appearance-resolution.js';
import { verifyGlb, assetCacheKey } from './asset-integrity.js';
import { parseMaterialEffects } from './material-effects.js';
import { parseEquipmentAssets, snapshotEquipment } from './equipment-assets.js';
import { validatePreset } from './character-presets.js';
// A provider publishes a versioned manifest of permitted, self-contained GLBs.
// No third-party endpoint or proprietary file ID is guessed by this client.
const CACHE = 'acs-models-v2';
const OFFLINE_CACHE = 'acs-offline-character-v1';
const OFFLINE_PACK = 'https://acs-cache.invalid/offline-character';
const CATALOG_CACHE = 'acs-character-catalog-v1';
export const MAX_MODEL_BYTES = 512 * 1024 * 1024;
const MAX_BYTES = MAX_MODEL_BYTES;
export const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

function assetUrl(path, base) {
  const url = new URL(path, base);
  if (url.protocol !== 'https:' && !(url.protocol === 'file:' && new URL(base).protocol === 'file:') && url.origin !== globalThis.location?.origin) {
    throw new Error('Model assets must use HTTPS or the application origin.');
  }
  return url.href;
}

function uniqueId(value, seen) {
  if (typeof value !== 'string' || !value || seen.has(value)) {
    throw new Error('Missing or duplicate manifest ID.');
  }
  seen.add(value);
  return value;
}

function label(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing manifest label.');
  return value;
}

function digestLabel(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) throw new Error('Invalid asset SHA-256');
  return value.toLowerCase();
}

export function parseManifest(data, base) {
  if (data?.version !== 1 || !Array.isArray(data.races)) {
    throw new Error('Unsupported asset manifest.');
  }
  const raceIds = new Set();
  return data.races.map(race => {
    const id = uniqueId(race.id, raceIds);
    if (!Array.isArray(race.bodies)) throw new Error('Missing body list.');
    const bodyIds = new Set();
    return {
      id, name: label(race.name), group: race.group,
      source: label(race.source),
      bodies: race.bodies.map(body => {
        const id = uniqueId(body.id, bodyIds);
        if (!Array.isArray(body.appearances) || !body.appearances.length) {
          throw new Error('Body has no exported appearances.');
        }
        const appearanceIds = new Set();
        const customization = body.customization == null ? null : parseCustomization(body.customization);
        const appearances = body.appearances.map(appearance => ({
            id: uniqueId(appearance.id, appearanceIds),
            name: label(appearance.name),
            url: assetUrl(label(appearance.url), base),
            ...(appearance.sha256 == null ? {} : { sha256: digestLabel(appearance.sha256) }),
            ...(customization ? { customization: appearance.customization ?? [] } : {}),
            ...(appearance.effects == null ? {} : { effects: parseMaterialEffects(appearance.effects) }),
          }));
        if (customization) indexAppearances(customization, appearances);
        return { id, name: label(body.name), appearances, customization };

      }),
    };
  });
}

// Read incrementally: reject oversized transfers even when Content-Length is absent.
export async function readBounded(response, limit, signal) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > limit) throw new Error('Asset exceeds size limit.');
  if (!response.body?.getReader) {
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > limit) throw new Error('Asset exceeds size limit.');
    signal?.throwIfAborted();
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const {done,value} = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw new Error('Asset exceeds size limit.');
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
    return bytes.buffer;
  } catch (error) {
    try { await reader.cancel(); } catch { /* Preserve original failure. */ }
    throw error;
  } finally { reader.releaseLock(); }
}

export async function fetchManifest(url, fetcher = fetch) {
  const absolute = new URL(url, globalThis.location.href).href;
  const response = await fetcher(absolute, { signal: AbortSignal.timeout(15000), credentials: 'omit' });
  if (!response.ok) throw new Error('Asset manifest unavailable: HTTP ' + response.status);
  const buffer = await readBounded(response, MAX_MANIFEST_BYTES);
  return parseManifest(JSON.parse(new TextDecoder().decode(buffer)), response.url || absolute);
}

export function characterCatalogUrl(value, base = globalThis.location.href, kind = 'character') {
  const url = new URL(value);
  const app = new URL(base);
  if (url.username || url.password || (url.protocol !== 'https:'
    && !(url.protocol === 'http:' && url.origin === app.origin))) {
    throw new Error('Use an HTTPS ' + kind + ' catalog URL or the app’s own origin.');
  }
  url.hash = '';
  return url.href;
}

export async function loadCharacterCatalog(url, { fetcher = fetch, cacheStorage = globalThis.caches } = {}) {
  let cache;
  try { cache = await cacheStorage?.open(CATALOG_CACHE); } catch { /* Optional on desktop. */ }
  async function decode(response, signal) {
    if (!response.ok) throw new Error('Character catalog unavailable: HTTP ' + response.status);
    const bytes = await readBounded(response, MAX_MANIFEST_BYTES, signal);
    return { bytes, entries: parseManifest(JSON.parse(new TextDecoder().decode(bytes)), url) };
  }
  try {
    const signal = AbortSignal.timeout(15000);
    const response = await fetcher(url, { signal, credentials: 'omit', cache: 'no-cache', redirect: 'error' });
    const { bytes, entries } = await decode(response, signal);
    try { await cache?.put(url, new Response(bytes)); } catch { /* Storage is optional. */ }
    return { entries, cached: false };
  } catch (error) {
    try {
      const saved = await cache?.match(url);
      if (saved) return { entries: (await decode(saved)).entries, cached: true };
    } catch { /* Preserve the provider error. */ }
    throw error;
  }
}

// Cache only verified GLBs. A corrupt cached entry is evicted and retried.
export async function fetchModel(url, { signal, sha256, fetcher = fetch, cacheStorage = globalThis.caches,
  persist = false, storedOnly = false } = {}) {
  const key = assetCacheKey(url, sha256);
  let cache;
  try { cache = await cacheStorage?.open(CACHE); } catch { /* Optional on desktop. */ }
  async function checked(response) {
    if (!response.ok) throw new Error('Model unavailable: HTTP ' + response.status);
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_BYTES) throw new Error('Model exceeds 512 MiB safety limit.');
    const bytes = await readBounded(response, MAX_BYTES, signal);
    signal?.throwIfAborted();
    return verifyGlb(bytes, sha256, MAX_BYTES);
  }
  if (persist && !cache) throw new Error('Offline model storage is unavailable.');
  let cached;
  try { cached = await cache?.match(key); } catch { /* Continue without cache. */ }
  if (cached) {
    try { return await checked(cached); }
    catch (error) {
      signal?.throwIfAborted();
      try { await cache.delete(key); } catch { /* Optional cache. */ }
    }
  }
  if (storedOnly) throw new Error('Installed model is unavailable. Reinstall the character pack.');
  const bytes = await checked(await fetcher(url, { signal, credentials: 'omit' }));
  signal?.throwIfAborted();
  try {
    await cache?.put(key, new Response(bytes, { headers: { 'Content-Type': 'model/gltf-binary' } }));
    if (persist) {
      const saved = await cache.match(key);
      if (!saved) throw new Error('Downloaded model could not be read from storage.');
      await checked(saved);
    }
  } catch (error) {
    if (persist) throw error;
    // Quota limits must not prevent ordinary streaming.
  }
  return bytes;
}

function packModels(race) {
  const body = race.bodies[0];
  if (isNpcEntry(race) || race.bodies.length !== 1 || body.appearances.some(item => !item.sha256)) {
    throw new Error('Offline installation requires a playable body with verified model hashes.');
  }
  const models = new Map();
  for (const item of body.appearances) {
    const key = assetCacheKey(item.url, item.sha256);
    if (!models.has(key)) models.set(key, item);
  }
  return models;
}

function offlineManifest(race, body) {
  // Serialize the parsed body back to the portable v1 catalog format.
  const schema = body.customization;
  return { version: 1, races: [{ id:race.id, name:race.name, group:race.group, source:race.source, bodies: [{
    id:body.id, name:body.name, appearances:body.appearances,
    customization: schema && {
      race: schema.race, body: schema.body, defaults: serializeCustomization(schema.defaults),
      options: [...schema.options.values()].map(option => ({...option, choices: [...option.choices.values()]})),
    },
  }] }] };
}

export function matchesOfflineCharacter(pack, race, body) {
  return Boolean(pack && race && body &&
    pack.snapshot === JSON.stringify(offlineManifest(race, body)));
}

function savedLook(preset, equipmentIndex, race) {
  preset = validatePreset(preset);
  const body = race.bodies[0];
  const schema = body.customization;
  if (preset.source !== race.source || (preset.raceId
    ? preset.raceId !== race.id || preset.bodyId !== body.id
    : !schema || preset.race !== schema.race || preset.body !== schema.body)) {
    throw new Error('Saved look does not match the installed body.');
  }
  const exactChoices = JSON.stringify(schema && !preset.raceId
    ? serializeCustomization(restoreCustomization(schema,preset.customization)) : preset.customization);
  const matches = body.appearances.filter(appearance => (!preset.appearanceId || appearance.id === preset.appearanceId) &&
    JSON.stringify(schema ? serializeCustomization(restoreCustomization(schema,appearance.customization)) : []) === exactChoices);
  if (matches.length !== 1) throw new Error('Saved look does not match an installed appearance.');
  const {entries,slots} = snapshotEquipment(equipmentIndex,race.id+':'+body.id,preset.outfit);
  return {preset,entries,slots};
}

async function decodeOfflinePack(response, base) {
  const metadata = await readBounded(response, MAX_MANIFEST_BYTES);
  const { manifest, catalogUrl, modelBytes, look } = JSON.parse(new TextDecoder().decode(metadata));
  const [race] = parseManifest(manifest, base);
  if (!race || manifest.races.length !== 1 || !Number.isSafeInteger(modelBytes) || modelBytes <= 0) {
    throw new Error('Invalid offline character pack.');
  }
  const models = packModels(race);
  let equipped;
  if (look !== undefined) {
    const index = parseEquipmentAssets(look.attachments,base);
    const {preset,entries,slots} = savedLook(look.preset,index,race);
    for (const asset of entries) {
      const key = assetCacheKey(asset.url,asset.sha256);
      if (!models.has(key)) models.set(key,asset);
    }
    equipped = {preset,slots,index:parseEquipmentAssets({version:1,entries},base)};
  }
  return { race, catalogUrl, models, modelBytes, metadataBytes: metadata.byteLength,
    snapshot: JSON.stringify(offlineManifest(race, race.bodies[0])), ...(equipped ? {look:equipped} : {}) };
}

export function offlineKey(race, body = race.bodies[0]) {
  return JSON.stringify([race.source, race.id, body.id]);
}

// Old single-pack records are already valid library entries. Keep the latest
// publication last, including after updating a body that was installed earlier.
const libraryLimit = 16 * MAX_MANIFEST_BYTES;
async function records(cache) {
  const response = await cache.match(OFFLINE_PACK);
  if (!response) return [];
  const data = JSON.parse(new TextDecoder().decode(await readBounded(response,libraryLimit)));
  if (data?.manifest) return [data];
  if (data?.version !== 2 || !Array.isArray(data.packs)) throw Error('Invalid offline library.');
  return data.packs;
}

export async function readOfflineCharacters({cacheStorage = globalThis.caches, base = globalThis.location?.href} = {}) {
  const packs = new Map();
  try {
    const cache = await cacheStorage.open(OFFLINE_CACHE);
    const models = await cacheStorage.open(CACHE);
    const present = new Set();
    for (const data of await records(cache)) {
      try {
        const pack = await decodeOfflinePack(new Response(JSON.stringify(data)),base);
        for (const key of pack.models.keys()) {
          if (present.has(key)) continue;
          const saved = await models.match(key);
          if (!saved?.ok || !saved.body) throw Error('Missing installed model.');
          void saved.body.cancel().catch(() => {});
          present.add(key);
        }
        packs.set(offlineKey(pack.race),pack);
      } catch { /* A damaged body must not hide another complete install. */ }
    }
  } catch { /* Storage may be unavailable. */ }
  return packs;
}

export async function readOfflineCharacter(options) {
  return [...(await readOfflineCharacters(options)).values()].at(-1) ?? null;
}

let publication = Promise.resolve();
async function publish(cache, record, key, signal) {
  const prior = await records(cache);
  const packs = prior.filter(data => {
    const race = data?.manifest?.races?.[0];
    return !race?.bodies?.[0] || offlineKey(race) !== key;
  });
  packs.push(record);
  const bytes = new TextEncoder().encode(JSON.stringify(packs.length === 1 ? record : {version:2,packs}));
  if (bytes.length > libraryLimit) throw Error('Offline library metadata exceeds size limit.');
  signal?.throwIfAborted();
  // One atomic put is the commit point. Never delete or partially rewrite a sibling.
  await cache.put(OFFLINE_PACK,new Response(bytes));
}

export async function installOfflineCharacter(race, body, {
  catalogUrl = '', look, equipmentIndex = new Map(), signal, onProgress = () => {}, fetcher = fetch,
  cacheStorage = globalThis.caches, base = globalThis.location?.href,
} = {}) {
  if (!race?.bodies.includes(body)) throw new Error('Select a playable body to install.');
  const manifest = offlineManifest(race, body);
  const [parsedRace] = parseManifest(manifest,base);
  const models = packModels(parsedRace);
  let metadataLook;
  if (look !== undefined) {
    const {preset,entries} = savedLook(look,equipmentIndex,parsedRace);
    for (const asset of entries) {
      const key = assetCacheKey(asset.url,asset.sha256);
      if (!models.has(key)) models.set(key,asset);
    }
    metadataLook = {preset,attachments:{version:1,entries}};
  }
  const cache = await cacheStorage?.open(OFFLINE_CACHE);
  if (!cache) throw new Error('Offline character storage is unavailable.');
  let modelBytes = 0;
  let completed = 0;
  onProgress({ completed, total: models.size, modelBytes });
  // Cache by digest so an interrupted install can reuse files without replacing
  // any bytes referenced by the previous complete pack.
  for (const item of models.values()) {
    signal?.throwIfAborted();
    const bytes = await fetchModel(item.url, { sha256: item.sha256, persist: true, signal, fetcher, cacheStorage });
    modelBytes += bytes.byteLength;
    onProgress({ completed: ++completed, total: models.size, modelBytes });
  }
  const record = {manifest,catalogUrl,modelBytes,look:metadataLook};
  const pack = await decodeOfflinePack(new Response(JSON.stringify(record)),base);
  const commit = () => publish(cache,record,offlineKey(parsedRace),signal);
  const locks = globalThis.navigator?.locks;
  const pending = publication.then(() => locks ? locks.request(OFFLINE_PACK,commit) : commit());
  publication = pending.catch(() => {});
  await pending;
  return pack;
}
