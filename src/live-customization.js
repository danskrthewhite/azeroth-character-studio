// Explicit provider-authored mesh/material rules. No invented native IDs,
// colors, texture files or game-specific geometry mappings.
function name(v){if(typeof v!=='string'||!v.trim())throw Error('Missing live customization node');return v;}
export function parseLiveCustomization(data,schema,appearances){
 if(data==null)return null;
 if(!schema||data.version!==1||!appearances.some(a=>a.id===data.baseAppearance)||!Array.isArray(data.options))throw Error('Invalid live customization contract');
 const options=new Map(),owners=new Map();
 for(const opt of data.options){
  const native=schema.options.get(opt.optionID);
  if(!native||options.has(opt.optionID)||!Array.isArray(opt.choices)||!schema.defaults.has(opt.optionID))throw Error('Invalid live option');
  const choices=new Map();
  for(const choice of opt.choices){
   if(!native.choices.has(choice.choiceID)||choices.has(choice.choiceID)||!Array.isArray(choice.operations))throw Error('Invalid live choice');
   const seen=new Set(),operations=choice.operations.map(op=>{
    const node=name(op.node);
    if(!['visibility','material'].includes(op.kind))throw Error('Unknown live operation');
    const target=JSON.stringify([node,op.kind]);
    if(seen.has(target)||(owners.has(target)&&owners.get(target)!==opt.optionID))throw Error('Conflicting live customization targets');
    seen.add(target);owners.set(target,opt.optionID);
    if(op.kind==='visibility'){if(typeof op.visible!=='boolean')throw Error('Invalid visibility');return {kind:op.kind,node,visible:op.visible};}
    return {kind:op.kind,node,donor:name(op.donor)};
   });
   choices.set(choice.choiceID,operations);
  }
  if(!choices.has(schema.defaults.get(opt.optionID)))throw Error('Live option missing default');
  options.set(opt.optionID,choices);
 }
 if(!options.size)throw Error('No live customization options');
 const states=new Map();
 if(data.states!=null){
  if(!Array.isArray(data.states))throw Error('Invalid live states');
  for(const state of data.states){
   if(!Array.isArray(state.choices)||!Array.isArray(state.operations))throw Error('Invalid live state');
   const chosen=new Map();
   for(const c of state.choices){
    if(chosen.has(c.optionID)||!schema.options.get(c.optionID)?.choices.has(c.choiceID))throw Error('Invalid live state choice');
    chosen.set(c.optionID,c.choiceID);
   }
   for(const [id,value] of schema.defaults)if(!chosen.has(id))chosen.set(id,value);
   const key=JSON.stringify([...chosen].sort(([a],[b])=>a-b));
   if(states.has(key))throw Error('Duplicate live state');
   const seen=new Set();
   const operations=state.operations.map(op=>{
    const node=name(op.node),target=JSON.stringify([node,op.kind]);
    if(seen.has(target)||!['visibility','material'].includes(op.kind))throw Error('Invalid state operation');
    seen.add(target);
    if(op.kind==='visibility'){if(typeof op.visible!=='boolean')throw Error('Invalid visibility');return {kind:op.kind,node,visible:op.visible};}
    return {kind:op.kind,node,donor:name(op.donor)};
   });
   states.set(key,operations);
  }
 }
 return {baseAppearance:data.baseAppearance,options,states};
}
export class LiveCustomization {
 constructor(root,schema,contract){
  this.root=root;this.schema=schema;this.contract=contract;this.nodes=new Map();this.baseline=new Map();this.last=null;
  root.traverse(node=>{const list=this.nodes.get(node.name)??[];list.push(node);this.nodes.set(node.name,list);});
  // Validate every referenced node up front so malformed configurations
  // cannot leave the character in a partially changed state.
  for(const ops of [...[...contract.options.values()].flatMap(choices=>[...choices.values()]),...contract.states.values()])for(const op of ops){
   const node=this.node(op.node);
   if(!this.baseline.has(node))this.baseline.set(node,{visible:node.visible,material:node.material});
   if(op.kind==='material'){
    const donor=this.node(op.donor);
    if(!node.isMesh||!donor.isMesh||!node.material||!donor.material||Array.isArray(node.material)!==Array.isArray(donor.material)||(Array.isArray(node.material)&&node.material.length!==donor.material.length))throw Error('Incompatible live material donor');
    if(!this.baseline.has(donor))this.baseline.set(donor,{visible:donor.visible,material:donor.material});
   }
  }
 }
 node(name){const matches=this.nodes.get(name)??[];if(matches.length!==1)throw Error('Missing or ambiguous live node: '+name);return matches[0];}
 plan(selection){
  for(const [id,value] of selection)if(!this.schema.options.get(id)?.choices.has(value))throw Error('Unknown native choice');
  const exact=this.contract.states.get(JSON.stringify([...selection].sort(([a],[b])=>a-b)));
  if(exact)return exact;
  const ops=[];
  for(const [id,value] of selection){
   if(!this.schema.options.get(id)?.choices.has(value))throw Error('Unknown native choice');
   const choices=this.contract.options.get(id);
   if(!choices){if(value!==this.schema.defaults.get(id))return null;continue;}
   if(!choices.has(value))return null;
   ops.push(...choices.get(value));
  }
  for(const id of this.contract.options.keys())if(!selection.has(id))return null;
  return ops;
 }
 apply(selection){
  const ops=this.plan(selection);if(!ops)return false;
  this.restore();
  for(const op of ops){
   const node=this.node(op.node);
   if(op.kind==='visibility')node.visible=op.visible;
   else node.material=this.baseline.get(this.node(op.donor)).material;
  }
  this.last=new Map(selection);return true;
 }
 restore(){for(const [node,state] of this.baseline){node.visible=state.visible;if(state.material!==undefined)node.material=state.material;}}
 dispose(){this.restore();this.last=null;this.nodes.clear();this.baseline.clear();}
}
