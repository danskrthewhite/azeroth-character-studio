import { parseCustomization } from './customization.js';
import { indexAppearances } from './appearance-resolution.js';
import { verifyGlb, assetCacheKey } from './asset-integrity.js';
import { parseMaterialEffects } from './material-effects.js';
// A provider publishes a versioned manifest of permitted, self-contained GLBs.
// No third-party endpoint or proprietary file ID is guessed by this client.
const CACHE = 'acs-models-v2';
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
export async function fetchModel(url, { signal, sha256, fetcher = fetch, cacheStorage = globalThis.caches } = {}) {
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
  let cached;
  try { cached = await cache?.match(key); } catch { /* Continue without cache. */ }
  if (cached) {
    try { return await checked(cached); }
    catch (error) {
      signal?.throwIfAborted();
      try { await cache.delete(key); } catch { /* Optional cache. */ }
    }
  }
  const bytes = await checked(await fetcher(url, { signal, credentials: 'omit' }));
  signal?.throwIfAborted();
  try {
    await cache?.put(key, new Response(bytes, { headers: { 'Content-Type': 'model/gltf-binary' } }));
  } catch { /* Quota limits must not prevent rendering. */ }
  return bytes;
}
