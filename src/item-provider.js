import { parseItemCatalog } from './item-catalog.js';
import { characterCatalogUrl, MAX_MANIFEST_BYTES, readBounded } from './assets.js';
import { parseEquipmentAssets } from './equipment-assets.js';
import config from '../public/assets/item-sources.json' with { type: 'json' };
const LIMIT=128*1024*1024;
export function parseItemSources(data,base) {
  if(data?.version!==1||!Array.isArray(data.sources))throw new Error('Invalid equipment source index.');
  const seen=new Set();
  return data.sources.map(s=>{
    if(!s||!['retail','forever','fixture'].includes(s.source)||seen.has(s.source)||typeof s.url!=='string'||!s.url)throw new Error('Invalid equipment source.');
    seen.add(s.source);
    const url=new URL(s.url,base);
    const origin = new URL(base);
    if(url.username||url.password||!(url.protocol==='https:'
      ||url.protocol==='http:'&&url.origin===origin.origin
      ||url.protocol==='file:'&&origin.protocol==='file:'))throw new Error('Equipment source must be HTTPS or application origin.');
    return {source:s.source,url:url.href,label:s.source==='retail'?'Retail':s.source==='forever'?'WoW Forever':'Test catalog'};
  });
}
export function itemSources(base=globalThis.location.href) {
  return parseItemSources(config,new URL('./assets/item-sources.json',base).href);
}

// Match the revision, items and equipment sections of the provider bootstrap.
export function parseEquipmentCatalog(data,base) {
  if(data?.version!==1||typeof data.revision!=='string'||!data.revision.trim()) {
    throw new Error('Invalid equipment catalog revision.');
  }
  return {revision:data.revision.trim(),sources:parseItemSources(data.items,base),
    equipment:parseEquipmentAssets(data.equipment,base)};
}

export async function loadEquipmentCatalog(value,{base=globalThis.location.href,fetcher=fetch,signal}={}) {
  const url = characterCatalogUrl(value,base,'equipment');
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  signal?.throwIfAborted();
  signal?.addEventListener('abort',cancel,{once:true});
  const timer = setTimeout(()=>request.abort(new DOMException('Equipment catalog request timed out.','TimeoutError')),15000);
  try {
    const response = await fetcher(url,{signal:request.signal,credentials:'omit',cache:'no-cache',redirect:'error'});
    if(!response.ok) throw new Error('Equipment catalog unavailable: HTTP '+response.status);
    const bytes = await readBounded(response,MAX_MANIFEST_BYTES,request.signal);
    return {...parseEquipmentCatalog(JSON.parse(new TextDecoder().decode(bytes)),url),url};
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
  }
}
export async function loadItemSource(entry,{signal,fetcher=fetch}={}){
  const response=await fetcher(entry.url,{signal,credentials:'omit',cache:'no-cache'});
  if(!response.ok)throw new Error('Equipment catalog unavailable: HTTP '+response.status);
  const bytes=await readBounded(response,LIMIT,signal);
  const result=parseItemCatalog(JSON.parse(new TextDecoder().decode(bytes)));
  if(result.source!==entry.source)throw new Error('Equipment catalog source mismatch.');
  return result;
}
