import { test } from 'node:test';
import assert from 'node:assert/strict';
import {videoPreset,fitFov} from '../src/capture-config.js';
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
