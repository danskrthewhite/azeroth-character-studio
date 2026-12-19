import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {EquipmentRenderer} from '../src/equipment-renderer.js';
import {parseEquipmentAssets,resolveEquipmentAsset,equipmentForOutfit,snapshotEquipment} from '../src/equipment-assets.js';
import {emptyOutfit,setIndividualWeaponPosition,setSlotVisibility} from '../src/equipment.js';
const ref={source:'retail',itemId:42,appearanceId:101,displayId:201,modifierId:1};
const base='https://example.test/assets/equipment-assets.json';
const index=parseEquipmentAssets({version:1,entries:[{item:ref,body:'human:male',slot:'mainHand',url:'weapon.glb',poses:{drawn:{node:'hand'},sheathed:{node:'back'},back:{node:'back',translation:[0,1,0]}}}]},base);
function model(){const root=new THREE.Group(),hand=new THREE.Bone(),back=new THREE.Bone();hand.name='hand';back.name='back';root.add(hand,back);return {root,hand,back};}
test('real scene nodes follow animated skeleton, hide independently and move without reload',async()=>{
 const {root,hand,back}=model();let loads=0,disposed=0;
 const r=new EquipmentRenderer({index,load:async()=>{loads++;return new THREE.Group();},dispose:()=>disposed++});
 const outfit=emptyOutfit();outfit.items.mainHand=ref;
 r.setCharacter(root,'human:male');r.setOutfit(setIndividualWeaponPosition(outfit,'mainHand','drawn'));
 await Promise.resolve();const object=hand.children[0];assert.ok(object);
 hand.position.x=2;root.updateMatrixWorld(true);assert.equal(object.getWorldPosition(new THREE.Vector3()).x,2);
 r.setOutfit(setSlotVisibility(setIndividualWeaponPosition(outfit,'mainHand','drawn'),'mainHand',false));assert.equal(object.visible,false);
 r.setOutfit(setIndividualWeaponPosition(outfit,'mainHand','back'));assert.equal(object.parent,back);assert.equal(object.position.y,1);assert.equal(object.visible,true);
 r.setSuppressed(true);assert.equal(object.visible,false);r.setSuppressed(false);assert.equal(object.visible,true);assert.equal(loads,1);
 r.clear();assert.equal(disposed,1);assert.equal(back.children.length,0);
});
test('late asset loads never attach to a replacement character',async()=>{
 let resolve,disposed=0;const r=new EquipmentRenderer({index,load:()=>new Promise(res=>resolve=res),dispose:()=>disposed++});
 const a=model(),b=model(),outfit=emptyOutfit();outfit.items.mainHand=ref;
 r.setCharacter(a.root,'human:male');r.setOutfit(outfit);const old=resolve;
 r.setCharacter(b.root,'other:male');old(new THREE.Group());await Promise.resolve();
 assert.equal(disposed,1);assert.equal(a.back.children.length,0);assert.equal(b.back.children.length,0);
});
test('unknown attachment node is not guessed',async()=>{
 const root=new THREE.Group();let status;
 const r=new EquipmentRenderer({index,load:async()=>new THREE.Group(),dispose:()=>{},onStatus:s=>status=s});
 const outfit=emptyOutfit();outfit.items.mainHand=ref;r.setCharacter(root,'human:male');r.setOutfit(outfit);await Promise.resolve();
 assert.equal(status.errors,1);assert.equal(root.children.length,0);
});

const bloodElf = 'retail:blood-elf:male';
const skyborne = 'forever:skyborne:male';
const sharedWeapon = {item:ref,body:bloodElf,compatibleBodies:[skyborne],slot:'mainHand',
  url:'shared.glb',poses:{drawn:{node:'hand'},sheathed:{node:'back'}}};

test('exact body mapping takes precedence and ambiguous inheritance is unavailable',()=>{
 const competing = {...sharedWeapon,body:'retail:void-elf:male',url:'competing.glb'};
 const direct = {...sharedWeapon,body:skyborne,compatibleBodies:undefined,url:'direct.glb'};
 const parse = entries=>parseEquipmentAssets({version:1,entries},base);
 const get = entries=>resolveEquipmentAsset(parse(entries),skyborne,'mainHand',ref);
 assert.equal(get([sharedWeapon]).url,new URL('shared.glb',base).href);
 assert.equal(get([sharedWeapon,competing]),null);
 assert.equal(get([direct,competing,sharedWeapon]).url,new URL('direct.glb',base).href);
 assert.equal(resolveEquipmentAsset(parse([sharedWeapon]),skyborne,'ranged',ref),null);
 assert.equal(resolveEquipmentAsset(index,skyborne,'mainHand',ref),null);
 for(const compatibleBodies of [null,skyborne,[42],[' '],[bloodElf],[skyborne,skyborne]]){
  assert.throws(()=>parse([{...sharedWeapon,compatibleBodies}]),/Invalid compatible/);
 }
});

