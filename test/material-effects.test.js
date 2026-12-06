import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Mesh, MeshStandardMaterial, Texture, Vector2 } from 'three';
import { bindMaterialEffects, parseMaterialEffects } from '../src/material-effects.js';

function timeline() {
  return {
    duration: 2,
    tracks: [{
      material: 3,
      texture: 'emissive',
      frames: [
        { time: 0, offset: [0, 0], scale: [0.5, 1] },
        { time: 1, offset: [0.5, 0], scale: [0.5, 1] },
      ],
    }],
  };
}

test('rejects duplicate targets and invalid frame sequences', () => {
  const duplicate = timeline();
  duplicate.tracks.push(duplicate.tracks[0]);
  assert.throws(() => parseMaterialEffects(duplicate), /duplicate/);
  const invalid = timeline();
  invalid.tracks[0].frames[1].time = invalid.duration;
  assert.throws(() => parseMaterialEffects(invalid), /frame/);
});

test('composes atlas transforms without moving other uses of the same texture', () => {
  const original = new Texture();
  original.offset.set(0.25, 0);
  const selected = new MeshStandardMaterial({ emissiveMap: original, map: original });
  const scene = new Group();
  scene.add(new Mesh(undefined, selected), new Mesh(undefined, selected));
  const associations = new Map([[selected, { materials: 3 }]]);
  const data = timeline();
  data.tracks.push({ ...data.tracks[0], material: 4 });
  const effects = bindMaterialEffects({ scene, parser: { associations } }, parseMaterialEffects(data));
  const texture = selected.emissiveMap;
  let disposed = 0;
  texture.addEventListener('dispose', () => disposed++);
  assert.notEqual(texture, original);
  assert.equal(selected.map, original);
  assert.equal(effects.unavailable, 1);
  effects.apply(0.99);
  assert.equal(new Vector2().applyMatrix3(texture.matrix).x, 0.125);
  effects.apply(2);
  assert.equal(new Vector2().applyMatrix3(texture.matrix).x, 0.625);
  effects.dispose();
  assert.equal(selected.emissiveMap, original);
  assert.equal(disposed, 1);
});
