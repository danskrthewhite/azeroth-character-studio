// A provider publishes a versioned manifest of permitted, self-contained GLBs.
// No third-party endpoint or proprietary file ID is guessed by this client.
const CACHE = 'acs-models-v1';
export const MAX_MODEL_BYTES = 512 * 1024 * 1024;
const MAX_BYTES = MAX_MODEL_BYTES;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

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
        return {
          id, name: label(body.name),
          appearances: body.appearances.map(appearance => ({
            id: uniqueId(appearance.id, appearanceIds),
            name: label(appearance.name),
            url: assetUrl(label(appearance.url), base),
          })),
        };
      }),
    };
  });
}

export async function fetchManifest(url, fetcher = fetch) {
  const absolute = new URL(url, globalThis.location.href).href;
  const response = await fetcher(absolute, { signal: AbortSignal.timeout(15000), credentials: 'omit' });
  if (!response.ok) throw new Error('Asset manifest unavailable: HTTP ' + response.status);
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_MANIFEST_BYTES) throw new Error('Asset manifest too large.');
  return parseManifest(JSON.parse(new TextDecoder().decode(buffer)), response.url || absolute);
}

// Cache complete GLBs only. Failed downloads must not replace a working model.
export async function fetchModel(url, { signal, fetcher = fetch } = {}) {
  let cache;
  try { cache = await globalThis.caches?.open(CACHE); } catch { /* Optional on desktop. */ }
  const cached = await cache?.match(url);
  const response = cached || await fetcher(url, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Model unavailable: HTTP ' + response.status);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw new Error('Model exceeds 512 MiB safety limit.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES || bytes.byteLength < 12 ||
      new DataView(bytes).getUint32(0, true) !== 0x46546c67) {
    throw new Error('Invalid or oversized GLB.');
  }
  if (!cached && cache) {
    try { await cache.put(url, new Response(bytes, { headers: { 'Content-Type': 'model/gltf-binary' } })); }
    catch { /* Quota limits must not prevent rendering. */ }
  }
  return bytes;
}
