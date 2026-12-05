import base64
import json
import struct
import unittest
from compact_glb import compact


def encode(doc, binary):
    payload = json.dumps(doc).encode()
    payload += b" " * ((-len(payload)) % 4)
    binary += b"\0" * ((-len(binary)) % 4)
    return (struct.pack("<4sIIII", b"glTF", 2, 28 + len(payload) + len(binary),
                        len(payload), 0x4E4F534A) + payload +
            struct.pack("<II", len(binary), 0x004E4942) + binary)


def decode(data):
    length = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20:20 + length]), data[28 + length:]


class CompactTests(unittest.TestCase):
    def test_lossless_image_relocation(self):
        image = bytes(range(256)) * 128
        geometry = b"abcde"
        doc = {"asset": {"version": "2.0"},
               "buffers": [{"byteLength": len(geometry)}],
               "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": 5}],
               "images": [{"uri": "data:image/png;base64," +
                           base64.b64encode(image).decode()}],
               "animations": [{"name": "Stand", "channels": [], "samplers": []}],
               "skins": [{"joints": [0]}], "meshes": [{"primitives": []}]}
        original = encode(doc, geometry)
        result, moved = compact(original)
        model, binary = decode(result)
        self.assertEqual(moved, 1)
        self.assertLess(len(result), len(original))
        self.assertEqual(struct.unpack_from("<I", result, 8)[0], len(result))
        self.assertEqual(binary[:5], geometry)
        view = model["bufferViews"][model["images"][0]["bufferView"]]
        self.assertEqual(view["byteOffset"] % 4, 0)
        self.assertEqual(binary[view["byteOffset"]:view["byteOffset"] + view["byteLength"]], image)
        self.assertEqual(model["images"][0]["mimeType"], "image/png")
        self.assertNotIn("uri", model["images"][0])
        for key in ("animations", "skins", "meshes"):
            self.assertEqual(model[key], doc[key])
        again, count = compact(result)
        self.assertEqual(count, 0)
        self.assertEqual(again, result)

    def test_reject_external_buffer(self):
        doc = {"asset": {"version": "2.0"}, "buffers": [{"uri": "other.bin", "byteLength": 4}]}
        with self.assertRaisesRegex(ValueError, "embedded binary buffer"):
            compact(encode(doc, b"abcd"))

    def test_reject_bad_header(self):
        data = bytearray(encode({"buffers": [{"byteLength": 4}]}, b"abcd"))
        data[0] = 0
        with self.assertRaisesRegex(ValueError, "Invalid GLB header"):
            compact(data)
