import { test } from 'node:test';
import assert from 'node:assert/strict';
import { races, mergeCatalog } from '../src/catalog.js';
import { parseManifest, fetchModel } from '../src/assets.js';

test('required races are present with unique stable IDs', () => {
  const ids = races.map(r => r.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.filter(id => id.startsWith('retail:')).length, 26);
  for (const id of ['retail:haranir', 'forever:skyborne', 'npc:taunka']) assert.ok(ids.includes(id));
});

test('missing assets do not imply available models', () => {
  assert.ok(mergeCatalog([]).every(r => r.bodies.length === 0));
});

test('valid provider entries resolve relative URLs', () => {
  const entries = parseManifest({ version: 1, races: [{
    id: 'retail:human', name: 'Human', source: 'retail',
    bodies: [{ id: 'body1', name: 'Body 1', appearances: [
      { id: 'default', name: 'Default', url: 'human.glb' },
    ] }],
  }] }, 'https://example.com/assets/manifest.json');
  assert.equal(entries[0].bodies[0].appearances[0].url, 'https://example.com/assets/human.glb');
  assert.equal(mergeCatalog(entries).find(r => r.id === 'retail:human').bodies.length, 1);
});

test('reject unsupported manifests and non-GLB responses', async () => {
  assert.throws(() => parseManifest({ version: 2, races: [] }, 'https://example.com/'));
  await assert.rejects(fetchModel('https://example.com/model.glb', {
    fetcher: async () => new Response('not a model'),
  }), /Invalid/);
});

test('model integrity checks accept correct digest and reject corrupt downloads', async () => {
  const bytes = new Uint8Array(24);
  const view = new DataView(bytes.buffer);
  for (const [offset, value] of [[0, 0x46546c67], [4, 2], [8, 24], [12, 4], [16, 0x4e4f534a]]) view.setUint32(offset, value, true);
  bytes.set(new TextEncoder().encode('{}  '), 20);
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  const fetcher = async () => new Response(bytes);
  const result = await fetchModel('https://example.com/fixture.glb', { fetcher, sha256 });
  assert.equal(result.byteLength, 24);
  await assert.rejects(fetchModel('https://example.com/fixture.glb', { fetcher, sha256: '0'.repeat(64) }), /integrity/);
});
