import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyGlb, assetCacheKey } from '../src/asset-integrity.js';
function fixture() {
 const b=new ArrayBuffer(24),v=new DataView(b);
 [0x46546c67,2,24,4,0x4e4f534a].forEach((n,i)=>v.setUint32(i*4,n,true));
 new Uint8Array(b).set(new TextEncoder().encode('{}  '),20);
 return b;
}
test('checks structure and optional hash',async()=>{
 const b=fixture(), hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 assert.equal(await verifyGlb(b,hash),b);
 await assert.rejects(verifyGlb(b,'0'.repeat(64)),/mismatch/);
 new DataView(b).setUint32(8,100,true);
 await assert.rejects(verifyGlb(b),/header/);
});
test('content identity deduplicates URLs',()=>{
 const hash='a'.repeat(64);
 assert.equal(assetCacheKey('https://a.example/a',hash),assetCacheKey('https://b.example/b',hash));
 assert.throws(()=>assetCacheKey('x','bad'));
});

test('model loader verifies downloads, recovers corrupt cache and shares valid content', async () => {
 const { fetchModel } = await import('../src/assets.js');
 const bytes=fixture(), hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 const entries=new Map([[assetCacheKey('https://one.example/model',hash),new Response(new Uint8Array(24))]]);
 let downloads=0;
 const cacheStorage={open:async()=>({
   match:async key=>entries.get(key)?.clone(),
   delete:async key=>entries.delete(key),
   put:async(key,response)=>entries.set(key,response.clone())
 })};
 const fetcher=async()=>{downloads++;return new Response(bytes);};
 await fetchModel('https://one.example/model',{sha256:hash,cacheStorage,fetcher});
 await fetchModel('https://two.example/model',{sha256:hash,cacheStorage,fetcher});
 assert.equal(downloads,1);
 await assert.rejects(fetchModel('https://one.example/invalid',{sha256:'0'.repeat(64),cacheStorage,fetcher}),/mismatch/);
 assert.equal(entries.size,1);
});

test('bounded reader rejects oversized streaming responses without content length', async()=>{
 const {readBounded}=await import('../src/assets.js');
 const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(8));controller.enqueue(new Uint8Array(8));controller.close();}});
 await assert.rejects(readBounded(new Response(stream),12),/size limit/);
 assert.equal((await readBounded(new Response(new Uint8Array(12)),12)).byteLength,12);
 const controller=new AbortController();controller.abort();
 await assert.rejects(readBounded(new Response(new Uint8Array(2)),12,controller.signal),/abort/i);
});

