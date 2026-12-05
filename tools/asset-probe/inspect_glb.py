"""Report actual GLB export results without publishing proprietary model files."""
import json
import struct
import sys
from pathlib import Path


def inspect_glb(path):
    """Check GLB 2.0 header, declared file size and embedded resources."""
    with path.open("rb") as stream:
        magic, version, size = struct.unpack("<4sII", stream.read(12))
        if magic != b"glTF" or version != 2 or size != path.stat().st_size:
            raise ValueError(f"Invalid GLB header: {path.name}")
        length, chunk_type = struct.unpack("<II", stream.read(8))
        if chunk_type != 0x4E4F534A or length > size - 20 or length % 4:
            raise ValueError(f"Invalid GLB JSON chunk: type={chunk_type:#x}, length={length}, file={size}")
        if size > 512 * 1024 * 1024:
            raise ValueError(f"GLB exceeds diagnostic size limit: {size} bytes")
        print(f"GLB {path.name}: {size} bytes, JSON chunk {length} bytes")
        model = json.loads(stream.read(length))
    external = [
        entry["uri"] for group in ("buffers", "images")
        for entry in model.get(group, [])
        if entry.get("uri") and not entry["uri"].startswith("data:")
    ]
    if external:
        raise ValueError("GLB has external dependencies")
    meshes = len(model.get("meshes", []))
    if not meshes:
        raise ValueError("GLB contains no mesh")
    return {
        "bytes": size,
        "file": path.name,
        "json_bytes": length,
        "within_app_size_limit": size <= 100 * 1024 * 1024,
        "mesh_count": meshes,
        "skin_count": len(model.get("skins", [])),
        "animation_count": len(model.get("animations", [])),
        "animation_names": [a.get("name", "") for a in model.get("animations", [])],
        "image_count": len(model.get("images", [])),
    }


def main():
    directory = Path(sys.argv[1]).resolve()
    report = {"models": [], "errors": []}
    for path in directory.rglob("*.glb"):
        try:
            if not path.resolve().is_relative_to(directory):
                raise ValueError("Model path escapes export directory")
            report["models"].append(inspect_glb(path))
        except (ValueError, OSError, struct.error) as error:
            report["errors"].append(str(error))
    Path(sys.argv[2]).write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))
    return 0 if report["models"] and not report["errors"] else 1


if __name__ == "__main__":
    sys.exit(main())