test('declared Skyborne body inherits a weapon and rigid armor with exact item identity',async()=>{
 const armor = {...ref,itemId:43,appearanceId:102};
 const sharedArmor = {...sharedWeapon,item:armor,slot:'head',url:'helmet.glb',poses:{default:{node:'head'}}};
 const sharedIndex = parseEquipmentAssets({version:1,entries:[sharedWeapon,sharedArmor]},base);
 let status;
 const renderer = new EquipmentRenderer({index:sharedIndex,load:async asset=>{
  const object = new THREE.Group();
  object.name = asset.url;
  return object;
 },dispose:()=>{},onStatus:result=>status=result});
 const outfit = emptyOutfit();
 outfit.items.mainHand = ref;
 outfit.items.head = armor;
 renderer.setOutfit(outfit);
 for(const body of [bloodElf,skyborne]){
  const {root,hand,back} = model();
  const head = new THREE.Bone();
  head.name = 'head';
  root.add(head);
  renderer.setCharacter(root,body);
  await Promise.resolve();
  assert.equal(back.children[0].name,new URL('shared.glb',base).href);
  assert.equal(head.children[0].name,new URL('helmet.glb',base).href);
  assert.deepEqual(status,{requested:2,ready:2,errors:0,available:2,visible:2,visibleReady:2});
  renderer.setOutfit(setIndividualWeaponPosition(outfit,'mainHand','drawn'));
  assert.equal(hand.children[0].visible,true);
  renderer.setOutfit(outfit);
 }
 const recipient = model();
 renderer.setCharacter(recipient.root,skyborne);
 await Promise.resolve();
 assert.deepEqual(status,{requested:2,ready:1,errors:1,available:2,visible:2,visibleReady:1});
 renderer.setOutfit({...outfit,items:{mainHand:{...ref,source:'forever'},head:{...armor,modifierId:2}}});
 assert.equal(recipient.back.children.length,0);
 assert.deepEqual(status,{requested:2,ready:0,errors:0,available:0,visible:2,visibleReady:0});
 renderer.setOutfit(outfit);
 const unrelated = model();
 renderer.setCharacter(unrelated.root,'retail:human:male');
 await Promise.resolve();
 assert.equal(unrelated.back.children.length,0);
 assert.deepEqual(status,{requested:2,ready:0,errors:0,available:0,visible:2,visibleReady:0});
});

test('hosted equipment catalog validates both indexes and resolves compatible bodies',async()=>{
 const {itemSources,loadEquipmentCatalog,parseEquipmentCatalog} = await import('../src/item-provider.js');
 const bundled = itemSources(base);
 const provider = {version:1,revision:'r1',
  items:{version:1,sources:[{source:'retail',url:'items/retail.json'}]},
  equipment:{version:1,entries:[sharedWeapon]}};
 const loaded = await loadEquipmentCatalog(base,{base,fetcher:async()=>Response.json(provider)});
 assert.equal(loaded.revision,'r1');
 assert.equal(loaded.sources[0].url,new URL('items/retail.json',base).href);
 assert.equal(resolveEquipmentAsset(loaded.equipment,skyborne,'mainHand',ref).url,new URL('shared.glb',base).href);
 for(const invalid of [{items:{}},{equipment:{}},{revision:''},
  {equipment:{version:1,entries:[{...sharedWeapon,compatibleBodies:[null]}]}}]){
  assert.throws(()=>parseEquipmentCatalog({...provider,...invalid},base));
 }
 assert.deepEqual(itemSources(base),bundled);
});

test('replacing the attachment index reloads the same item and discards late assets',async()=>{
 const {root,back} = model();
 const next = parseEquipmentAssets({version:1,entries:[{...sharedWeapon,url:'updated.glb'}]},base);
 const previous = parseEquipmentAssets({version:1,entries:[sharedWeapon]},base);
 const pending = [];
 const disposed = [];
 const renderer = new EquipmentRenderer({index:previous,
  load:(asset,signal)=>new Promise(resolve=>pending.push({asset,signal,resolve})),
  dispose:object=>disposed.push(object)});
 const outfit = emptyOutfit();
 outfit.items.mainHand = ref;
 renderer.setCharacter(root,skyborne);
 renderer.setOutfit(outfit);
 renderer.setIndex(next);
 assert.equal(pending[0].signal.aborted,true);
 assert.equal(pending[1].asset.url,new URL('updated.glb',base).href);
 const latest = new THREE.Group();
 pending[1].resolve(latest);
 await Promise.resolve();
 const stale = new THREE.Group();
 pending[0].resolve(stale);
 await Promise.resolve();
 assert.deepEqual(back.children,[latest]);
 assert.deepEqual(disposed,[stale]);
});


