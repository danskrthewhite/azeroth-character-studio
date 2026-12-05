import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadProvider,parseProvider} from '../src/provider-bootstrap.js';
const base='https://studio.example/app/index.html',url='https://assets.example/provider.json';
const snapshot={version:1,revision:'fixture-1',characters:{version:1,races:[{id:'retail:human',name:'Human',source:'retail',bodies:[{id:'male',name:'Male',appearances:[{id:'default',name:'Default',url:'human.glb'}]}]}]},items:{version:1,sources:[{source:'retail',url:'items.json'}]},equipment:{version:1,entries:[]}};
test('provider resolves character and item assets relative to provider URL',()=>{
 const p=parseProvider(snapshot,url);assert.equal(p.races[0].bodies[0].appearances[0].url,'https://assets.example/human.glb');assert.equal(p.sources[0].url,'https://assets.example/items.json');
});
test('successful revision is cached, invalid refresh does not overwrite it',async()=>{
 const entries=new Map(),cacheStorage={open:async()=>({put:async(k,v)=>entries.set(k,v.clone()),match:async k=>entries.get(k)?.clone()})};
 const online=await loadProvider(url,base,{cacheStorage,fetcher:async()=>new Response(JSON.stringify(snapshot))});assert.equal(online.offline,false);
 const offline=await loadProvider(url,base,{cacheStorage,fetcher:async()=>{throw Error('offline');}});assert.equal(offline.offline,true);assert.equal(offline.revision,'fixture-1');
 const bad=await loadProvider(url,base,{cacheStorage,fetcher:async()=>new Response('{"version":99}')});assert.equal(bad.revision,'fixture-1');assert.equal(bad.offline,true);
});
test('reject insecure endpoints and missing provider without fallback',async()=>{
 await assert.rejects(loadProvider('http://other.example/provider.json',base,{fetcher:async()=>{throw Error('must not fetch');}}),/HTTPS/);
 await assert.rejects(loadProvider(url,base,{cacheStorage:null,fetcher:async()=>new Response('{}')}),/Invalid provider/);
});
