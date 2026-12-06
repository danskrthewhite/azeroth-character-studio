import bundledSources from '../public/assets/item-sources.json';
import { queryItems,itemReference } from './item-catalog.js';
import { itemSources,loadItemSource } from './item-provider.js';
import {cosmeticAppearanceMatches} from './cosmetic-sources.js';
const PAGE=24;
const KEYS=['expansionId','expansion','patch','year','material','weaponType','handedness','quality','acquisition','rewardMonth','collection'];
const labels={expansionId:'Expansion ID',expansion:'Expansion',patch:'Patch',year:'Year',material:'Armor material',weaponType:'Weapon type',handedness:'Handedness',quality:'Quality',acquisition:'Acquisition source',rewardMonth:'Reward month',collection:'Cosmetic collection'};
export function initItemBrowser($,onPick){
  const panel=$('item-browser'),source=$('item-source'),results=$('item-results'),status=$('item-browser-status');
  const catalogs=new Map();let entries=[],catalog=null,slot=null,offset=0,request=0,controller=null;
  try{entries=itemSources(bundledSources);}catch(e){status.textContent=e.message;}
  for(const entry of entries)source.add(new Option(entry.label,entry.source));
  const controls=new Map();
  for(const key of KEYS){const label=document.createElement('label');label.textContent=labels[key];const select=document.createElement('select');select.dataset.filter=key;label.append(select);$('item-filters').append(label);controls.set(key,select);select.onchange=()=>{offset=0;render();};}
  function fillFilters(){
    const available=catalog.items.filter(i=>i.slots.includes(slot));
    for(const [key,select] of controls){
      const values=[...new Set(available.flatMap(i=>key==='acquisition'?i.cosmetics.map(t=>t.acquisition):key==='rewardMonth'?i.cosmetics.map(t=>t.month):key==='collection'?i.cosmetics.map(t=>t.collection):[i[key]]).filter(v=>v!=null))].sort((a,b)=>typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b)));
      select.replaceChildren(new Option('All',''));
      for(const value of values)select.add(new Option(key==='collection'?([...catalog.cosmetics.collections,...catalog.cosmetics.nativeSets].find(c=>c.id===value)?.name??value):String(value),JSON.stringify(value)));
      select.disabled=!values.length;
    }
  }
  function filters(){
    const f={slot,search:$('item-search').value,sort:$('item-sort').value};
    for(const [key,select] of controls)if(select.value)f[key]=JSON.parse(select.value);
    for(const key of ['minItemLevel','maxItemLevel','minRequiredLevel','maxRequiredLevel']){const field=$(key);if(field.value!==''&&Number.isFinite(field.valueAsNumber))f[key]=field.valueAsNumber;}
    return f;
  }
  function render(){
    results.replaceChildren();if(!catalog)return;
    const {total,items}=queryItems(catalog,filters(),offset,PAGE);
    results.classList.toggle('item-gallery',$('item-view').value==='gallery');
    status.textContent=total?((offset+1)+'–'+(offset+items.length)+' of '+total+' items'):'No matching items.';
    if(catalog.offline)status.textContent+=' · cached offline';
    $('item-prev').disabled=offset===0;$('item-next').disabled=offset+PAGE>=total;
    for(const item of items){
      const card=document.createElement('article');card.className='item-result';
      const title=document.createElement('strong');title.textContent=item.name;
      if(item.iconUrl){try{const url=new URL(item.iconUrl,entries.find(e=>e.source===catalog.source).url);if(url.protocol==='https:'||url.origin===location.origin){const img=document.createElement('img');img.src=url.href;img.alt='';img.loading='lazy';img.onerror=()=>img.remove();card.append(img);}}catch{}}
      const meta=document.createElement('small');meta.textContent=['#'+item.id,item.material,item.weaponType,item.itemLevel==null?null:'ilvl '+item.itemLevel,item.requiredLevel==null?null:'Requires '+item.requiredLevel,item.expansion|| (item.expansionId==null?null:'Expansion '+item.expansionId)].filter(Boolean).join(' · ');
      const variant=document.createElement('select');variant.setAttribute('aria-label',item.name+' appearance');
      const activeFilters=filters();
      item.appearances.forEach((a,i)=>{if(cosmeticAppearanceMatches(item,a,activeFilters))variant.add(new Option('Appearance '+a.appearanceId+(a.modifierId==null?'':' · modifier '+a.modifierId)+' · display '+a.displayId,String(i)));});
      const choose=document.createElement('button');choose.type='button';choose.textContent='Select';choose.onclick=()=>{onPick(slot,itemReference(catalog,item,item.appearances[Number(variant.value)]),item.name);close();};
      const tags=document.createElement('small');tags.textContent=[...new Set(item.cosmetics.filter(t=>t.acquisition).map(t=>t.acquisition+(t.month?' · '+t.month:'')))].join(' / ');
      if(tags.textContent)card.append(tags);
      card.append(title,meta,variant,choose);results.append(card);
    }
  }
  function close(){request++;controller?.abort();panel.hidden=true;catalog=null;results.replaceChildren();}
  async function load(){
    const entry=entries.find(e=>e.source===source.value),token=++request;
    controller?.abort();controller=new AbortController();catalog=null;results.replaceChildren();$('item-prev').disabled=$('item-next').disabled=true;
    if(!entry){status.textContent='No authorized equipment catalog is configured. Existing outfit references are unchanged.';return;}
    status.textContent='Loading '+entry.label+' equipment…';
    try{const loaded=catalogs.get(entry.source)||await loadItemSource(entry,{signal:controller.signal});if(token!==request)return;catalogs.set(entry.source,loaded);catalog=loaded;offset=0;fillFilters();render();}
    catch(error){if(token===request)status.textContent=error.message;}
  }
  source.onchange=load;
  for(const id of ['item-sort','item-view','minItemLevel','maxItemLevel','minRequiredLevel','maxRequiredLevel'])$(id).onchange=()=>{offset=0;render();};
  let debounce;$('item-search').oninput=()=>{clearTimeout(debounce);debounce=setTimeout(()=>{offset=0;render();},180);};
  $('item-prev').onclick=()=>{offset=Math.max(0,offset-PAGE);render();};
  $('item-next').onclick=()=>{offset+=PAGE;render();};
  $('item-close').onclick=close;
  $('item-clear').onclick=()=>{onPick(slot,null,'');close();};
  return {get available(){return entries.length>0;},setSources(next){close();catalogs.clear();entries=[...next];source.replaceChildren(...entries.map(entry=>new Option(entry.label,entry.source)));},open(nextSlot,label){slot=nextSlot;panel.hidden=false;$('item-browser-title').textContent='Choose '+label;$('item-search').value='';for(const id of ['minItemLevel','maxItemLevel','minRequiredLevel','maxRequiredLevel'])$(id).value='';load();panel.scrollIntoView({block:'start'});},close};
}
