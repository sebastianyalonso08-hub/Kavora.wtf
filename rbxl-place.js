const PART_CLASSES = new Set([
  "Part",
  "SpawnLocation",
  "WedgePart",
  "TrussPart",
  "CornerWedgePart",
  "MeshPart",
  "Seat",
  "VehicleSeat",
  "SkateboardPlatform",
  "UnionOperation"
]);

const BASIC_ROTATIONS = {
  0x02: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  0x03: [1, 0, 0, 0, 0, -1, 0, 1, 0],
  0x05: [1, 0, 0, 0, -1, 0, 0, 0, -1],
  0x06: [1, 0, 0, 0, 0, 1, 0, -1, 0],
  0x07: [0, 1, 0, 1, 0, 0, 0, 0, -1],
  0x09: [0, 0, 1, 1, 0, 0, 0, 1, 0],
  0x0a: [0, -1, 0, 1, 0, 0, 0, 0, 1],
  0x0c: [0, 0, -1, 1, 0, 0, 0, -1, 0],
  0x0d: [0, 1, 0, 0, 0, 1, 1, 0, 0],
  0x0e: [0, 0, -1, 0, 1, 0, 1, 0, 0],
  0x10: [0, -1, 0, 0, 0, -1, 1, 0, 0],
  0x11: [0, 0, 1, 0, -1, 0, 1, 0, 0],
  0x14: [-1, 0, 0, 0, 1, 0, 0, 0, -1],
  0x15: [-1, 0, 0, 0, 0, 1, 0, 1, 0],
  0x17: [-1, 0, 0, 0, -1, 0, 0, 0, 1],
  0x18: [-1, 0, 0, 0, 0, -1, 0, -1, 0],
  0x19: [0, 1, 0, -1, 0, 0, 0, 0, 1],
  0x1b: [0, 0, -1, -1, 0, 0, 0, 1, 0],
  0x1c: [0, -1, 0, -1, 0, 0, 0, 0, -1],
  0x1e: [0, 0, 1, -1, 0, 0, 0, -1, 0],
  0x1f: [0, 1, 0, 0, 0, -1, -1, 0, 0],
  0x20: [0, 0, 1, 0, 1, 0, -1, 0, 0],
  0x22: [0, -1, 0, 0, 0, 1, -1, 0, 0],
  0x23: [0, 0, -1, 0, -1, 0, -1, 0, 0]
};

