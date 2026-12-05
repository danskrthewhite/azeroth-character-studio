"""Prepare a local, permission-controlled asset manifest from validated GLB exports.

This is developer-side tooling, not a manual import requirement for app users.
Never uploads or publishes proprietary game files. Input mapping is explicit:
an NPC export must not be advertised as a fully customizable playable body.
"""
import argparse
import hashlib
import json
import shutil
from pathlib import Path
from inspect_glb import inspect_glb


def prepare(export_dir, mapping, output):
    export_dir = Path(export_dir).resolve()
    output = Path(output).resolve()
    # Do not overwrite an existing catalog or mix different build outputs.
    if output.exists():
        raise ValueError("Output directory must not already exist")
    races = {}
    copies = {}
    for entry in mapping:
        source = (export_dir / entry["file"]).resolve()
        if not source.is_relative_to(export_dir) or not source.is_file():
            raise ValueError("Export path missing or outside export directory")
        if source.suffix.lower() != ".glb":
            raise ValueError("Only self-contained GLB files are supported")
        report = inspect_glb(source)
        if report["bytes"] > 100 * 1024 * 1024:
            raise ValueError("Model exceeds application size limit")
        if not report["skin_count"] or not report["image_count"]:
            raise ValueError("Model lacks skin or embedded textures")
        with source.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        filename = digest + ".glb"
        copies[filename] = source
        race = races.setdefault(entry["race_id"], {
            "id": entry["race_id"], "name": entry["race_name"],
            "source": entry["source"], "bodies": [],
        })
        if race["source"] != entry["source"] or race["name"] != entry["race_name"]:
            raise ValueError("Inconsistent race metadata")
        body = next((b for b in race["bodies"] if b["id"] == entry["body_id"]), None)
        if body is None:
            body = {"id": entry["body_id"], "name": entry["body_name"], "appearances": []}
            race["bodies"].append(body)
        if body["name"] != entry["body_name"]:
            raise ValueError("Inconsistent body metadata")
        if any(a["id"] == entry["appearance_id"] for a in body["appearances"]):
            raise ValueError("Duplicate appearance ID")
        body["appearances"].append({
            "id": entry["appearance_id"], "name": entry["appearance_name"],
            "url": "models/" + filename, "sha256": digest,
            "animationCount": report["animation_count"],
        })
    if not races:
        raise ValueError("No validated models")
    (output / "models").mkdir(parents=True)
    for filename, source in copies.items():
        shutil.copyfile(source, output / "models" / filename)
    manifest = {"version": 1, "races": list(races.values())}
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export_dir", type=Path)
    parser.add_argument("mapping", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    mapping = json.loads(args.mapping.read_text())
    manifest = prepare(args.export_dir, mapping, args.output)
    print("Validated catalog:", len(manifest["races"]), "races")


if __name__ == "__main__":
    main()
