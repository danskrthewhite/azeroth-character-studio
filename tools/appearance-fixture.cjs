const fs=require('node:fs');
const path=require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const multiFixture = process.env.ACS_MULTI_FIXTURE === '1';
const lookFixture = process.env.ACS_LOOK_FIXTURE === '1';
const dir=path.join(process.cwd(),'public/assets');
fs.mkdirSync(dir,{recursive:true});
function model(name,color,attachment=false,animated=false, shape=null) {
 const vertices=new Float32Array(shape ?? [-0.8,-0.8,0,0.8,-0.8,0,0,0.8,0]);
 let binary=Buffer.from(vertices.buffer);
 const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],materials:[{doubleSided:true,pbrMetallicRoughness:{baseColorFactor:color,metallicFactor:0,roughnessFactor:1}}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,1,2].map(axis=>Math.min(vertices[axis],vertices[axis+3],vertices[axis+6])),max:[0,1,2].map(axis=>Math.max(vertices[axis],vertices[axis+3],vertices[axis+6]))}],bufferViews:[{buffer:0,byteOffset:0,byteLength:binary.length,target:34962}],buffers:[{byteLength:binary.length}]};
 if(!attachment){json.nodes.push({name:'fixture-hand',translation:[.65,.2,.1]},{name:'fixture-back',translation:[-.65,.2,.1]});json.scenes[0].nodes.push(1,2);}
 if (animated) {
  function accessor(values, type, count, bounds = {}) {
   const bytes = Buffer.from(new Float32Array(values).buffer);
   const bufferView = json.bufferViews.push({buffer:0,byteOffset:binary.length,byteLength:bytes.length}) - 1;
   binary = Buffer.concat([binary, bytes]);
   return json.accessors.push({bufferView,componentType:5126,type,count,...bounds}) - 1;
  }
  json.meshes[0].primitives[0].attributes.TEXCOORD_0 = accessor([.5,.5,.5,.5,.5,.5], 'VEC2', 3);
  const input = accessor([0,2], 'SCALAR', 2, {min:[0],max:[2]});
  const output = accessor([0,0,0,.4,0,0], 'VEC3', 2);
  json.animations = [{name:lookFixture||shape?'Walk':'Slide',samplers:[{input,output}],channels:[{sampler:0,target:{node:0,path:'translation'}}]}];
  if (lookFixture && !attachment) {
   const clip=json.animations[0];
   for(const side of [-1,1]){
    const x=side*.45, y=.60;
    const node=json.nodes.push({name:side<0?'fixture-left':'fixture-right',translation:[x,y,.15]})-1;
    json.scenes[0].nodes.push(node);
    const motion=accessor([x,y,.15,x,y+side*.12,.15],'VEC3',2);
    const sampler=clip.samplers.push({input,output:motion})-1;
    clip.channels.push({sampler,target:{node,path:'translation'}});
   }
  }
  if(name.startsWith('torso-') || name.startsWith('covered-')){
   const cloth=attachment;
   const lower=json.nodes.length,upper=lower+1;
   json.nodes.push({name:cloth?'ClothBase':'TorsoBase',children:[upper]},
    {name:cloth?'ClothTop':'TorsoTop',translation:[0,-.1,0]});
   json.scenes[0].nodes.push(lower);
   json.nodes[0].skin=0;
   const inverse=y=>[1,0,0,0,0,1,0,0,0,0,1,0,0,y,0,1];
   json.skins=[{joints:[lower,upper],inverseBindMatrices:accessor([...inverse(0),...inverse(.1)],'MAT4',2)}];
   const attributes=json.meshes[0].primitives[0].attributes;
   const indices=Buffer.from([0,1,0,0,0,1,0,0,0,1,0,0]);
   const bufferView=json.bufferViews.push({buffer:0,byteOffset:binary.length,byteLength:indices.length,target:34962})-1;
   binary=Buffer.concat([binary,indices]);
   attributes.JOINTS_0=json.accessors.push({bufferView,componentType:5121,type:'VEC4',count:3})-1;
   attributes.WEIGHTS_0=accessor([1,0,0,0,1,0,0,0,...(cloth?[.2,.8]:[0,1]),0,0],'VEC4',3);
   if(cloth){
    delete json.animations;
    if(name==='torso-transparent.glb')json.materials[0].alphaMode='BLEND';
    json.materials[0].emissiveFactor=[1,1,1];
   }else{
    // Bend only the upper joint; the base cannot drift with the original slide.
    const clip=json.animations[0];
    clip.samplers[0].output=accessor([0,0,0,1,0,0,Math.sin(.55),Math.cos(.55)],'VEC4',2);
    clip.channels[0].target={node:upper,path:'rotation'};
   }
  }
  if(name.startsWith('covered-')){
   // Separate, forward-facing body regions in front of the garment.
   for(const [region,x,y,color] of [['TorsoPatch',-.045,-.21,[1,.07,0]],['Control',.26,-.53,[0,1,.25]]]){
    const material=json.materials.push({doubleSided:true,emissiveFactor:color,
     pbrMetallicRoughness:{baseColorFactor:[0,0,0,1],metallicFactor:0,roughnessFactor:1}})-1;
    const mesh=json.meshes.push({primitives:[{attributes:{POSITION:0},material}]})-1;
    const node=json.nodes.push({mesh,name:region,translation:[x,y,.18],scale:[.088,.088,1]})-1;
    json.scenes[0].nodes.push(node);
   }
  }
  json.buffers[0].byteLength = binary.length;
  // Two pixels, red and green, emitted through a black base material.
  json.images = [{uri:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DA8J8BAAf/Af8Bf4mnAAAAAElFTkSuQmCC'}];
  json.samplers = [{magFilter:9728,minFilter:9728,wrapS:33071,wrapT:33071}];
  json.textures = [{source:0,sampler:0}];
  if (!lookFixture && !shape) {
   json.materials[0].pbrMetallicRoughness.baseColorFactor = [0,0,0,1];
   json.materials[0].emissiveFactor = [1,1,1];
   json.materials[0].emissiveTexture = {index:0};
  }
 }
 if(name==='fixture-pads-0.glb'){
  // Two independent rigid subtrees. Color and silhouette identify each side
  // even when a platform uses a different drawing-buffer size.
  const material=emissiveFactor=>({doubleSided:true,emissiveFactor,
   pbrMetallicRoughness:{baseColorFactor:[0,0,0,1],metallicFactor:0,roughnessFactor:1}});
  json.materials=[material([1,0,1]),material([0,1,1])];
  json.nodes=[{name:'LeftCap',mesh:0},{name:'RightCap',mesh:1,scale:[.60,.78,1],rotation:[0,0,1,0]}];
  json.meshes.push({primitives:[{attributes:{POSITION:0},material:1}]});
  json.scenes[0].nodes=[0,1];
 }
 const raw=Buffer.from(JSON.stringify(json));
 const padded=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]);
 const header=Buffer.alloc(20);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(20+padded.length+8+binary.length,8);header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16);
 const binHeader=Buffer.alloc(8);binHeader.writeUInt32LE(binary.length,0);binHeader.writeUInt32LE(0x004e4942,4);
 fs.writeFileSync(path.join(dir,name),Buffer.concat([header,padded,binHeader,binary]));
}
model('fixture-red.glb',[1,0,0,1],false,lookFixture);
const alternate = {id:'blue',name:'Blue',url:'fixture-blue.glb',customization:[{optionID:10,choiceID:21}]};
if (process.env.ACS_EFFECT_FIXTURE === '1') {
 model('fixture-effects.glb',[0,0,0,1],false,true);
 Object.assign(alternate, {name:'Animated',url:'fixture-effects.glb',effects:{duration:2,tracks:[{
  material:0,texture:'emissive',frames:[{time:0,offset:[0,0],scale:[.5,1]},{time:1,offset:[.5,0],scale:[.5,1]}],
 }]}});
} else model('fixture-blue.glb',[0,0,1,1],false,lookFixture);
const races = [{id:'retail:human',name:'Human',source:'fixture',bodies:[{id:'male',name:'Male',customization:{race:1,body:2,options:[{id:10,label:'Color',choices:[{id:20,label:'Red'},{id:21,label:alternate.name},{id:22,label:'Unavailable'}]}],defaults:[{optionID:10,choiceID:20}]},appearances:[{id:'default',name:'Red',url:'fixture-red.glb',customization:[]},alternate]}]}];
if (process.env.ACS_ITEM_FIXTURE === '1') {
 for (const [id,name] of [['retail:blood-elf','Fixture Blood Elf'],['forever:skyborne','Fixture Skyborne']]) {
  races.push({id,name,source:'fixture',bodies:[{id:'male',name:'Male',
   appearances:[{id:'default',name:'Red',url:'fixture-red.glb'}]}]});
 }
}
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({version:1,races}));