function getUInt32(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

function getInt32(bytes, offset) {
  return getUInt32(bytes, offset) | 0;
}

function getFloat32(bytes, offset, littleEndian = true) {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getFloat32(0, littleEndian);
}

function getString(bytes, cursor) {
  const length = getUInt32(bytes, cursor.offset);
  cursor.offset += 4;
  const value = new TextDecoder().decode(bytes.subarray(cursor.offset, cursor.offset + length));
  cursor.offset += length;
  return value;
}

function decodeLz4(bytes, expectedLength) {
  const output = new Uint8Array(expectedLength);
  let inputOffset = 0;
  let outputOffset = 0;

  while (inputOffset < bytes.length) {
    const token = bytes[inputOffset++];
    let literalLength = token >>> 4;

    if (literalLength === 15) {
      let extra;
      do {
        extra = bytes[inputOffset++];
        literalLength += extra;
      } while (extra === 255);
    }

    output.set(bytes.subarray(inputOffset, inputOffset + literalLength), outputOffset);
    inputOffset += literalLength;
    outputOffset += literalLength;

    if (inputOffset >= bytes.length) break;

    const matchOffset = bytes[inputOffset] | (bytes[inputOffset + 1] << 8);
    inputOffset += 2;
    let matchLength = token & 0x0f;

    if (matchLength === 15) {
      let extra;
      do {
        extra = bytes[inputOffset++];
        matchLength += extra;
      } while (extra === 255);
    }
    matchLength += 4;

    for (let i = 0; i < matchLength; i++) {
      output[outputOffset] = output[outputOffset - matchOffset];
      outputOffset++;
    }
  }

  if (outputOffset !== expectedLength) {
    throw new Error(`Invalid LZ4 block: expected ${expectedLength}, got ${outputOffset}`);
  }

  return output;
}

function readInterleavedFloats(bytes, cursor, count) {
  const values = new Array(count);
  const start = cursor.offset;

  for (let index = 0; index < count; index++) {
    const sourceOffset = start + index;
    const encoded = (
      (bytes[sourceOffset] << 24) |
      (bytes[sourceOffset + count] << 16) |
      (bytes[sourceOffset + count * 2] << 8) |
      bytes[sourceOffset + count * 3]
    ) >>> 0;
    const bits = (encoded >>> 1) | ((encoded & 1) << 31);
    const scratch = new Uint8Array(4);
    scratch[0] = bits & 0xff;
    scratch[1] = (bits >>> 8) & 0xff;
    scratch[2] = (bits >>> 16) & 0xff;
    scratch[3] = bits >>> 24;
    values[index] = new DataView(scratch.buffer).getFloat32(0, true);
  }

  cursor.offset += count * 4;
  return values;
}

function readInterleavedUInt32(bytes, cursor, count) {
  const values = new Array(count);
  const start = cursor.offset;

  for (let index = 0; index < count; index++) {
    values[index] = (
      (bytes[start + index] << 24) |
      (bytes[start + index + count] << 16) |
      (bytes[start + index + count * 2] << 8) |
      bytes[start + index + count * 3]
    ) >>> 0;
  }

  cursor.offset += count * 4;
  return values;
}

function emptyPart(className = "Part") {
  return {
    id: `rbx-part-${Math.random().toString(36).slice(2, 9)}`,
    name: className,
    type: className,
    position: [0, 0, 0],
    rotation: BASIC_ROTATIONS[0x02].slice(),
    size: [4, 1.2, 2],
    brickColor: 194,
    brickColorNumber: 194,
    shape: 1,
    surfaces: {
      back: 0,
      bottom: 0,
      front: 0,
      left: 0,
      right: 0,
      top: 0
    },
    topSurface: "Smooth",
    bottomSurface: "Smooth",
    leftSurface: "Smooth",
    rightSurface: "Smooth",
    frontSurface: "Smooth",
    backSurface: "Smooth",
    color: null,
    material: "Plastic",
    transparency: 0,
    anchored: true,
    canCollide: true,
    enabled: true
  };
}

function decodeCFrames(bytes, cursor, count) {
  const rotations = new Array(count);

  for (let index = 0; index < count; index++) {
    const rotationId = bytes[cursor.offset++];
    if (rotationId === 0) {
      const matrix = new Array(9);
      for (let matrixIndex = 0; matrixIndex < 9; matrixIndex++) {
        matrix[matrixIndex] = getFloat32(bytes, cursor.offset);
        cursor.offset += 4;
      }
      rotations[index] = matrix;
    } else {
      rotations[index] = (BASIC_ROTATIONS[rotationId] || BASIC_ROTATIONS[0x02]).slice();
    }
  }

  const x = readInterleavedFloats(bytes, cursor, count);
  const y = readInterleavedFloats(bytes, cursor, count);
  const z = readInterleavedFloats(bytes, cursor, count);

  return rotations.map((rotation, index) => ({
    position: [x[index], y[index], z[index]],
    rotation
  }));
}

function applyProperty(bytes, cursor, propertyName, parts) {
  const count = parts.length;
  const type = bytes[cursor.offset++];
  const normalizedName = propertyName.toLowerCase();

  if (normalizedName === "name" && type === 0x01) {
    for (const part of parts) part.name = getString(bytes, cursor);
    return;
  }

  if (normalizedName === "size" && type === 0x0e) {
    const x = readInterleavedFloats(bytes, cursor, count);
    const y = readInterleavedFloats(bytes, cursor, count);
    const z = readInterleavedFloats(bytes, cursor, count);
    for (let index = 0; index < count; index++) {
      parts[index].size = [x[index], y[index], z[index]];
    }
    return;
  }

  if (normalizedName === "cframe" && type === 0x10) {
    const cframes = decodeCFrames(bytes, cursor, count);
    for (let index = 0; index < count; index++) {
      parts[index].position = cframes[index].position;
      parts[index].rotation = cframes[index].rotation;
    }
    return;
  }

  if (normalizedName === "brickcolor" && type === 0x0b) {
    const values = readInterleavedUInt32(bytes, cursor, count);
    for (let index = 0; index < count; index++) {
      parts[index].brickColor = values[index];
      parts[index].brickColorNumber = values[index];
    }
    return;
  }

  if (normalizedName === "color" && type === 0x1a) {
    for (let index = 0; index < count; index++) {
      parts[index].color = [
        bytes[cursor.offset++],
        bytes[cursor.offset++],
        bytes[cursor.offset++]
      ];
    }
    return;
  }

  if (normalizedName === "transparency" && type === 0x04) {
    const values = readInterleavedFloats(bytes, cursor, count);
    for (let index = 0; index < count; index++) parts[index].transparency = values[index];
    return;
  }

  if (
    (normalizedName === "anchored" ||
      normalizedName === "cancollide" ||
      normalizedName === "enabled") &&
    type === 0x02
  ) {
    for (const part of parts) {
      const value = bytes[cursor.offset++] !== 0;
      if (normalizedName === "anchored") part.anchored = value;
      else if (normalizedName === "cancollide") part.canCollide = value;
      else part.enabled = value;
    }
    return;
  }

  if (normalizedName === "material" && type === 0x12) {
    const values = readInterleavedUInt32(bytes, cursor, count);
    for (let index = 0; index < count; index++) parts[index].material = values[index];
    return;
  }

  const surfaceName = {
    backsurface: "back",
    bottomsurface: "bottom",
    frontsurface: "front",
    leftsurface: "left",
    rightsurface: "right",
    topsurface: "top"
  }[normalizedName];
  if (surfaceName && type === 0x12) {
    const values = readInterleavedUInt32(bytes, cursor, count);
    for (let index = 0; index < count; index++) {
      parts[index].surfaces[surfaceName] = values[index];
    }
  }

  if (normalizedName === "shape" && type === 0x12) {
    const values = readInterleavedUInt32(bytes, cursor, count);
    for (let index = 0; index < count; index++) parts[index].shape = values[index];
  }
}

function parseChunkData(bytes, chunks, offset) {
  const chunkName = String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  );
  const compressedLength = getUInt32(bytes, offset + 4);
  const uncompressedLength = getUInt32(bytes, offset + 8);
  const dataStart = offset + 16;
  const compressed = bytes.subarray(dataStart, dataStart + compressedLength);

  if (chunkName === "END\0") return { nextOffset: dataStart, end: true };

  const data = decodeLz4(compressed, uncompressedLength);
  const cursor = { offset: 0 };

  if (chunkName === "INST") {
    const typeId = getUInt32(data, cursor.offset);
    cursor.offset += 4;
    const className = getString(data, cursor);
    cursor.offset += 1;
    const count = getUInt32(data, cursor.offset);
    cursor.offset += 4;
    chunks.types.set(typeId, {
      className,
      count,
      parts: PART_CLASSES.has(className)
        ? Array.from({ length: count }, () => emptyPart(className))
        : null
    });
  } else if (chunkName === "PROP") {
    const typeId = getUInt32(data, cursor.offset);
    cursor.offset += 4;
    const propertyName = getString(data, cursor);
    const typeInfo = chunks.types.get(typeId);
    if (typeInfo?.parts) applyProperty(data, cursor, propertyName, typeInfo.parts);
  }

  return { nextOffset: dataStart + compressedLength, end: false };
}

