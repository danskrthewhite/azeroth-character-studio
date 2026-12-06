import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadItemSource} from '../src/item-provider.js';
const entry={source:'retail',url:'https://assets.example/items.json'};
const data={version:1,source:'retail',items:[{id:42,name:'Fixture bow',slots:['ranged'],appearances:[{appearanceId:1,displayId:2}]}]};
test('validated catalogs survive offline restart and invalid refresh',async()=>{
 const entries=new Map(),cacheStorage={open:async()=>({put:async(k,v)=>entries.set(k,v.clone()),match:async k=>entries.get(k)?.clone()})};
 assert.equal((await loadItemSource(entry,{cacheStorage,fetcher:async()=>new Response(JSON.stringify(data))})).offline,false);
 const cached=await loadItemSource(entry,{cacheStorage,fetcher:async()=>{throw Error('offline');}});assert.equal(cached.offline,true);assert.equal(cached.items[0].id,42);
 const invalid=await loadItemSource(entry,{cacheStorage,fetcher:async()=>new Response(JSON.stringify({...data,source:'forever'}))});assert.equal(invalid.source,'retail');assert.equal(invalid.offline,true);
 const controller=new AbortController();controller.abort();await assert.rejects(loadItemSource(entry,{cacheStorage,signal:controller.signal,fetcher:async()=>{throw Error('cancelled');}}));
});