if (process.env.ACS_EFFECT_FIXTURE !== '1') {
 model('fixture-npc-animated.glb',[0,0,0,1],false,true);
 const pack = {
  version: 1,
  races: [{ id:'npc:fixture-dryad', name:'Fixture dryads', source:'fixture', group:'NPC', bodies:[{
   id:'dryad', name:'Dryad', appearances:[
    { id:'red', name:'Red', url:'../fixture-red.glb' },
    { id:'blue', name:'Blue', url:'../fixture-npc-animated.glb' },
   ],
  }] }],
 };
 const inputDir = fs.mkdtempSync(path.join(dir, 'fixture-pack-'));
 const input = path.join(inputDir, 'pack.json');
 try {
  fs.writeFileSync(input, JSON.stringify(pack));
  execFileSync(process.execPath, [path.join(__dirname,'assemble-character-catalog.mjs'), path.join(dir,'fixture-character-catalog'), input], { stdio:'inherit' });
 } finally {
  fs.rmSync(inputDir, { recursive:true, force:true });
 }
}

if(process.env.ACS_ITEM_FIXTURE==='1'){
 fs.writeFileSync(path.join(dir,'item-sources.json'),JSON.stringify({version:1,sources:[{source:'retail',url:'fixture-retail.json'},{source:'forever',url:'fixture-forever.json'}]}));
 const make=(source,items)=>fs.writeFileSync(path.join(dir,'fixture-'+source+'.json'),JSON.stringify({version:1,source,items}));
 make('retail',[{id:42,name:'Fixture bow',slots:['mainHand','ranged'],weaponType:'bow',itemLevel:50,requiredLevel:20,expansionId:0,appearances:[{appearanceId:100,displayId:200,modifierId:0,acquisition:['bazaar']},{appearanceId:101,displayId:201,modifierId:1,acquisition:['trading-post']},{appearanceId:103,displayId:203,modifierId:2}]},{id:43,name:'Fixture helmet',slots:['head'],appearances:[{appearanceId:102,displayId:202}]}]);
 make('forever',[{id:42,name:'Forever bow',slots:['ranged'],appearances:[{appearanceId:300,displayId:400,modifierId:0}]}]);
}

