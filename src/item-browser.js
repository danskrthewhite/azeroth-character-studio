import { ACQUISITION_LABELS,queryItems,itemReference,mappedAppearance } from './item-catalog.js';
import { itemSources,loadItemSource } from './item-provider.js';
const PAGE=24;
const KEYS=['expansionId','expansion','patch','year','material','weaponType','handedness','quality'];
const labels={expansionId:'Expansion ID',expansion:'Expansion',patch:'Patch',year:'Year',material:'Armor material',weaponType:'Weapon type',handedness:'Handedness',quality:'Quality'};
export function initItemBrowser($,onPick){
  const panel=$('item-browser'),source=$('item-source'),results=$('item-results'),status=$('item-browser-status');
  const catalogs=new Map();let entries=[],catalog=null,slot=null,offset=0,request=0,controller=null;
  let index=null,body=null;
  const mapped=$('item-mapped');
  function setMapping(nextIndex,nextBody) {
    if(index===nextIndex && body===nextBody)return;
    index=nextIndex;body=nextBody;
    if(!panel.hidden && catalog){offset=0;render();}
  }
  mapped.onchange=()=>{offset=0;render();};
  let revision = new AbortController();
  const controls=new Map();
  for(const key of KEYS){const label=document.createElement('label');label.textContent=labels[key];const select=document.createElement('select');select.dataset.filter=key;label.append(select);$('item-filters').append(label);controls.set(key,select);select.onchange=()=>{offset=0;render();};}
  const acquisitionLabel = document.createElement('label');
  acquisitionLabel.textContent = 'Acquisition';
  acquisitionLabel.id = 'item-acquisition-filter';
  acquisitionLabel.hidden = true;
  const acquisition = document.createElement('select');
  acquisition.dataset.filter = 'acquisition';
  acquisition.onchange = () => {offset=0;render();};
  acquisitionLabel.append(acquisition);
  $('item-filters').append(acquisitionLabel);
  function fillFilters(){
    const origins = new Set(catalog.items.flatMap(item =>
      item.appearances.flatMap(appearance => appearance.acquisition ?? ['unknown'])));
    acquisition.replaceChildren(new Option('All',''));
    for (const [origin, label] of Object.entries(ACQUISITION_LABELS)) {
      if (origins.has(origin)) acquisition.add(new Option(label,origin));
    }
    acquisitionLabel.hidden = acquisition.options.length === 1;
    if (!acquisitionLabel.hidden && origins.has('unknown')) acquisition.add(new Option('Unknown','unknown'));
    const available=catalog.items.filter(i=>i.slots.includes(slot));
    for(const [key,select] of controls){
      const values=[...new Set(available.map(i=>i[key]).filter(v=>v!=null))].sort((a,b)=>typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b)));
      select.replaceChildren(new Option('All',''));
      for(const value of values)select.add(new Option(String(value),JSON.stringify(value)));
      select.disabled=!values.length;
    }
  }
  function filters(){
    const f={slot,index,body,mappedOnly:mapped.checked,search:$('item-search').value,sort:$('item-sort').value};
    if (acquisition.value) f.acquisition = acquisition.value;
    for(const [key,select] of controls)if(select.value)f[key]=JSON.parse(select.value);
    for(const key of ['minItemLevel','maxItemLevel','minRequiredLevel','maxRequiredLevel']){const field=$(key);if(field.value!==''&&Number.isFinite(field.valueAsNumber))f[key]=field.valueAsNumber;}
    return f;
  }
  function render(){
    results.replaceChildren();if(!catalog)return;
    const {total,items}=queryItems(catalog,filters(),offset,PAGE);
    results.classList.toggle('item-gallery',$('item-view').value==='gallery');
    status.textContent=total?((offset+1)+'–'+(offset+items.length)+' of '+total+' items'):mapped.checked?'No mapped appearances match these filters.':'No matching items.';
    $('item-prev').disabled=offset===0;$('item-next').disabled=offset+PAGE>=total;
    for(const item of items){
      const card=document.createElement('article');card.className='item-result';
      const title=document.createElement('strong');title.textContent=item.name;
      if(item.iconUrl){try{const url=new URL(item.iconUrl,entries.find(e=>e.source===catalog.source).url);if(url.protocol==='https:'||url.origin===location.origin){const img=document.createElement('img');img.src=url.href;img.alt='';img.loading='lazy';img.onerror=()=>img.remove();card.append(img);}}catch{}}
      const meta=document.createElement('small');meta.textContent=['#'+item.id,item.material,item.weaponType,item.itemLevel==null?null:'ilvl '+item.itemLevel,item.requiredLevel==null?null:'Requires '+item.requiredLevel,item.expansion|| (item.expansionId==null?null:'Expansion '+item.expansionId)].filter(Boolean).join(' · ');
      const variant=document.createElement('select');variant.setAttribute('aria-label',item.name+' appearance');
      item.appearances.forEach((a,i)=>variant.add(new Option('Appearance '+a.appearanceId+(a.modifierId==null?'':' · modifier '+a.modifierId)+' · display '+a.displayId,String(i))));
      const mapping=document.createElement('small');
      mapping.className='mapping-status';
      mapping.setAttribute('role','status');
      variant.onchange=()=>{
        const selected=item.appearances[Number(variant.value)];
        mapping.textContent=!body?'No active body':mappedAppearance(catalog,item,selected,{index,body,slot})
          ?'Mapped · rendering not verified':'Not mapped to this body';
      };
      variant.onchange();
      const choose=document.createElement('button');choose.type='button';choose.textContent='Select';choose.onclick=()=>{onPick(slot,itemReference(catalog,catalog.byId.get(item.id),item.appearances[Number(variant.value)]),item.name);close();};
      card.append(title,meta,variant,mapping,choose);results.append(card);
    }
  }
  function close(){request++;controller?.abort();panel.hidden=true;catalog=null;results.replaceChildren();}
  async function load(){
    acquisition.value = '';
    acquisitionLabel.hidden = true;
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
  function setSources(nextEntries) {
    revision.abort();
    revision = new AbortController();
    request++;
    controller?.abort();
    catalogs.clear();
    catalog = null;
    const previous = source.value;
    entries = nextEntries;
    source.replaceChildren(...entries.map(entry=>new Option(entry.label,entry.source)));
    if (entries.some(entry=>entry.source===previous)) source.value = previous;
    if (!panel.hidden) load();
  }
  try { setSources(itemSources()); } catch (error) { status.textContent = error.message; }
  async function verifyItems(items) {
    const {signal} = revision;
    for (const [slot, ref] of Object.entries(items)) {
      // Manual item IDs are planning notes with no catalog appearance to resolve.
      if (ref === null || typeof ref !== 'object') continue;
      const entry = entries.find(source => source.source === ref.source);
      if (!entry) throw new Error('Equipment source unavailable: '+ref.source);
      const data = catalogs.get(entry.source) || await loadItemSource(entry,{signal});
      signal.throwIfAborted();
      catalogs.set(entry.source, data);
      const item = data.byId.get(ref.itemId);
      const variants = item?.appearances.filter(a => a.appearanceId === ref.appearanceId &&
        (ref.displayId == null || a.displayId === ref.displayId) && a.modifierId === (ref.modifierId ?? null));
      if (!item?.slots.includes(slot) || variants.length !== 1) throw new Error('Saved equipment unavailable: '+slot);
    }
  }
  return {verifyItems,setSources,setMapping,get available(){return entries.length>0;},open(nextSlot,label){slot=nextSlot;panel.hidden=false;$('item-browser-title').textContent='Choose '+label;$('item-search').value='';for(const id of ['minItemLevel','maxItemLevel','minRequiredLevel','maxRequiredLevel'])$(id).value='';load();panel.scrollIntoView({block:'start'});},close};
}
