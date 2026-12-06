// Explicit provider-authored mesh overrides. Preserve the current customized
// base, not the original default. Never infer game geoset or texture IDs.
export function parseArmorLayers(value){
 if(value==null)return [];
 if(!Array.isArray(value)||value.length>4096)throw Error('Invalid armor layers');
 const seen=new Set();
 return value.map(op=>{
  if(!op||typeof op.node!=='string'||!op.node.trim()||!['visibility','material'].includes(op.kind))throw Error('Invalid armor layer');
  const key=JSON.stringify([op.node,op.kind]);if(seen.has(key))throw Error('Duplicate armor layer');seen.add(key);
  if(op.kind==='visibility'){
   if(typeof op.visible!=='boolean')throw Error('Invalid armor visibility');
   return {kind:op.kind,node:op.node,visible:op.visible};
  }
  if(typeof op.donor!=='string'||!op.donor.trim())throw Error('Missing armor material donor');
  return {kind:op.kind,node:op.node,donor:op.donor};
 });
}
export class ArmorLayers{
 constructor(nodes){this.nodes=nodes;this.saved=new Map();}
 restore(){for(const [node,state] of this.saved){node.visible=state.visible;node.material=state.material;}this.saved.clear();}
 resolve(name){const matches=this.nodes.get(name)??[];if(matches.length!==1||!matches[0].isMesh)throw Error('Missing or ambiguous armor mesh: '+name);return matches[0];}
 plan(ops){
  return ops.map(op=>{
   const node=this.resolve(op.node);
   if(op.kind==='visibility')return {node,kind:op.kind,value:op.visible};
   const donor=this.resolve(op.donor);
   if(!node.material||!donor.material||Array.isArray(node.material)!==Array.isArray(donor.material)||(Array.isArray(node.material)&&node.material.length!==donor.material.length))throw Error('Incompatible armor material donor');
   return {node,kind:op.kind,value:donor.material};
  });
 }
 apply(plans){
  this.restore();
  for(const plan of plans)for(const {node,kind,value} of plan){
   if(!this.saved.has(node))this.saved.set(node,{visible:node.visible,material:node.material});
   if(kind==='visibility')node.visible=value;else node.material=value;
  }
 }
}