test('hosted equipment refresh forwards caller cancellation on older WebViews',async t=>{
 t.mock.method(AbortSignal,'any',()=>{throw new TypeError('AbortSignal.any unavailable');});
 const { loadEquipmentCatalog } = await import('../src/item-provider.js');
 const controller = new AbortController();
 const reason = new Error('Replaced equipment refresh');
 const fetcher = async (_url,{signal}) => {
  controller.abort(reason);
  signal.throwIfAborted();
 };
 await assert.rejects(loadEquipmentCatalog(base,{base,signal:controller.signal,fetcher}),error=>error===reason);
});


test('repair fills the missing off hand while preserving the installed sheathed main hand',async()=>{
 const offhand={...ref,itemId:99};
 const outfit=emptyOutfit();
 outfit.items.mainHand=ref;
 outfit.items.offHand=offhand;
 const prior={...sharedWeapon,sha256:'a'.repeat(64)};
 const refreshed={...prior,url:'drawn-only.glb',sha256:'b'.repeat(64),poses:{drawn:{node:'hand'}}};
 const addition={...prior,slot:'offHand',item:offhand,url:'off-hand.glb',
  sha256:'c'.repeat(64),poses:{sheathed:{node:'back',translation:[-1,0,0]}}};
 const parse=entries=>parseEquipmentAssets({version:1,entries},base);
 const installed=parse([prior]);
 const latest=parse([refreshed,addition]);
 // Repair resolves only the outfit keys. Neither input index needs to be iterable.
 const access=index=>({get:key=>index.get(key)});
 const repair=equipmentForOutfit(skyborne,outfit,access(latest),access(installed),{repair:true});
 assert.equal(repair.size,2);
 const {entries,slots}=snapshotEquipment(repair,skyborne,outfit);
 assert.deepEqual(slots.map(({slot,pose,status})=>[slot,pose,status]),[
  ['mainHand','sheathed','stored'],['offHand','sheathed','stored'],
 ]);
 assert.deepEqual(entries.map(asset=>asset.sha256),[prior.sha256,addition.sha256]);
 assert.deepEqual(entries[0].poses,resolveEquipmentAsset(installed,skyborne,'mainHand',ref).poses);
 const renderer=new EquipmentRenderer({index:parse(entries),load:async()=>new THREE.Group(),dispose:()=>{}});
 const {root,back}=model();
 renderer.setOutfit(outfit);
 renderer.setCharacter(root,skyborne);
 await Promise.resolve();
 assert.equal(back.children.length,2);
 assert.deepEqual(back.children.map(object=>object.position.x),[0,-1]);
 assert.equal(resolveEquipmentAsset(equipmentForOutfit(skyborne,outfit,latest,installed),skyborne,'mainHand',ref).sha256,refreshed.sha256);
});

const mounts=[{node:'hand',translation:[-1,0,0]},{node:'back',scale:[2,2,2]}];
const armor={body:bloodElf,compatibleBodies:[skyborne],slot:'shoulders',item:ref,url:'pads.glb',poses:{default:mounts}};
const pads=(...entries)=>parseEquipmentAssets({version:1,entries},base);
const wearing=()=>{const outfit=emptyOutfit();outfit.items.shoulders=ref;return outfit;};

test('paired default mounts validate both transforms and preserve exact mapping precedence',()=>{
 const get=(...entries)=>resolveEquipmentAsset(pads(...entries),skyborne,'shoulders',ref);
 const other={...armor,body:'fixture:other'};
 assert.equal(get(armor).poses.default.length,2);
 assert.equal(get(armor,other),null);
 assert.equal(get(armor,other,{...armor,body:skyborne,compatibleBodies:[],url:'own.glb'}).url,new URL('own.glb',base).href);
 for(const pair of [[],[mounts[0]],[...mounts,mounts[1]],[mounts[0],mounts[0]], [null,mounts[1]],
  [mounts[0],{node:' '}],[mounts[0],{node:'b',rotation:[0,0,0,0]}],[{node:'a',scale:[1,0,1]},mounts[1]],
  [{node:'a',translation:[1,NaN,0]},mounts[1]]]) assert.throws(()=>pads({...armor,poses:{default:pair}}));
 assert.throws(()=>pads({...armor,slot:'mainHand'}));
 assert.throws(()=>pads({...armor,poses:{drawn:mounts}}));
});