if(process.env.ACS_ITEM_FIXTURE==='1'){
 model('fixture-weapon.glb',[0,1,0,1],true);
 const poses={drawn:{node:'fixture-hand',scale:[.25,.25,.25]},sheathed:{node:'fixture-back',scale:[.25,.25,.25]}};
 const bow={slot:'ranged',item:{source:'retail',itemId:42,appearanceId:101,displayId:201,modifierId:1},
  url:'fixture-weapon.glb',poses};
 const entries=[{...bow,body:'retail:human:male'},
  {...bow,body:'retail:blood-elf:male',compatibleBodies:['forever:skyborne:male']}];
 fs.writeFileSync(path.join(dir,'equipment-assets.json'),JSON.stringify({version:1,entries}));
 const retail=JSON.parse(fs.readFileSync(path.join(dir,'fixture-retail.json')));
 retail.items[0].appearances.push({appearanceId:104,displayId:204,modifierId:3,acquisition:['trading-post']});
 fs.writeFileSync(path.join(dir,'fixture-retail-updated.json'),JSON.stringify(retail));
 model('fixture-weapon-updated.glb',[1,1,0,1],true);
 for (const revision of ['r1','r2']) {
  const attachmentEntries=entries.map(entry=>({...entry,url:'runtime-weapon.glb'}));
  if (revision==='r2') {
   attachmentEntries.push({...attachmentEntries[1],item:{...bow.item,appearanceId:104,displayId:204,modifierId:3}});
  }
  fs.writeFileSync(path.join(dir,'equipment-'+revision+'.json'),JSON.stringify({
   version:1,revision,items:{version:1,sources:[{source:'retail',url:'runtime-retail.json'}]},
   equipment:{version:1,entries:attachmentEntries}
  }));
 }

}


