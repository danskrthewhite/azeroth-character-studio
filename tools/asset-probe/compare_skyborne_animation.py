"""Compare runner-local native sequence records and GLB channel inventories."""
import hashlib
import json
import re
import struct
import sys
from pathlib import Path


SEQUENCE = re.compile(r" \(ID (\d+) variation (\d+)\)$")


def read_glb(file):
    with file.open('rb') as stream:
        magic, version, size, length, kind = struct.unpack('<4sIIII', stream.read(20))
        if (magic, version, size, kind) != (b'glTF', 2, file.stat().st_size, 0x4E4F534A):
            raise ValueError(f'Invalid GLB: {file.name}')
        return json.loads(stream.read(length))


def inventory(directory, product, race_id):
    model, = json.loads((directory / 'customization-metadata.json').read_text())
    if (model['product'], model['race'], model['label']) != (product, race_id, 'Type 1'):
        raise ValueError('Unexpected native animation source')
    if not model['sourceBuild'] or (race_id == 95 and model['body'] != 218):
        raise ValueError('Unexpected build or Skyborne body')
    model_export, = [export for export in model['exports'] if export['id'] == 'default']
    file = directory / model_export['file']
    doc = read_glb(file)
    native = {tuple((seq['id'], seq['variation']))
              for source in model['animationSources'] for seq in source['sequences']}
    clips = {}
    for animation in doc.get('animations', []):
        name = animation['name']
        match = SEQUENCE.search(name)
        if not match:
            raise ValueError(f'Exported animation without native sequence identity: {name}')
        key = tuple(map(int, match.groups()))
        if key in clips or key not in native:
            raise ValueError(f'Duplicate or unknown sequence: {name}')
        channels = animation['channels']
        if channels:
            clips[key] = {'name': name, 'tracks': len(channels),
                          'targets': len({channel['target']['node'] for channel in channels})}
    with file.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    result = {key:model[key] for key in ('product', 'sourceBuild', 'race', 'body', 'label')}
    result.update(sources=model['animationSources'], sha256=digest, model=file.name,
                  exported=[{'sequence':key, **clip} for key,clip in clips.items()],
                  nativeWithoutExport=sorted(native - clips.keys()))
    return result, native, clips


def compare(skyborne, blood_elf):
    recipient, native, sky_clips = inventory(skyborne, 'wowf', 95)
    donor, _, elf_clips = inventory(blood_elf, 'wow', 10)
    gaps = sorted(elf_clips.keys() - native)
    omissions = sorted((elf_clips.keys() & native) - sky_clips.keys())
    result = {'recipient':recipient,'donor':donor,
              'donorOnly':[{'sequence':key, **elf_clips[key]} for key in gaps],
              'sharedNativeMissingExport':omissions}
    return result


if __name__ == '__main__':
    report = compare(*map(Path,sys.argv[1:3]))
    Path('skyborne-animation-inventory.json').write_text(json.dumps(report,indent=2))
    for label in ('recipient','donor'):
        model = report[label]
        print(label, {key:model[key] for key in ('product','sourceBuild','race','body','sha256')},
              'sequences by source', [(s['role'],len(s['sequences'])) for s in model['sources']],
              'exported',len(model['exported']))
    print('Donor-only playable sequences:', json.dumps(report['donorOnly']))
    print('Shared native export omissions:', report['sharedNativeMissingExport'])
