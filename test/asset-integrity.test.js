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
 const { installOfflineCharacter, readOfflineCharacter, fetchModel, matchesOfflineCharacter, parseManifest } = await import('../src/assets.js');
 const base = 'https://app.example/';
 const makeAsset = async (id, value) => {
   const bytes = fixture();
   new Uint8Array(bytes).set(new TextEncoder().encode('[' + value + '] '), 20);
   const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
   return { id, name: id, url: 'https://content.example/' + id, sha256, bytes };
 };
 const [a,b,c] = await Promise.all(['a','b','c'].map((id, i) => makeAsset(id,i)));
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
   return new Response([a,b,c].find(asset=>asset.url===url).bytes);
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
 await (await cacheStorage.open('acs-models-v2')).delete(assetCacheKey(c.url,c.sha256));
 assert.equal(await installedBody(),undefined);
 await assert.rejects(fetchModel(c.url,{...options,sha256:c.sha256,storedOnly:true}),/Reinstall/);
 assert.equal(downloads.length,4);
});
