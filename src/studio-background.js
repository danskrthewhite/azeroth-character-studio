import { CanvasTexture, SRGBColorSpace } from 'three';

/**
 * Lightweight, original studio backdrops. These are procedural illustrations,
 * not copied game environments. The same texture is used by PNG export.
 */
export const BACKDROPS = Object.freeze({
  black: { label: 'Pure black', color: '#000000' },
  white: { label: 'Pure white', color: '#ffffff' },
  graphite: { label: 'Graphite', color: '#171e29' },
  dusk: { label: 'Twilight studio', stops: ['#11182f', '#735276', '#d2a27d'] },
  forest: { label: 'Forest atmosphere', stops: ['#101f20', '#294a3d', '#a8bd87'] },
  frost: { label: 'Frost atmosphere', stops: ['#1e3952', '#819eb9', '#e3eff7'] },
  ember: { label: 'Ember atmosphere', stops: ['#241619', '#743b29', '#e0b26c'] },
});

export function makeBackdrop(id) {
  const preset = BACKDROPS[id];
  if (!preset?.stops) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(512, 390, 40, 512, 512, 780);
  gradient.addColorStop(0, preset.stops[2]);
  gradient.addColorStop(0.45, preset.stops[1]);
  gradient.addColorStop(1, preset.stops[0]);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Preserve alpha while converting an exported image to monochrome. */
export function grayscalePixels(data) {
  for (let i = 0; i < data.length; i += 4) {
    const luminance = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    data[i] = data[i + 1] = data[i + 2] = luminance;
  }
  return data;
}
