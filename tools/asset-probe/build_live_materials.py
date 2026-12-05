"""Lossless material-only native variant compiler. Developer-side, temporary files only.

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

def compile_variant(base_path,variant_path,output_path,metadata):
    base,base_bin=read_glb(base_path)
    variant,var_bin=read_glb(variant_path)
    if structure(base,base_bin)!=structure(variant,var_bin): raise ValueError('Native variant changes hierarchy or skin bindings')
    if len(base['meshes'])!=len(variant['meshes']): raise ValueError('Native variant changes mesh count')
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
    original_nodes=list(base['nodes'])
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
    if not operations: raise ValueError('No material targets')
    write_glb(output_path,base,bytes(blob))
    c=changed[0];default=next(x for x in before if x['optionID']==c['optionID'])
    contract={'version':1,'baseAppearance':'default','options':[{'optionID':c['optionID'],'choices':[{'choiceID':default['choiceID'],'operations':[]},{'choiceID':c['choiceID'],'operations':operations}]}]}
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
            report.append({'race':race['id'],'body':body['id'],'materialTargets':len(contract['options'][0]['choices'][1]['operations']),'bytes':output.stat().st_size})
    (assets/'manifest.json').write_text(json.dumps(manifest))
    print('Native live conversion:',json.dumps(report))
    Path('live-conversion-report.json').write_text(json.dumps(report,indent=2))
if __name__=='__main__':main()
