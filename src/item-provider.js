import { parseItemCatalog } from './item-catalog.js';
import { readBounded } from './assets.js';
import config from '../public/assets/item-sources.json';
const LIMIT=128*1024*1024;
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
export function itemSources(){return parseItemSources(config,new URL('./assets/item-sources.json',location.href).href);}
export async function loadItemSource(entry,{signal,fetcher=fetch}={}){
  const response=await fetcher(entry.url,{signal,credentials:'omit'});
  if(!response.ok)throw new Error('Equipment catalog unavailable: HTTP '+response.status);
  const bytes=await readBounded(response,LIMIT,signal);
  const result=parseItemCatalog(JSON.parse(new TextDecoder().decode(bytes)));
  if(result.source!==entry.source)throw new Error('Equipment catalog source mismatch.');
  return result;
}