export function parseRobloxBinaryPlace(bytes) {
  const magic = new TextDecoder().decode(bytes.subarray(0, 8));
  if (magic !== "<roblox!") throw new Error("This is not a Roblox binary place file.");

  const chunks = { types: new Map() };
  let offset = 0x20;
  while (offset + 16 <= bytes.length) {
    const result = parseChunkData(bytes, chunks, offset);
    if (result.end) break;
    offset = result.nextOffset;
  }

  const parts = [];
  const spawnLocations = [];

  for (const typeInfo of chunks.types.values()) {
    if (typeInfo.parts && PART_CLASSES.has(typeInfo.className)) {
      typeInfo.parts.forEach((part) => {
        if (typeInfo.className === "SpawnLocation") {
          part.isSpawnLocation = true;
          spawnLocations.push(part);
        }
        parts.push(part);
      });
    }
  }

  if (parts.length === 0) {
    throw new Error("No Part instances were found in this binary place file.");
  }

  const validParts = parts.filter((part) => (
    Array.isArray(part.size) &&
    part.size.every((value) => Number.isFinite(value) && value > 0) &&
    Array.isArray(part.position) &&
    part.position.every((value) => Number.isFinite(value))
  ));

  return {
    format: "classicblox-place",
    version: 3,
    parts: validParts,
    instances: [],
    scripts: [],
    classCount: chunks.types.size,
    totalParts: validParts.length,
    spawnLocations: spawnLocations.filter((part) => (
      part.enabled &&
      Array.isArray(part.size) &&
      part.size.every((value) => Number.isFinite(value) && value > 0) &&
      Array.isArray(part.position) &&
      part.position.every((value) => Number.isFinite(value))
    ))
  };
}

