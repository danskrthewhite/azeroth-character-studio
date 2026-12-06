const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:800,height:800}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4173');
 const report=await page.evaluate(async()=>{
  const THREE=await import('/node_modules/three/build/three.module.js');
  const {GLTFLoader}=await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
  const gltf=await new GLTFLoader().loadAsync('/assets/native-weapon-probe.glb');
  const scene=new THREE.Scene();scene.background=new THREE.Color(0x202020);
  const model=gltf.scene;scene.add(model);
  const bounds=new THREE.Box3().setFromObject(model),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3()).length();
  if(!Number.isFinite(size)||size<=0)throw Error('Invalid native weapon bounds');
  model.position.sub(center);
  const camera=new THREE.PerspectiveCamera(40,1,.001,size*10);camera.position.set(size,size*.6,size*1.5);camera.lookAt(0,0,0);
  scene.add(new THREE.AmbientLight(0xffffff,2));const light=new THREE.DirectionalLight(0xffffff,3);light.position.set(1,2,3);scene.add(light);
  const renderer=new THREE.WebGLRenderer({preserveDrawingBuffer:true});renderer.setSize(512,512);
  document.body.replaceChildren(renderer.domElement);
  renderer.render(scene,camera);const shown=renderer.domElement.toDataURL();
  model.visible=false;renderer.render(scene,camera);const hidden=renderer.domElement.toDataURL();
  let meshes=0,textured=0;model.traverse(n=>{if(n.isMesh){meshes++;if([n.material].flat().some(m=>m?.map))textured++;}});
  renderer.dispose();
  return {meshes,textured,visiblePixels:shown!==hidden};
 });
 assert.ok(report.meshes>0&&report.textured>0&&report.visiblePixels);assert.deepEqual(errors,[]);
 fs.writeFileSync('native-weapon-browser.json',JSON.stringify({...report,errors},null,2));console.log(JSON.stringify({...report,errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