test('one slot follows two independent bones and releases shared resources once',async()=>{
 const {root,hand,back}=model();
 let loads=0,status;
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());
 const freed=[];
 for(const resource of [mesh.geometry,mesh.material])resource.addEventListener('dispose',()=>freed.push(resource));
 const r=new EquipmentRenderer({index:pads(armor),load:async()=>{loads++;return mesh;},
  dispose:o=>{o.geometry.dispose();o.material.dispose();},onStatus:s=>status=s});
 const outfit=wearing();
 r.setCharacter(root,skyborne);r.setOutfit(outfit);await Promise.resolve();
 const [a]=hand.children,[b]=back.children;
 assert.notEqual(a,b);assert.equal(a.geometry,b.geometry);assert.equal(a.material,b.material);
 hand.position.x=4;back.position.y=-2;root.updateMatrixWorld(true);
 assert.equal(a.getWorldPosition(new THREE.Vector3()).x,3);
 assert.equal(b.getWorldPosition(new THREE.Vector3()).y,-2);
 assert.equal(b.scale.x,2);
 assert.deepEqual(status,{requested:1,ready:1,available:1,visible:1,visibleReady:1,errors:0});
 r.setOutfit(setSlotVisibility(outfit,'shoulders',false));assert.ok(!a.visible&&!b.visible);
 r.setOutfit(outfit);r.setSuppressed(true);assert.ok(!a.visible&&!b.visible);
 r.setSuppressed(false);assert.ok(a.visible&&b.visible);assert.equal(loads,1);
 r.setOutfit(emptyOutfit());r.clear();
 assert.equal(hand.children.length+back.children.length,0);
 assert.deepEqual(freed,[mesh.geometry,mesh.material]);
});

test('missing or ambiguous second mount never attaches the first half',async()=>{
 for(const duplicate of [false,true]){
  const {root,hand,back}=model();
  if(duplicate)root.add(back.clone());else root.remove(back);
  let status;
  const r=new EquipmentRenderer({index:pads(armor),load:async()=>new THREE.Group(),dispose:()=>{},onStatus:s=>status=s});
  r.setCharacter(root,bloodElf);r.setOutfit(wearing());await Promise.resolve();
  assert.equal(status.errors,1);assert.equal(status.visibleReady,0);assert.equal(status.ready,0);
  assert.equal(hand.children.length+back.children.length,0);r.clear();
 }
});

test('body or index replacement drops pending pairs without attaching either instance',async()=>{
 for(const replaceIndex of [false,true]){
  const {root,hand,back}=model();let resolve,disposed=0;
  const r=new EquipmentRenderer({index:pads(armor),load:()=>new Promise(res=>resolve=res),dispose:()=>disposed++});
  r.setCharacter(root,bloodElf);r.setOutfit(wearing());
  if(replaceIndex)r.setIndex(pads());else r.setCharacter(model().root,'unmapped');
  resolve(new THREE.Group());await Promise.resolve();
  assert.equal(hand.children.length+back.children.length,0);assert.equal(disposed,1);r.clear();
 }
});

const selectedPair=mounts.map((t,i)=>({...t,part:i?'RightCap':'LeftCap'}));
const asymmetric={...armor,poses:{default:selectedPair}};
function pieces(){
 const source=new THREE.Group(), material=new THREE.MeshBasicMaterial();
 for(const [i,name] of ['LeftCap','RightCap','Unused'].entries()){
  const mesh=new THREE.Mesh(i===0?new THREE.BoxGeometry():new THREE.ConeGeometry(),material);
  mesh.name=name;mesh.position.x=i+.25;mesh.rotation.z=.4;source.add(mesh);
 }
 return source;
}
test('distinct rigid parts retain authored local transforms and one owner on direct and inherited bodies',async()=>{
 const {disposeModel}=await import('../src/scene.js');
 for(const body of [bloodElf,skyborne]){
  const source=pieces(),{root,hand,back}=model();
  const resources=[source.children[0].material,...source.children.map(m=>m.geometry)];
  const counts=resources.map(()=>0);
  resources.forEach((v,i)=>v.addEventListener('dispose',()=>counts[i]++));
  const r=new EquipmentRenderer({index:pads(asymmetric),load:async()=>source,dispose:disposeModel});
  r.setCharacter(root,body);r.setOutfit(wearing());await Promise.resolve();
  const left=hand.children[0].children[0],right=back.children[0].children[0];
  assert.equal(left.geometry.type,'BoxGeometry');assert.equal(right.geometry.type,'ConeGeometry');
  assert.equal(left.position.x,.25);assert.equal(right.position.x,1.25);
  assert.ok(right.quaternion.equals(source.children[1].quaternion));
  hand.position.x=2;back.position.y=3;root.updateMatrixWorld(true);
  assert.equal(left.getWorldPosition(new THREE.Vector3()).x,1.25);
  assert.equal(right.getWorldPosition(new THREE.Vector3()).y,3);
  r.setSuppressed(true);assert.ok(!left.parent.visible&&!right.parent.visible);
  r.setIndex(pads());r.clear();assert.deepEqual(counts,[1,1,1,1]);
  assert.equal(hand.children.length+back.children.length,0);
 }
});
test('incomplete, overlapping, ambiguous or missing part pairs never render a half',async()=>{
 for(const part of [null,1,'',' RightCap','LeftCap',undefined]){
  assert.throws(()=>pads({...armor,poses:{default:[selectedPair[0],{...mounts[1],part}]}}));
 }
 assert.throws(()=>pads({...armor,poses:{default:[selectedPair[0],mounts[1]]}}));
 assert.throws(()=>pads({...armor,poses:{default:selectedPair[0]}}));
 for(const mutate of [s=>s.children[1].name='absent',s=>s.children[2].name='RightCap',
  s=>s.children[2].userData.name='RightCap',s=>s.children[0].add(s.children[1]),s=>s.children[1].isSkinnedMesh=true]){
  const source=pieces(),{root,hand,back}=model();mutate(source);
  let status,disposed=0;
  const r=new EquipmentRenderer({index:pads(asymmetric),load:async()=>source,dispose:()=>disposed++,onStatus:s=>status=s});
  r.setCharacter(root,bloodElf);r.setOutfit(wearing());await Promise.resolve();r.setSuppressed(false);
  assert.equal(status.errors,1);assert.equal(status.visibleReady,0);
  assert.equal(hand.children.length+back.children.length,0);r.clear();assert.equal(disposed,1);
 }
});
test('late asymmetric load releases the entire source after replacement',async()=>{
 const source=pieces(),{root,hand,back}=model();let resolve;const released=[];
 const r=new EquipmentRenderer({index:pads(asymmetric),load:()=>new Promise(done=>resolve=done),dispose:o=>released.push(o)});
 r.setCharacter(root,skyborne);r.setOutfit(wearing());r.setIndex(pads());
 resolve(source);await Promise.resolve();r.clear();
 assert.deepEqual(released,[source]);assert.equal(hand.children.length+back.children.length,0);
});