if (lookFixture) {
 model('covered-red.glb',[1,0,0,1],false,true);
 model('covered-blue.glb',[0,0,1,1],false,true);
 model('covered-violet.glb',[.35,0,1,1],false,true);
 model('torso-red.glb',[1,0,0,1],false,true);
 model('torso-blue.glb',[0,0,1,1],false,true);
 model('torso-transparent.glb',[0,0,0,0],true,true,[-.27,-.32,.08,.27,-.32,.08,0,.39,.08]);
 model('torso-cloth.glb',[0,0,0,1],true,true,[-.27,-.32,.08,.27,-.32,.08,0,.39,.08]);
 model('fixture-hosted-sword.glb',[0,1,0,1],true);
 model('fixture-hosted-offhand.glb',[1,1,0,1],true);
 model('fixture-live-offhand.glb',[1,.4,0,1],true);
 model('fixture-pads-0.glb',[1,0,1,1],true);
 model('fixture-pads-1.glb',[0,1,1,1],true);
 const item={source:'retail',itemId:99,appearanceId:700,displayId:800,modifierId:0};
 const asset={body:'retail:human:male',slot:'mainHand',item,url:'fixture-hosted-sword.glb',
  sha256:createHash('sha256').update(fs.readFileSync(path.join(dir,'fixture-hosted-sword.glb'))).digest('hex'),
  poses:{drawn:{node:'fixture-hand',scale:[.25,.25,.25]},sheathed:{node:'fixture-back',scale:[.25,.25,.25]}}};
 const source={version:1,source:'retail',items:[{id:item.itemId,name:'Hosted fixture sword',slots:['mainHand'],
  appearances:[{appearanceId:item.appearanceId,displayId:item.displayId,modifierId:item.modifierId}]}]};
 fs.writeFileSync(path.join(dir,'fixture-hosted-look.json'),JSON.stringify({asset,source}));
 fs.writeFileSync(path.join(dir,'equipment-assets.json'),JSON.stringify({version:1,entries:[]}));
 fs.writeFileSync(path.join(dir,'item-sources.json'),JSON.stringify({version:1,sources:[]}));
}

if (multiFixture) {
 const inputDir = fs.mkdtempSync(path.join(dir, 'multi-pack-'));
 const destination = path.join(dir, 'fixture-cumulative-catalog');
 try {
  const packs = ['Amber', 'Beryl', 'Coral', 'Dusk'].map((family, f) => {
   const race = {id:'fixture:'+family.toLowerCase(),name:'Fixture '+family,source:'fixture',
    bodies:['A','B'].map((body,b) => {
     const appearances = ['Base','Alternate'].map((choice,c) => {
      const index=f*4+b*2+c;
      const url='fixture-multi-'+index+'.glb';
      const width=.45+f*.08+b*.13;
      const shape=[-width,-.8,0,width,-.8,0,c ? width*.65 : -width*.25,.65+b*.14,0];
      const color=[.18+(index%4)*.22,.15+f*.22,.85-c*.65,1];
      model(url,color,false,true,shape);
      return {id:c?'alternate':'default',name:choice,url:'../'+url,
       customization:c?[{optionID:10,choiceID:21}]:[]};
     });
     return {id:body.toLowerCase(),name:'Body '+body,appearances,customization:{
      race:9000+f,body:9100+f*2+b,
      options:[{id:10,label:'Fixture shape',choices:[{id:20,label:'Base'},{id:21,label:'Alternate'}]}],
      defaults:[{optionID:10,choiceID:20}]
     }};
    })};
   const input=path.join(inputDir,family+'.json');
   fs.writeFileSync(input,JSON.stringify({version:1,races:[race]}));
   return input;
  });
  const assemble = paths => execFileSync(process.execPath,
   [path.join(__dirname,'assemble-character-catalog.mjs'),destination,...paths],{stdio:'inherit'});
  assemble(packs.slice(0,2));
  fs.copyFileSync(path.join(destination,'manifest.json'),path.join(destination,'initial.json'));
  assemble(packs);
 } finally {
  fs.rmSync(inputDir,{recursive:true,force:true});
 }
}
