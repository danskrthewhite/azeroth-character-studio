"""Build the isolated editor fixture from verified character and item exports."""
import hashlib
import json
import math
import shutil
import sys
from pathlib import Path

from inspect_glb import inspect_glb

def read(path):
    return json.loads(path.read_text())

def copy_model(source, assets, name):
    report = inspect_glb(source)
    if not report['image_count'] or not report['within_app_size_limit']:
        raise ValueError(f'Invalid or untextured export: {source.name}')
    with source.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    shutil.copyfile(source, assets / name)
    return {'url':name, 'sha256':digest}

def main():
    character_dir, retail_dir, assets = map(Path, sys.argv[1:4])
    character, = read(character_dir / 'customization-metadata.json')
    if (character['race'], character['body'], character['label']) != (95, 218, 'Type 1'):
        raise ValueError('Unexpected Skyborne recipient')
    if not character['sourceBuild']:
        raise ValueError('Missing Skyborne source build')
    native_points = {}
    for point_id in (1, 26):
        point, = [a for a in character['attachments'] if a['id'] == point_id]
        if (type(point['bone']) is not int or not 0 <= point['bone'] < len(character['bones'])
                or len(point['position']) != 3 or not all(map(math.isfinite, point['position']))):
            raise ValueError(f'Invalid native attachment point {point_id}')
        native_points[str(point_id)] = {'boneIndex':point['bone'], 'position':point['position']}
    model, = [e for e in character['exports'] if e['id'] == 'default']
    character_file = character_dir / model['file']
    points = read(character_file.with_name(character_file.stem + '-attachments.json'))
    selection = read(retail_dir / 'weapon-selection.json')
    ref = selection['ref']
    if not inspect_glb(character_file)['animation_count']:
        raise ValueError('Missing character animation')
    weapon_file, = retail_dir.rglob('*.glb')

    # The pinned exporter's EquipmentSlots names 1 as the right palm and
    # 26 as the main-hand sheath. This probe supports the verified main-hand
    # SheatheType (1) with no weapon-specific matrix override.
    sheath = selection['sheath']
    sheath_type = sheath['item'].get('SheatheType')
    matrix = sheath['display'].get('SheatheTransformMatrixID')
    sheath_id = 26 if sheath_type == 1 and matrix == 0 else None
    pose_report = {}
    poses = {}
    for pose, point_id in [('drawn', 1), ('sheathed', sheath_id)]:
        transform = points.get(str(point_id))
        if transform is None:
            reason = ('Unverified weapon sheath type or transform' if point_id is None
                      else 'Missing Skyborne attachment. Blood Elf mapping evidence required.')
            pose_report[pose] = {'status':'unresolved','attachment':point_id,'reason':reason}
            continue
        pose_report[pose] = {'status':'mapped','mapping':'Skyborne native',
                             'attachment':point_id,'transform':transform}
        poses[pose] = transform

    race = 'forever:skyborne'
    body = 'male'
    evidence = {'race':race,'body':218,'skyborneBuild':character['sourceBuild'],
                'retailBuild':selection['build'],'item':ref,'poses':pose_report,
                'nativeAttachments':{'frame':'M2/SKEL model bind space, X-right Y-forward Z-up',
                                     'points':native_points}}
    base = copy_model(character_file, assets, 'native-character.glb')
    alternate, = [e for e in character['exports'] if e['id'] == 'variant-1']
    target, = character['targets']
    if (target['optionID'], target['original'], target['alternate']) != (9022, 60817, 60818):
        raise ValueError('Expected the verified Flipped to Swept hairstyle change')
    expected = {choice['optionID']: choice['choiceID'] for choice in model['choices']}
    expected[9022] = 60818
    if {choice['optionID']: choice['choiceID'] for choice in alternate['choices']} != expected:
        raise ValueError('Unexpected native selection on the equipped alternate')
    alternate_asset = copy_model(character_dir / alternate['file'], assets, 'native-character-swept.glb')
    if base['sha256'] == alternate_asset['sha256']:
        raise ValueError('Expected distinct Skyborne hairstyle exports')
    appearances = [{'id':'default','name':'Default',**base}, {'id':'swept','name':'Swept',**alternate_asset}]
    evidence['appearanceChange'] = {'optionId':9022,'from':60817,'to':60818,
                                    'default':base['sha256'],'swept':alternate_asset['sha256']}
    Path('skyborne-weapon-mapping.json').write_text(json.dumps(evidence, indent=2))
    print('Skyborne weapon mapping:', json.dumps(evidence))
    weapon = copy_model(weapon_file, assets, 'native-retail-sword.glb')
    variant = {key:ref[key] for key in ['appearanceId','displayId','modifierId']}
    item = {'id':ref['itemId'],'name':selection['name'],'slots':['mainHand'],'appearances':[variant]}
    manifests = {
        'manifest.json':{'version':1,'races':[{
            'id':race,'name':'High Order Skyborne','source':'forever','bodies':[{
                'id':body,'name':'Male','appearances':appearances
            }]
        }]},
        'item-sources.json':{'version':1,'sources':[{'source':'retail','url':'native-retail-items.json'}]},
        'native-retail-items.json':{'version':1,'source':'retail','items':[item]},
        'equipment-assets.json':{'version':1,'entries':[
            {'body':race+':'+body,'slot':'mainHand','item':ref,**weapon,'poses':poses}
        ] if poses else []}
    }
    for name, manifest in manifests.items():
        (assets / name).write_text(json.dumps(manifest))

if __name__ == '__main__':
    main()