const SURFACE_TOKEN_MAP = {
  0: "Smooth",
  1: "Glue",
  2: "Weld",
  3: "Studs",
  4: "Inlet",
  5: "Universal",
  6: "Hinge",
  7: "Motor",
  8: "SteppingMotor",
  10: "SmoothNoOutlines"
};

const SURFACE_NUM_MAP = {
  smooth: 0,
  glue: 1,
  weld: 2,
  studs: 3,
  inlet: 4,
  universal: 5,
  hinge: 6,
  motor: 7,
  steppingmotor: 8,
  smoothnooutlines: 10
};

export function parseRobloxXml(xmlString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, "application/xml");
  const parserError = doc.querySelector("parsererror");
  if (parserError) {
    throw new Error("XML syntax error: " + parserError.textContent);
  }

  const parts = [];
  const instances = [];
  const scripts = [];
  const spawnLocations = [];
  let nextGenId = 1;

  function parseProperties(propertiesEl) {
    const props = {};
    if (!propertiesEl) return props;
    for (const child of propertiesEl.children) {
      const name = child.getAttribute("name") || child.tagName;
      const tagName = child.tagName.toLowerCase();
      if (tagName === "string" || tagName === "protectedstring") {
        props[name] = child.textContent;
      } else if (tagName === "bool") {
        props[name] = child.textContent.trim().toLowerCase() === "true";
      } else if (tagName === "float" || tagName === "double" || tagName === "int" || tagName === "int64" || tagName === "token") {
        const num = parseFloat(child.textContent.trim());
        props[name] = Number.isFinite(num) ? num : child.textContent.trim();
      } else if (tagName === "coordinateframe" || tagName === "cframe") {
        const x = parseFloat(child.querySelector("X")?.textContent || "0") || 0;
        const y = parseFloat(child.querySelector("Y")?.textContent || "0") || 0;
        const z = parseFloat(child.querySelector("Z")?.textContent || "0") || 0;
        const r00 = parseFloat(child.querySelector("R00")?.textContent || "1") || 1;
        const r01 = parseFloat(child.querySelector("R01")?.textContent || "0") || 0;
        const r02 = parseFloat(child.querySelector("R02")?.textContent || "0") || 0;
        const r10 = parseFloat(child.querySelector("R10")?.textContent || "0") || 0;
        const r11 = parseFloat(child.querySelector("R11")?.textContent || "1") || 1;
        const r12 = parseFloat(child.querySelector("R12")?.textContent || "0") || 0;
        const r20 = parseFloat(child.querySelector("R20")?.textContent || "0") || 0;
        const r21 = parseFloat(child.querySelector("R21")?.textContent || "0") || 0;
        const r22 = parseFloat(child.querySelector("R22")?.textContent || "1") || 1;
        props[name] = {
          position: [x, y, z],
          rotation: [r00, r01, r02, r10, r11, r12, r20, r21, r22]
        };
      } else if (tagName === "vector3") {
        const x = parseFloat(child.querySelector("X")?.textContent || "0") || 0;
        const y = parseFloat(child.querySelector("Y")?.textContent || "0") || 0;
        const z = parseFloat(child.querySelector("Z")?.textContent || "0") || 0;
        props[name] = [x, y, z];
      } else if (tagName === "color3" || tagName === "color3uint8") {
        if (child.querySelector("R")) {
          const r = Math.round((parseFloat(child.querySelector("R")?.textContent || "1") || 0) * 255);
          const g = Math.round((parseFloat(child.querySelector("G")?.textContent || "1") || 0) * 255);
          const b = Math.round((parseFloat(child.querySelector("B")?.textContent || "1") || 0) * 255);
          props[name] = [r, g, b];
        } else {
          const num = parseInt(child.textContent.trim(), 10) || 0;
          props[name] = [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
        }
      } else if (tagName === "content") {
        props[name] = child.querySelector("url")?.textContent || child.textContent.trim();
      }
    }
    return props;
  }

  function walkItem(itemEl, parentId = "workspace") {
    const className = itemEl.getAttribute("class") || "Folder";
    const referent = itemEl.getAttribute("referent") || `xml-${className}-${nextGenId++}`;
    const propsEl = itemEl.querySelector(":scope > Properties");
    const props = parseProperties(propsEl);
    const itemName = props.Name || className;

    if (PART_CLASSES.has(className)) {
      const cf = props.CFrame || props.cframe || props.CoordinateFrame;
      const position = cf?.position || props.Position || props.position || [0, 0, 0];
      const rotation = cf?.rotation || props.Orientation || [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const size = props.size || props.Size || [4, 1.2, 2];
      const brickColor = props.BrickColor || props.brickColor || 194;
      const color = props.Color || props.Color3 || props.Color3uint8 || null;
      const transparency = typeof props.Transparency === "number" ? props.Transparency : 0;
      const anchored = props.Anchored !== false;
      const canCollide = props.CanCollide !== false;
      const material = props.Material || "Plastic";
      const shape = typeof props.shape === "number" ? props.shape : (typeof props.Shape === "number" ? props.Shape : 1);

      const topSurfToken = props.TopSurface ?? 0;
      const botSurfToken = props.BottomSurface ?? 0;
      const leftSurfToken = props.LeftSurface ?? 0;
      const rightSurfToken = props.RightSurface ?? 0;
      const frontSurfToken = props.FrontSurface ?? 0;
      const backSurfToken = props.BackSurface ?? 0;

      const partRecord = {
        id: referent,
        name: itemName,
        type: className === "SpawnLocation" ? "SpawnLocation" : (className === "Baseplate" ? "Baseplate" : "Part"),
        parentId,
        position,
        rotation,
        size,
        brickColor,
        brickColorNumber: typeof brickColor === "number" ? brickColor : 194,
        color,
        material,
        transparency,
        anchored,
        canCollide,
        shape,
        topSurface: SURFACE_TOKEN_MAP[topSurfToken] || "Smooth",
        bottomSurface: SURFACE_TOKEN_MAP[botSurfToken] || "Smooth",
        leftSurface: SURFACE_TOKEN_MAP[leftSurfToken] || "Smooth",
        rightSurface: SURFACE_TOKEN_MAP[rightSurfToken] || "Smooth",
        frontSurface: SURFACE_TOKEN_MAP[frontSurfToken] || "Smooth",
        backSurface: SURFACE_TOKEN_MAP[backSurfToken] || "Smooth",
        surfaces: {
          top: typeof topSurfToken === "number" ? topSurfToken : (SURFACE_NUM_MAP[String(topSurfToken).toLowerCase()] || 0),
          bottom: typeof botSurfToken === "number" ? botSurfToken : (SURFACE_NUM_MAP[String(botSurfToken).toLowerCase()] || 0),
          left: typeof leftSurfToken === "number" ? leftSurfToken : (SURFACE_NUM_MAP[String(leftSurfToken).toLowerCase()] || 0),
          right: typeof rightSurfToken === "number" ? rightSurfToken : (SURFACE_NUM_MAP[String(rightSurfToken).toLowerCase()] || 0),
          front: typeof frontSurfToken === "number" ? frontSurfToken : (SURFACE_NUM_MAP[String(frontSurfToken).toLowerCase()] || 0),
          back: typeof backSurfToken === "number" ? backSurfToken : (SURFACE_NUM_MAP[String(backSurfToken).toLowerCase()] || 0)
        },
        isSpawnLocation: className === "SpawnLocation",
        enabled: className === "SpawnLocation" ? props.Enabled !== false : true
      };

      parts.push(partRecord);
      if (partRecord.isSpawnLocation) {
        spawnLocations.push(partRecord);
      }
    } else if (className === "Script" || className === "LocalScript") {
      scripts.push({
        id: referent,
        name: itemName,
        parentId,
        type: className,
        source: props.Source || props.source || ""
      });
    } else if (className === "PointLight" || className === "SpotLight") {
      instances.push({
        id: referent,
        name: itemName,
        parentId,
        className,
        brightness: typeof props.Brightness === "number" ? props.Brightness : 1,
        color: props.Color || [255, 255, 255],
        range: typeof props.Range === "number" ? props.Range : 16,
        shadows: props.Shadows === true,
        enabled: props.Enabled !== false,
        angle: typeof props.Angle === "number" ? props.Angle : 90,
        face: props.Face || "Front"
      });
    } else if (className === "Humanoid") {
      instances.push({
        id: referent,
        name: itemName,
        parentId,
        className,
        health: typeof props.Health === "number" ? props.Health : 100,
        maxHealth: typeof props.MaxHealth === "number" ? props.MaxHealth : 100,
        walkSpeed: typeof props.WalkSpeed === "number" ? props.WalkSpeed : 16,
        jumpPower: typeof props.JumpPower === "number" ? props.JumpPower : 50,
        displayName: props.DisplayName || itemName
      });
    } else if (className === "Model" || className === "Folder" || className === "Workspace" || className === "Accessory") {
      instances.push({
        id: referent,
        name: itemName,
        parentId,
        className: className === "Workspace" ? "Folder" : (className === "Accessory" ? "Model" : className)
      });
    }

    for (const child of itemEl.querySelectorAll(":scope > Item")) {
      walkItem(child, referent);
    }
  }

  for (const rootItem of doc.querySelectorAll("roblox > Item")) {
    walkItem(rootItem, "workspace");
  }

  return {
    format: "classicblox-place",
    version: 3,
    parts,
    instances,
    scripts,
    spawnLocations,
    classCount: 6,
    totalParts: parts.length
  };
}

export function parseKAVORAPlace(bytes) {
  if (bytes.length < 10 ||
      bytes[0] !== 0x4c ||
      bytes[1] !== 0x42 ||
      bytes[2] !== 0x58 ||
      bytes[3] !== 0x4c) {
    throw new Error("Invalid KAVORA .lbxl binary header.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  const payloadLength = view.getUint32(6, true);
  if (![1, 2, 3].includes(version) || payloadLength > bytes.length - 10) {
    throw new Error("Unsupported KAVORA .lbxl version.");
  }

  const jsonStr = new TextDecoder().decode(bytes.subarray(10, 10 + payloadLength));
  const archive = JSON.parse(jsonStr);
  return {
    format: "classicblox-place",
    version: 3,
    parts: Array.isArray(archive.parts) ? archive.parts : [],
    instances: Array.isArray(archive.instances) ? archive.instances : [],
    scripts: Array.isArray(archive.scripts) ? archive.scripts : [],
    spawnLocations: (archive.parts || []).filter((p) => p.isSpawnLocation || p.type === "SpawnLocation"),
    editorState: archive.editorState || null
  };
}

export function parseUniversalPlace(data) {
  if (typeof data === "string") {
    const trimmed = data.trim();
    if (trimmed.startsWith("<roblox") || trimmed.startsWith("<?xml")) {
      return parseRobloxXml(trimmed);
    }
    if (trimmed.startsWith("{")) {
      const obj = JSON.parse(trimmed);
      if (Array.isArray(obj.parts)) {
        return {
          format: "classicblox-place",
          version: 3,
          parts: obj.parts,
          instances: Array.isArray(obj.instances) ? obj.instances : [],
          scripts: Array.isArray(obj.scripts) ? obj.scripts : [],
          spawnLocations: obj.parts.filter((p) => p.isSpawnLocation || p.type === "SpawnLocation"),
          editorState: obj.editorState || null
        };
      }
    }
  }

  const bytes = data instanceof Uint8Array
    ? data
    : (data instanceof ArrayBuffer ? new Uint8Array(data) : null);

  if (bytes) {
    if (bytes.length >= 8) {
      const head = new TextDecoder().decode(bytes.subarray(0, 8));
      if (head === "<roblox!") {
        return parseRobloxBinaryPlace(bytes);
      }
      if (bytes[0] === 0x4c && bytes[1] === 0x42 && bytes[2] === 0x58 && bytes[3] === 0x4c) {
        return parseKAVORAPlace(bytes);
      }
      const textSample = new TextDecoder().decode(bytes.subarray(0, 128)).trim();
      if (textSample.startsWith("<roblox") || textSample.startsWith("<?xml")) {
        return parseRobloxXml(new TextDecoder().decode(bytes));
      }
      if (textSample.startsWith("{")) {
        return parseUniversalPlace(new TextDecoder().decode(bytes));
      }
    }
  }

  throw new Error("Unrecognized place file format. Supported formats: .rbxl, .rbxlx, .rbxmx, .lbxl, .json");
}

export async function loadRobloxParts(urlOrBuffer = "uploads/ROBLOX-World-Headquarters.rbxl") {
  if (typeof urlOrBuffer === "string") {
    const response = await fetch(urlOrBuffer);
    if (!response.ok) throw new Error(`Could not load place from ${urlOrBuffer} (${response.status})`);
    const buffer = await response.arrayBuffer();
    return parseUniversalPlace(buffer);
  }
  return parseUniversalPlace(urlOrBuffer);
}
