"""Prove a native clip or append one equivalent-bind donor clip in the runner."""
from copy import deepcopy
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

from compare_skyborne_animation import read_glb


def read_binary(path):
    with path.open('rb') as stream:
        stream.seek(12)
        length, = struct.unpack('<I', stream.read(4))
        stream.seek(20 + length)
        length, kind = struct.unpack('<II',stream.read(8))
        data = stream.read(length)
        if kind != 0x004E4942 or len(data) != length or stream.read(1):
            raise ValueError('Expected one GLB binary chunk')
        return data


def write_glb(path, doc, binary):
    payload = json.dumps(doc,separators=(',',':'),ensure_ascii=False).encode()
    payload += b' ' * (-len(payload) % 4)
    with path.open('wb') as stream:
        stream.write(struct.pack('<4sIIII',b'glTF',2,28+len(payload)+len(binary),len(payload),0x4E4F534A))
        stream.write(payload)
        stream.write(struct.pack('<II',len(binary),0x004E4942))
        stream.write(binary)


def skeleton(model, doc):
    bones = model['sources'][0]['bones']
    all_joints = {tuple(skin['joints']) for skin in doc['skins']}
    if len(all_joints) != 1:
        raise ValueError('Expected one verified ordered joint list')
    joints, = all_joints
    if len(joints) != len(bones):
        raise ValueError('Native and exported joint counts differ')
    return bones,joints


def near(first, second):
    return len(first)==len(second) and all(math.isclose(a,b,abs_tol=1e-5,rel_tol=0) for a,b in zip(first,second))


def map_bind(source, target, donor_id, recipient_id):
    """Match native key or CRC and the full parent chain, plus local GLB rest transforms."""
    old, source_nodes, source_doc = source
    new, target_nodes, target_doc = target
    a, b = old[donor_id], new[recipient_id]
    via = [label for label in ('crc','key')
           if a.get(label) == b.get(label) and isinstance(a.get(label),int)
           and a[label] >= (1 if label=='crc' else 0)
           and sum(x.get(label)==a[label] for x in old)==sum(x.get(label)==a[label] for x in new)==1]
    if not via:
        return None
    if (a['parent'] < 0) != (b['parent'] < 0):
        return None
    if a['parent'] >= 0 and not map_bind(source,target,a['parent'],b['parent']):
        return None
    at,bt = source_doc['nodes'][source_nodes[donor_id]],target_doc['nodes'][target_nodes[recipient_id]]
    if any('matrix' in node for node in (at,bt)):
        return None
    for channel, default in [('translation',[0,0,0]),('rotation',[0,0,0,1]),('scale',[1,1,1])]:
        if not near(at.get(channel,default),bt.get(channel,default)):
            return None
    if not near(a['pivot'],b['pivot']):
        return None
    return {'donor':donor_id,'recipient':recipient_id,'identity':via,
            'key':a['key'],'crc':a['crc'],'parents':[a['parent'],b['parent']],
            'pivot':a['pivot'],'node':bt['name']}


def append_clip(recipient, donor, recipient_doc, donor_doc, native, received, clip, mapping):
    binary = bytearray(read_binary(recipient))
    donor_binary = read_binary(donor)
    for doc in (recipient_doc,donor_doc):
        if len(doc['buffers'])!=1 or 'uri' in doc['buffers'][0]:
            raise ValueError('Expected a self-contained buffer')
    accessors = {}
    def import_accessor(index):
        if index in accessors:
            return accessors[index]
        accessor = deepcopy(donor_doc['accessors'][index])
        if 'extensions' in accessor or 'sparse' in accessor:
            raise ValueError('Unsupported donor accessor')
        view = deepcopy(donor_doc['bufferViews'][accessor['bufferView']])
        offset,length = view.get('byteOffset',0),view['byteLength']
        if 'extensions' in view or view['buffer'] != 0 or offset < 0 or offset+length > len(donor_binary):
            raise ValueError('Unsupported donor buffer view')
        binary.extend(b'\0' * (-len(binary)%4))
        view['byteOffset'] = len(binary)
        binary.extend(memoryview(donor_binary)[offset:offset+length])
        accessor['bufferView'] = len(recipient_doc['bufferViews'])
        recipient_doc['bufferViews'].append(view)
        accessors[index] = len(recipient_doc['accessors'])
        recipient_doc['accessors'].append(accessor)
        return accessors[index]
    cloned = deepcopy(clip)
    cloned['name'] = 'Retail Blood Elf: '+clip['name']
    for channel in cloned['channels']:
        donor_id = native.index(channel['target']['node'])
        channel['target']['node'] = received[mapping[donor_id]['recipient']]
    for sampler in cloned['samplers']:
        for field in ('input','output'):
            sampler[field] = import_accessor(sampler[field])
    binary.extend(b'\0' * (-len(binary)%4))
    recipient_doc['buffers'][0]['byteLength'] = len(binary)
    recipient_doc['animations'].append(cloned)
    return cloned['name'],binary


