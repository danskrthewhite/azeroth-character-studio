import { WebGLRenderer } from 'three';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { grayscalePixels } from './studio-background.js';
import { drawingLimits, fitFov, supportsPhoto } from './capture-config.js';

export function screenshotName(name, width, height) {
  const safe = (name.trim() || 'character').replace(/[^a-z0-9_-]/gi, '_');
  return safe.slice(0, 80) + '-' + width + 'x' + height + '.png';
}

export class PhotoResolutionError extends Error {}

/** Render offscreen at the requested pixel size, independent of display DPI. */
export async function renderPng(scene, camera, width, height, grayscale = false) {
  let output;
  try {
    output = new WebGLRenderer({
      antialias: width * height <= 3840 * 2160, alpha: true, preserveDrawingBuffer: true,
    });
  } catch (error) {
    throw new PhotoResolutionError('Could not allocate a photo renderer.', {cause:error});
  }
  try {
    const gl = output.getContext();
    if (!supportsPhoto({width,height},drawingLimits(gl))) {
      throw new PhotoResolutionError('Requested resolution exceeds the photo limits.');
    }
    output.setPixelRatio(1);
    output.setSize(width, height, false);
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
      throw new PhotoResolutionError('The device could not allocate this photo size.');
    }
    output.setClearColor(0, 0);
    const exportCamera = camera.clone();
    const aspect = width / height;
    exportCamera.fov = fitFov(camera.fov,camera.aspect,aspect);
    exportCamera.aspect = aspect;
    exportCamera.updateProjectionMatrix();
    output.render(scene, exportCamera);
    if (gl.isContextLost()) throw new PhotoResolutionError('The device lost the photo rendering context.');
    let canvas = output.domElement;
    if (grayscale) {
      // Apply the same monochrome effect to the actual PNG, not just CSS.
      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      let pixels;
      try {
        context.drawImage(output.domElement, 0, 0);
        pixels = context.getImageData(0, 0, width, height);
      } catch (error) {
        throw new PhotoResolutionError('The device could not allocate the grayscale image.', {cause:error});
      }
      grayscalePixels(pixels.data);
      context.putImageData(pixels, 0, 0);
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob || gl.isContextLost()) throw new PhotoResolutionError('The device could not encode this photo size.');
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
export function recordShowcase(canvas, duration, onComplete, onError, bitrate = 8000000, preferredFormat = null) {
  if (!canvas.captureStream || !globalThis.MediaRecorder) throw new Error('Video capture is unavailable on this device.');
  if (![10, 30, 60].includes(duration)) throw new Error('Invalid video duration.');
  const stream = canvas.captureStream(30);
  const highResolution = canvas.width * canvas.height > 2560 * 1440;
  const formats = highResolution ? ['video/webm;codecs=vp9', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'] : ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm', 'video/mp4'];
  if (preferredFormat && !MediaRecorder.isTypeSupported(preferredFormat)) {
    stream.getTracks().forEach(track => track.stop());
    throw new Error('Requested video codec is unavailable.');
  }
  const mimeType = preferredFormat || formats.find(type => MediaRecorder.isTypeSupported(type));
  let recorder;
  try {
    recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: bitrate });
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
    if (!chunks.length) return onError(new Error('Recording produced no video at the requested resolution. The device encoder may not support this size.'));
    onComplete(new Blob(chunks, { type }), type.includes('mp4') ? 'mp4' : 'webm');
  };
  try { recorder.start(1000); } catch (error) { cleanup(); throw error; }
  const stop = () => { if (recorder.state === 'recording') recorder.stop(); };
  timer = setTimeout(stop, duration * 1000);
  return stop;
}

/** Dedicated native-resolution renderer. Never upscale the preview canvas. */
export function createVideoSurface(scene, camera, preset, grayscale = false) {
  const {width,height} = preset;
  const output = new WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    output.dispose();
    output.forceContextLoss();
  }
  try {
    const gl = output.getContext();
    const [maxWidth,maxHeight] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    if (width>maxWidth || height>maxHeight || Math.max(width,height)>gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) throw new Error('Requested video resolution exceeds GPU limits.');
    output.setPixelRatio(1);
    output.setSize(width,height,false);
    output.setClearColor(0,1);
    const exportCamera=camera.clone();
    const canvas=grayscale ? document.createElement('canvas') : output.domElement;
    let context;
    if (grayscale) {
      canvas.width=width; canvas.height=height;
      context=canvas.getContext('2d');
      if (!context || !('filter' in context)) throw new Error('Grayscale video unsupported on this device.');
      context.filter='grayscale(1)';
    }
    function render() {
      if (disposed) return;
      if (gl.isContextLost()) throw new Error('Video renderer lost its GPU context.');
      exportCamera.copy(camera);
      exportCamera.aspect=width/height;
      exportCamera.fov=fitFov(camera.fov,camera.aspect,exportCamera.aspect);
      exportCamera.updateProjectionMatrix();
      output.render(scene,exportCamera);
      if (context) context.drawImage(output.domElement,0,0);
    }
    render();
    return {canvas,render,dispose};
  } catch (error) { dispose(); throw error; }
}
