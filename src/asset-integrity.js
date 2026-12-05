// Validate downloaded bytes before parsing or caching. No quality conversion.
export async function verifyGlb(bytes, expectedSha256, limit = 512 * 1024 * 1024) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 20 || bytes.byteLength > limit) throw new Error('Invalid or oversized GLB');
  const view = new DataView(bytes);
  if (view.getUint32(0,true) !== 0x46546c67 || view.getUint32(4,true) !== 2 || view.getUint32(8,true) !== bytes.byteLength) throw new Error('Invalid GLB header');
  let offset = 12, chunks = 0;
  while (offset < bytes.byteLength) {
    if (offset+8 > bytes.byteLength) throw new Error('Truncated GLB chunk');
    const size = view.getUint32(offset,true), type = view.getUint32(offset+4,true);
    if (size % 4 || offset+8+size > bytes.byteLength || (chunks===0 && (type!==0x4e4f534a || size===0))) throw new Error('Invalid GLB chunk');
    offset += 8+size; chunks++;
  }
  if (expectedSha256 != null) {
    if (!/^[a-f0-9]{64}$/i.test(expectedSha256)) throw new Error('Invalid asset SHA-256');
    const digest = await crypto.subtle.digest('SHA-256',bytes);
    const hex = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
    if (hex !== expectedSha256.toLowerCase()) throw new Error('Asset SHA-256 mismatch');
  }
  return bytes;
}
export function assetCacheKey(url, digest) {
  if (!digest) return url;
  if (!/^[a-f0-9]{64}$/i.test(digest)) throw new Error('Invalid asset SHA-256');
  return 'https://acs-cache.invalid/sha256/'+digest.toLowerCase();
}
