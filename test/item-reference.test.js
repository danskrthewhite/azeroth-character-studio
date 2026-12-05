import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyOutfit,saveOutfit,readOutfits,validateItemReference} from '../src/equipment.js';
test('exact source-scoped equipment and legacy item IDs coexist in saved outfits',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 const outfit=emptyOutfit();
 outfit.items.mainHand={source:'retail',itemId:42,appearanceId:100,displayId:201,modifierId:0};
 outfit.items.ranged={source:'forever',itemId:42,appearanceId:300,displayId:400,modifierId:2};
 outfit.items.head='123';
 saveOutfit('Exact',outfit,storage);
 assert.deepEqual(readOutfits(storage)[0].outfit,outfit);
 assert.throws(()=>validateItemReference({source:'retail',itemId:42,appearanceId:0}));
});
