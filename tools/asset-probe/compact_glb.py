"""Losslessly relocate base64 image payloads into GLB binary buffer views."""
import base64
import json
import struct
import sys
from pathlib import Path


def compact(data):
    magic, version, size = struct.unpack_from("<4sII", data)
    if magic != b"glTF" or version != 2 or size != len(data):
        raise ValueError("Invalid GLB header")
    length, kind = struct.unpack_from("<II", data, 12)
    if kind != 0x4E4F534A or length % 4 or 20 + length > size:
        raise ValueError("Invalid JSON chunk")
    doc = json.loads(data[20:20 + length])
    offset = 20 + length
    binary = bytearray()
    if offset < size:
        count, kind = struct.unpack_from("<II", data, offset)
        if kind != 0x004E4942 or offset + 8 + count != size:
            raise ValueError("Unsupported GLB chunk layout")
        binary.extend(data[offset + 8:])
    buffers = doc.setdefault("buffers", [])
    if len(buffers) != 1 or buffers[0].get("uri"):
        raise ValueError("Expected one embedded binary buffer")
    declared = buffers[0]["byteLength"]
    if declared > len(binary) or len(binary) - declared > 3:
        raise ValueError("Invalid binary buffer length")
    del binary[declared:]
    views = doc.setdefault("bufferViews", [])
    moved = 0
    for image in doc.get("images", []):
        uri = image.get("uri", "")
        if not uri.startswith("data:"):
            continue
        header, payload = uri.split(",", 1)
        mime = header[5:].removesuffix(";base64")
        if not header.endswith(";base64") or mime not in ("image/png", "image/jpeg", "image/webp", "image/ktx2"):
            raise ValueError("Unsupported embedded image encoding")
        raw = base64.b64decode(payload, validate=True)
        binary.extend(b"\0" * ((-len(binary)) % 4))
        image["bufferView"] = len(views)
        image["mimeType"] = mime
        views.append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(raw)})
        binary.extend(raw)
        del image["uri"]
        moved += 1
    buffers[0]["byteLength"] = len(binary)
    binary.extend(b"\0" * ((-len(binary)) % 4))
    payload = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    payload += b" " * ((-len(payload)) % 4)
    output = struct.pack("<4sIIII", b"glTF", 2, 28 + len(payload) + len(binary), len(payload), 0x4E4F534A)
    output += payload + struct.pack("<II", len(binary), 0x004E4942) + binary
    return bytes(output), moved


if __name__ == "__main__":
    for root in sys.argv[1:]:
        for path in Path(root).rglob("*.glb"):
            original = path.read_bytes()
            packed, moved = compact(original)
            if len(packed) < len(original):
                temp = path.with_suffix(".tmp")
                temp.write_bytes(packed)
                temp.replace(path)
            print(f"{path.name}: {len(original)} -> {min(len(original), len(packed))} bytes; {moved} embedded images relocated")
