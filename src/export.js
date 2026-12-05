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

/** Record the live WebGL canvas without capturing the app UI or microphone. */
export function recordShowcase(canvas, duration, onComplete, onError) {
  if (!canvas.captureStream || !globalThis.MediaRecorder) throw new Error('Video capture is unavailable on this device.');
  if (![10, 30, 60].includes(duration)) throw new Error('Invalid video duration.');
  const stream = canvas.captureStream(30);
  const formats = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type));
  let recorder;
  try {
    recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 8000000 });
  } catch (error) {
    stream.getTracks().forEach(track => track.stop());
    throw error;
  }
  const chunks = [];
  let timer, failed = false;
  function cleanup() {
    clearTimeout(timer);
    stream.getTracks().forEach(track => track.stop());
  }
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  recorder.onerror = event => { failed = true; cleanup(); onError(event.error || new Error('Recording failed.')); };
  recorder.onstop = () => {
    cleanup();
    if (failed) return;
    const type = recorder.mimeType || chunks[0]?.type || 'video/webm';
    if (!chunks.length) return onError(new Error('Recording produced no video.'));
    onComplete(new Blob(chunks, { type }), type.includes('mp4') ? 'mp4' : 'webm');
  };
  try { recorder.start(1000); } catch (error) { cleanup(); throw error; }
  const stop = () => { if (recorder.state === 'recording') recorder.stop(); };
  timer = setTimeout(stop, duration * 1000);
  return stop;
}
