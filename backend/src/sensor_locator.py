"""Lightweight GLB preparation for the dashboard's 3D sensor locator.

The optimiser deliberately keeps only what is needed to display and raycast an
equipment's outer form: triangle geometry, optional normals, node transforms and
texture-free PBR factors. Heavy or non-visual data (images, textures, animations,
skins, morph targets, cameras, lights and metadata) is discarded.
"""

from __future__ import annotations

import json
import math
import struct
from collections import Counter
from typing import Any


class GlbOptimizationError(ValueError):
    """The uploaded file cannot be safely converted into a display GLB."""


GLB_MAGIC = b"glTF"
GLB_VERSION = 2
_CHUNK_JSON = 0x4E4F534A
_CHUNK_BIN = 0x004E4942
_COMPONENT_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
_TYPE_COMPONENTS = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}
_TRIANGLE_MODES = {4: "TRIANGLES", 5: "TRIANGLE_STRIP", 6: "TRIANGLE_FAN"}
# CAD exports often add line primitives for edges and small details. Keeping them
# preserves the model's appearance; they are not used for surface raycasting.
_LINE_MODES = {1: "LINES", 2: "LINE_LOOP", 3: "LINE_STRIP"}
_SUPPORTED_PRIMITIVE_MODES = {**_TRIANGLE_MODES, **_LINE_MODES}
_REJECTED_PRIMITIVE_EXTENSIONS = {
    "KHR_draco_mesh_compression",
    "EXT_meshopt_compression",
    "KHR_meshopt_compression",
}
_REJECTED_NODE_EXTENSIONS = {"EXT_mesh_gpu_instancing"}


def _align4(value: int) -> int:
    return (value + 3) & ~3


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _number_list(value: Any, length: int) -> list[float] | None:
    if not isinstance(value, list) or len(value) != length or not all(_is_number(item) for item in value):
        return None
    return [float(item) for item in value]


