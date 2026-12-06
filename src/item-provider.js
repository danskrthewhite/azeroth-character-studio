import { parseItemCatalog } from './item-catalog.js';
import { readBounded } from './assets.js';

const LIMIT=128*1024*1024,CACHE='acs-item-catalogs-v1';
export function parseItemSources(data,base) {
  if(data?.version!==1||!Array.isArray(data.sources))throw new Error('Invalid equipment source index.');
  const seen=new Set();
  return data.sources.map(s=>{
    if(!['retail','forever','fixture'].includes(s.source)||seen.has(s.source)||typeof s.url!=='string'||!s.url)throw new Error('Invalid equipment source.');
    seen.add(s.source);
    const url=new URL(s.url,base);
    if(url.protocol!=='https:'&&url.origin!==new URL(base).origin&&!(url.protocol==='file:'&&new URL(base).protocol==='file:'))throw new Error('Equipment source must be HTTPS or application origin.');
    return {source:s.source,url:url.href,label:s.source==='retail'?'Retail':s.source==='forever'?'WoW Forever':'Test catalog'};
  });
}
export function itemSources(config){return parseItemSources(config,new URL('./assets/item-sources.json',location.href).href);}
export async function loadItemSource(entry,{signal,fetcher=fetch,cacheStorage=globalThis.caches}={}){
 let cache;try{cache=await cacheStorage?.open(CACHE);}catch{}
 const key=entry.url;
 async function checked(response,activeSignal){
  if(!response?.ok)throw Error('Equipment catalog unavailable');
  const bytes=await readBounded(response,LIMIT,activeSignal);
  const result=parseItemCatalog(JSON.parse(new TextDecoder().decode(bytes)));
  if(result.source!==entry.source)throw Error('Equipment catalog source mismatch.');
  return {bytes,result};
 }
 try{
  const {bytes,result}=await checked(await fetcher(entry.url,{signal,credentials:'omit',cache:'no-cache'}),signal);
  try{await cache?.put(key,new Response(bytes,{headers:{'Content-Type':'application/json'}}));}catch{}
  return {...result,offline:false};
 }catch(error){
  signal?.throwIfAborted();
  try{const cached=await cache?.match(key);const {result}=await checked(cached,signal);return {...result,offline:true};}
  catch{throw error;}
 }
}