const clothEntry={item:ref,body:'human:male',slot:'chest',url:'cloth.glb',sha256:'c'.repeat(64),
 binding:{space:'model',joints:[{joint:'upper',bone:'spine'},{joint:'lower',bone:'hip'}]}};
const clothIndex=parseEquipmentAssets({version:1,entries:[clothEntry,{...clothEntry,item:{...ref,itemId:43}}]},base);
function torso(garment=false){
 const {root,hand}=model();
 const lower=new THREE.Bone(),upper=new THREE.Bone();
 lower.name=garment?'lower':'hip';upper.name=garment?'upper':'spine';
 upper.position.y=1;lower.add(upper);root.add(lower);root.updateMatrixWorld(true);
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,0,2,0,0,1.5,0],3));
 geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute([0,0,0,0,1,0,0,0,0,1,0,0],4));
 geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,.5,.5,0,0],4));
 const mesh=new THREE.SkinnedMesh(geometry,new THREE.MeshBasicMaterial());
 const skin=new THREE.Skeleton([lower,upper]);
 mesh.bind(skin,new THREE.Matrix4());root.add(mesh);
 return {root,hand,mesh,skin,lower,upper};
}
function dressed(){
 const outfit=emptyOutfit();outfit.items.chest=ref;return outfit;
}
test('garment retains inverse binds and follows live bends, frozen seek, visibility and swaps',async()=>{
 const body=torso(),cloth=torso(true),next=torso(true);
 const inverses=cloth.skin.boneInverses.map(m=>m.clone());
 const queue=[cloth,next];
 const r=new EquipmentRenderer({index:clothIndex,load:async()=>queue.shift().root,dispose:()=>{}});
 body.upper.rotation.z=Math.PI/2;
 r.setCharacter(body.root,'human:male');r.setOutfit(dressed());await Promise.resolve();
 assert.equal(body.upper.rotation.z,Math.PI/2);
 const check=(angle,top,blend)=>{
  body.upper.rotation.z=angle;body.root.updateMatrixWorld(true);
  const object=r.active.get('chest').object;
  for(const [i,expected] of [[0,[0,0,0]],[1,top],[2,blend]])
   assert.ok(object.getVertexPosition(i,new THREE.Vector3()).distanceTo(new THREE.Vector3(...expected))<1e-6);
 };
 check(Math.PI/2,[-1,1,0],[-.25,1.25,0]);
 check(0,[0,2,0],[0,1.5,0]);
 check(-Math.PI/2,[1,1,0],[.25,1.25,0]);
 const mesh=r.active.get('chest').object;
 r.setOutfit(setSlotVisibility(dressed(),'chest',false));assert.equal(mesh.visible,false);
 r.setOutfit(dressed());assert.equal(mesh.visible,true);
 check(-Math.PI/2,[1,1,0],[.25,1.25,0]);
 assert.deepEqual(cloth.skin.boneInverses,inverses);
 const swap=dressed();swap.items.chest={...ref,itemId:43};
 r.setOutfit(swap);await Promise.resolve();assert.equal(mesh.parent,null);
 check(Math.PI/2,[-1,1,0],[-.25,1.25,0]);
 r.clear();
});
test('bad bindings fail just the garment and never change body pose or rigid gear',async()=>{
 for(const corrupt of [
  c=>c.upper.name='wrong',c=>c.upper.name='lower',c=>c.upper.position.y=2,
  c=>c.skin.boneInverses.pop(),c=>c.mesh.geometry.attributes.skinWeight.setX(0,0),
  c=>c.mesh.geometry.attributes.skinWeight.setX(0,NaN),c=>c.mesh.geometry.attributes.skinIndex.setX(0,2),
  c=>c.root.add(new THREE.Mesh()),(c,b)=>b.skin.boneInverses[1].identity(),
  (c,b)=>b.root.add(b.upper.clone()),(c,b)=>b.upper.name='other',
 ]){
  const c=torso(true),b=torso();corrupt(c,b);b.upper.rotation.z=.4;
  let released=0;
  const r=new EquipmentRenderer({index:new Map([...index,...clothIndex]),
   load:async a=>a.binding?c.root:new THREE.Group(),dispose:o=>{if(o===c.root)released++}});
  const outfit=dressed();outfit.items.mainHand=ref;
  r.setCharacter(b.root,'human:male');r.setOutfit(setIndividualWeaponPosition(outfit,'mainHand','drawn'));
  await Promise.resolve();
  assert.ok(r.active.get('chest').error);assert.equal(r.active.get('chest').object,null);
  assert.equal(b.hand.children.length,1);assert.equal(b.upper.rotation.z,.4);
  r.clear();assert.equal(released,1);
 }
});
test('100 garment cycles and late body replacement dispose garment resources only',async()=>{
 const {disposeModel}=await import('../src/scene.js');
 const b=torso(),next=torso(),counts=[0,0,0,0];
 function watch({mesh,skin},body=false){
  mesh.material.map=new THREE.Texture();
  [mesh.geometry,mesh.material,mesh.material.map,skin].forEach((resource,i)=>{
   resource.dispose=()=>{assert.equal(body,false);counts[i]++};
  });
 }
 watch(b,true);watch(next,true);
 let resolve;
 const r=new EquipmentRenderer({index:clothIndex,load:()=>new Promise(done=>{resolve=done}),dispose:disposeModel});
 r.setOutfit(dressed());
 for(let i=0;i<101;i++){
  const c=torso(true);watch(c);r.setCharacter(b.root,'human:male');
  const finish=resolve;
  if(i===100)r.setCharacter(next.root,'human:male');
  finish(c.root);await Promise.resolve();
  if(i<100)assert.equal(r.active.get('chest').object.skeleton.bones[1],b.upper);
  r.clear();assert.equal(b.root.children.length,4);assert.equal(next.root.children.length,4);
  assert.equal(b.upper.parent,b.lower);
 }
 assert.deepEqual(counts,[101,101,101,101]);
});

