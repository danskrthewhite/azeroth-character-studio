import { WebGLRenderer } from 'three';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { grayscalePixels } from './studio-background.js';

export function screenshotName(name, width, height) {
  const safe = (name.trim() || 'character').replace(/[^a-z0-9_-]/gi, '_');
  return safe.slice(0, 80) + '-' + width + 'x' + height + '.png';
}

/** Render offscreen at the requested pixel size, independent of display DPI. */
export async function renderPng(scene, camera, width, height, grayscale = false) {
  const output = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  try {
    const gl = output.getContext();
    const [maxWidth, maxHeight] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    if (width > maxWidth || height > maxHeight ||
        Math.max(width, height) > gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) {
      throw new Error('Requested resolution exceeds the GPU limit.');
    }
    output.setPixelRatio(1);
    output.setSize(width, height, false);
    output.setClearColor(0, 0);
    const exportCamera = camera.clone();
    // Keep the original framing when exporting to a narrower aspect ratio.
    const aspect = width / height;
    if (aspect < camera.aspect) {
      const radians = Math.PI / 180;
      exportCamera.fov = Math.min(179, 2 * Math.atan(
        Math.tan(camera.fov * radians / 2) * camera.aspect / aspect
      ) / radians);
    }
    exportCamera.aspect = aspect;
    exportCamera.updateProjectionMatrix();
    output.render(scene, exportCamera);
    let canvas = output.domElement;
    if (grayscale) {
      // Apply the same monochrome effect to the actual PNG, not just CSS.
      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(output.domElement, 0, 0);
      const pixels = context.getImageData(0, 0, width, height);
      grayscalePixels(pixels.data);
      context.putImageData(pixels, 0, 0);
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed.');
    return blob;
  } finally {
    output.dispose();
    output.forceContextLoss();
  }
}

/** Android uses the native share sheet; desktop downloads a regular PNG. */
export async function savePng(blob, name) {
  if (Capacitor.isNativePlatform()) {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const file = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: name, files: [file.uri] });
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
