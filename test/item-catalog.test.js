import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItemCatalog,queryItems,itemReference } from '../src/item-catalog.js';
const item={id:1,name:'Fixture sword',slots:['mainHand'],appearances:[{appearanceId:2,displayId:3}],patch:'1.0',itemLevel:50,requiredLevel:20};
test('catalog retains distinct native IDs and unknown metadata',()=>{
 const c=parseItemCatalog({version:1,source:'fixture',items:[item]});
 assert.equal(c.byId.get(1).appearances[0].displayId,3);
 assert.equal(c.byId.get(1).year,null);
 assert.equal(queryItems(c,{patch:'1.0',minItemLevel:40,maxRequiredLevel:25}).total,1);
 assert.equal(queryItems(c,{minRequiredLevel:40}).total,0);
 assert.equal(queryItems(c,{year:2026}).total,0);
 assert.equal(queryItems(c,{},1).items.length,0);
});
test('reject invalid and duplicate references',()=>{
 assert.throws(()=>parseItemCatalog({version:1,source:'fixture',items:[item,item]}));
 assert.throws(()=>parseItemCatalog({version:1,source:'fixture',items:[{...item,slots:['invalid']}]}));
 assert.throws(()=>parseItemCatalog({version:1,source:'fixture',items:[{...item,appearances:[{appearanceId:0,displayId:3}]}]}));
});

test('native reference retains source, exact variant and modifier zero',()=>{
 const c=parseItemCatalog({version:1,source:'retail',items:[{...item,expansionId:0,iconFileDataId:99,appearances:[{appearanceId:2,displayId:3,modifierId:0},{appearanceId:4,displayId:5,modifierId:1}]}]});
 const i=c.byId.get(1);
 assert.equal(i.appearances[0].modifierId,0);
 assert.equal(queryItems(c,{expansionId:0}).total,1);
 assert.deepEqual(itemReference(c,i,i.appearances[1]),{source:'retail',itemId:1,appearanceId:4,displayId:5,modifierId:1});
 assert.throws(()=>itemReference(c,i,{appearanceId:4,displayId:5}));
});

test('acquisition is optional and scoped to each exact appearance',()=>{
 const mixed = {...item,appearances:[
  {...item.appearances[0],acquisition:['bazaar','trading-post','bazaar']},
  {appearanceId:4,displayId:5,modifierId:1,acquisition:['trading-post']},
  {appearanceId:6,displayId:7,acquisition:[]},
 ]};
 const parse = items => parseItemCatalog({version:1,source:'retail',items});
 const catalog = parse([mixed]);
 const parsed = catalog.byId.get(1);
 assert.deepEqual(parsed.appearances.map(a=>a.acquisition),[['bazaar','trading-post'],['trading-post'],null]);
 assert.equal(parse([item]).byId.get(1).appearances[0].acquisition,null);
 assert.deepEqual(itemReference(catalog,parsed,parsed.appearances[1]),
  {source:'retail',itemId:1,appearanceId:4,displayId:5,modifierId:1});
 assert.throws(()=>parse([{...item,appearances:[{...item.appearances[0],acquisition:['vendor']}]}]),/Invalid appearance acquisition/);
});

test('acquisition filters variants before item pagination and composes with slot and search',()=>{
 const bazaar = {...item.appearances[0],acquisition:['bazaar']};
 const tradingPost = {appearanceId:4,displayId:5,acquisition:['trading-post']};
 const catalog = parseItemCatalog({version:1,source:'retail',items:[
  item,{...item,id:2,name:'Origin sword',appearances:[bazaar,tradingPost]},
  {...item,id:3,name:'Origin shield',slots:['offHand'],appearances:[tradingPost]},
  {...item,id:4,name:'Origin axe',appearances:[tradingPost]},
 ]});
 const filters = {acquisition:'trading-post',slot:'mainHand',search:'origin'};
 const result = queryItems(catalog,filters,1,1);
 assert.equal(result.total,2);
 assert.equal(result.items[0].id,2);
 assert.deepEqual(result.items[0].appearances.map(a=>a.appearanceId),[4]);
 assert.equal(itemReference(catalog,catalog.byId.get(2),result.items[0].appearances[0]).displayId,5);
 assert.equal(queryItems(catalog,{acquisition:'bazaar'}).items[0].appearances.length,1);
 assert.deepEqual(queryItems(catalog,{acquisition:'unknown'}).items.map(i=>i.id),[1]);
 assert.equal(queryItems(catalog,{search:'Origin sword'}).items[0].appearances.length,2);
});