const regionEntry={body:'human:male',slot:'chest',item:ref,url:'vest.glb',
 poses:{default:{node:'hand'}},covers:['Patch','Hidden']};
const regionIndex=(...entries)=>parseEquipmentAssets({version:1,entries},base);
function regions(){
 const {root,hand}=model();
 const [patch,hidden,control]=['Patch','Hidden','Control'].map(name=>{
  const mesh=triangle();mesh.name=name;root.add(mesh);return mesh;
 });
 hidden.visible=false;
 return {root,hand,patch,hidden,control};
}
test('exact-body coverage is atomic and only resolves safe original leaf meshes',async()=>{
 for(const patch of [{covers:null},{covers:[]},{covers:['']},{covers:['A','A']},{covers:[' a']},
  {covers:[1]},{compatibleBodies:['other']},{slot:'offHand'}])
  assert.throws(()=>regionIndex({...regionEntry,...patch}));
 for(const name of ['missing','hand','Root','Attachment','duplicate','parent','Control']){
  const b=regions();b.root.name='Root';
  const parent=new THREE.Mesh();parent.name='parent';parent.add(new THREE.Bone());
  const duplicate=new THREE.Mesh();duplicate.name='duplicate';
  b.root.add(parent,duplicate,duplicate.clone());
  parent.visible=duplicate.visible=b.root.children.at(-1).visible=false;
  const r=new EquipmentRenderer({index:regionIndex({...regionEntry,covers:['Patch',name]}),
   load:async()=>Object.assign(triangle(),{name:'Attachment'}),dispose:()=>{}});
  r.setCharacter(b.root,'human:male');r.setOutfit(dressed());await Promise.resolve();
  assert.ok(r.active.get('chest').error,name);assert.ok(b.patch.visible && b.hand.visible && b.root.visible);
  assert.equal(b.hidden.visible,false);r.clear();
 }
});
test('coverage union restores original visibility through toggles, swaps, failures and cached bodies',async()=>{
 const b=regions(),other=regions();
 const index=regionIndex(regionEntry,{...regionEntry,slot:'shirt',covers:['Patch']},
  {...regionEntry,item:{...ref,itemId:43},url:'fail.glb'});
 const r=new EquipmentRenderer({index,load:async asset=>{
  if(asset.url.endsWith('fail.glb'))throw Error('offline');
  return triangle();
 },dispose:()=>{}});
 const both=dressed();both.items.shirt=ref;
 r.setCharacter(b.root,'human:male');r.setOutfit(both);
 assert.equal(b.patch.visible,true);await Promise.resolve();
 assert.equal(b.patch.visible,false);assert.equal(b.control.visible,true);
 r.setOutfit(setSlotVisibility(both,'chest',false));assert.equal(b.patch.visible,false);
 r.setSuppressed(true);assert.equal(b.patch.visible,true);assert.equal(b.hidden.visible,false);
 r.setSuppressed(false);assert.equal(b.patch.visible,false);
 r.setCharacter(other.root,'human:male');assert.equal(b.patch.visible,true);
 await Promise.resolve();assert.equal(other.patch.visible,false);
 r.setCharacter(b.root,'human:male');await Promise.resolve();
 assert.equal(other.patch.visible,true);assert.equal(b.patch.visible,false);
 const broken=dressed();broken.items.chest={...ref,itemId:43};
 r.setOutfit(broken);await Promise.resolve();
 assert.equal(b.patch.visible,true);assert.equal(b.hidden.visible,false);
 r.setOutfit(dressed());await Promise.resolve();assert.equal(b.patch.visible,false);
 r.setIndex(regionIndex({...regionEntry,poses:{default:{node:'missing'}}}));
 await Promise.resolve();assert.equal(b.patch.visible,true);
 r.clear();assert.equal(b.hidden.visible,false);
});
test('stale loads and empty gear cannot mask body meshes',async()=>{
 let resolve,disposed=0;
 const r=new EquipmentRenderer({index:regionIndex(regionEntry),load:()=>new Promise(done=>{resolve=done}),dispose:()=>disposed++});
 const a=regions(),b=regions();
 r.setCharacter(a.root,'human:male');r.setOutfit(dressed());const late=resolve;
 r.setCharacter(b.root,'human:male');late(triangle());resolve(new THREE.Group());
 await Promise.resolve();assert.equal(disposed,1);assert.ok(a.patch.visible && b.patch.visible);
 r.clear();
});
test('raw GLB zero weights fail before GLTFLoader can normalize them',async()=>{
 const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
 const {garmentGuard}=await import('../src/equipment-renderer.js');
 const bin=Buffer.alloc(160);
 bin.writeFloatLE(1,12);bin.writeFloatLE(1,28);
 for(const offset of [64,80])bin.writeFloatLE(1,offset);
 for(let i=0;i<4;i++)bin.writeFloatLE(1,96+20*i);
 const gltf={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1]}],nodes:[{mesh:0,skin:0},{name:'joint'}],
  skins:[{joints:[1],inverseBindMatrices:3}],meshes:[{primitives:[{attributes:{POSITION:0,JOINTS_0:1,WEIGHTS_0:2}}]}],
  buffers:[{byteLength:bin.length}],bufferViews:[[0,36],[36,12],[48,48],[96,64]].map(([byteOffset,byteLength])=>({buffer:0,byteOffset,byteLength})),
  accessors:['VEC3','VEC4','VEC4','MAT4'].map((type,i)=>({bufferView:i,type,count:i===3?1:3,componentType:i===1?5121:5126,
   ...(i===0?{min:[0,0,0],max:[1,1,0]}:{})}))};
 const json=JSON.stringify(gltf),data=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4));
 const words=(...values)=>Buffer.from(new Uint32Array(values).buffer);
 const bytes=()=>Uint8Array.from(Buffer.concat([words(0x46546c67,2,28+data.length+bin.length,data.length,0x4e4f534a),
  data,words(bin.length,0x004e4942),bin])).buffer;
 const repaired=await new GLTFLoader().parseAsync(bytes(),'');
 assert.equal(repaired.scene.children[0].geometry.attributes.skinWeight.getX(0),1);
 const loader=new GLTFLoader().register(garmentGuard);
 await assert.rejects(loader.parseAsync(bytes(),''),/Invalid skin weights/);
 bin.writeFloatLE(1,48);await loader.parseAsync(bytes(),'');
});

