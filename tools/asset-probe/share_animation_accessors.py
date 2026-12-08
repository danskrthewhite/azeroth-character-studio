"""Reuse equivalent packed animation accessors in an already-verified GLB."""
import hashlib
import json
import struct
import sys
from pathlib import Path


COMPONENTS = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}


def share_animation_accessors(data):
    magic, version, size, length, kind = struct.unpack_from("<4sIIII", data)
    if (magic, version, size, kind) != (b"glTF", 2, len(data), 0x4E4F534A) or length % 4:
        raise ValueError("Invalid GLB header")
    binary_offset = 20 + length
    binary_size, binary_kind = struct.unpack_from("<II", data, binary_offset)
    if binary_kind != 0x004E4942 or binary_offset + 8 + binary_size != size:
        raise ValueError("Expected one embedded GLB binary chunk")
    doc = json.loads(data[20:binary_offset])
    binary = memoryview(data)[binary_offset + 8:]
    if len(doc["buffers"]) != 1 or "uri" in doc["buffers"][0]:
        raise ValueError("Expected one embedded buffer")
    canonical = {}
    mapped = {}

    def reuse(index):
        if index in mapped:
            return mapped[index]
        accessor = doc["accessors"][index]
        components = COMPONENTS.get(accessor["type"])
        mapped[index] = index
        if not components or accessor["componentType"] != 5126 or (
            "sparse" in accessor or "extensions" in accessor or "bufferView" not in accessor
        ):
            return index
        view = doc["bufferViews"][accessor["bufferView"]]
        element_size = components * 4
        if view["buffer"] != 0 or "extensions" in view or view.get("byteStride", element_size) != element_size:
            return index
        offset = accessor.get("byteOffset", 0)
        start = view.get("byteOffset", 0) + offset
        length = accessor["count"] * element_size
        if offset < 0 or start < 0 or length <= 0 or offset + length > view["byteLength"] or start + length > len(binary):
            raise ValueError("Animation accessor exceeds its buffer view")
        payload = binary[start:start + length]
        metadata = {k: v for k, v in accessor.items() if k not in ("bufferView", "byteOffset")}
        key = (json.dumps(metadata, sort_keys=True), hashlib.sha256(payload).digest())
        previous, contents = canonical.setdefault(key, (index, payload))
        if contents == payload:
            mapped[index] = previous
        return mapped[index]

    redirected = 0
    for animation in doc.get("animations", []):
        # Legacy parameter indirection and extension-defined references keep their original indices.
        if "parameters" in animation or "extensions" in animation:
            continue
        for sampler in animation["samplers"]:
            if "extensions" in sampler:
                continue
            for field in ("input", "output"):
                original = sampler[field]
                sampler[field] = reuse(original)
                redirected += sampler[field] != original

    if not redirected:
        return data, 0
    # Keep every original accessor and buffer index available to non-animation users.
    payload = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    payload += b" " * ((-len(payload)) % 4)
    header = struct.pack("<4sIIII", b"glTF", 2, 28 + len(payload) + binary_size, len(payload), kind)
    return b"".join((header, payload, data[binary_offset:])), redirected


if __name__ == "__main__":
    source, target = map(Path, sys.argv[1:])
    original = source.read_bytes()
    candidate, changed = share_animation_accessors(original)
    target.write_bytes(candidate)
    print(json.dumps({"redirected": changed, "beforeBytes": len(original), "afterBytes": len(candidate)}))
