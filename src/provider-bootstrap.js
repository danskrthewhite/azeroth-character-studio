import {parseManifest,readBounded} from './assets.js';
import {parseEquipmentAssets} from './equipment-assets.js';
import {parseItemSources} from './item-provider.js';
const CACHE='acs-provider-v1',LIMIT=64*1024*1024;
export async function cachedProvider(value,base,cacheStorage=globalThis.caches){
 const url=checkedUrl(value,base);try{const cache=await cacheStorage?.open(CACHE),response=await cache?.match(url);if(!response?.ok)return null;const bytes=await readBounded(response,LIMIT);return {...parseProvider(JSON.parse(new TextDecoder().decode(bytes)),url),offline:true};}catch{return null;}
}
function checkedUrl(value,base){
 if(typeof value!=='string'||!value.trim())throw Error('Missing provider URL');
 const url=new URL(value,base);
 if(url.username||url.password||!(url.protocol==='https:'||(['http:','https:'].includes(url.protocol)&&url.origin===new URL(base).origin)))throw Error('Provider must use HTTPS or application origin');
 return url.href;
}
export function parseProvider(data,base){
 if(data?.version!==1||typeof data.revision!=='string'||!data.revision.trim())throw Error('Invalid provider revision');
 return {revision:data.revision,races:parseManifest(data.characters,base),sources:parseItemSources(data.items,base),equipment:parseEquipmentAssets(data.equipment,base)};
}
export async function loadProvider(value,base,{fetcher=fetch,cacheStorage=globalThis.caches,signal=AbortSignal.timeout(20000)}={}){
 const url=checkedUrl(value,base);let cache;
 try{cache=await cacheStorage?.open(CACHE);}catch{}
 async function validate(response){
  if(!response?.ok)throw Error('Provider unavailable');
  const bytes=await readBounded(response,LIMIT,signal);
  const data=JSON.parse(new TextDecoder().decode(bytes));
  return {bytes,provider:parseProvider(data,url)};
 }
 try{
  const {bytes,provider}=await validate(await fetcher(url,{signal,credentials:'omit',cache:'no-cache',redirect:'error'}));
  try{await cache?.put(url,new Response(bytes,{headers:{'Content-Type':'application/json'}}));}catch{}
  return {...provider,offline:false};
 }catch(error){
  // Use last known valid snapshot when the provider is unreachable. Separate
  // timeout for cache reading: a network timeout must not poison offline startup.
  const cached=await cache?.match(url);
  if(!cached?.ok)throw error;
  const bytes=await readBounded(cached,LIMIT);
  return {...parseProvider(JSON.parse(new TextDecoder().decode(bytes)),url),offline:true};
 }
}
