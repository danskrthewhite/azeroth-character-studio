"""Compile explicitly exported native appearance combinations on one shared rig.

Each snapshot is checked against the original rig by the proven compiler.
No independently composited native textures are invented. The material-only
path shares the base geometry and appends exact texture resources.
"""
import copy
import json
import sys
from pathlib import Path
from build_live_materials import read_glb,write_glb,structure,geometry_key,view_bytes

def compile_states(assets,body):
    base_entry,*variants=body['appearances']
    base,original=read_glb(assets/base_entry['url'])
    if not variants:raise ValueError('Missing native states')
    blob=bytearray(original)
    targets=[]
    for i,node in enumerate(base['nodes']):
        if 'mesh' not in node:continue
        if len(base['meshes'][node['mesh']]['primitives'])!=1:raise ValueError('Multi-primitive target unsupported')
        if any(c.get('target',{}).get('node')==i for a in base.get('animations',[]) for c in a.get('channels',[])):raise ValueError('Animated mesh target unsupported')
        targets.append((i,node['mesh']))
        node['name']='acs-combo-target-'+str(i)
    if not targets:raise ValueError('No material targets')
    def intern(key,obj):
        items=base.setdefault(key,[])
        for i,x in enumerate(items):
            if x==obj:return i
        items.append(obj);return len(items)-1
    states=[{'choices':base_entry['customization'],'operations':[]}]
    options={}
    defaults={c['optionID']:c['choiceID'] for c in base_entry['customization']}
    for number,entry in enumerate(variants):
        doc,data=read_glb(assets/entry['url'])
        # Compare original structure, excluding only renamed mesh nodes and
        # appended material donor meshes from earlier combinations.
        orig,_=read_glb(assets/base_entry['url'])
        if structure(orig,original)!=structure(doc,data):raise ValueError('Combination changes native rig')
        if len(orig['meshes'])!=len(doc['meshes']):raise ValueError('Combination changes mesh count')
        if doc.get('extensionsRequired'):raise ValueError('Required extension unsupported')
        images={};textures={};materials={}
        def image(i):
            if i in images:return images[i]
            im=copy.deepcopy(doc['images'][i])
            if 'bufferView' not in im or 'uri' in im or im.get('extensions'):raise ValueError('Unsupported image')
            raw=view_bytes(doc,data,im['bufferView'])
            existing=next((j for j,x in enumerate(base.get('images',[])) if 'bufferView' in x and x.get('mimeType')==im.get('mimeType') and view_bytes(base,blob,x['bufferView'])==raw),None)
            if existing is None:
                blob.extend(b'\0'*(-len(blob)%4));offset=len(blob);blob.extend(raw)
                im['bufferView']=intern('bufferViews',{'buffer':0,'byteOffset':offset,'byteLength':len(raw)})
                existing=intern('images',im)
            images[i]=existing;return existing
        def texture(i):
            if i in textures:return textures[i]
            t=copy.deepcopy(doc['textures'][i])
            if t.get('extensions') or 'source' not in t:raise ValueError('Unsupported texture')
            t['source']=image(t['source'])
            if 'sampler' in t:t['sampler']=intern('samplers',doc['samplers'][t['sampler']])
            textures[i]=intern('textures',t);return textures[i]
        def material(i):
            if i in materials:return materials[i]
            m=copy.deepcopy(doc['materials'][i])
            if m.get('extensions'):raise ValueError('Unsupported material extension')
            for g in (m,m.get('pbrMetallicRoughness',{})):
                for key in ('baseColorTexture','metallicRoughnessTexture','normalTexture','occlusionTexture','emissiveTexture'):
                    if key in g:
                        if g[key].get('extensions'):raise ValueError('Unsupported texture extension')
                        g[key]['index']=texture(g[key]['index'])
            materials[i]=intern('materials',m);return materials[i]
        operations=[]
        for i,mi in targets:
            a=orig['meshes'][mi]['primitives'];b=doc['meshes'][mi]['primitives']
            if len(b)!=1 or geometry_key(orig,original,a[0])!=geometry_key(doc,data,b[0]):raise ValueError('Combination changes geometry')
            new_material=material(b[0]['material'])
            if new_material==a[0]['material']:continue
            mesh=copy.deepcopy(orig['meshes'][mi]);mesh['primitives'][0]['material']=new_material
            donor='acs-combo-donor-'+str(number)+'-'+str(i)
            base['nodes'].append({'name':donor,'mesh':intern('meshes',mesh),'scale':[0,0,0]})
            base['scenes'][base.get('scene',0)]['nodes'].append(len(base['nodes'])-1)
            operations.append({'kind':'material','node':'acs-combo-target-'+str(i),'donor':donor})
        choices={c['optionID']:c['choiceID'] for c in entry['customization']}
        if choices.keys()!=defaults.keys():raise ValueError('Native option set changed')
        changed=[i for i in choices if choices[i]!=defaults[i]]
        if not changed:raise ValueError('Duplicate default state')
        if len(changed)==1:
            i=changed[0]
            options.setdefault(i,{defaults[i]:[]})[choices[i]]=operations
        states.append({'choices':entry['customization'],'operations':operations})
    # Explicit snapshots are authoritative. Independent fallback is disabled
    # because baked native materials may overlap between different options.
    # A default-only live option satisfies the version-1 contract.
    first=next(iter(options))
    contract={'version':1,'baseAppearance':'default','options':[{'optionID':first,'choices':[{'choiceID':defaults[first],'operations':[]}]}],'states':states}
    output=assets/('combo-'+base_entry['url'])
    write_glb(output,base,bytes(blob))
    base_entry['url']=output.name;body['appearances']=[base_entry];body['liveCustomization']=contract
    return {'states':len(states),'options':len(options),'targets':len(targets),'bytes':output.stat().st_size}

def main():
    assets=Path(sys.argv[1]);manifest=json.loads((assets/'manifest.json').read_text())
    report=[compile_states(assets,b) for r in manifest['races'] for b in r['bodies']]
    (assets/'manifest.json').write_text(json.dumps(manifest))
    Path('live-conversion-report.json').write_text(json.dumps(report,indent=2))
    print('Native live combinations:',json.dumps(report))
if __name__=='__main__':main()
