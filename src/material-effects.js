const TEXTURE_SLOTS = new Map([
  ['baseColor', 'map'],
  ['emissive', 'emissiveMap'],
]);

function isPair(value) {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
}

export function parseMaterialEffects(data) {
  if (data == null) return null;
  const { duration, tracks } = data;
  if (!Number.isFinite(duration) || duration <= 0 || !Array.isArray(tracks) || !tracks.length) {
    throw new Error('Invalid material effects timeline');
  }

  const targets = new Set();
  return {
    duration,
    tracks: tracks.map(track => {
      const { material, texture, frames } = track ?? {};
      const target = `${material}:${texture}`;
      if (!Number.isSafeInteger(material) || material < 0 || !TEXTURE_SLOTS.has(texture)
        || targets.has(target) || !Array.isArray(frames) || !frames.length) {
        throw new Error('Invalid or duplicate material effect target');
      }
      targets.add(target);

      let previous = -1;
      return {
        material,
        texture,
        frames: frames.map((frame, index) => {
          const { time, offset, scale } = frame ?? {};
          if (!Number.isFinite(time) || time <= previous || time >= duration || (index === 0 && time !== 0)
            || !isPair(offset) || !isPair(scale) || scale.some(value => value <= 0)) {
            throw new Error('Invalid material effect frame');
          }
          previous = time;
          return { time, offset: [...offset], scale: [...scale] };
        }),
      };
    }),
  };
}

/** Bind provider-authored UV frames to the material instances inside the loaded scene. */
export function bindMaterialEffects(gltf, effects) {
  if (!effects) return null;
  const materials = new Map();
  gltf.scene.traverse(object => {
    const instances = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of instances) {
      const index = gltf.parser.associations.get(material)?.materials;
      if (index === undefined) continue;
      if (!materials.has(index)) materials.set(index, new Set());
      materials.get(index).add(material);
    }
  });

  let unavailable = 0;
  const bindings = [];
  for (const track of effects.tracks) {
    const slot = TEXTURE_SLOTS.get(track.texture);
    let matched = false;
    for (const material of materials.get(track.material) ?? []) {
      const original = material[slot];
      if (!original?.isTexture) continue;
      const texture = original.clone();
      if (texture.matrixAutoUpdate) texture.updateMatrix();
      const base = texture.matrix.clone();
      texture.matrixAutoUpdate = false;
      material[slot] = texture;
      bindings.push({ material, slot, original, texture, base, frames: track.frames, frame: null });
      matched = true;
    }
    if (!matched) unavailable++;
  }

  return {
    duration: bindings.length ? effects.duration : 0,
    unavailable,
    apply(time) {
      for (const binding of bindings) {
        const frame = binding.frames.findLast(frame => frame.time <= time);
        if (binding.frame === frame) continue;
        const [x, y] = frame.offset;
        const [u, v] = frame.scale;
        // Apply the atlas transform after the GLB's existing texture transform.
        binding.texture.matrix.set(u, 0, x, 0, v, y, 0, 0, 1).multiply(binding.base);
        binding.frame = frame;
      }
    },
    dispose() {
      for (const { material, slot, original, texture } of bindings) {
        material[slot] = original;
        texture.dispose();
      }
      bindings.length = 0;
    },
  };
}
