import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseItemCatalog,queryItems} from '../src/item-catalog.js';
import {cosmeticAppearanceMatches} from '../src/cosmetic-sources.js';
test('native sets preserve modifier identity without asserting acquisition source',()=>{
 const catalog=parseItemCatalog({version:1,source:'retail',items:[{id:1,name:'Fixture',slots:['head'],appearances:[{appearanceId:2,displayId:3,modifierId:0},{appearanceId:2,displayId:4,modifierId:1}]}],cosmetics:{version:1,source:'retail',collections:[],nativeSets:[{id:'set:1',name:'Fixture set',evidence:'synthetic test',members:[{itemId:1,appearanceId:2,modifierId:1}]}]}});
 assert.equal(queryItems(catalog,{collection:'set:1'}).total,1);
 assert.equal(queryItems(catalog,{acquisition:'Trading Post'}).total,0);
 assert.equal(cosmeticAppearanceMatches(catalog.items[0],catalog.items[0].appearances[0],{collection:'set:1'}),false);
 assert.equal(cosmeticAppearanceMatches(catalog.items[0],catalog.items[0].appearances[1],{collection:'set:1'}),true);
});