test('offline install deduplicates, survives interrupted and quota-limited revisions, and retries locally', async () => {
 const { installOfflineCharacter, readOfflineCharacters, offlineKey, readOfflineCharacter, fetchModel, matchesOfflineCharacter, parseManifest } = await import('../src/assets.js');
 const base = 'https://app.example/';
 const makeAsset = async (id, value) => {
   const bytes = fixture();
   new Uint8Array(bytes).set(new TextEncoder().encode('[' + value + '] '), 20);
   const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
   return { id, name: id, url: 'https://content.example/' + id, sha256, bytes };
 };
 const [a,b,c,pad,cloth] = await Promise.all(['a','b','c','pad','cloth'].map((id, i) => makeAsset(id,i)));
 const body = (id, appearances) => ({ id, name:id, customization:null, appearances:appearances.map(({bytes,...item})=>item) });
 const [race] = parseManifest({version:1,races:[{id:'test:race',name:'Race',source:'test',
   bodies:[body('first',[a,{...a,id:'same',url:a.url+'-duplicate'}]),body('next',[b,c])],
 }]},base);
 const [first,next] = race.bodies;
 const stores = new Map();
 let failPut = () => false;
 const cacheStorage = {open: async name => {
   if (!stores.has(name)) stores.set(name,new Map());
   const store = stores.get(name);
   return {
     match: async key => store.get(key)?.clone(),
     delete: async key => store.delete(key),
     put: async (key, response) => {
       if (failPut(key)) throw new DOMException('Storage quota reached', 'QuotaExceededError');
       store.set(key,response.clone());
     },
   };
 }};
 const downloads = [];
 const fetcher = async url => {
   downloads.push(url);
   return new Response([a,b,c,pad,cloth].find(asset=>asset.url===url).bytes);
 };
 const options = {cacheStorage,fetcher,base};
 assert.equal((await installOfflineCharacter(race,first,options)).modelBytes,24);
 const installedBody = async () => (await readOfflineCharacter(options))?.race.bodies[0].id;
 assert.equal(await installedBody(),'first');
 const renamed = body(first.id, first.appearances.map(item => ({...item, name:item.name + ' updated'})));
 const updatedRace = {...race, bodies:[renamed,next]};
 assert.equal(matchesOfflineCharacter(await readOfflineCharacter(options),race,first),true);
 assert.equal(matchesOfflineCharacter(await readOfflineCharacter(options),updatedRace,renamed),false);
 failPut = key => key.endsWith('/offline-character');
 await assert.rejects(installOfflineCharacter(updatedRace,renamed,options), {name:'QuotaExceededError'});
 assert.equal(matchesOfflineCharacter(await readOfflineCharacter(options),race,first),true);
 failPut = () => false;
 await installOfflineCharacter(updatedRace,renamed,options);
 assert.equal(matchesOfflineCharacter(await readOfflineCharacter(options),updatedRace,renamed),true);
 assert.deepEqual(downloads,[a.url]);
 const controller = new AbortController();
 await assert.rejects(installOfflineCharacter(race,next,{...options,signal:controller.signal,
   onProgress: ({completed}) => { if (completed === 1) controller.abort(); },
 }), /abort/i);
 assert.equal(await installedBody(),'first');
 failPut = key => key.endsWith(c.sha256);
 await assert.rejects(installOfflineCharacter(race,next,options), {name:'QuotaExceededError'});
 assert.equal(await installedBody(),'first');
 failPut = key => key.endsWith('/offline-character');
 await assert.rejects(installOfflineCharacter(race,next,options), {name:'QuotaExceededError'});
 assert.equal(await installedBody(),'first');
 failPut = () => false;
 assert.equal((await installOfflineCharacter(race,next,options)).modelBytes,48);
 assert.equal(await installedBody(),'next');
 assert.deepEqual(downloads,[a.url,b.url,c.url,c.url]);
 assert.deepEqual(await fetchModel(c.url,{...options,sha256:c.sha256,storedOnly:true}),c.bytes);
 const {emptyOutfit}=await import('../src/equipment.js');
 const {parseEquipmentAssets,resolveEquipmentAsset}=await import('../src/equipment-assets.js');
 const item={source:'retail',itemId:10,appearanceId:20,displayId:30,modifierId:0};
 const other={...item,source:'forever'};
 const itemAsset={body:'test:donor',compatibleBodies:['test:race:next'],slot:'mainHand',item,
   url:a.url,sha256:a.sha256,poses:{drawn:{node:'palm'},sheathed:{node:'back'}}};
 const equipmentIndex=parseEquipmentAssets({version:1,entries:[itemAsset,
   {...itemAsset,slot:'offHand'}]},base);
 const outfit=emptyOutfit();
 outfit.items={...outfit.items,mainHand:item,offHand:item,head:123,ranged:other};
 outfit.hiddenSlots=['offHand'];
 outfit.weaponPositions={mainHand:'drawn',offHand:'waist',ranged:'drawn'};
 const look={id:'look',name:'Dressed',source:'test',raceId:race.id,bodyId:next.id,
   appearanceId:b.id,customization:[],outfit,pose:{clip:'Walk',time:.25,effectTime:.5}};
 const installed=await installOfflineCharacter(race,next,{...options,look,equipmentIndex});
 assert.equal(installed.modelBytes,72,'Both slots and a prior body share the verified digest');
 let savedLook=(await readOfflineCharacter(options)).look;
 assert.deepEqual(savedLook.preset,look);
 assert.deepEqual(savedLook.slots.map(({slot,status,visible})=>[slot,status,visible]),[
   ['head','manual',true],['mainHand','stored',true],['offHand','unsupported pose',false],['ranged','unavailable',true],
 ]);
 assert.equal(resolveEquipmentAsset(savedLook.index,'test:race:next','mainHand',item).poses.sheathed.node,'back');
 assert.equal(resolveEquipmentAsset(savedLook.index,'test:race:next','mainHand',other),null);
 assert.deepEqual(downloads,[a.url,b.url,c.url,c.url]);
 const edited={...look,name:'Edited',pose:{...look.pose,time:.75}};
 failPut=key=>key.endsWith('/offline-character');
 await assert.rejects(installOfflineCharacter(race,next,{...options,look:edited,equipmentIndex}),{name:'QuotaExceededError'});
 assert.equal((await readOfflineCharacter(options)).look.preset.name,'Dressed');
 failPut=()=>false;
 const interrupted=new AbortController();
 await assert.rejects(installOfflineCharacter(race,next,{...options,look:edited,equipmentIndex,signal:interrupted.signal,
   onProgress:({completed})=>{if(completed===2) interrupted.abort()},
 }),/abort/i);
 assert.equal((await readOfflineCharacter(options)).look.preset.name,'Dressed');
 await installOfflineCharacter(race,next,{...options,look:edited,equipmentIndex});
 assert.equal((await readOfflineCharacter(options)).look.preset.pose.time,.75);
 assert.equal(downloads.length,4,'Metadata-only revision reuses character and equipment bytes');
 await (await cacheStorage.open('acs-models-v2')).delete(assetCacheKey(a.url,a.sha256));
 assert.equal(await readOfflineCharacter(options),null,'Missing equipment prevents marking a look complete');
 await (await cacheStorage.open('acs-models-v2')).delete(assetCacheKey(c.url,c.sha256));
 assert.equal(await installedBody(),undefined);
 await assert.rejects(fetchModel(c.url,{...options,sha256:c.sha256,storedOnly:true}),/Reinstall/);
 assert.equal(downloads.length,4);

 // Install one inherited rigid pair; a later catalog can repair the missing
 // hand but cannot downgrade the stored pair to a single transform.
 const {equipmentForOutfit,snapshotEquipment}=await import('../src/equipment-assets.js');
 const key='test:race:next';
 const pair={...itemAsset,slot:'shoulders',url:pad.url,sha256:pad.sha256,poses:{default:[
  {node:'left',part:'LeftCap',translation:[-1,2,3],rotation:[0,0,0,1],scale:[1,2,1]},
  {node:'right',part:'RightCap',translation:[1,2,3],rotation:[0,0,1,0],scale:[2,1,1]},
 ]}};
 const paired={...look,outfit:{...emptyOutfit(),items:{...emptyOutfit().items,shoulders:item,mainHand:item,offHand:item}}};
 const parse=entries=>parseEquipmentAssets({version:1,entries},base);
 const initial=parse([pair,itemAsset]);
 const checkPair=index=>{
  const snapshot=snapshotEquipment(index,key,paired.outfit);
  const records=snapshot.entries.filter(e=>e.slot==='shoulders');
  assert.equal(records.length,1);
  assert.deepEqual(records[0].poses,pair.poses);
  assert.equal(records[0].sha256,pad.sha256);
  assert.equal(records[0].body,key);
 };
 checkPair(initial);
 const firstPair=await installOfflineCharacter(race,next,{...options,look:paired,equipmentIndex:initial});
 assert.equal(firstPair.modelBytes,4*24);
 const stored=(await readOfflineCharacter(options)).look;
 checkPair(stored.index);
 assert.equal(stored.slots.find(s=>s.slot==='offHand').status,'unavailable');
 const refreshed=parse([{...pair,poses:{default:{node:'left'}}},{...itemAsset,slot:'offHand'}]);
 const repaired=equipmentForOutfit(key,paired.outfit,refreshed,stored.index,{repair:true});
 checkPair(repaired);
 const repairOptions={...options,look:paired,equipmentIndex:repaired};
 failPut=key=>key.endsWith('/offline-character');
 await assert.rejects(installOfflineCharacter(race,next,repairOptions),{name:'QuotaExceededError'});
 const prior=(await readOfflineCharacter(options)).look;
 assert.deepEqual(prior.slots,stored.slots);checkPair(prior.index);
 failPut=()=>false;
 assert.equal((await installOfflineCharacter(race,next,repairOptions)).modelBytes,4*24);
 const complete=(await readOfflineCharacter(options)).look;
 checkPair(complete.index);
 assert.deepEqual(complete.slots.map(s=>s.status),['stored','stored','stored']);
 assert.equal(downloads.filter(url=>url===pad.url).length,1);
 assert.ok(stores.get('acs-models-v2').has(assetCacheKey(pad.url,pad.sha256)));
 const binding={space:'model',joints:[{joint:'cloth',bone:'spine'}]};
 const chest={body:key,slot:'chest',covers:['TorsoPatch'],url:cloth.url,sha256:cloth.sha256,item,binding};
 const dressed={...paired,outfit:{...paired.outfit,items:{...paired.outfit.items,chest:item}}};
 const upgraded=equipmentForOutfit(key,dressed.outfit,parse([chest]),complete.index,{repair:true});
 await installOfflineCharacter(race,next,{...options,look:dressed,equipmentIndex:upgraded});
 const readChest=async()=>snapshotEquipment((await readOfflineCharacter(options)).look.index,key,dressed.outfit)
  .entries.filter(e=>e.slot==='chest');
 assert.deepEqual(await readChest(),[chest]);
 assert.throws(()=>parse([{...chest,poses:pair.poses}]));
 const keep=equipmentForOutfit(key,dressed.outfit,parse([{...chest,covers:['Different'],binding:{space:'model',joints:[{joint:'x',bone:'y'}]}}]),upgraded,{repair:true});
 assert.deepEqual(snapshotEquipment(keep,key,dressed.outfit).entries.find(e=>e.slot==='chest'),chest);
 failPut=k=>k.endsWith('/offline-character');
 await assert.rejects(installOfflineCharacter(race,next,{...options,look:dressed,equipmentIndex:keep}),{name:'QuotaExceededError'});
 assert.deepEqual(await readChest(),[chest]);
 assert.equal(downloads.filter(url=>url===cloth.url).length,1);
 failPut=()=>false;
 const library=()=>readOfflineCharacters(options);
 const A=offlineKey(race,first), B=offlineKey(race,next);
 const before=downloads.length;
 const restarted=await library();
 assert.deepEqual([...restarted.keys()],[A,B]);
 assert.ok(matchesOfflineCharacter(restarted.get(A),updatedRace,renamed));
 assert.deepEqual(restarted.get(B).look.preset,dressed);
 const foreign={...race,source:'another:source'};
 await installOfflineCharacter(foreign,first,options);
 assert.deepEqual([...(await library()).keys()],[A,B,offlineKey(foreign,first)]);
 failPut=k=>k.endsWith('/offline-character');
 await assert.rejects(installOfflineCharacter(race,first,options),/quota/);
 assert.ok(matchesOfflineCharacter((await library()).get(A),updatedRace,renamed));
 failPut=()=>false;
 await installOfflineCharacter(race,first,options);
 assert.equal(downloads.length,before);
 assert.equal((await readOfflineCharacter(options)).race.source,race.source);
 const restored=(await library()).get(B).look;
 assert.deepEqual(snapshotEquipment(restored.index,key,restored.preset.outfit).entries.find(e=>e.slot==='chest'),chest);
 const meta=stores.get('acs-offline-character-v1'), url=[...meta.keys()][0];
 const data=await meta.get(url).clone().json();
 data.packs.at(-1).modelBytes=-1;
 meta.set(url,new Response(JSON.stringify(data)));
 assert.equal((await library()).has(A),false);
 assert.deepEqual((await library()).get(B).look.preset,dressed);
 await (await cacheStorage.open('acs-models-v2')).delete(assetCacheKey(cloth.url,cloth.sha256));
 assert.deepEqual([...(await library()).keys()],[offlineKey(foreign,first)]);
});