def prepare(sky_dir,elf_dir,assets):
    inventory = json.loads(Path('skyborne-animation-inventory.json').read_text())
    sky, elf = inventory['recipient'],inventory['donor']
    dst,src = sky_dir/sky['model'],elf_dir/elf['model']
    for file,evidence in [(dst,sky),(src,elf)]:
        with file.open('rb') as stream:
            if hashlib.file_digest(stream,'sha256').hexdigest()!=evidence['sha256']:
                raise ValueError('Inventory digest no longer matches export')
    sky_doc,elf_doc = read_glb(dst),read_glb(src)
    sky_bones,sky_joints = skeleton(sky,sky_doc)
    elf_bones,elf_joints = skeleton(elf,elf_doc)
    base_clips = [clip['name'] for clip in sky_doc['animations']]
    stand, = [clip['name'] for clip in sky['exported'] if clip['sequence']==[0,0]]
    manifest_path = assets/'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    body = manifest['races'][0]['bodies'][0]
    base, = [appearance for appearance in body['appearances'] if appearance['id']=='default']
    if base['sha256']!=sky['sha256'] or manifest['races'][0]['id']!='forever:skyborne':
        raise ValueError('Unexpected packaged Skyborne recipient')
    result={'baseline':stand,'nativeClips':base_clips,'baselineDigest':base['sha256']}
    try:
        if not inventory['donorOnly']:
            walk, = [clip for clip in sky['exported'] if clip['sequence']==[4,0]]
            donor_walk, = [clip for clip in elf['exported'] if clip['sequence']==[4,0]]
            clip, = [clip for clip in sky_doc['animations'] if clip['name']==walk['name']]
            targets = sorted({sky_joints.index(track['target']['node']) for track in clip['channels']})
            result.update(mode='native',sequence=[4,0],clip=walk['name'],retailClip=donor_walk['name'],
                          joints=targets, mapping='Skyborne native skin order')
        else:
            chosen = inventory['donorOnly'][0]
            clip, = [clip for clip in elf_doc['animations'] if clip['name']==chosen['name']]
            result.update(sequence=chosen['sequence'],retailClip=chosen['name'])
            if 'extensions' in clip or any('extensions' in track or track['target']['path'] not in
                                            ('translation','rotation','scale') for track in clip['channels']):
                raise ValueError('Unsupported non-skeletal or extended donor channel')
            targets = sorted({elf_joints.index(track['target']['node']) for track in clip['channels']})
            source=(elf_bones,elf_joints,elf_doc)
            target=(sky_bones,sky_joints,sky_doc)
            mapped, unsupported = {}, []
            for index in targets:
                matches=[match for dest in range(len(sky_bones)) if (match:=map_bind(source,target,index,dest))]
                if len(matches)==1:
                    mapped[index]=matches[0]
                else:
                    unsupported.append({'donorBone':index,'bone':elf_bones[index],'candidates':matches,
                                        'tracks':[c['target']['path'] for c in clip['channels']
                                                  if c['target']['node']==elf_joints[index]]})
            result.update(mapping=list(mapped.values()),unsupported=unsupported)
            if unsupported or len({bone['recipient'] for bone in mapped.values()})!=len(mapped):
                raise ValueError('Donor clip has unresolved joint keys, parentage or rest transforms')
            previous_animations = deepcopy(sky_doc['animations'])
            name,binary=append_clip(dst,src,sky_doc,elf_doc,elf_joints,sky_joints,clip,mapped)
            file=assets/'skyborne-animation-probe.glb'
            write_glb(file,sky_doc,binary)
            if read_glb(file)['animations'][:-1]!=previous_animations:
                raise ValueError('Native clips changed')
            with file.open('rb') as stream:
                digest=hashlib.file_digest(stream,'sha256').hexdigest()
            body['appearances'].append({'id':'donor-probe','name':'Donor probe','url':file.name,'sha256':digest})
            manifest_path.write_text(json.dumps(manifest))
            result.update(mode='donor',clip=name,probeDigest=digest,joints=[v['recipient'] for v in mapped.values()])
    except ValueError as error:
        result.update(mode='blocked',reason=str(error))
    Path('skyborne-animation-evidence.json').write_text(json.dumps(result,indent=2))
    print('Skyborne animation outcome:',json.dumps({key:value for key,value in result.items()
                                                   if key not in ('nativeClips','joints','mapping')}))
    if result['mode']=='donor':
        print('Skyborne mapped joints:',len(result['mapping']), 'examples:', json.dumps(result['mapping'][:3]))


if __name__ == '__main__':
    prepare(*map(Path,sys.argv[1:4]))
