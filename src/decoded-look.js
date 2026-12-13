// One detached look. The displayed scene is always exclusively owned by the editor.
// Charge shared buffers once, plus headroom for tracks, nodes and GPU uploads.
export const LOOK_BUDGET = 192 * 1024 * 1024;

export function decodedBytes(scene, clips) {
  const buffers = new Set();
  const textures = new Set();
  const geometries = new Set();
  let bytes = 0;
  function account(array, copies = 1) {
    const buffer = array?.buffer;
    if (!buffer || buffers.has(buffer)) return;
    buffers.add(buffer);
    bytes += buffer.byteLength * copies;
  }
  scene.traverse(node => {
    bytes += 2048;
    const geometry = node.geometry;
    if (geometry && !geometries.has(geometry)) {
      geometries.add(geometry);
      account(geometry.index?.array, 2);
      for (const attr of Object.values(geometry.attributes)) account(attr.array, 2);
      for (const group of Object.values(geometry.morphAttributes)) {
        for (const attr of group) account(attr.array, 2);
      }
    }
    for (const material of [node.material].flat()) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (!value?.isTexture || textures.has(value)) continue;
        textures.add(value);
        const image = value.image;
        if (!image?.width || !image.height) {
          bytes = Infinity;
          continue;
        }
        // Pixel storage plus GPU texture and mipmaps, assuming RGBA8.
        bytes += image.width * image.height * 10;
      }
    }
  });
  for (const clip of clips) {
    for (const track of clip.tracks) {
      bytes += 384 + track.name.length * 2;
      account(track.times);
      account(track.values);
    }
  }
  return bytes;
}

export class PreviousLook {
  constructor(dispose) {
    this.dispose = dispose;
    this.entry = null;
  }

  clear() {
    if (this.entry) this.dispose(this.entry.scene);
    this.entry = null;
  }

  take(digest) {
    if (!digest || this.entry?.digest !== digest) {
      this.clear();
      return null;
    }
    const match = this.entry;
    this.entry = null;
    return match;
  }

  release(look, budget) {
    this.clear();
    if (look.digest && look.cost <= budget) this.entry = look;
    else this.dispose(look.scene);
  }
}