def _parse_glb(raw: bytes) -> tuple[dict[str, Any], bytes]:
    if len(raw) < 20:
        raise GlbOptimizationError("The uploaded file is too small to be a valid GLB model.")
    magic, version, total_length = struct.unpack_from("<4sII", raw, 0)
    if magic != GLB_MAGIC:
        raise GlbOptimizationError("Only binary glTF (.glb) files are supported.")
    if version != GLB_VERSION:
        raise GlbOptimizationError("Only glTF 2.0 GLB files are supported.")
    if total_length != len(raw):
        raise GlbOptimizationError("The GLB header length does not match the uploaded file.")

    offset = 12
    json_chunk: bytes | None = None
    bin_chunk = b""
    while offset < total_length:
        if offset + 8 > total_length:
            raise GlbOptimizationError("The GLB contains a truncated chunk header.")
        chunk_length, chunk_type = struct.unpack_from("<II", raw, offset)
        offset += 8
        if chunk_length > total_length - offset:
            raise GlbOptimizationError("The GLB contains a truncated chunk.")
        chunk = raw[offset:offset + chunk_length]
        offset += chunk_length
        if chunk_type == _CHUNK_JSON and json_chunk is None:
            json_chunk = chunk
        elif chunk_type == _CHUNK_BIN and not bin_chunk:
            bin_chunk = chunk

    if json_chunk is None:
        raise GlbOptimizationError("The GLB does not contain a JSON scene description.")
    try:
        document = json.loads(json_chunk.rstrip(b"\x00 \t\r\n").decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise GlbOptimizationError("The GLB scene description is not valid JSON.") from error
    if not isinstance(document, dict):
        raise GlbOptimizationError("The GLB scene description is not valid.")
    return document, bin_chunk


class _GlbOptimizer:
    def __init__(self, document: dict[str, Any], bin_chunk: bytes):
        self.source = document
        self.source_bin = bin_chunk
        self.output_bin = bytearray()

        self.accessors: list[dict[str, Any]] = []
        self.buffer_views: list[dict[str, Any]] = []
        self.materials: list[dict[str, Any]] = []
        self.meshes: list[dict[str, Any]] = []
        self.nodes: list[dict[str, Any]] = []
        self.scenes: list[dict[str, Any]] = []

        self._accessor_map: dict[int, int] = {}
        self._accessor_counts: dict[int, int] = {}
        self._material_map: dict[int, int] = {}
        self._mesh_map: dict[int, int | None] = {}
        self._node_map: dict[int, int | None] = {}
        self._node_visiting: set[int] = set()
        self._scene_map: dict[int, int] = {}
        self.stats: Counter[str] = Counter()
        self.source_buffer_limit = 0

    def _source_list(self, key: str) -> list[Any]:
        value = self.source.get(key, [])
        if value is None:
            return []
        if not isinstance(value, list):
            raise GlbOptimizationError(f"The GLB field '{key}' is not a list.")
        return value

    def _validate_header(self) -> None:
        asset = self.source.get("asset")
        if not isinstance(asset, dict) or not str(asset.get("version", "")).startswith("2"):
            raise GlbOptimizationError("Only glTF 2.0 models are supported.")
        required_extensions = self.source.get("extensionsRequired") or []
        if not isinstance(required_extensions, list):
            raise GlbOptimizationError("The GLB extension declaration is invalid.")
        if required_extensions:
            requested = ", ".join(str(item) for item in required_extensions[:5])
            raise GlbOptimizationError(
                "This GLB depends on optional glTF extensions that cannot be optimised safely "
                f"({requested}). Re-export the model as an uncompressed GLB."
            )
        buffers = self._source_list("buffers")
        if not buffers:
            raise GlbOptimizationError("The GLB has no geometry buffer.")
        if len(buffers) != 1 or not isinstance(buffers[0], dict):
            raise GlbOptimizationError("Only single-buffer GLB files are supported.")
        buffer = buffers[0]
        if buffer.get("uri"):
            raise GlbOptimizationError("External buffers are not supported. Export a self-contained GLB.")
        declared_length = buffer.get("byteLength")
        if not _is_int(declared_length) or declared_length <= 0:
            raise GlbOptimizationError("The GLB geometry buffer length is invalid.")
        if declared_length > len(self.source_bin):
            raise GlbOptimizationError("The GLB geometry buffer is incomplete.")
        self.source_buffer_limit = declared_length

    def run(self) -> tuple[bytes, dict[str, Any]]:
        self._validate_header()
        source_scenes = self._source_list("scenes")
        if not source_scenes:
            raise GlbOptimizationError("The GLB does not contain a scene to display.")

        default_scene = self.source.get("scene", 0)
        for scene_index, scene in enumerate(source_scenes):
            if not isinstance(scene, dict):
                continue
            root_nodes: list[int] = []
            raw_nodes = scene.get("nodes") or []
            if not isinstance(raw_nodes, list):
                raise GlbOptimizationError("A GLB scene has an invalid node list.")
            for root in raw_nodes:
                mapped = self._copy_node(root)
                if mapped is not None and mapped not in root_nodes:
                    root_nodes.append(mapped)
            if not root_nodes:
                continue
            new_scene: dict[str, Any] = {"nodes": root_nodes}
            if isinstance(scene.get("name"), str):
                new_scene["name"] = scene["name"]
            self._scene_map[scene_index] = len(self.scenes)
            self.scenes.append(new_scene)

        if not self.scenes:
            raise GlbOptimizationError("The model has no triangle geometry to display.")
        if self.stats["triangle_count"] <= 0:
            raise GlbOptimizationError("The model has no triangle geometry to display.")

        output: dict[str, Any] = {
            "asset": {
                "version": "2.0",
                "generator": "Bore.Project 3D Sensor Locator — outer-shell optimiser",
            },
            "scene": self._scene_map.get(default_scene, 0),
            "scenes": self.scenes,
            "nodes": self.nodes,
            "meshes": self.meshes,
            "accessors": self.accessors,
            "bufferViews": self.buffer_views,
            "buffers": [{"byteLength": len(self.output_bin)}],
        }
        if self.materials:
            output["materials"] = self.materials

        json_bytes = json.dumps(output, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        json_bytes += b" " * (_align4(len(json_bytes)) - len(json_bytes))
        bin_bytes = bytes(self.output_bin)
        bin_bytes += b"\x00" * (_align4(len(bin_bytes)) - len(bin_bytes))

        total_length = 12 + 8 + len(json_bytes) + (8 + len(bin_bytes) if bin_bytes else 0)
        if total_length > 0xFFFFFFFF:
            raise GlbOptimizationError("The optimised model is too large to package as GLB.")
        result = bytearray(struct.pack("<4sII", GLB_MAGIC, GLB_VERSION, total_length))
        result.extend(struct.pack("<II", len(json_bytes), _CHUNK_JSON))
        result.extend(json_bytes)
        if bin_bytes:
            result.extend(struct.pack("<II", len(bin_bytes), _CHUNK_BIN))
            result.extend(bin_bytes)

        source_count = lambda key: len(self._source_list(key))  # noqa: E731
        stats = {
            "mesh_count": len(self.meshes),
            "material_count": len(self.materials),
            "node_count": len(self.nodes),
            "primitive_count": self.stats["primitive_count"],
            "triangle_count": self.stats["triangle_count"],
            "removed_images": source_count("images"),
            "removed_textures": source_count("textures"),
            "removed_animations": source_count("animations"),
            "removed_skins": source_count("skins"),
            "removed_cameras": source_count("cameras"),
            "removed_materials": max(0, source_count("materials") - len(self.materials)),
            "removed_accessors": max(0, source_count("accessors") - len(self.accessors)),
            "removed_attributes": self.stats["removed_attributes"],
            "line_primitive_count": self.stats["line_primitive_count"],
        }
        return bytes(result), stats

    def _copy_node(self, index: Any) -> int | None:
        nodes = self._source_list("nodes")
        if not _is_int(index) or index < 0 or index >= len(nodes):
            raise GlbOptimizationError("A GLB node reference is invalid.")
        if index in self._node_map:
            return self._node_map[index]
        if index in self._node_visiting:
            raise GlbOptimizationError("The GLB node hierarchy contains a cycle.")
        node = nodes[index]
        if not isinstance(node, dict):
            raise GlbOptimizationError("A GLB node is malformed.")

        extensions = node.get("extensions")
        if isinstance(extensions, dict) and _REJECTED_NODE_EXTENSIONS.intersection(extensions):
            raise GlbOptimizationError(
                "GPU-instanced models cannot be optimised safely. Apply the instances and re-export the GLB."
            )

        self._node_visiting.add(index)
        try:
            new_mesh_index: int | None = None
            if node.get("mesh") is not None:
                new_mesh_index = self._copy_mesh(node.get("mesh"))

            new_children: list[int] = []
            raw_children = node.get("children") or []
            if not isinstance(raw_children, list):
                raise GlbOptimizationError("A GLB node has an invalid children list.")
            for child in raw_children:
                mapped = self._copy_node(child)
                if mapped is not None and mapped not in new_children:
                    new_children.append(mapped)

            if new_mesh_index is None and not new_children:
                self._node_map[index] = None
                return None

            new_node: dict[str, Any] = {}
            if isinstance(node.get("name"), str):
                new_node["name"] = node["name"]
            if node.get("matrix") is not None:
                matrix = _number_list(node.get("matrix"), 16)
                if matrix is None:
                    raise GlbOptimizationError("A GLB node has an invalid transform matrix.")
                new_node["matrix"] = matrix
            else:
                for key, length in (("translation", 3), ("rotation", 4), ("scale", 3)):
                    if node.get(key) is not None:
                        values = _number_list(node.get(key), length)
                        if values is None:
                            raise GlbOptimizationError(f"A GLB node has an invalid {key} transform.")
                        new_node[key] = values
            if new_mesh_index is not None:
                new_node["mesh"] = new_mesh_index
            if new_children:
                new_node["children"] = new_children

            new_index = len(self.nodes)
            self.nodes.append(new_node)
            self._node_map[index] = new_index
            return new_index
        finally:
            self._node_visiting.discard(index)

    def _copy_mesh(self, index: Any) -> int | None:
        meshes = self._source_list("meshes")
        if not _is_int(index) or index < 0 or index >= len(meshes):
            raise GlbOptimizationError("A GLB mesh reference is invalid.")
        if index in self._mesh_map:
            return self._mesh_map[index]
        mesh = meshes[index]
        if not isinstance(mesh, dict):
            raise GlbOptimizationError("A GLB mesh is malformed.")

        raw_primitives = mesh.get("primitives") or []
        if not isinstance(raw_primitives, list):
            raise GlbOptimizationError("A GLB mesh has an invalid primitive list.")
        primitives: list[dict[str, Any]] = []
        for primitive in raw_primitives:
            if not isinstance(primitive, dict):
                continue
            mode = primitive.get("mode", 4)
            if mode not in _SUPPORTED_PRIMITIVE_MODES:
                self.stats["removed_attributes"] += 1
                continue
            extensions = primitive.get("extensions")
            if isinstance(extensions, dict) and _REJECTED_PRIMITIVE_EXTENSIONS.intersection(extensions):
                raise GlbOptimizationError(
                    "Compressed geometry (Draco/meshopt) cannot be optimised. Re-export the GLB uncompressed."
                )
            attributes = primitive.get("attributes")
            if not isinstance(attributes, dict) or "POSITION" not in attributes:
                continue

            new_attributes: dict[str, int] = {
                "POSITION": self._copy_accessor(attributes["POSITION"], role="position"),
            }
            if "NORMAL" in attributes:
                new_attributes["NORMAL"] = self._copy_accessor(attributes["NORMAL"], role="normal")
            for attribute_name in attributes:
                if attribute_name not in ("POSITION", "NORMAL"):
                    self.stats["removed_attributes"] += 1

            new_primitive: dict[str, Any] = {
                "attributes": new_attributes,
                "mode": mode,
            }
            if primitive.get("indices") is not None:
                indices_index = self._copy_accessor(primitive["indices"], role="indices")
                new_primitive["indices"] = indices_index
                vertex_count = self._accessor_counts[primitive["indices"]]
            else:
                vertex_count = self._accessor_counts[attributes["POSITION"]]
            if vertex_count <= 0:
                continue

            if primitive.get("material") is not None:
                material_index = self._copy_material(primitive["material"])
                if material_index is not None:
                    new_primitive["material"] = material_index

            primitives.append(new_primitive)
            self.stats["primitive_count"] += 1
            if mode in _LINE_MODES:
                self.stats["line_primitive_count"] += 1
            elif mode == 4:
                self.stats["triangle_count"] += vertex_count // 3
            else:
                self.stats["triangle_count"] += max(0, vertex_count - 2)

        if not primitives:
            self._mesh_map[index] = None
            return None
        new_mesh: dict[str, Any] = {"primitives": primitives}
        if isinstance(mesh.get("name"), str):
            new_mesh["name"] = mesh["name"]
        new_index = len(self.meshes)
        self.meshes.append(new_mesh)
        self._mesh_map[index] = new_index
        return new_index

    def _copy_material(self, index: Any) -> int | None:
        materials = self._source_list("materials")
        if not _is_int(index) or index < 0 or index >= len(materials):
            return None
        if index in self._material_map:
            return self._material_map[index]
        material = materials[index]
        if not isinstance(material, dict):
            return None

        output: dict[str, Any] = {}
        if isinstance(material.get("name"), str):
            output["name"] = material["name"]

        pbr = material.get("pbrMetallicRoughness")
        if isinstance(pbr, dict):
            clean_pbr: dict[str, Any] = {}
            base_color = _number_list(pbr.get("baseColorFactor"), 4)
            if base_color is not None:
                clean_pbr["baseColorFactor"] = [max(0.0, min(1.0, value)) for value in base_color]
            for key in ("metallicFactor", "roughnessFactor"):
                value = pbr.get(key)
                if _is_number(value):
                    clean_pbr[key] = max(0.0, min(1.0, float(value)))
            if clean_pbr:
                output["pbrMetallicRoughness"] = clean_pbr

        if material.get("doubleSided") is True:
            output["doubleSided"] = True
        alpha_mode = material.get("alphaMode")
        if alpha_mode in ("MASK", "BLEND"):
            output["alphaMode"] = alpha_mode
            if alpha_mode == "MASK" and _is_number(material.get("alphaCutoff")):
                output["alphaCutoff"] = max(0.0, min(1.0, float(material["alphaCutoff"])))
        emissive = _number_list(material.get("emissiveFactor"), 3)
        if emissive is not None and any(value != 0 for value in emissive):
            output["emissiveFactor"] = [max(0.0, min(1.0, value)) for value in emissive]

        new_index = len(self.materials)
        self.materials.append(output)
        self._material_map[index] = new_index
        return new_index

    def _copy_accessor(self, index: Any, *, role: str) -> int:
        accessors = self._source_list("accessors")
        if not _is_int(index) or index < 0 or index >= len(accessors):
            raise GlbOptimizationError("A GLB accessor reference is invalid.")
        accessor = accessors[index]
        if not isinstance(accessor, dict):
            raise GlbOptimizationError("A GLB accessor is malformed.")
        if accessor.get("sparse"):
            raise GlbOptimizationError("Sparse mesh accessors are not supported. Re-export the GLB with dense geometry.")

        component_type = accessor.get("componentType")
        accessor_type = accessor.get("type")
        count = accessor.get("count")
        if not _is_int(component_type) or component_type not in _COMPONENT_SIZE:
            raise GlbOptimizationError("A GLB accessor has an unsupported component type.")
        if accessor_type not in _TYPE_COMPONENTS:
            raise GlbOptimizationError("A GLB accessor has an unsupported element type.")
        if not _is_int(count) or count <= 0:
            raise GlbOptimizationError("A GLB accessor has an invalid element count.")

        if role == "position" and (component_type != 5126 or accessor_type != "VEC3"):
            raise GlbOptimizationError("Only floating-point, uncompressed vertex positions are supported.")
        if role == "normal" and (component_type != 5126 or accessor_type != "VEC3"):
            raise GlbOptimizationError("Only floating-point vertex normals are supported.")
        if role == "indices" and (accessor_type != "SCALAR" or component_type not in (5121, 5123, 5125)):
            raise GlbOptimizationError("A GLB index accessor uses an unsupported format.")

        if index in self._accessor_map:
            self._accessor_counts[index] = count
            return self._accessor_map[index]

        buffer_views = self._source_list("bufferViews")
        buffer_view_index = accessor.get("bufferView")
        if not _is_int(buffer_view_index) or buffer_view_index < 0 or buffer_view_index >= len(buffer_views):
            raise GlbOptimizationError("A GLB accessor has no valid buffer view.")
        buffer_view = buffer_views[buffer_view_index]
        if not isinstance(buffer_view, dict) or buffer_view.get("buffer") != 0:
            raise GlbOptimizationError("A GLB buffer view is malformed.")

        view_offset = buffer_view.get("byteOffset", 0)
        view_length = buffer_view.get("byteLength")
        accessor_offset = accessor.get("byteOffset", 0)
        if not _is_int(view_offset) or not _is_int(view_length) or not _is_int(accessor_offset):
            raise GlbOptimizationError("A GLB buffer view offset is invalid.")
        if view_offset < 0 or accessor_offset < 0 or view_length <= 0:
            raise GlbOptimizationError("A GLB buffer view offset is invalid.")
        if view_offset + view_length > self.source_buffer_limit:
            raise GlbOptimizationError("A GLB buffer view extends beyond the geometry buffer.")

        components = _TYPE_COMPONENTS[accessor_type]
        element_size = _COMPONENT_SIZE[component_type] * components
        raw_stride = buffer_view.get("byteStride")
        if raw_stride is not None:
            if not _is_int(raw_stride) or raw_stride < element_size:
                raise GlbOptimizationError("A GLB buffer view has an invalid byte stride.")
            stride = raw_stride
        else:
            stride = element_size
        start = view_offset + accessor_offset
        last_byte = start + (count - 1) * stride + element_size
        if start < 0 or last_byte > view_offset + view_length or last_byte > len(self.source_bin):
            raise GlbOptimizationError("A GLB accessor extends beyond its buffer view.")

        if stride == element_size:
            data = self.source_bin[start:start + count * element_size]
        else:
            data = b"".join(
                self.source_bin[start + item * stride:start + item * stride + element_size]
                for item in range(count)
            )

        padding = _align4(len(self.output_bin)) - len(self.output_bin)
        if padding:
            self.output_bin.extend(b"\x00" * padding)
        byte_offset = len(self.output_bin)
        self.output_bin.extend(data)

        new_buffer_view: dict[str, Any] = {
            "buffer": 0,
            "byteOffset": byte_offset,
            "byteLength": len(data),
        }
        if role in ("position", "normal"):
            new_buffer_view["target"] = 34962
        else:
            new_buffer_view["target"] = 34963
        new_view_index = len(self.buffer_views)
        self.buffer_views.append(new_buffer_view)

        new_accessor: dict[str, Any] = {
            "bufferView": new_view_index,
            "componentType": component_type,
            "count": count,
            "type": accessor_type,
        }
        if accessor.get("normalized") is True:
            new_accessor["normalized"] = True

        if role == "position":
            bounds_min = _number_list(accessor.get("min"), 3)
            bounds_max = _number_list(accessor.get("max"), 3)
            if bounds_min is None or bounds_max is None:
                bounds_min, bounds_max = _position_bounds(data, count)
            new_accessor["min"] = bounds_min
            new_accessor["max"] = bounds_max

        new_index = len(self.accessors)
        self.accessors.append(new_accessor)
        self._accessor_map[index] = new_index
        self._accessor_counts[index] = count
        return new_index


def _position_bounds(data: bytes, count: int) -> tuple[list[float], list[float]]:
    minimum = [math.inf, math.inf, math.inf]
    maximum = [-math.inf, -math.inf, -math.inf]
    for (x, y, z) in struct.iter_unpack("<3f", data):
        if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
            raise GlbOptimizationError("The model contains non-finite vertex positions.")
        for axis, value in enumerate((x, y, z)):
            if value < minimum[axis]:
                minimum[axis] = value
            if value > maximum[axis]:
                maximum[axis] = value
    return minimum, maximum


def optimize_glb_for_web(raw: bytes) -> tuple[bytes, dict[str, Any]]:
    """Return a lighter, surface-only GLB and a summary of what was removed.

    The operation is synchronous and CPU-bound; API callers should run it in a
    worker thread. It never mutates the input bytes.
    """
    if not isinstance(raw, (bytes, bytearray, memoryview)):
        raise GlbOptimizationError("The uploaded file could not be read.")
    data = bytes(raw)
    document, bin_chunk = _parse_glb(data)
    return _GlbOptimizer(document, bin_chunk).run()
