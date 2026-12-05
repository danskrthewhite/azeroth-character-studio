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
