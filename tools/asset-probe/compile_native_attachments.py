"""Convert native M2 attachment positions to glTF joint-local positions.

The pinned exporter writes joints at native pivots. The renderer maps raw
attachment coordinates (x,y,z) to (x,z,-y), then applies skinning matrices.
Subtract the exported joint's bind-space pivot to obtain a local offset.
Never guess a missing bone, position, or sheathing transform.
"""
import json
import math
import struct
import sys
from pathlib import Path

def compile_points(model, attachments):
    skins = model.get('skins', [])
    if len(skins) != 1:
        raise ValueError('Expected one character skin')
    nodes = model['nodes']
    joints = skins[0]['joints']
    parents = {}
    for i, node in enumerate(nodes):
        for child in node.get('children', []):
            if child in parents:
                raise ValueError('Multiple node parents')
            parents[child] = i
    def pivot(i):
        result = [0., 0., 0.]
        visited = set()
        while True:
            if i in visited:
                raise ValueError('Cycle in joint ancestry')
            visited.add(i)
            node = nodes[i]
            if 'matrix' in node or node.get('rotation', [0,0,0,1]) != [0,0,0,1] or node.get('scale', [1,1,1]) != [1,1,1]:
                raise ValueError('Unexpected bind-space transform')
            result = [a+b for a,b in zip(result,node.get('translation',[0,0,0]))]
            if i not in parents:
                return result
            i = parents[i]
    points = {}
    for a in attachments:
        i = joints[a['bone']]
        p = pivot(i)
        if any(abs(x-y)>1e-4 for x,y in zip(p,a['pivot'])):
            raise ValueError('Native bone pivot does not match exported joint')
        x,y,z = a['position']
        name = nodes[i].get('name')
        if not name or sum(n.get('name')==name for n in nodes)!=1:
            raise ValueError('Ambiguous native attachment joint')
        offset = [v-w for v,w in zip([x,z,-y],p)]
        if not all(math.isfinite(v) for v in offset):
            raise ValueError('Invalid native attachment offset')
        points[str(a['id'])] = {'node':name,'translation':offset,'rotation':[0,0,0,1],'scale':[1,1,1]}
    return points

def main():
    directory = Path(sys.argv[1])
    metadata = json.loads((directory/'customization-metadata.json').read_text())
    output = []
    for m in metadata:
        files = [directory / e['file'] for e in m['exports'] if e['id'] == 'default']
        if len(files)!=1:
            raise ValueError('Ambiguous character model')
        with files[0].open('rb') as f:
            f.seek(12)
            length, kind = struct.unpack('<II',f.read(8))
            if kind!=0x4e4f534a:
                raise ValueError('Invalid GLB')
            model=json.loads(f.read(length))
        points=compile_points(model,m['attachments'])
        output.append({'build':m['sourceBuild'],'race':m['race'],'body':m['body'],
                       'boneCount':len(m['bones']),'attachmentIds':sorted(map(int,points)),
                       'drawn':points.get('1'),
                       'sheathedCandidates':{str(i):points[str(i)] for i in [26,27,28,30,31,32,33,54] if str(i) in points}})
        # Keep transforms only in the temporary export directory.
        (directory/(files[0].stem+'-attachments.json')).write_text(json.dumps(points))
    Path('native-attachment-report.json').write_text(json.dumps(output,indent=2))
    print('Native attachment report:',json.dumps(output))
if __name__=='__main__':
    main()
