"""Offline GLB container regression tests using original synthetic fixtures."""
import json
import struct
import tempfile
import unittest
from pathlib import Path
from inspect_glb import inspect_glb


def fixture(path, document, chunk_type=0x4E4F534A):
    payload = json.dumps(document).encode()
    payload += b" " * ((-len(payload)) % 4)
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 20 + len(payload),
                                 len(payload), chunk_type) + payload)


class ValidatorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "fixture.glb"

    def tearDown(self):
        self.temp.cleanup()

    def test_valid_container_metadata(self):
        fixture(self.path, {"asset": {"version": "2.0"}, "meshes": [{}],
                            "skins": [{}], "animations": [{"name": "Stand"}],
                            "images": [{"uri": "data:image/png;base64,AA=="}]})
        result = inspect_glb(self.path)
        self.assertEqual(result["animation_names"], ["Stand"])
        self.assertEqual(result["mesh_count"], 1)
        self.assertTrue(result["within_app_size_limit"])

    def test_reject_invalid_chunk_type(self):
        fixture(self.path, {"meshes": [{}]}, 0)
        with self.assertRaisesRegex(ValueError, "Invalid GLB JSON chunk"):
            inspect_glb(self.path)

    def test_reject_external_dependencies(self):
        fixture(self.path, {"meshes": [{}], "buffers": [{"uri": "external.bin"}]})
        with self.assertRaisesRegex(ValueError, "external dependencies"):
            inspect_glb(self.path)

    def test_reject_truncated_header(self):
        self.path.write_bytes(b"glTF")
        with self.assertRaises(struct.error):
            inspect_glb(self.path)

    def test_reject_missing_mesh(self):
        fixture(self.path, {"asset": {"version": "2.0"}})
        with self.assertRaisesRegex(ValueError, "no mesh"):
            inspect_glb(self.path)


if __name__ == "__main__":
    unittest.main()