function triangle(){
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
 return new THREE.Mesh(geometry,new THREE.MeshBasicMaterial());
}
async function coverageProbe(body,armor){
 let status;
 const renderer=new EquipmentRenderer({index:regionIndex(regionEntry),load:async()=>armor,
  dispose:()=>{},onStatus:value=>{status=value;}});
 renderer.setCharacter(body.root,'human:male');renderer.setOutfit(dressed());await Promise.resolve();
 return {renderer,status};
}
function rejected(body,{status,renderer}){
 assert.deepEqual([body.patch.visible,status.ready,status.visibleReady,status.errors],[true,0,0,1]);
 assert.equal(renderer.active.get('chest').object.visible,false);
 renderer.clear();
}
test('BLEND GLB with alpha zero cannot hide a body patch',async()=>{
 const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
 const json=JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
  meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],
  materials:[{alphaMode:'BLEND',pbrMetallicRoughness:{baseColorFactor:[1,1,1,0]}}],
  buffers:[{byteLength:36}],bufferViews:[{buffer:0,byteLength:36}],
  accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}]});
 const data=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4));
 const words=(...values)=>Buffer.from(new Uint32Array(values).buffer);
 const bytes=Uint8Array.from(Buffer.concat([words(0x46546c67,2,64+data.length,data.length,0x4e4f534a),
  data,words(36,0x004e4942),Buffer.from(triangle().geometry.attributes.position.array.buffer)])).buffer;
 const {scene}=await new GLTFLoader().parseAsync(bytes,'');
 assert.equal(scene.children[0].material.opacity,0);
 const b=regions();rejected(b,await coverageProbe(b,scene));
});
test('invisible fallback cannot count as the surviving body',async()=>{
 const b=regions();b.control.material.visible=false;
 rejected(b,await coverageProbe(b,triangle()));
});
test('empty armor cannot hide a patch',async()=>{
 const b=regions();rejected(b,await coverageProbe(b,new THREE.Mesh()));
});

