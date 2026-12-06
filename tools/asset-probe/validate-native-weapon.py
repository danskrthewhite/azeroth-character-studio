import json
import shutil
import sys
from pathlib import Path
from inspect_glb import inspect_glb
directory,assets=map(Path,sys.argv[1:3])
selection=json.loads((directory/'weapon-selection.json').read_text())
if not selection['selected'].get('exportDisplayId'):raise ValueError('Missing verified export skin')
models=list(directory.rglob('*.glb'))
if len(models)!=1:raise ValueError('Expected exactly one native weapon GLB')
report=inspect_glb(models[0])
if not report['image_count']:raise ValueError('Native weapon has no embedded textures')
shutil.copyfile(models[0],assets/'native-weapon-probe.glb')
Path('weapon-validation.json').write_text(json.dumps({**selection,**report},indent=2))
print('Native weapon validation:',json.dumps(report))
