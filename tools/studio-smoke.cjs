const { chromium } = require('playwright');
const assert = require('node:assert/strict');
async function verifyPreview(browser) {
 const results=[];
 for(const dpr of [1,3]) {
  const page=await browser.newPage({viewport:{width:900,height:700},deviceScaleFactor:dpr,hasTouch:dpr===3});
  try {
   await page.goto('http://127.0.0.1:5173');
   const quality=await page.evaluate(async () => {
    const T=await import('/node_modules/three/build/three.module.js');
    const {createScene}=await import('/src/scene.js');
    const stage=document.createElement('div');
    Object.assign(stage.style,{position:'fixed',inset:'0 auto auto 0',zIndex:100,width:'600px',height:'400px'});
    document.body.append(stage);
    const view=createScene(stage);
    view.setCompositionAspect(16/9);
    const geometry=new T.PlaneGeometry(2,1.125);
    const material=new T.ShaderMaterial({
     vertexShader:'varying vec2 uv0; void main(){uv0=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
     fragmentShader:'varying vec2 uv0; void main(){gl_FragColor=vec4(vec3(step(.5,fract(uv0.x*320.))),1.);}',
    });
    const panel=new T.Mesh(geometry,material);
    view.scene.add(panel);
    view.frame(panel);
    const sample=()=>{
     const {renderer,camera,scene}=view;
     renderer.render(scene,camera);
     const gl=renderer.getContext();
     const {drawingBufferWidth:w,drawingBufferHeight:h}=gl;
     const pixels=new Uint8Array(w*4);
     gl.readPixels(0,Math.floor(h/2),w,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
     let transitions=0,left=w,right=0;
     for(let x=0;x<w;x++){
      if (pixels[4*x+3]) {left=Math.min(left,x);right=x;}
      if (x>0 && pixels[4*x+3]===255 && pixels[4*(x-1)+3]===255 &&
          (pixels[4*x]>127)!==(pixels[4*(x-1)]>127)) transitions++;
     }
     const rect=renderer.domElement.getBoundingClientRect();
     return {css:[rect.width,rect.height],buffer:[w,h],transitions,coverage:(right-left)/w};
    };
    const landscape=sample();
    stage.style.width='400px';
    stage.style.height='600px';
    view.setCompositionAspect(9/16);
    const portrait=sample();
    view.setCompositionAspect(16/9);
    const detail=new T.Mesh(new T.BoxGeometry(1,1,0.12),new T.MeshBasicMaterial({color:0xff6600}));
    view.scene.remove(panel);
    view.scene.add(detail);
    view.frame(detail);
    const rect=view.renderer.domElement.getBoundingClientRect();
    const focused=view.focus(detail,rect.left+rect.width*.55,rect.top+rect.height*.5);
    view.zoomBy(.008);
    const check=()=>{
     view.updateProjection();
     view.renderer.render(view.scene,view.camera);
     const gl=view.renderer.getContext();
     const pixel=new Uint8Array(4);
     gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
     return {near:view.camera.near,distance:view.camera.position.distanceTo(view.controls.target),
       position:view.camera.position.toArray(),target:view.controls.target.toArray(),pixel:[...pixel]};
    };
    const before=check();
    view.renderer.setAnimationLoop(()=>{view.controls.update();view.updateProjection();});
    window.inspectDetail=check;
    window.panDetail=()=>view.setDragMode('pan');
    window.disposeDetail=()=>{view.dispose();geometry.dispose();material.dispose();detail.geometry.dispose();detail.material.dispose();};
    return {dpr:devicePixelRatio,limits:view.limits,landscape,portrait,focused,before,point:{x:rect.left+rect.width/2,y:rect.top+rect.height/2}};
   });
   assert.ok(quality.focused);
   assert.ok(quality.before.distance<0.03 && quality.before.near<quality.before.distance/10);
   assert.ok(quality.before.pixel[0]>150);
   const {x,y}=quality.point;
   const cdp=dpr===3?await page.context().newCDPSession(page):null;
   const drag=async()=>{
    if(cdp){
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
     await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+14,y:y+3}]});
     await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
     await page.mouse.move(x,y);await page.mouse.down();
     await page.mouse.move(x+14,y+3);await page.mouse.up();
    }
   };
   await drag();
   const orbited=await page.evaluate(()=>window.inspectDetail());
   assert.notDeepEqual(orbited.position,quality.before.position);
   assert.ok(orbited.target.every((value,index)=>Math.abs(value-quality.before.target[index])<1e-10));
   assert.ok(orbited.pixel[0]>150,'Selected surface clipped during close orbit');
   await page.evaluate(()=>window.panDetail());
   await drag();
   const panned=await page.evaluate(()=>window.inspectDetail());
   assert.notDeepEqual(panned.target,orbited.target);
   assert.ok(panned.pixel[0]>150,'Fine pan lost the close surface');
   await page.evaluate(()=>window.disposeDetail());
   results.push({...quality,orbited,panned});
  } finally {await page.close();}
 }
 const [standard,sharp]=results;
 for(const {landscape,portrait,dpr} of results){
  assert.deepEqual(landscape.css,[600,337.5]);
  assert.deepEqual(portrait.css,[337.5,600]);
  assert.deepEqual(landscape.buffer,[600*dpr,Math.floor(337.5*dpr)]);
  assert.deepEqual(portrait.buffer,[Math.floor(337.5*dpr),600*dpr]);
 }
 assert.ok(Math.abs(standard.landscape.coverage-sharp.landscape.coverage)<.005);
 assert.ok(sharp.landscape.transitions>standard.landscape.transitions*1.5);
 console.log(JSON.stringify({preview:results}));
}
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',message=>{if(message.text().startsWith('Codec support:'))console.log(message.text());});
  await page.goto('http://127.0.0.1:5173');
  const resolution=process.env.ACS_VIDEO_RES || '1920,1080';
  if (resolution==='1920,1080') await verifyPreview(browser);
  const results=await page.evaluate(async({resolution,preferredFormat})=>{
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
   const codecSupport=Object.fromEntries(['video/webm;codecs=vp8','video/webm;codecs=vp9','video/mp4'].map(type=>[type,MediaRecorder.isTypeSupported(type)]));
   console.log('Codec support:',JSON.stringify(codecSupport));
   let interval;
   try {
    const blob=await new Promise((resolve,reject)=>{
     const stop=recordShowcase(surface.canvas,10,resolve,reject,preset.bitrate,preferredFormat);
     interval=setInterval(()=>{cube.rotation.y+=0.1;surface.render();},50);
     setTimeout(stop,resolution==='3840,2160'?8000:3000);
    });
    const url=URL.createObjectURL(blob);
    try {
     const video=document.createElement('video');video.muted=true;video.preload='auto';
     await new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=()=>reject(new Error('Encoded video cannot be decoded'));video.src=url;});
     return {pngSize,videoSize:[video.videoWidth,video.videoHeight],videoBytes:blob.size,type:blob.type};
    } finally {URL.revokeObjectURL(url);}
   } finally {clearInterval(interval);surface.dispose();cube.geometry.dispose();cube.material.dispose();}
  },{resolution,preferredFormat:process.env.ACS_CODEC||null});
  assert.deepEqual(results.pngSize,[3840,2160]);
  assert.deepEqual(results.videoSize,resolution.split(',').map(Number));
  assert.ok(results.videoBytes>1000);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(results));
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
