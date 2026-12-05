export const VIDEO_PRESETS = Object.freeze({
  '1920,1080': {width:1920,height:1080,bitrate:12000000},
  '1080,1920': {width:1080,height:1920,bitrate:12000000},
  '2560,1440': {width:2560,height:1440,bitrate:24000000},
  '3840,2160': {width:3840,height:2160,bitrate:48000000},
});
export function videoPreset(key) {
  if (!Object.hasOwn(VIDEO_PRESETS,key)) throw new Error('Unsupported recording resolution.');
  return {...VIDEO_PRESETS[key]};
}
export function fitFov(fov, sourceAspect, outputAspect) {
  if (![fov,sourceAspect,outputAspect].every(Number.isFinite) || fov<=0 || fov>=180 || sourceAspect<=0 || outputAspect<=0) throw new Error('Invalid camera framing.');
  if (outputAspect>=sourceAspect) return fov;
  return Math.min(179,2*Math.atan(Math.tan(fov*Math.PI/360)*sourceAspect/outputAspect)*180/Math.PI);
}
