const fs=require('node:fs');
const path=require('node:path');
const dir=path.join(process.cwd(),'public/assets');
fs.mkdirSync(dir,{recursive:true});
function model(name,color,attachment=false,dynamic=false) {
 const vertices=new Float32Array([-0.8,-0.8,0,0.8,-0.8,0,0,0.8,0]);
 const binary=Buffer.from(vertices.buffer);
 const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],materials:[{doubleSided:true,pbrMetallicRoughness:{baseColorFactor:color,metallicFactor:0,roughnessFactor:1}}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-0.8,-0.8,0],max:[0.8,0.8,0]}],bufferViews:[{buffer:0,byteOffset:0,byteLength:binary.length,target:34962}],buffers:[{byteLength:binary.length}]};
 if(!attachment){json.nodes.push({name:'fixture-hand',translation:[.65,.2,.1]},{name:'fixture-back',translation:[-.65,.2,.1]});json.scenes[0].nodes.push(1,2);}
 if(dynamic){
 json.nodes[0].name='fixture-skin';
 json.materials.push({doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[0,0,1,1],metallicFactor:0,roughnessFactor:1}});
 json.meshes.push({primitives:[{attributes:{POSITION:0},material:1}]});
 json.nodes.push({name:'fixture-blue-donor',mesh:1,scale:[0,0,0]},{name:'fixture-earring',mesh:1,translation:[.65,.3,.1],scale:[.15,.15,.15]});
 json.scenes[0].nodes.push(3,4);
 }
 const raw=Buffer.from(JSON.stringify(json));
 const padded=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]);
 const header=Buffer.alloc(20);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(20+padded.length+8+binary.length,8);header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16);
 const binHeader=Buffer.alloc(8);binHeader.writeUInt32LE(binary.length,0);binHeader.writeUInt32LE(0x004e4942,4);
 fs.writeFileSync(path.join(dir,name),Buffer.concat([header,padded,binHeader,binary]));
}
model('fixture-red.glb',[1,0,0,1]);model('fixture-blue.glb',[0,0,1,1]);
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({version:1,races:[{id:'retail:human',name:'Human',source:'fixture',bodies:[{id:'male',name:'Male',customization:{race:1,body:2,options:[{id:10,label:'Color',category:'Face & body',choices:[{id:20,label:'Red'},{id:21,label:'Blue'},{id:22,label:'Unavailable'}]},{id:11,label:'Fixture earrings',category:'Jewelry',choices:[{id:30,label:'None'},{id:31,label:'Gold'}]}],defaults:[{optionID:10,choiceID:20},{optionID:11,choiceID:30}]},appearances:[{id:'default',name:'Red',url:'fixture-red.glb',customization:[]},{id:'blue',name:'Blue',url:'fixture-blue.glb',customization:[{optionID:10,choiceID:21}]}]}]}]}));

if(process.env.ACS_ITEM_FIXTURE==='1'){
 fs.writeFileSync(path.join(dir,'item-sources.json'),JSON.stringify({version:1,sources:[{source:'retail',url:'fixture-retail.json'},{source:'forever',url:'fixture-forever.json'}]}));
 const make=(source,items)=>fs.writeFileSync(path.join(dir,'fixture-'+source+'.json'),JSON.stringify({version:1,source,items}));
 make('retail',[{id:42,name:'Fixture bow',slots:['mainHand','ranged'],weaponType:'bow',itemLevel:50,requiredLevel:20,expansionId:0,appearances:[{appearanceId:100,displayId:200,modifierId:0},{appearanceId:101,displayId:201,modifierId:1}]},{id:43,name:'Fixture helmet',slots:['head'],appearances:[{appearanceId:102,displayId:202}]}]);
 make('forever',[{id:42,name:'Forever bow',slots:['ranged'],appearances:[{appearanceId:300,displayId:400,modifierId:0}]}]);
}

if(process.env.ACS_ITEM_FIXTURE==='1'){
 model('fixture-weapon.glb',[0,1,0,1],true);
 const poses={drawn:{node:'fixture-hand',scale:[.25,.25,.25]},sheathed:{node:'fixture-back',scale:[.25,.25,.25]}};
 fs.writeFileSync(path.join(dir,'equipment-assets.json'),JSON.stringify({version:1,entries:[{body:'retail:human:male',slot:'ranged',item:{source:'retail',itemId:42,appearanceId:101,displayId:201,modifierId:1},url:'fixture-weapon.glb',poses}]}));
}

if(process.env.ACS_LIVE_FIXTURE==='1'){
 model('fixture-live.glb',[1,0,0,1],false,true);
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
 const body=manifest.races[0].bodies[0];
 body.appearances=[{id:'default',name:'Live',url:'fixture-live.glb',customization:[]}];
 body.liveCustomization={version:1,baseAppearance:'default',options:[{optionID:10,choices:[{choiceID:20,operations:[]},{choiceID:21,operations:[{kind:'material',node:'fixture-skin',donor:'fixture-blue-donor'}]}]},{optionID:11,choices:[{choiceID:30,operations:[{kind:'visibility',node:'fixture-earring',visible:false}]},{choiceID:31,operations:[{kind:'visibility',node:'fixture-earring',visible:true}]}]}]};
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest));
}

if(process.env.ACS_PROVIDER_FIXTURE==='1'){
 const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
 const snapshot={version:1,revision:'fixture-offline-v1',characters:read('manifest.json'),items:read('item-sources.json'),equipment:read('equipment-assets.json')};
 fs.writeFileSync(path.join(dir,'fixture-provider.json'),JSON.stringify(snapshot));
 fs.writeFileSync(path.join(dir,'provider.json'),JSON.stringify({version:1,url:'./assets/fixture-provider.json'}));
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({version:1,races:[]}));
 fs.writeFileSync(path.join(dir,'item-sources.json'),JSON.stringify({version:1,sources:[]}));
 fs.writeFileSync(path.join(dir,'equipment-assets.json'),JSON.stringify({version:1,entries:[]}));
}
