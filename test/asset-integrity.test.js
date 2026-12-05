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
