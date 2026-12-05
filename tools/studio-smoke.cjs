const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5173');
  const resolution=process.env.ACS_VIDEO_RES || '1920,1080';
  const results=await page.evaluate(async(resolution)=>{
   const T=await import('/node_modules/three/build/three.module.js');
   const {createVideoSurface,recordShowcase,renderPng}=await import('/src/export.js');
   const {videoPreset}=await import('/src/capture-config.js');
   const scene=new T.Scene();
   scene.background=new T.Color(0x263344);
   const cube=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({color:0xff6600}));
   scene.add(cube);
   const camera=new T.PerspectiveCamera(35,16/9,0.1,100);
   camera.position.set(0,0,4);
   const png=await renderPng(scene,camera,3840,2160);
   const bitmap=await createImageBitmap(png);
   const pngSize=[bitmap.width,bitmap.height];bitmap.close();
   const preset=videoPreset(resolution);
   const surface=createVideoSurface(scene,camera,preset);
   let interval;
   try {
    const blob=await new Promise((resolve,reject)=>{
     const stop=recordShowcase(surface.canvas,10,resolve,reject,preset.bitrate);
     interval=setInterval(()=>{cube.rotation.y+=0.1;surface.render();},50);
     setTimeout(stop,1800);
    });
    const url=URL.createObjectURL(blob);
    try {
     const video=document.createElement('video');video.muted=true;video.preload='auto';
     await new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=()=>reject(new Error('Encoded video cannot be decoded'));video.src=url;});
     return {pngSize,videoSize:[video.videoWidth,video.videoHeight],videoBytes:blob.size,type:blob.type};
    } finally {URL.revokeObjectURL(url);}
   } finally {clearInterval(interval);surface.dispose();cube.geometry.dispose();cube.material.dispose();}
  },resolution);
  assert.deepEqual(results.pngSize,[3840,2160]);
  assert.deepEqual(results.videoSize,resolution.split(',').map(Number));
  assert.ok(results.videoBytes>1000);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(results));
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
