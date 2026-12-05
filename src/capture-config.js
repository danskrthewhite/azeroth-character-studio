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

export const ASPECT_RATIOS = Object.freeze(['16:9','9:16','4:3','3:4','1:1','4:5','5:4','16:8','8:16','21:9','9:21','3:2','2:3']);
export function captureDimensions(ratio, quality) {
  const match = /^(\d{1,3}):(\d{1,3})$/.exec(ratio);
  if (!match || ![1920,2560,3840].includes(quality)) throw new Error('Invalid capture format.');
  let a=Number(match[1]), b=Number(match[2]);
  if (a<1||b<1||Math.max(a,b)/Math.min(a,b)>4) throw new Error('Aspect ratio must be between 1:4 and 4:1.');
  const gcd=(x,y)=>y?gcd(y,x%y):x;
  const g=gcd(a,b);a/=g;b/=g;
  // Exact ratio, even dimensions for video encoders, no upscaling beyond selected long edge.
  const scale=2*Math.floor(quality/(2*Math.max(a,b)));
  if(scale<2)throw new Error('Ratio needs smaller integer terms at this quality.');
  return {width:a*scale,height:b*scale,bitrate:Math.round(12000000*(a*b*scale*scale)/(1920*1080))};
}
export function fitPreviewRect(width,height,aspect) {
  if (![width,height,aspect].every(v=>Number.isFinite(v)&&v>0)) throw new Error('Invalid preview dimensions.');
  const w=Math.min(width,height*aspect),h=w/aspect;
  return {width:w,height:h,left:(width-w)/2,top:(height-h)/2};
}
