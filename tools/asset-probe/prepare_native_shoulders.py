"""Assemble temporary native two-sided shoulder fixture, retaining exact IDs."""
import json
import shutil
import sys
from pathlib import Path
from inspect_glb import inspect_glb

directory, assets = map(Path, sys.argv[1:3])
read=lambda p: json.loads(p.read_text())
metadata=read(directory/'customization-metadata.json')
if len(metadata)!=1 or metadata[0]['race']!=10:
    raise ValueError('Expected one native Blood Elf body')
body={'Type 1':'male','Type 2':'female'}[metadata[0]['label']]
character=directory/('Blood-Elf-'+body.title()+'.glb')
points=read(directory/(character.stem+'-attachments.json'))
selection=read(directory/'shoulder-selection.json')
selected=selection['selected']
if not selected or selection['source']!='retail':
    raise ValueError('No verified Retail shoulder pair')
# The batch adapter's result file is not guaranteed to be located beside assets.
# Resolve exports by the adapter's recorded file paths, supplied in a sidecar.
records=read(directory/'shoulder-export-files.json')
if len(records)!=2:
    raise ValueError('Expected two independently exported shoulder files')
parts=[]
for part in selected['parts']:
    matches=[r for r in records if r['key'].startswith('model:fdid:'+str(part['fileId'])+'#')]
    if len(matches)!=1:
        raise ValueError('Missing exact exported shoulder file')
    model=(directory/matches[0]['file']).resolve()
    if not model.is_relative_to(directory.resolve()) or not inspect_glb(model)['image_count']:
        raise ValueError('Invalid native shoulder asset')
    filename='native-shoulder-'+part['side']+'.glb'
    shutil.copyfile(model,assets/filename)
    parts.append({'url':filename,'poses':{'default':points[str(part['attachmentId'])]}})
if len({p['poses']['default']['node'] for p in parts})!=2:
    raise ValueError('Shoulders must attach to distinct native bones')
shutil.copyfile(character,assets/'native-character.glb')
catalog=read(directory/'item-catalog.json')
item=next(i for i in catalog['items'] if i['id']==selected['itemId'])
appearance=next(a for a in item['appearances'] if all(a[k]==selected[k] for k in ('appearanceId','displayId','modifierId')))
item={**item,'appearances':[appearance]}
ref={'source':'retail','itemId':item['id'],**appearance}
def write(name,data):
    (assets/name).write_text(json.dumps(data))
write('manifest.json',{'version':1,'races':[{'id':'retail:blood-elf','name':'Blood Elf','source':'retail','bodies':[{'id':body,'name':body.title(),'appearances':[{'id':'default','name':'Default','url':'native-character.glb'}]}]}]})
write('item-sources.json',{'version':1,'sources':[{'source':'retail','url':'native-shoulder-catalog.json'}]})
write('native-shoulder-catalog.json',{'version':1,'source':'retail','items':[item]})
write('equipment-assets.json',{'version':1,'entries':[{'body':'retail:blood-elf:'+body,'slot':'shoulders','item':ref,'parts':parts}]})
write('provider.json',{'version':1,'url':None})
