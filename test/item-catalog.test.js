import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItemCatalog,queryItems } from '../src/item-catalog.js';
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
