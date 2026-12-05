// A provider publishes a versioned manifest of permitted, self-contained GLBs.
// No third-party endpoint or proprietary file ID is guessed by this client.
const CACHE = 'acs-models-v2';
const MAX_BYTES = 100 * 1024 * 1024;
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

function digest(value) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) throw new Error('Invalid asset SHA-256.');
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
        return {
          id, name: label(body.name),
          appearances: body.appearances.map(appearance => ({
            id: uniqueId(appearance.id, appearanceIds),
            name: label(appearance.name),
            url: assetUrl(label(appearance.url), base),
            sha256: digest(appearance.sha256),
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
export async function fetchModel(url, { signal, fetcher = fetch, sha256 } = {}) {
  sha256 = digest(sha256);
  let cache;
  try { cache = await globalThis.caches?.open(CACHE); } catch { /* Optional on desktop. */ }
  // A changed digest cannot reuse an obsolete cached response.
  const key = new URL(url);
  if (sha256) key.searchParams.set('__acs_sha256', sha256);
  const cached = key.protocol === 'https:' || key.protocol === 'http:' ? await cache?.match(key.href).catch(() => undefined) : undefined;
  const response = cached || await fetcher(url, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Model unavailable: HTTP ' + response.status);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw new Error('Model exceeds 100 MB limit.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES || bytes.byteLength < 20) throw new Error('Invalid or oversized GLB.');
  const header = new DataView(bytes);
  if (header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 ||
      header.getUint32(8, true) !== bytes.byteLength ||
      header.getUint32(16, true) !== 0x4e4f534a ||
      header.getUint32(12, true) % 4 !== 0 ||
      header.getUint32(12, true) > bytes.byteLength - 20) {
    throw new Error('Invalid GLB header.');
  }
  if (sha256) {
    if (!globalThis.crypto?.subtle) throw new Error('Asset integrity verification unavailable.');
    const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual !== sha256) {
      if (cached) await cache.delete(key.href).catch(() => {});
      throw new Error('Asset integrity check failed.');
    }
  }
  if (!cached && cache) {
    try { await cache.put(key.href, new Response(bytes, { headers: { 'Content-Type': 'model/gltf-binary' } })); }
    catch { /* Quota limits must not prevent rendering. */ }
  }
  return bytes;
}
