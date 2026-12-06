"""Lossless material and geometry native variant compiler. Developer-side, temporary files only.

Strictly compare every rendered primitive's geometry, skin and transform.
Unsupported changes are errors, never approximated with a guessed texture.
"""
import copy
import hashlib
import json
import struct
import sys
from pathlib import Path

def read_glb(path):
    raw=path.read_bytes()
    magic,version,size=struct.unpack_from('<4sII',raw)
    if magic!=b'glTF' or version!=2 or size!=len(raw): raise ValueError('Invalid GLB')
    n,kind=struct.unpack_from('<II',raw,12)
    if kind!=0x4e4f534a: raise ValueError('Missing JSON')
    doc=json.loads(raw[20:20+n])
    k,kind=struct.unpack_from('<II',raw,20+n)
    if kind!=0x004e4942 or 28+n+k!=len(raw): raise ValueError('Missing or invalid BIN')
    if len(doc.get('buffers',[]))!=1 or doc['buffers'][0].get('uri'): raise ValueError('External buffer')
    return doc,raw[28+n:]

def write_glb(path,doc,blob):
    doc['buffers'][0]['byteLength']=len(blob)
    raw=json.dumps(doc,separators=(',',':')).encode()
    raw+=b' '*(-len(raw)%4)
    blob+=b'\0'*(-len(blob)%4)
    size=28+len(raw)+len(blob)
    if size>512*1024*1024: raise ValueError('Combined native asset exceeds 512 MiB limit')
    path.write_bytes(struct.pack('<4sIIII',b'glTF',2,size,len(raw),0x4e4f534a)+raw+struct.pack('<II',len(blob),0x004e4942)+blob)

def view_bytes(doc,blob,index):
    v=doc['bufferViews'][index]
    if v.get('buffer',0)!=0: raise ValueError('External buffer view')
    offset=v.get('byteOffset',0)
    end=offset+v['byteLength']
    if offset<0 or end>len(blob): raise ValueError('Invalid view bounds')
    return blob[offset:end]

def accessor_key(doc,blob,index):
    a=copy.deepcopy(doc['accessors'][index])
    if 'sparse' in a: raise ValueError('Sparse accessor unsupported')
    v=a.pop('bufferView',None)
    if v is None: raise ValueError('Missing accessor view')
    view=doc['bufferViews'][v]
    return (a,view.get('byteStride'),hashlib.sha256(view_bytes(doc,blob,v)).hexdigest())

def geometry_key(doc,blob,primitive):
    if primitive.get('extensions') or primitive.get('targets'): raise ValueError('Unsupported primitive extension or morph')
    return (primitive.get('mode',4),{k:accessor_key(doc,blob,v) for k,v in primitive['attributes'].items()},accessor_key(doc,blob,primitive['indices']) if 'indices' in primitive else None)

def structure(doc,blob):
    # Compare hierarchy, transforms and bone bindings with original indices.
    nodes=copy.deepcopy(doc['nodes'])
    for node in nodes: node.pop('name',None)
    skins=copy.deepcopy(doc.get('skins',[]))
    for skin in skins:
        skin.pop('name',None)
        if 'inverseBindMatrices' in skin: skin['inverseBindMatrices']=accessor_key(doc,blob,skin['inverseBindMatrices'])
    return nodes,skins,doc.get('scenes'),doc.get('scene',0)

def mesh_nodes(doc):
    return [i for i,n in enumerate(doc['nodes']) if 'mesh' in n]

def parent_map(doc):
    parents={}
    for i,node in enumerate(doc['nodes']):
        for child in node.get('children',[]):
            if child in parents: raise ValueError('Multiple node parents')
            parents[child]=i
    return parents

