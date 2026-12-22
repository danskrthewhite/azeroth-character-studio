import { test } from 'node:test';
import assert from 'node:assert/strict';
import { races, mergeCatalog } from '../src/catalog.js';
import { characterCatalogUrl, loadCharacterCatalog, parseManifest, fetchModel } from '../src/assets.js';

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

test('only caches valid catalog updates and keeps the last good copy available', async () => {
  const url = characterCatalogUrl('https://catalog.example/characters/manifest.json', 'file:///studio/index.html');
  assert.throws(() => characterCatalogUrl('http://catalog.example/catalog.json', 'file:///studio/index.html'), /HTTPS/);
  const saved = new Map();
  const cacheStorage = { open: async () => ({
    put: async (key, response) => saved.set(key, response),
    match: async key => saved.get(key)?.clone(),
  }) };
  const catalog = { version: 1, races: [{
    id: 'npc:fixture', name: 'Fixture NPC', source: 'fixture', group: 'NPC',
    bodies: [{ id: 'single', name: 'Model', appearances: [{ id: 'a', name: 'Variant', url: 'npc.glb' }] }],
  }] };
  const load = fetcher => loadCharacterCatalog(url, { cacheStorage, fetcher });
  const fresh = await load(async () => Response.json(catalog));
  assert.equal(fresh.cached, false);
  assert.equal(fresh.entries[0].bodies[0].appearances[0].url, 'https://catalog.example/characters/npc.glb');
  const fallback = await load(async () => Response.json({ version: 2 }));
  assert.deepEqual(fallback, { entries: fresh.entries, cached: true });
});
