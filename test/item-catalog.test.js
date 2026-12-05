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