test('mapping intersects acquisition on one exact appearance before paging',async()=>{
 const {parseEquipmentAssets}=await import('../src/equipment-assets.js');
 const variants=[{appearanceId:2,displayId:3,modifierId:0,acquisition:['bazaar']},
  {appearanceId:4,displayId:5,modifierId:1,acquisition:['trading-post']}];
 const catalog=parseItemCatalog({version:1,source:'fixture',items:[1,2,3].map(id=>({...item,id,appearances:variants}))});
 const entry=(id,body='donor')=>({body,compatibleBodies:body==='target'?[]:['target'],slot:'mainHand',
  item:itemReference(catalog,catalog.byId.get(id),catalog.byId.get(id).appearances[1]),
  url:'test.glb',poses:{drawn:{node:'palm'}}});
 const parse=entries=>parseEquipmentAssets({version:1,entries},'https://example.test/');
 const entries=[entry(1),entry(1,'other'),entry(2),entry(3,'target')];
 const filters={index:parse(entries),body:'target',slot:'mainHand',mappedOnly:true};
 const page=queryItems(catalog,filters,1,1);
 assert.equal(page.total,2);assert.equal(page.items[0].id,3);
 assert.deepEqual(page.items[0].appearances.map(a=>a.appearanceId),[4]);
 assert.equal(queryItems(catalog,{...filters,acquisition:'bazaar'}).total,0);
 assert.equal(queryItems(catalog,{...filters,acquisition:'trading-post'}).total,2);
 assert.equal(queryItems(catalog,{...filters,index:parse([...entries,entry(1,'target')])}).total,3);
 for(const mismatched of [{source:'other'},{displayId:7},{modifierId:0},{appearanceId:99}]){
  const one=entry(1); Object.assign(one.item,mismatched);
  assert.equal(queryItems(catalog,{...filters,index:parse([one])}).total,0);
 }
 assert.equal(queryItems(catalog,{...filters,body:null}).total,0);
 assert.equal(queryItems(catalog,{...filters,mappedOnly:false}).total,3);
 assert.equal(catalog.items[0].appearances.length,2);
});

test('skinned catalog filtering requires exact body and rejects malformed refresh',async()=>{
 const {parseEquipmentAssets}=await import('../src/equipment-assets.js');
 const catalog=parseItemCatalog({version:1,source:'fixture',items:[{...item,slots:['chest']}]});
 const pair={joint:'j',bone:'b'};
 const entry={body:'a',slot:'chest',url:'cloth.glb',sha256:'a'.repeat(64),
  item:itemReference(catalog,catalog.items[0],catalog.items[0].appearances[0]),binding:{space:'model',joints:[pair]}};
 const parse=patch=>parseEquipmentAssets({version:1,entries:[{...entry,...patch}]},'https://example.test/');
 const filters={index:parse({}),slot:'chest',mappedOnly:true};
 for(const patch of [{poses:{}},{slot:'mainHand'},{compatibleBodies:['b']},{sha256:null},{binding:null},
  {binding:{space:'world',joints:[pair]}},...[[],[null],[{joint:'j'}],[{bone:'b'}],[pair,{...pair,bone:'c'}],
   [pair,{...pair,joint:'k'}]].map(joints=>({binding:{space:'model',joints}}))]){
  assert.throws(()=>{filters.index=parse(patch)});
 }
 assert.equal(queryItems(catalog,{...filters,body:'a'}).total,1);
 assert.equal(queryItems(catalog,{...filters,body:'b'}).total,0);
});
