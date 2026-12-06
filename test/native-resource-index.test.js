import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseNativeResources,resolveResourceCandidates,selectUniqueFile} from '../src/native-resource-index.js';
test('resource identifiers resolve to distinct file candidates without guessing body variants',()=>{
 const index=parseNativeResources({version:1,source:'retail',models:[{resourceId:7,fileId:101,selector:{RaceID:1}},{resourceId:7,fileId:102,selector:{RaceID:2}}],textures:[{resourceId:9,fileId:200}]});
 const r=resolveResourceCandidates(index,{ModelResourcesID:[7,0,8],ModelMaterialResourcesID:[9]},'retail');
 assert.equal(r.models.length,3);assert.equal(r.models[1].component,1);assert.equal(r.models[2].candidates.length,0);
 assert.equal(selectUniqueFile(r.models[0].candidates),null);
 assert.equal(selectUniqueFile(r.models[0].candidates,{RaceID:1}),101);
 assert.equal(selectUniqueFile(r.textures[0].candidates),200);
 assert.equal(resolveResourceCandidates(index,{},'forever'),null);
});
test('reject invalid resource IDs and ambiguous exact matches',()=>{
 assert.throws(()=>parseNativeResources({version:1,source:'retail',models:[{resourceId:0,fileId:1}],textures:[]}));
 assert.equal(selectUniqueFile([{fileId:1,selector:{}},{fileId:2,selector:{}}]),null);
});
