import { test } from 'node:test';
import assert from 'node:assert/strict';
import {videoPreset,fitFov,captureDimensions,ASPECT_RATIOS,fitPreviewRect,photoDimensions,previewBufferSize,supportsPhoto} from '../src/capture-config.js';
test('video presets are native dimensions with increasing bitrate targets',()=>{
 assert.deepEqual(videoPreset('3840,2160'),{width:3840,height:2160,bitrate:48000000});
 assert.equal(videoPreset('1080,1920').height,1920);
 assert.ok(videoPreset('2560,1440').bitrate>videoPreset('1920,1080').bitrate);
 assert.throws(()=>videoPreset('invalid'));
});
test('narrow exports preserve horizontal framing',()=>{
 const fov=35, source=16/9,target=9/16;
 const fitted=fitFov(fov,source,target);
 assert.ok(Math.abs(Math.tan(fitted*Math.PI/360)*target-Math.tan(fov*Math.PI/360)*source)<1e-10);
 assert.equal(fitFov(35,source,source),35);
 assert.throws(()=>fitFov(35,0,1));
});

test('all aspect ratios preserve exact proportions and even native encoder dimensions',()=>{
 for(const ratio of ASPECT_RATIOS)for(const quality of [1920,2560,3840]){
  const [a,b]=ratio.split(':').map(Number),{width,height}=captureDimensions(ratio,quality);
  assert.equal(width*b,height*a);assert.equal(width%2,0);assert.equal(height%2,0);
  assert.ok(Math.max(width,height)<=quality);assert.ok(width>0&&height>0);
 }
 assert.equal(captureDimensions('3:4',3840).width,2880);
 assert.equal(captureDimensions('8:16',1920).height,1920);
 assert.throws(()=>captureDimensions('0:1',1920));assert.throws(()=>captureDimensions('5:1',1920));
 assert.deepEqual(fitPreviewRect(1200,800,0.5),{width:400,height:800,left:400,top:0});
});

test('8K stills use native dimensions and honor GPU and area limits independently of video',()=>{
 const landscape=photoDimensions('16:9',7680);
 const portrait=photoDimensions('9:16',7680);
 assert.deepEqual(landscape,{width:7680,height:4320});
 assert.deepEqual(portrait,{width:4320,height:7680});
 assert.throws(()=>captureDimensions('16:9',7680));
 const limits={width:8192,height:8192};
 assert.ok(supportsPhoto(landscape,limits));
 assert.ok(supportsPhoto(portrait,limits));
 assert.ok(!supportsPhoto(portrait,{width:8192,height:4096}));
 assert.ok(!supportsPhoto(photoDimensions('1:1',7680),limits));
 assert.ok(supportsPhoto(photoDimensions('1:1',3840),limits));
});
test('preview respects display density, pixel budget and GPU dimensions',()=>{
 assert.deepEqual(previewBufferSize(800,450,3,{width:8192,height:8192}),{width:2400,height:1350});
 assert.deepEqual(previewBufferSize(800,450,3,{width:1200,height:1000}),{width:1200,height:675});
 assert.deepEqual(previewBufferSize(1920,1080,4,{width:8192,height:8192}),{width:3840,height:2160});
});
