"""Assemble an ephemeral exact native drawn-weapon fixture; do not publish assets."""
import json
import shutil
import sys
from pathlib import Path
from inspect_glb import inspect_glb

directory, retail, assets = map(Path, sys.argv[1:4])
read = lambda p: json.loads(p.read_text())
metadata = read(directory/'customization-metadata.json')
if len(metadata) != 1:
    raise ValueError('Expected one character body')
m = metadata[0]
race, body = {95:('forever:skyborne','High Order Skyborne'),96:('forever:skyborne-windshaper','Windshaper Skyborne')}[m['race']], {'Type 1':'male','Type 2':'female'}[m['label']]
character = directory/(race[1].replace(' ','-')+'-'+body.title()+'.glb')
points = read(directory/(character.stem+'-attachments.json'))
selection = read(retail/'weapon-selection.json')
selected = selection['selected']
if not selected['exactDisplay']:
    raise ValueError('Require exact native weapon display in combined proof')
weapons = list(retail.rglob('*.glb'))
if len(weapons) != 1:
    raise ValueError('Expected one standalone weapon')
weapon = weapons[0]
if not inspect_glb(weapon)['image_count']:
    raise ValueError('Missing weapon textures')
if not inspect_glb(character)['animation_count']:
    raise ValueError('Missing character animation')
shutil.copyfile(character, assets/'native-character.glb')
shutil.copyfile(weapon, assets/'native-weapon.glb')
source = selection['source']
if source != 'retail' or not selected['tradingPost']:
    raise ValueError('Require authentic Retail Trading Post weapon')
catalog = read(retail/'item-catalog.json')
item = next(i for i in catalog['items'] if i['id']==selected['itemId'])
appearance = next(a for a in item['appearances'] if a['appearanceId']==selected['appearanceId'] and a['displayId']==selected['displayId'] and a['modifierId']==selected['modifierId'])
if 'mainHand' not in item['slots']:
    raise ValueError('Weapon incompatible with main hand')
item = {**item,'appearances':[appearance]}
ref = {'source':source,'itemId':item['id'],**appearance}
def write(name,data):
    (assets/name).write_text(json.dumps(data))
write('manifest.json',{'version':1,'races':[{'id':race[0],'name':race[1],'source':'forever','bodies':[{'id':body,'name':body.title(),'appearances':[{'id':'default','name':'Default','url':'native-character.glb'}]}]}]})
write('item-sources.json',{'version':1,'sources':[{'source':source,'url':'native-weapon-catalog.json'}]})
write('native-weapon-catalog.json',{'version':1,'source':source,'items':[item]})
# Only the verified native right hand is supported by this fixture.
# Sheathing is deliberately omitted until weapon-specific transforms are known.
write('equipment-assets.json',{'version':1,'entries':[{'body':race[0]+':'+body,'slot':'mainHand','item':ref,'url':'native-weapon.glb','poses':{'drawn':points['1']}}]})
write('provider.json',{'version':1,'url':None})
print('Prepared native equipped test',source,race[0],body,ref)