test('same draw and group rules for armor and surviving body geometry',async()=>{
 for(const change of [
  m=>m.geometry.setDrawRange(1,3),m=>m.geometry.setIndex([0,1]),
  m=>m.geometry.deleteAttribute('position'),m=>m.material.visible=false,
  m=>m.material.colorWrite=false,m=>Object.assign(m.material,{transparent:true,opacity:0}),
  m=>{m.material=[m.material];},
  m=>{m.material=[m.material];m.geometry.addGroup(0,2,0);},
  m=>{m.material=[m.material];m.geometry.addGroup(0,3,1);},
  m=>{m.material=[m.material,new THREE.MeshBasicMaterial()];m.material[0].visible=false;
      m.geometry.addGroup(0,3,0);m.geometry.addGroup(3,3,1);},
 ]){
  for(const armor of [true,false]){
   const b=regions(),gear=triangle();change(armor?gear:b.control);
   rejected(b,await coverageProbe(b,gear));
  }
 }
 const b=regions(),gear=triangle();
 for(const mesh of [gear,b.control]){
  mesh.material=[new THREE.MeshBasicMaterial({visible:false}),mesh.material];
  mesh.geometry.addGroup(0,3,1);
 }
 const {renderer,status}=await coverageProbe(b,gear);
 assert.equal(status.visibleReady,1);assert.equal(b.patch.visible,false);renderer.clear();
});
test('hidden parent and a non-drawing second instance reject the whole pair',async()=>{
 const b=regions();b.hand.visible=false;
 rejected(b,await coverageProbe(b,triangle()));
 b.hand.visible=true;
 const pair={...regionEntry,poses:{default:[{node:'hand',part:'a'},{node:'back',part:'b'}]}};
 const gear=new THREE.Group(),a=triangle(),other=triangle();
 a.name='a';other.name='b';other.material.colorWrite=false;gear.add(a,other);
 const r=new EquipmentRenderer({index:regionIndex(pair),load:async()=>gear,dispose:()=>{}});
 r.setCharacter(b.root,'human:male');r.setOutfit(dressed());await Promise.resolve();
 assert.ok(r.active.get('chest').error);assert.ok(b.patch.visible);
 assert.equal(r.active.get('chest').object.visible,false);assert.equal(r.active.get('chest').twin.visible,false);
 r.clear();
});
test('proposed union releases a prior owner without losing the last drawable region on cached reuse',async()=>{
 const b=regions(),outfit=dressed();outfit.items.shirt=ref;
 const shirt={...regionEntry,slot:'shirt',covers:['Control']};
 const r=new EquipmentRenderer({index:regionIndex(regionEntry,shirt),load:async()=>triangle(),dispose:()=>{}});
 for(let i=0;i<20;i++){
  r.setOutfit(setSlotVisibility(outfit,'shirt',false));r.setCharacter(b.root,'human:male');await Promise.resolve();
  assert.ok(!b.patch.visible && b.control.visible);
  r.setOutfit(setSlotVisibility(outfit,'chest',false));
  assert.ok(b.patch.visible && !b.control.visible);
  r.setOutfit(outfit);assert.ok(r.active.get('chest').error);assert.ok(!r.active.get('shirt').error);
  r.setSuppressed(true);assert.ok(b.patch.visible && b.control.visible);
  r.clear();assert.equal(b.hidden.visible,false);r.setSuppressed(false);
 }
});
