import json
import struct
import unittest

from share_animation_accessors import share_animation_accessors


class ShareAnimationAccessorsTest(unittest.TestCase):
    def test_only_identical_packed_animation_data_is_shared(self):
        binary = struct.pack("<10f", 0, 1, 0, 1, 0, 2, 0, 1, 0, 1)
        views = [{"buffer": 0, "byteOffset": i * 8, "byteLength": 8} for i in range(5)]
        accessors = [
            {"bufferView": i, "count": 2, "componentType": 5126, "type": "SCALAR"}
            for i in range(len(views))
        ]
        views[3]["byteStride"] = 8
        accessors[4]["extras"] = {"distinct": True}
        samplers = [{"input": i, "output": i} for i in range(len(views))]
        doc = {"buffers": [{"byteLength": len(binary)}], "bufferViews": views, "accessors": accessors,
               "animations": [{"samplers": samplers}], "meshes": [{"primitives": [{"indices": 1}]}]}
        payload = json.dumps(doc).encode()
        payload += b" " * ((-len(payload)) % 4)
        blob = (struct.pack("<4sIIII", b"glTF", 2, 28 + len(payload) + len(binary), len(payload), 0x4E4F534A)
                + payload + struct.pack("<II", len(binary), 0x004E4942) + binary)
        packed, redirected = share_animation_accessors(blob)
        json_size, = struct.unpack_from("<I", packed, 12)
        packed_doc = json.loads(packed[20:20 + json_size])
        self.assertEqual(redirected, 2)
        self.assertEqual([s["input"] for s in packed_doc["animations"][0]["samplers"]], [0, 0, 2, 3, 4])
        self.assertEqual(packed_doc["accessors"], accessors)
        self.assertEqual(packed_doc["bufferViews"], views)
        self.assertEqual(packed_doc["meshes"], doc["meshes"])
        self.assertEqual(packed[28 + json_size:], binary)