def shared_rig(base,base_bin,variant,var_bin):
    # Native exports may have different numbers of visible geosets. Match the
    # non-mesh hierarchy by unique names, not arbitrary numerical proximity.
    def rig(doc):
        result={}
        for i,node in enumerate(doc['nodes']):
            if 'mesh' in node: continue
            key=node.get('name')
            if not key or key in result: raise ValueError('Unnamed or ambiguous rig node')
            result[key]=i
        return result
    a,b=rig(base),rig(variant)
    if a.keys()!=b.keys(): raise ValueError('Native rig nodes differ')
    mapping={i:a[n] for n,i in b.items()}
    pa,pb=parent_map(base),parent_map(variant)
    for i,j in mapping.items():
        x,y=variant['nodes'][i],base['nodes'][j]
        def props(node):return {k:v for k,v in node.items() if k not in ('children','name')}
        if props(x)!=props(y) or mapping.get(pb.get(i))!=pa.get(j): raise ValueError('Rig hierarchy or transform changed')
    if len(base.get('skins',[]))!=len(variant.get('skins',[])):raise ValueError('Skin count changed')
    for x,y in zip(variant.get('skins',[]),base.get('skins',[])):
        if [mapping[i] for i in x['joints']]!=y['joints']:raise ValueError('Joint order changed')
        if mapping.get(x.get('skeleton'))!=y.get('skeleton'):raise ValueError('Skin root changed')
        if ('inverseBindMatrices' in x)!=('inverseBindMatrices' in y):raise ValueError('Bind matrix presence changed')
        if 'inverseBindMatrices' in x and accessor_key(variant,var_bin,x['inverseBindMatrices'])!=accessor_key(base,base_bin,y['inverseBindMatrices']):raise ValueError('Inverse bind matrices changed')
    return mapping

