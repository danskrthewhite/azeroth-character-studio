import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseItemCatalog,queryItems} from '../src/item-catalog.js';
import {cosmeticAppearanceMatches} from '../src/cosmetic-sources.js';
const items=[{id:10,name:'Fixture blade',slots:['mainHand'],appearances:[{appearanceId:11,displayId:21},{appearanceId:12,displayId:22}]},{id:20,name:'Fixture cloak',slots:['back'],appearances:[{appearanceId:31,displayId:41}]}];
const data={version:1,source:'retail',items,cosmetics:{version:1,source:'retail',collections:[{id:'jan',name:'Fixture arsenal',acquisition:'Trading Post',month:'2025-01',evidence:'synthetic test',members:[{itemId:10,appearanceId:11},{itemId:999}]},{id:'remix',name:'Fixture ensemble',acquisition:'Legion Remix Bazaar',evidence:'synthetic test',members:[{itemId:10,appearanceId:12},{itemId:20}]}]}};
test('source and month must match same reward, exact variants retained',()=>{
 const c=parseItemCatalog(data);
 assert.equal(c.cosmetics.missing.length,1);
 assert.equal(queryItems(c,{acquisition:'Trading Post',rewardMonth:'2025-01'}).total,1);
 assert.equal(queryItems(c,{acquisition:'Legion Remix Bazaar',rewardMonth:'2025-01'}).total,0);
 assert.equal(queryItems(c,{collection:'remix'}).total,2);
 assert.equal(cosmeticAppearanceMatches(c.items[0],c.items[0].appearances[1],{acquisition:'Trading Post'}),false);
 assert.equal(cosmeticAppearanceMatches(c.items[0],c.items[0].appearances[0],{acquisition:'Trading Post'}),true);
});
test('unknown acquisition remains unknown and cross-source collections rejected',()=>{
 assert.equal(queryItems(parseItemCatalog({version:1,source:'retail',items}),{acquisition:'Trading Post'}).total,0);
 assert.throws(()=>parseItemCatalog({...data,cosmetics:{...data.cosmetics,source:'forever'}}));
});