test('decoded look ownership transfers once and releases replaced or over-budget scenes', async () => {
  const {PreviousLook,decodedBytes} = await import('../src/decoded-look.js');
  const freed = [];
  const previous = new PreviousLook(scene => freed.push(scene));
  const values = new Float32Array(400);
  const scene = {traverse(visit) {
    visit({material:{map:{isTexture:true,image:{width:8,height:8}}}});
  }};
  const clips = [{tracks:[{name:'hip',times:values.subarray(0,4),values}]}];
  const cost = decodedBytes(scene,clips);
  assert.equal(cost,2048 + 8*8*10 + 384 + 6 + values.byteLength);
  const a = {digest:'a'.repeat(64),scene,cost};
  const b = {digest:'b'.repeat(64),scene:{},cost};
  previous.release(a,cost);
  assert.equal(previous.take(a.digest),a);
  assert.equal(previous.take(a.digest),null);
  assert.equal(freed.length,0);
  previous.release(a,cost);
  assert.equal(previous.take(b.digest),null,'A new digest must miss even when the URL is unchanged');
  assert.deepEqual(freed,[scene]);
  previous.release(b,cost-1);
  assert.equal(previous.take(b.digest),null);
  assert.deepEqual(freed,[scene,b.scene]);
  for (let i=0;i<30;i++) previous.release({...a,scene:{i}},cost);
  assert.equal(freed.length,31);
  previous.clear();
  previous.clear();
  assert.equal(freed.length,32);
});