def compile_variant(base_path,variant_path,output_path,metadata):
    base,base_bin=read_glb(base_path)
    variant,var_bin=read_glb(variant_path)
    exact_structure=structure(base,base_bin)==structure(variant,var_bin) and len(base['meshes'])==len(variant['meshes'])
    exact_geometry=exact_structure and all(len(a['primitives'])==len(b['primitives']) and all(geometry_key(base,base_bin,x)==geometry_key(variant,var_bin,y) for x,y in zip(a['primitives'],b['primitives'])) for a,b in zip(base['meshes'],variant['meshes']))
    rig_mapping=None if exact_geometry else shared_rig(base,base_bin,variant,var_bin)
    if base.get('extensionsRequired') or variant.get('extensionsRequired'): raise ValueError('Unsupported required extension')
    before=metadata['defaults']; after=metadata['variant']['choices']
    changed=[x for x in after if x not in before]
    if len(changed)!=1 or len(before)!=len(after): raise ValueError('Native dependent changes require another compiler')
    blob=bytearray(base_bin)
    image_map={};texture_map={};material_map={};sampler_map={}
    def append_view(data):
        blob.extend(b'\0'*(-len(blob)%4))
        start=len(blob);blob.extend(data)
        base.setdefault('bufferViews',[]).append({'buffer':0,'byteOffset':start,'byteLength':len(data)})
        return len(base['bufferViews'])-1
    def add_image(i):
        if i not in image_map:
            image=copy.deepcopy(variant['images'][i])
            if 'bufferView' not in image or 'uri' in image or image.get('extensions'): raise ValueError('Unsupported image resource')
            data=view_bytes(variant,var_bin,image['bufferView'])
            # Deduplicate identical native image bytes without re-encoding.
            found=next((j for j,x in enumerate(base.get('images',[])) if 'bufferView' in x and x.get('mimeType')==image.get('mimeType') and view_bytes(base,blob,x['bufferView'])==data),None)
            if found is None:
                image['bufferView']=append_view(data)
                base.setdefault('images',[]).append(image);found=len(base['images'])-1
            image_map[i]=found
        return image_map[i]
    def add_sampler(i):
        if i not in sampler_map:
            s=copy.deepcopy(variant['samplers'][i])
            base.setdefault('samplers',[]).append(s);sampler_map[i]=len(base['samplers'])-1
        return sampler_map[i]
    def add_texture(i):
        if i not in texture_map:
            t=copy.deepcopy(variant['textures'][i])
            if t.get('extensions') or 'source' not in t: raise ValueError('Unsupported texture resource')
            t['source']=add_image(t['source'])
            if 'sampler' in t:t['sampler']=add_sampler(t['sampler'])
            base.setdefault('textures',[]).append(t);texture_map[i]=len(base['textures'])-1
        return texture_map[i]
    def add_material(i):
        if i not in material_map:
            m=copy.deepcopy(variant['materials'][i])
            if m.get('extensions'): raise ValueError('Unsupported material extension')
            for group in (m,m.get('pbrMetallicRoughness',{})):
                for key in ('baseColorTexture','metallicRoughnessTexture','normalTexture','occlusionTexture','emissiveTexture'):
                    if key in group:
                        if group[key].get('extensions'): raise ValueError('Unsupported texture transform')
                        group[key]['index']=add_texture(group[key]['index'])
            base.setdefault('materials',[]).append(m);material_map[i]=len(base['materials'])-1
        return material_map[i]
    operations=[]
    defaults=[]
    original_nodes=list(base['nodes'])
    if not exact_geometry:
        # Keep the existing animated skeleton and switch exact native mesh sets.
        pa,pb=parent_map(base),parent_map(variant)
        def signature(doc,data,i,parents,rigmap=None):
            n=doc['nodes'][i]
            if n.get('children') or n.get('extensions') or n.get('weights'):raise ValueError('Unsupported mesh node hierarchy')
            parent=parents.get(i)
            if rigmap is not None and parent is not None:
                if parent not in rigmap:raise ValueError('Mesh parent is not a shared rig node')
                parent=rigmap[parent]
            props={k:v for k,v in n.items() if k not in ('name','mesh')}
            return parent,props,[geometry_key(doc,data,p) for p in doc['meshes'][n['mesh']]['primitives']]
        # Material indices need not match across exports; compare geometry and
        # native texture contents using the same lossless resource remapper.
        def mapped_mesh(mi):
            mesh=copy.deepcopy(variant['meshes'][mi])
            for p in mesh['primitives']:
                if 'material' in p:p['material']=add_material(p['material'])
            return mesh
        accessors={}
        def add_accessor(i):
            if i not in accessors:
                a=copy.deepcopy(variant['accessors'][i])
                if 'sparse' in a or 'bufferView' not in a:raise ValueError('Unsupported variant accessor')
                v=a['bufferView'];new=append_view(view_bytes(variant,var_bin,v))
                for k in ('byteStride','target'):
                    if k in variant['bufferViews'][v]:base['bufferViews'][new][k]=variant['bufferViews'][v][k]
                a['bufferView']=new;base.setdefault('accessors',[]).append(a);accessors[i]=len(base['accessors'])-1
            return accessors[i]
        # An alternative mesh remains skinned by the original bone nodes.
        # Keep only verified native mesh transforms, skin indices, and buffers.
        for i in mesh_nodes(base):
            n=base['nodes'][i]
            signature(base,base_bin,i,pa)
            if any(ch.get('target',{}).get('node')==i for anim in base.get('animations',[]) for ch in anim.get('channels',[])):raise ValueError('Animated mesh node cannot be replaced')
            n['name']='acs-live-base-'+str(i)
            operations.append({'kind':'visibility','node':n['name'],'visible':False})
            defaults.append({'kind':'visibility','node':n['name'],'visible':True})
        # Deliberately keep both exact native mesh sets for the first geometry
        # integration. No duplicate skeleton or animation tracks are copied.
        for i in mesh_nodes(variant):
            signature(variant,var_bin,i,pb,rig_mapping)
            if any(ch.get('target',{}).get('node')==i for anim in variant.get('animations',[]) for ch in anim.get('channels',[])):raise ValueError('Variant has animated mesh node')
            n=copy.deepcopy(variant['nodes'][i])
            mesh=mapped_mesh(n['mesh'])
            for p in mesh['primitives']:
                p['attributes']={k:add_accessor(v) for k,v in p['attributes'].items()}
                if 'indices' in p:p['indices']=add_accessor(p['indices'])
            base['meshes'].append(mesh);n['mesh']=len(base['meshes'])-1
            n['name']='acs-live-alternate-'+str(i);base['nodes'].append(n);idx=len(base['nodes'])-1
            parent=pb.get(i)
            if parent is None:base['scenes'][base.get('scene',0)]['nodes'].append(idx)
            else:base['nodes'][rig_mapping[parent]].setdefault('children',[]).append(idx)
            defaults.append({'kind':'visibility','node':n['name'],'visible':False})
            operations.append({'kind':'visibility','node':n['name'],'visible':True})
        original_nodes=[]

    # One primitive per mesh node is required by the runtime named-node contract.
    # Donors reuse original geometry and contain exact native variant materials.
    for i,node in enumerate(original_nodes):
        if 'mesh' not in node: continue
        mi=node['mesh']; bp=base['meshes'][mi]['primitives'];vp=variant['meshes'][mi]['primitives']
        if len(bp)!=len(vp): raise ValueError('Primitive count changed')
        if any(geometry_key(base,base_bin,a)!=geometry_key(variant,var_bin,b) for a,b in zip(bp,vp)): raise ValueError('Native variant changes geometry')
        if len(bp)!=1: raise ValueError('Multi-primitive mesh needs explicit node splitting')
        a,b=bp[0],vp[0]
        if 'material' not in a or 'material' not in b: raise ValueError('Missing material')
        target='acs-live-target-'+str(i);donor='acs-live-donor-'+str(i)
        # Renaming mesh nodes could break animation bindings in other consumers.
        # glTF animation target indices remain unchanged; preserve all bone names.
        if any(ch.get('target',{}).get('node')==i for anim in base.get('animations',[]) for ch in anim.get('channels',[])): raise ValueError('Animated mesh node cannot be renamed')
        node['name']=target
        mesh=copy.deepcopy(base['meshes'][mi]);mesh['primitives'][0]['material']=add_material(b['material'])
        base['meshes'].append(mesh)
        base['nodes'].append({'name':donor,'mesh':len(base['meshes'])-1,'scale':[0,0,0]})
        base['scenes'][base.get('scene',0)]['nodes'].append(len(base['nodes'])-1)
        operations.append({'kind':'material','node':target,'donor':donor})
    if not operations: raise ValueError('No native customization targets')
    write_glb(output_path,base,bytes(blob))
    c=changed[0];default=next(x for x in before if x['optionID']==c['optionID'])
    contract={'version':1,'baseAppearance':'default','options':[{'optionID':c['optionID'],'choices':[{'choiceID':default['choiceID'],'operations':defaults},{'choiceID':c['choiceID'],'operations':operations}]}]}
    return contract

def main():
    directory,assets=map(Path,sys.argv[1:3])
    manifest=json.loads((assets/'manifest.json').read_text())
    report=[]
    for race in manifest['races']:
        for body in race['bodies']:
            native=body['customization']
            base,variant=body['appearances']
            output=assets/('live-'+base['url'])
            contract=compile_variant(assets/base['url'],assets/variant['url'],output,native)
            base['url']=output.name
            body['appearances']=[base]
            body['liveCustomization']=contract
            report.append({'race':race['id'],'body':body['id'],'materialTargets':sum(o['kind']=='material' for o in contract['options'][0]['choices'][1]['operations']),'visibilityTargets':sum(o['kind']=='visibility' for o in contract['options'][0]['choices'][1]['operations']),'bytes':output.stat().st_size})
    (assets/'manifest.json').write_text(json.dumps(manifest))
    print('Native live conversion:',json.dumps(report))
    Path('live-conversion-report.json').write_text(json.dumps(report,indent=2))
if __name__=='__main__':main()
