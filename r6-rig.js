/**
 * Roblox R6 Rig Builder and Animator for Three.js
 * Supports custom OBJ meshes and animation evaluation & pose blending.
 */
import * as THREE from "https://esm.sh/three@0.160.0";
import { getEasingValue } from "./rbxmx-parser.js";

// The authored mesh is roughly 5.10 units tall before scaling. This scale
// makes the rendered R6 character approximately 5.25 studs from feet to head.
const CHARACTER_SCALE = 1.03;
// Keep the new rig's untextured body parts visually consistent with the
// original rig.mtl material used by the avatar preview.
// The old Roblox renderer gave the simple plastic avatar a noticeable,
// broad highlight. Keep it non-metallic, but avoid the chalky modern-PBR look.
const RIG_MATERIAL_ROUGHNESS = 0.58;
const RIG_MATERIAL_METALNESS = 0;
const RIG_MATERIAL_OPACITY = 1;
// Dominant opaque pixel extracted from Rig1_diff.png: RGB(127, 127, 127).
// The new body's UVs are unrelated to that atlas, so only its neutral
// grayscale value relative to the colorization reference (128) is reused.
const RIG_DIFFUSE_GRAY_SCALE = 127 / 128;

// Helper to create a Roblox CFrame matrix in Three.js Matrix4
export function createRobloxCFrameMatrix(x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22) {
  const m = new THREE.Matrix4();
  m.set(
    r00, r01, r02, x,
    r10, r11, r12, y,
    r20, r21, r22, z,
    0,   0,   0,   1
  );
  return m;
}

// Joint definitions matching Roblox R6 standard C0 and C1
export const R6_JOINTS = {
  "HumanoidRootPart": {
    parent: null,
    size: [2, 2, 1],
    c0: createRobloxCFrameMatrix(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1),
    c1: createRobloxCFrameMatrix(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
  },
  "Torso": {
    parent: "HumanoidRootPart",
    size: [2, 2, 1],
    c0: createRobloxCFrameMatrix(0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0),
    c1: createRobloxCFrameMatrix(0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0)
  },
  "Head": {
    parent: "Torso",
    size: [2, 1.25, 1.25],
    c0: createRobloxCFrameMatrix(0, 1, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0),
    c1: createRobloxCFrameMatrix(0, -0.5, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0)
  },
  "Left Arm": {
    parent: "Torso",
    size: [1, 2, 1],
    c0: createRobloxCFrameMatrix(-1, 0.5, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0),
    c1: createRobloxCFrameMatrix(0.5, 0.5, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0)
  },
  "Right Arm": {
    parent: "Torso",
    size: [1, 2, 1],
    c0: createRobloxCFrameMatrix(1, 0.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
    c1: createRobloxCFrameMatrix(-0.5, 0.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0)
  },
  "Left Leg": {
    parent: "Torso",
    size: [1, 2, 1],
    c0: createRobloxCFrameMatrix(-1, -1, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0),
    c1: createRobloxCFrameMatrix(-0.5, 1, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0)
  },
  "Right Leg": {
    parent: "Torso",
    size: [1, 2, 1],
    c0: createRobloxCFrameMatrix(1, -1, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
    c1: createRobloxCFrameMatrix(0.5, 1, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0)
  }
};

// Pre-compute C1 Inverses
Object.keys(R6_JOINTS).forEach((jointName) => {
  const j = R6_JOINTS[jointName];
  j.c1Inv = j.c1.clone().invert();
});

// Group to Joint Mapping for rig.obj:
export const OBJ_GROUP_MAPPING = {
  "Rig5": "Torso",
  "rig5": "Torso",
  "Rig6": "Head",
  "rig6": "Head",
  "Rig4": "Left Arm",
  "rig4": "Left Arm",
  "Rig3": "Right Arm",
  "rig3": "Right Arm",
  "Rig2": "Left Leg",
  "rig2": "Left Leg",
  "Rig1": "Right Leg",
  "rig1": "Right Leg"
};

// Rest centers in rig.obj coordinate system
export const OBJ_REST_CENTERS = {
  "Torso": [-3.75, 6.00, -3.41],
  "Head": [-3.75, 7.50, -3.41],
  "Left Arm": [-5.25, 6.00, -3.41],
  "Right Arm": [-2.25, 6.00, -3.41],
  "Left Leg": [-4.25, 4.00, -3.41],
  "Right Leg": [-3.25, 4.00, -3.41]
};

const PLAYER_BRICK_COLOR_NAMES = {
  "Head": "Bright yellow",
  "Left Arm": "Bright yellow",
  "Right Arm": "Bright yellow",
  "Torso": "Bright blue",
  "Left Leg": "Br. yellowish green",
  "Right Leg": "Br. yellowish green"
};

// The original head face occupies the upper-right UV island in rig.obj.
// Keep this separate from the rest of the atlas so the face decal can be
// replaced without changing the BrickColor treatment of the head.
const HEAD_FACE_UV_REGION = {
  minU: 0.89,
  maxU: 0.98,
  minV: 0.75,
  maxV: 0.99
};

function createPlayerTexture(texture, brickColor, faceImage = null) {
  if (!brickColor || !texture?.image) return texture;

  const source = texture.image;
  const width = source.naturalWidth || source.videoWidth || source.width;
  const height = source.naturalHeight || source.videoHeight || source.height;
  const referenceGray = 128;
  if (!width || !height) return texture;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return texture;

  context.drawImage(source, 0, 0, width, height);
  const faceLeft = HEAD_FACE_UV_REGION.minU * width;
  const faceWidth = (HEAD_FACE_UV_REGION.maxU - HEAD_FACE_UV_REGION.minU) * width;
  const faceTop = texture.flipY
    ? (1 - HEAD_FACE_UV_REGION.maxV) * height
    : HEAD_FACE_UV_REGION.minV * height;
  const faceHeight = (HEAD_FACE_UV_REGION.maxV - HEAD_FACE_UV_REGION.minV) * height;
  const isDefaultFace = /\/face\.png(?:$|[?#])/i.test(faceImage?.src || "");
  const faceImageScale = isDefaultFace ? 0.94 : 1;
  const decalHeight = faceHeight * faceImageScale;
  const decalWidth = faceHeight * 0.96 * faceImageScale;
  const decalLeft = faceLeft + (faceWidth - decalWidth) / 2;
  const decalTop = faceTop + (faceHeight - decalHeight) / 2;

  // Remove the authored facial pixels while leaving a neutral surface that
  // will still receive the selected head BrickColor below.
  context.fillStyle = `rgb(${referenceGray}, ${referenceGray}, ${referenceGray})`;
  context.fillRect(
    Math.min(faceLeft, decalLeft),
    faceTop,
    Math.max(faceWidth, decalWidth),
    faceHeight
  );

  const pixels = context.getImageData(0, 0, width, height);
  const [red, green, blue] = brickColor.rgb;

  // The source is a neutral gray diffuse mask. Bake the BrickColor into a
  // dedicated texture so the authored color is not multiplied down again by
  // MeshStandardMaterial's color tint. Black facial details stay black.
  for (let i = 0; i < pixels.data.length; i += 4) {
    const gray = (pixels.data[i] + pixels.data[i + 1] + pixels.data[i + 2]) / 3;
    const scale = gray / referenceGray;
    pixels.data[i] = Math.min(255, red * scale);
    pixels.data[i + 1] = Math.min(255, green * scale);
    pixels.data[i + 2] = Math.min(255, blue * scale);
  }
  context.putImageData(pixels, 0, 0);

  if (faceImage) {
    context.drawImage(faceImage, decalLeft, decalTop, decalWidth, decalHeight);
  }

  const colorizedTexture = new THREE.CanvasTexture(canvas);
  colorizedTexture.colorSpace = THREE.SRGBColorSpace;
  colorizedTexture.flipY = texture.flipY;
  colorizedTexture.wrapS = texture.wrapS;
  colorizedTexture.wrapT = texture.wrapT;
  colorizedTexture.magFilter = texture.magFilter;
  colorizedTexture.minFilter = texture.minFilter;
  colorizedTexture.anisotropy = texture.anisotropy;
  return colorizedTexture;
}

/**
 * Parses OBJ text into separated BufferGeometries per body part
 */
export function parseObjGeometries(objText) {
  const lines = objText.split("\n");
  const positions = [];
  const texcoords = [];
  const normals = [];

  const groups = {};
  let currentGroup = "default";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const parts = trimmed.split(/\s+/);
    const cmd = parts[0];

    if (cmd === "v") {
      positions.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (cmd === "vt") {
      texcoords.push([parseFloat(parts[1]), parseFloat(parts[2])]);
    } else if (cmd === "vn") {
      normals.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (cmd === "g" || cmd === "o") {
      currentGroup = parts[1] || "default";
      if (!groups[currentGroup]) groups[currentGroup] = [];
    } else if (cmd === "f") {
      if (!groups[currentGroup]) groups[currentGroup] = [];
      const faceVerts = [];
      for (let i = 1; i < parts.length; i++) {
        const indices = parts[i].split("/").map((s) => (s ? parseInt(s, 10) : null));
        faceVerts.push(indices);
      }
      for (let i = 1; i < faceVerts.length - 1; i++) {
        groups[currentGroup].push([faceVerts[0], faceVerts[i], faceVerts[i + 1]]);
      }
    }
  }

  const geometries = {};

  for (const [grpName, tris] of Object.entries(groups)) {
    const partName = OBJ_GROUP_MAPPING[grpName] || grpName;
    const center = OBJ_REST_CENTERS[partName] || [0, 0, 0];

    const posArray = [];
    const uvArray = [];
    const normArray = [];

    for (const tri of tris) {
      for (const vert of tri) {
        const [vIdx, vtIdx, vnIdx] = vert;
        const p = positions[vIdx - 1];
        if (!p) continue;
        posArray.push(p[0] - center[0], p[1] - center[1], p[2] - center[2]);

        if (vtIdx && texcoords[vtIdx - 1]) {
          const uv = texcoords[vtIdx - 1];
          uvArray.push(uv[0], uv[1]);
        } else {
          uvArray.push(0, 0);
        }

        if (vnIdx && normals[vnIdx - 1]) {
          const n = normals[vnIdx - 1];
          normArray.push(n[0], n[1], n[2]);
        } else {
          normArray.push(0, 1, 0);
        }
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(posArray, 3));
    if (uvArray.length > 0) {
      geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvArray, 2));
    }
    if (normArray.length > 0) {
      geom.setAttribute("normal", new THREE.Float32BufferAttribute(normArray, 3));
    } else {
      geom.computeVertexNormals();
    }

    geometries[partName] = geom;
  }

  return geometries;
}

/**
 * Calculates a pose (position + quaternion per joint) from animation data at given time.
 */
export function getAnimationPose(animData, time) {
  if (!animData || !animData.keyframes || animData.keyframes.length === 0) return null;

  const duration = animData.duration;
  let t = time;
  if (animData.loop) {
    t = duration > 0 ? ((time % duration) + duration) % duration : 0;
  } else {
    t = Math.max(0, Math.min(time, duration));
  }

  const keyframes = animData.keyframes;
  const jointNames = ["HumanoidRootPart", "Torso", "Head", "Left Arm", "Right Arm", "Left Leg", "Right Leg"];
  const pose = {};

  jointNames.forEach((jointName) => {
    let k0 = null;
    let k1 = null;

    for (let i = 0; i < keyframes.length; i++) {
      const kf = keyframes[i];
      if (kf.poses && kf.poses[jointName]) {
        if (kf.time <= t) {
          k0 = kf;
        }
        if (kf.time >= t && !k1) {
          k1 = kf;
        }
      }
    }

    if (!k0 && !k1) {
      pose[jointName] = {
        position: new THREE.Vector3(0, 0, 0),
        quaternion: new THREE.Quaternion(0, 0, 0, 1)
      };
      return;
    }

    if (!k0) k0 = k1;
    if (!k1) k1 = k0;

    const p0 = k0.poses[jointName];
    const p1 = k1.poses[jointName];

    if (k0 === k1 || k0.time === k1.time || !p1) {
      if (p0) {
        pose[jointName] = {
          position: new THREE.Vector3(...p0.position),
          quaternion: new THREE.Quaternion(...p0.quaternion)
        };
      } else {
        pose[jointName] = {
          position: new THREE.Vector3(0, 0, 0),
          quaternion: new THREE.Quaternion(0, 0, 0, 1)
        };
      }
    } else {
      const rawAlpha = (t - k0.time) / (k1.time - k0.time);
      const alpha = getEasingValue(rawAlpha, p0.easingStyle || 0, p0.easingDir || 0);

      const q0 = new THREE.Quaternion(...p0.quaternion);
      const q1 = new THREE.Quaternion(...p1.quaternion);
      const qInterp = q0.clone().slerp(q1, alpha);

      const p0Vec = new THREE.Vector3(...p0.position);
      const p1Vec = new THREE.Vector3(...p1.position);
      const pInterp = p0Vec.clone().lerp(p1Vec, alpha);

      pose[jointName] = {
        position: pInterp,
        quaternion: qInterp
      };
    }
  });

  return pose;
}

/**
 * Creates a deep clone of a pose
 */
export function clonePose(pose) {
  if (!pose) return null;
  const result = {};
  for (const [key, val] of Object.entries(pose)) {
    result[key] = {
      position: val.position ? val.position.clone() : new THREE.Vector3(),
      quaternion: val.quaternion ? val.quaternion.clone() : new THREE.Quaternion()
    };
  }
  return result;
}

/**
 * Linearly/spherically interpolates between two poses by weight (0 = poseA, 1 = poseB)
 */
export function blendPoses(poseA, poseB, weight) {
  if (!poseA) return poseB;
  if (!poseB) return poseA;
  const w = Math.max(0, Math.min(1, weight));
  const result = {};
  const jointNames = ["HumanoidRootPart", "Torso", "Head", "Left Arm", "Right Arm", "Left Leg", "Right Leg"];

  for (const name of jointNames) {
    const trA = poseA[name] || { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const trB = poseB[name] || { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    result[name] = {
      position: trA.position.clone().lerp(trB.position, w),
      quaternion: trA.quaternion.clone().slerp(trB.quaternion, w)
    };
  }

  return result;
}

/**
 * Roblox-style animation priority levels.
 * Higher values override lower values; tracks at the same priority blend.
 */
export const AnimationPriority = Object.freeze({
  Core: 1000,
  Idle: 0,
  Movement: 1,
  Action: 2,
  Action2: 3,
  Action3: 4,
  Action4: 5
});

/**
 * Composites active animation tracks from lowest to highest priority.
 * A track's weight is its crossfade amount, so a fully weighted higher
 * priority track completely overrides lower priority tracks.
 */
export function composeAnimationLayers(layers) {
  const activeLayers = layers
    .filter((layer) => layer && layer.pose && Number(layer.weight) > 0)
    .map((layer) => ({
      pose: layer.pose,
      priority: Number.isFinite(layer.priority) ? layer.priority : AnimationPriority.Core,
      weight: Math.max(0, Number(layer.weight))
    }));
  if (activeLayers.length === 0) return null;

  const priorities = [...new Set(activeLayers.map((layer) => layer.priority))].sort(
    (a, b) => a - b
  );
  let composedPose = null;

  for (const priority of priorities) {
    const priorityLayers = activeLayers.filter((layer) => layer.priority === priority);
    let priorityPose = null;
    let totalWeight = 0;

    for (const layer of priorityLayers) {
      const nextWeight = totalWeight + layer.weight;
      const blendWeight = nextWeight > 0 ? layer.weight / nextWeight : 1;
      priorityPose = blendPoses(priorityPose, layer.pose, blendWeight);
      totalWeight = nextWeight;
    }

    composedPose = blendPoses(
      composedPose,
      priorityPose,
      Math.min(1, totalWeight)
    );
  }

  return composedPose;
}

export class R6Rig {
  constructor(options = {}) {
    this.showJoints = options.showJoints || false;
    this.wireframe = options.wireframe || false;
    this.useCustomMesh = true;

    this.group = new THREE.Group();
    this.group.name = "R6_Character";
    this.group.scale.setScalar(CHARACTER_SCALE);

    this.nodes = {}; // Object3D per bone
    this.meshContainers = {}; // Mesh per bone
    this.materials = {}; // Material per bone
    this.jointHelpers = {}; // Helper spheres at joint pivots
    this.brickColors = new Map();
    this.bodyColors = { ...PLAYER_BRICK_COLOR_NAMES };
    this.customGeometries = null;
    this.customTexture = null;
    this.customFaceImage = null;
    this.customShirtTexture = null;
    this.customPantsTexture = null;
    this.shirtOverlays = {};
    this.pantsOverlays = {};

    this.buildSkeleton();
  }

  buildSkeleton() {
    // 1. Root group positioned at hip height 3.0 studs off ground
    this.rootNode = new THREE.Group();
    this.rootNode.name = "HumanoidRootPart";
    this.rootNode.position.set(0, 3.0, 0);
    this.group.add(this.rootNode);
    this.nodes["HumanoidRootPart"] = this.rootNode;

    // 2. Torso
    const torsoNode = new THREE.Group();
    torsoNode.name = "Torso";
    this.rootNode.add(torsoNode);
    this.nodes["Torso"] = torsoNode;

    // 3. Head
    const headNode = new THREE.Group();
    headNode.name = "Head";
    torsoNode.add(headNode);
    this.nodes["Head"] = headNode;

    // 4. Limbs
    const limbs = ["Left Arm", "Right Arm", "Left Leg", "Right Leg"];
    limbs.forEach((name) => {
      const node = new THREE.Group();
      node.name = name;
      torsoNode.add(node);
      this.nodes[name] = node;
    });

    // 5. Joint Pivot Visualizers
    const pivotGeom = new THREE.SphereGeometry(0.12, 16, 16);
    const pivotMat = new THREE.MeshBasicMaterial({ color: 0x00e599, wireframe: false });

    Object.keys(R6_JOINTS).forEach((jointName) => {
      if (jointName === "HumanoidRootPart") return;
      const helper = new THREE.Mesh(pivotGeom, pivotMat);
      helper.visible = this.showJoints;
      torsoNode.add(helper);
      this.jointHelpers[jointName] = helper;
    });

    this.resetPose();
  }

  /**
   * Applies the custom OBJ geometries and optional classic clothing textures
   * to the rig. The head uses the supplied diffuse texture; body parts use
   * their BrickColor values beneath any clothing overlays.
   */
  applyCustomModel(
    geometries,
    texture,
    faceImage = this.customFaceImage,
    shirtTexture = this.customShirtTexture,
    pantsTexture = this.customPantsTexture
  ) {
    this.useCustomMesh = true;
    this.customGeometries = geometries;
    this.customTexture = texture;
    this.customFaceImage = faceImage;
    this.customShirtTexture = shirtTexture;
    this.customPantsTexture = pantsTexture;

    const previousMaterials = new Set(Object.values(this.materials));
    Object.entries(this.meshContainers).forEach(([partName, mesh]) => {
      this.nodes[partName]?.remove(mesh);
    });
    const previousShirtMaterials = new Set(
      Object.values(this.shirtOverlays).map((mesh) => mesh.material)
    );
    Object.entries(this.shirtOverlays).forEach(([partName, mesh]) => {
      this.nodes[partName]?.remove(mesh);
    });
    const previousPantsMaterials = new Set(
      Object.values(this.pantsOverlays).map((mesh) => mesh.material)
    );
    Object.entries(this.pantsOverlays).forEach(([partName, mesh]) => {
      this.nodes[partName]?.remove(mesh);
    });
    this.meshContainers = {};
    this.shirtOverlays = {};
    this.pantsOverlays = {};
    this.materials = {};
    previousMaterials.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
    previousShirtMaterials.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
    previousPantsMaterials.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });

    const parts = ["Torso", "Head", "Left Arm", "Right Arm", "Left Leg", "Right Leg"];

    parts.forEach((partName) => {
      const node = this.nodes[partName];
      if (!node) return;

      // Remove existing mesh
      if (this.meshContainers[partName]) {
        node.remove(this.meshContainers[partName]);
      }

      const geom = geometries[partName];
      if (geom) {
        const brickColorName = this.bodyColors[partName] || PLAYER_BRICK_COLOR_NAMES[partName];
        const brickColor = this.brickColors.get(brickColorName.toLowerCase());
        const isHead = partName === "Head";
        const bodyColor = brickColor?.rgb
          ? new THREE.Color().setRGB(
            (brickColor.rgb[0] / 255) * RIG_DIFFUSE_GRAY_SCALE,
            (brickColor.rgb[1] / 255) * RIG_DIFFUSE_GRAY_SCALE,
            (brickColor.rgb[2] / 255) * RIG_DIFFUSE_GRAY_SCALE,
            THREE.SRGBColorSpace
          )
          : new THREE.Color().setRGB(
            RIG_DIFFUSE_GRAY_SCALE,
            RIG_DIFFUSE_GRAY_SCALE,
            RIG_DIFFUSE_GRAY_SCALE,
            THREE.SRGBColorSpace
          );
        const mat = new THREE.MeshStandardMaterial({
          // Only the head samples the image. Body parts have their own UV
          // layout, so they use the extracted gray as a solid color base.
          map: isHead ? createPlayerTexture(texture, brickColor, faceImage) : null,
          color: isHead ? 0xffffff : bodyColor,
          roughness: RIG_MATERIAL_ROUGHNESS,
          metalness: RIG_MATERIAL_METALNESS,
          opacity: RIG_MATERIAL_OPACITY,
          transparent: RIG_MATERIAL_OPACITY < 1,
          wireframe: this.wireframe
        });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        node.add(mesh);
        this.meshContainers[partName] = mesh;
        this.materials[partName] = mat;

        if (shirtTexture && ["Torso", "Left Arm", "Right Arm"].includes(partName)) {
          const shirtMap = shirtTexture.clone();
          shirtMap.wrapS = THREE.ClampToEdgeWrapping;
          shirtMap.wrapT = THREE.ClampToEdgeWrapping;
          shirtMap.needsUpdate = true;
          const shirtMaterial = new THREE.MeshStandardMaterial({
            map: shirtMap,
            color: 0xffffff,
            roughness: RIG_MATERIAL_ROUGHNESS,
            metalness: RIG_MATERIAL_METALNESS,
            opacity: RIG_MATERIAL_OPACITY,
            transparent: true,
            alphaTest: 0.02,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            wireframe: this.wireframe
          });
          const shirtOverlay = new THREE.Mesh(geom, shirtMaterial);
          shirtOverlay.name = `${partName}_ShirtOverlay`;
          shirtOverlay.renderOrder = 1;
          shirtOverlay.castShadow = false;
          shirtOverlay.receiveShadow = false;
          node.add(shirtOverlay);
          this.shirtOverlays[partName] = shirtOverlay;
        }

        if (pantsTexture && ["Torso", "Left Leg", "Right Leg"].includes(partName)) {
          const pantsMap = pantsTexture.clone();
          pantsMap.wrapS = THREE.ClampToEdgeWrapping;
          pantsMap.wrapT = THREE.ClampToEdgeWrapping;
          pantsMap.needsUpdate = true;
          const pantsMaterial = new THREE.MeshStandardMaterial({
            map: pantsMap,
            color: 0xffffff,
            roughness: RIG_MATERIAL_ROUGHNESS,
            metalness: RIG_MATERIAL_METALNESS,
            opacity: RIG_MATERIAL_OPACITY,
            transparent: true,
            alphaTest: 0.02,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            wireframe: this.wireframe
          });
          const pantsOverlay = new THREE.Mesh(geom, pantsMaterial);
          pantsOverlay.name = `${partName}_PantsOverlay`;
          pantsOverlay.renderOrder = 1;
          pantsOverlay.castShadow = false;
          pantsOverlay.receiveShadow = false;
          node.add(pantsOverlay);
          this.pantsOverlays[partName] = pantsOverlay;
        }
      }
    });

    this.material = this.materials.Torso || Object.values(this.materials)[0] || null;
  }

  setBodyColor(partName, brickColor) {
    if (!Object.prototype.hasOwnProperty.call(PLAYER_BRICK_COLOR_NAMES, partName)) return;
    const colorName = typeof brickColor === "string" ? brickColor : brickColor?.name;
    if (!colorName) return;
    this.bodyColors[partName] = colorName;
    if (this.customGeometries && this.customTexture) {
      this.applyCustomModel(
        this.customGeometries,
        this.customTexture,
        this.customFaceImage,
        this.customShirtTexture,
        this.customPantsTexture
      );
    }
  }

  setBrickColors(brickColors) {
    this.brickColors = new Map(
      brickColors.map((brickColor) => [brickColor.name.toLowerCase(), brickColor])
    );
  }

  setWireframe(enabled) {
    this.wireframe = enabled;
    Object.values(this.materials).forEach((material) => {
      material.wireframe = enabled;
    });
  }

  setShowJoints(show) {
    this.showJoints = show;
    Object.values(this.jointHelpers).forEach((h) => (h.visible = show));
  }

  resetPose() {
    this.applyTransform("HumanoidRootPart", new THREE.Matrix4());
    this.applyTransform("Torso", new THREE.Matrix4());
    this.applyTransform("Head", new THREE.Matrix4());
    this.applyTransform("Left Arm", new THREE.Matrix4());
    this.applyTransform("Right Arm", new THREE.Matrix4());
    this.applyTransform("Left Leg", new THREE.Matrix4());
    this.applyTransform("Right Leg", new THREE.Matrix4());
  }

  startRagdoll(colliders = [], inheritedVelocity = new THREE.Vector3()) {
    this.stopRagdoll();
    const scene = this.group.parent;
    if (!scene) return;

    const parts = [];
    const partConfigs = [
      { name: "Torso", half: [1.0, 1.0, 0.5], mass: 4.0 },
      { name: "Head", half: [0.85, 0.625, 0.625], mass: 1.5 },
      { name: "Left Arm", half: [0.5, 1.0, 0.5], mass: 2.0 },
      { name: "Right Arm", half: [0.5, 1.0, 0.5], mass: 2.0 },
      { name: "Left Leg", half: [0.5, 1.0, 0.5], mass: 2.0 },
      { name: "Right Leg", half: [0.5, 1.0, 0.5], mass: 2.0 }
    ];

    const baseVelocity = inheritedVelocity.clone();

    for (const config of partConfigs) {
      const partName = config.name;
      const source = this.meshContainers[partName];
      if (!source) continue;

      const part = source.clone();
      const position = source.getWorldPosition(new THREE.Vector3());
      const quaternion = source.getWorldQuaternion(new THREE.Quaternion());
      const scale = source.getWorldScale(new THREE.Vector3());

      part.position.copy(position);
      part.quaternion.copy(quaternion);
      part.scale.copy(scale);
      part.castShadow = true;
      part.receiveShadow = true;
      part.name = `${partName}_Ragdoll`;
      const shirtOverlay = this.shirtOverlays[partName];
      if (shirtOverlay) {
        const ragdollShirt = shirtOverlay.clone();
        ragdollShirt.position.set(0, 0, 0);
        ragdollShirt.quaternion.identity();
        ragdollShirt.scale.set(1, 1, 1);
        part.add(ragdollShirt);
      }
      const pantsOverlay = this.pantsOverlays[partName];
      if (pantsOverlay) {
        const ragdollPants = pantsOverlay.clone();
        ragdollPants.position.set(0, 0, 0);
        ragdollPants.quaternion.identity();
        ragdollPants.scale.set(1, 1, 1);
        part.add(ragdollPants);
      }
      scene.add(part);

      const [hx, hy, hz] = config.half.map((value) => value * CHARACTER_SCALE);
      const m = config.mass;
      // Moment of inertia for solid cuboid: Ixx = m/12*(h_y^2 + h_z^2)*4 = m/3*(hy^2 + hz^2)
      const ixx = (m / 3) * (hy * hy + hz * hz);
      const iyy = (m / 3) * (hx * hx + hz * hz);
      const izz = (m / 3) * (hx * hx + hy * hy);
      const invI = new THREE.Vector3(1 / ixx, 1 / iyy, 1 / izz);

      // Construct contact sample points: 8 corners + 6 face centers
      const samplePoints = [
        new THREE.Vector3( hx,  hy,  hz),
        new THREE.Vector3( hx,  hy, -hz),
        new THREE.Vector3( hx, -hy,  hz),
        new THREE.Vector3( hx, -hy, -hz),
        new THREE.Vector3(-hx,  hy,  hz),
        new THREE.Vector3(-hx,  hy, -hz),
        new THREE.Vector3(-hx, -hy,  hz),
        new THREE.Vector3(-hx, -hy, -hz),
        new THREE.Vector3( hx * 0.95, 0, 0),
        new THREE.Vector3(-hx * 0.95, 0, 0),
        new THREE.Vector3(0,  hy * 0.95, 0),
        new THREE.Vector3(0, -hy * 0.95, 0),
        new THREE.Vector3(0, 0,  hz * 0.95),
        new THREE.Vector3(0, 0, -hz * 0.95)
      ];

      // Authentic Roblox BreakJoints separation impulse
      let localImpulse = new THREE.Vector3();
      let angularVel = new THREE.Vector3();

      const charForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.group.quaternion);
      const charRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.group.quaternion);

      if (partName === "Head") {
        localImpulse.set(
          (Math.random() - 0.5) * 2.2,
          3.8 + Math.random() * 2.5,
          (Math.random() - 0.5) * 2.2
        );
        angularVel.set(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 14
        );
      } else if (partName === "Torso") {
        localImpulse.set(
          (Math.random() - 0.5) * 1.5,
          1.2 + Math.random() * 1.5,
          (Math.random() - 0.5) * 1.5
        );
        angularVel.set(
          (Math.random() - 0.5) * 7,
          (Math.random() - 0.5) * 5,
          (Math.random() - 0.5) * 7
        );
      } else if (partName === "Left Arm") {
        localImpulse = charRight.clone().multiplyScalar(-2.8 - Math.random() * 1.6);
        localImpulse.y += 2.0 + Math.random() * 1.6;
        localImpulse.addScaledVector(charForward, (Math.random() - 0.5) * 1.8);
        angularVel.set(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        );
      } else if (partName === "Right Arm") {
        localImpulse = charRight.clone().multiplyScalar(2.8 + Math.random() * 1.6);
        localImpulse.y += 2.0 + Math.random() * 1.6;
        localImpulse.addScaledVector(charForward, (Math.random() - 0.5) * 1.8);
        angularVel.set(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        );
      } else if (partName === "Left Leg") {
        localImpulse = charRight.clone().multiplyScalar(-1.5 - Math.random() * 1.2);
        localImpulse.y += 0.8 + Math.random() * 1.4;
        localImpulse.addScaledVector(charForward, (Math.random() - 0.5) * 1.5);
        angularVel.set(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8
        );
      } else if (partName === "Right Leg") {
        localImpulse = charRight.clone().multiplyScalar(1.5 + Math.random() * 1.2);
        localImpulse.y += 0.8 + Math.random() * 1.4;
        localImpulse.addScaledVector(charForward, (Math.random() - 0.5) * 1.5);
        angularVel.set(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8
        );
      }

      const initialVelocity = baseVelocity.clone().add(localImpulse);

      parts.push({
        name: partName,
        mesh: part,
        mass: m,
        invMass: 1 / m,
        invI,
        halfExtents: new THREE.Vector3(hx, hy, hz),
        radius: Math.max(hx, hy, hz) * 1.05,
        samplePoints,
        velocity: initialVelocity,
        angularVelocity: angularVel,
        groundContacts: 0
      });
    }

    this.group.visible = false;
    this.ragdollState = { parts, colliders };
  }

  updateRagdoll(delta, colliders = []) {
    if (!this.ragdollState) return;
    const totalDt = Math.min(delta, 0.05);
    const subSteps = 5;
    const dt = totalDt / subSteps;
    const gravity = -196.2;

    const parts = this.ragdollState.parts;

    for (let step = 0; step < subSteps; step++) {
      // 1. Integrate linear & angular motion
      for (const part of parts) {
        part.groundContacts = 0;

        // Gravity
        part.velocity.y += gravity * dt;

        // Damping (air resistance / rolling drag)
        const linearDamp = Math.pow(0.985, dt * 60);
        const angularDamp = Math.pow(0.965, dt * 60);
        part.velocity.multiplyScalar(linearDamp);
        part.angularVelocity.multiplyScalar(angularDamp);

        // Update position
        part.mesh.position.addScaledVector(part.velocity, dt);

        // Update orientation with exact angular velocity
        const wLen = part.angularVelocity.length();
        if (wLen > 1e-6) {
          const axis = part.angularVelocity.clone().divideScalar(wLen);
          const deltaRot = new THREE.Quaternion().setFromAxisAngle(axis, wLen * dt);
          part.mesh.quaternion.premultiply(deltaRot).normalize();
        }

        // Build 3x3 rotation matrix for world inertia tensor conversions
        const rotMat = new THREE.Matrix3().setFromMatrix4(part.mesh.matrixWorld);

        // 2. Collision resolution against all solid world colliders
        const worldPos = part.mesh.position;
        const quat = part.mesh.quaternion;

        for (const collider of colliders) {
          // Broadphase bounding check
          if (
            worldPos.x + part.radius < collider.min.x ||
            worldPos.x - part.radius > collider.max.x ||
            worldPos.y + part.radius < collider.min.y ||
            worldPos.y - part.radius > collider.max.y ||
            worldPos.z + part.radius < collider.min.z ||
            worldPos.z - part.radius > collider.max.z
          ) {
            continue;
          }

          // Check sample points
          for (let pIdx = 0; pIdx < part.samplePoints.length; pIdx++) {
            const localPt = part.samplePoints[pIdx];
            const ptWorld = localPt.clone().applyQuaternion(quat).add(worldPos);

            const rot = collider.rotation;
            const isRotated = rot && rot.length >= 9 && (
              Math.abs(rot[0] - 1) > 1e-4 || Math.abs(rot[4] - 1) > 1e-4 || Math.abs(rot[8] - 1) > 1e-4 ||
              Math.abs(rot[1]) > 1e-4 || Math.abs(rot[2]) > 1e-4 || Math.abs(rot[3]) > 1e-4 ||
              Math.abs(rot[5]) > 1e-4 || Math.abs(rot[6]) > 1e-4 || Math.abs(rot[7]) > 1e-4
            );

            let isInside = false;
            let normal = new THREE.Vector3(0, 1, 0);
            let minDepth = Infinity;

            if (isRotated) {
              const cx = collider.partPosition ? collider.partPosition[0] : collider.center.x;
              const cy = collider.partPosition ? collider.partPosition[1] : collider.center.y;
              const cz = collider.partPosition ? collider.partPosition[2] : collider.center.z;
              const hx = (collider.partSize ? collider.partSize[0] : collider.size.x) * 0.5;
              const hy = (collider.partSize ? collider.partSize[1] : collider.size.y) * 0.5;
              const hz = (collider.partSize ? collider.partSize[2] : collider.size.z) * 0.5;
              const dx = ptWorld.x - cx;
              const dy = ptWorld.y - cy;
              const dz = ptWorld.z - cz;
              const lx = rot[0] * dx + rot[3] * dy + rot[6] * dz;
              const ly = rot[1] * dx + rot[4] * dy + rot[7] * dz;
              const lz = rot[2] * dx + rot[5] * dy + rot[8] * dz;

              if (Math.abs(lx) <= hx && Math.abs(ly) <= hy && Math.abs(lz) <= hz) {
                isInside = true;
                const dx1 = lx - (-hx);
                const dx2 = hx - lx;
                const dy1 = ly - (-hy);
                const dy2 = hy - ly;
                const dz1 = lz - (-hz);
                const dz2 = hz - lz;
                minDepth = dx1;
                let locNorm = new THREE.Vector3(-1, 0, 0);
                if (dx2 < minDepth) { minDepth = dx2; locNorm.set(1, 0, 0); }
                if (dy1 < minDepth) { minDepth = dy1; locNorm.set(0, -1, 0); }
                if (dy2 < minDepth) { minDepth = dy2; locNorm.set(0, 1, 0); }
                if (dz1 < minDepth) { minDepth = dz1; locNorm.set(0, 0, -1); }
                if (dz2 < minDepth) { minDepth = dz2; locNorm.set(0, 0, 1); }

                normal.set(
                  rot[0] * locNorm.x + rot[1] * locNorm.y + rot[2] * locNorm.z,
                  rot[3] * locNorm.x + rot[4] * locNorm.y + rot[5] * locNorm.z,
                  rot[6] * locNorm.x + rot[7] * locNorm.y + rot[8] * locNorm.z
                ).normalize();
              }
            } else if (
              ptWorld.x >= collider.min.x &&
              ptWorld.x <= collider.max.x &&
              ptWorld.y >= collider.min.y &&
              ptWorld.y <= collider.max.y &&
              ptWorld.z >= collider.min.z &&
              ptWorld.z <= collider.max.z
            ) {
              isInside = true;
              const dx1 = ptWorld.x - collider.min.x;
              const dx2 = collider.max.x - ptWorld.x;
              const dy1 = ptWorld.y - collider.min.y;
              const dy2 = collider.max.y - ptWorld.y;
              const dz1 = ptWorld.z - collider.min.z;
              const dz2 = collider.max.z - ptWorld.z;

              minDepth = dx1;
              normal.set(-1, 0, 0);

              if (dx2 < minDepth) { minDepth = dx2; normal.set(1, 0, 0); }
              if (dy1 < minDepth) { minDepth = dy1; normal.set(0, -1, 0); }
              if (dy2 < minDepth) { minDepth = dy2; normal.set(0, 1, 0); }
              if (dz1 < minDepth) { minDepth = dz1; normal.set(0, 0, -1); }
              if (dz2 < minDepth) { minDepth = dz2; normal.set(0, 0, 1); }
            }

            if (isInside) {

              if (normal.y > 0.5) {
                part.groundContacts++;
              }

              // Lever arm from center of mass to contact point
              const r = ptWorld.clone().sub(worldPos);

              // Point velocity: Vp = v + w x r
              const vp = part.velocity.clone().add(part.angularVelocity.clone().cross(r));

              // Velocity along collision normal
              const vn = vp.dot(normal);

              // Apply world inverse inertia tensor: invI_world * (r x N)
              const applyInvI = (vec) => {
                // local = R^T * vec
                const e = rotMat.elements;
                const lx = e[0] * vec.x + e[1] * vec.y + e[2] * vec.z;
                const ly = e[3] * vec.x + e[4] * vec.y + e[5] * vec.z;
                const lz = e[6] * vec.x + e[7] * vec.y + e[8] * vec.z;
                // local * invI
                const mix = lx * part.invI.x;
                const miy = ly * part.invI.y;
                const miz = lz * part.invI.z;
                // world = R * local
                return new THREE.Vector3(
                  e[0] * mix + e[3] * miy + e[6] * miz,
                  e[1] * mix + e[4] * miy + e[7] * miz,
                  e[2] * mix + e[5] * miy + e[8] * miz
                );
              };

              if (vn < 0) {
                const rxn = r.clone().cross(normal);
                const rotEffect = applyInvI(rxn);
                const kn = part.invMass + rotEffect.cross(r).dot(normal);

                // Restitution: bouncier for higher impact, settled for low impact
                const restitution = Math.abs(vn) > 1.2 ? 0.32 : Math.abs(vn) > 0.4 ? 0.16 : 0.0;
                const jn = -(1 + restitution) * vn / Math.max(kn, 1e-5);

                // Apply normal impulse
                part.velocity.addScaledVector(normal, jn * part.invMass);
                part.angularVelocity.add(applyInvI(r.clone().cross(normal.clone().multiplyScalar(jn))));

                // Tangential friction
                const vt = vp.clone().sub(normal.clone().multiplyScalar(vn));
                const vtLen = vt.length();
                if (vtLen > 1e-4) {
                  const tangent = vt.clone().divideScalar(-vtLen);
                  const rxt = r.clone().cross(tangent);
                  const rotEffectT = applyInvI(rxt);
                  const kt = part.invMass + rotEffectT.cross(r).dot(tangent);
                  const jtDesired = vtLen / Math.max(kt, 1e-5);
                  const frictionCoeff = 0.65;
                  const jt = Math.min(jtDesired, frictionCoeff * jn);

                  part.velocity.addScaledVector(tangent, jt * part.invMass);
                  part.angularVelocity.add(applyInvI(r.clone().cross(tangent.clone().multiplyScalar(jt))));
                }
              }

              // Positional correction (push out of penetration)
              part.mesh.position.addScaledVector(normal, minDepth * 0.45);
            }
          }
        }

        // Rest settling damping
        if (part.groundContacts > 0) {
          if (part.velocity.length() < 0.4 && part.angularVelocity.length() < 0.6) {
            part.velocity.multiplyScalar(0.75);
            part.angularVelocity.multiplyScalar(0.7);
          }
        }
      }

      // 3. Inter-part light collision/repulsion
      for (let i = 0; i < parts.length; i++) {
        for (let j = i + 1; j < parts.length; j++) {
          const pA = parts[i];
          const pB = parts[j];
          const diff = pA.mesh.position.clone().sub(pB.mesh.position);
          const dist = diff.length();
          const minDist = (pA.radius + pB.radius) * 0.72;
          if (dist < minDist && dist > 1e-4) {
            const overlap = minDist - dist;
            const norm = diff.divideScalar(dist);
            pA.mesh.position.addScaledVector(norm, overlap * 0.3);
            pB.mesh.position.addScaledVector(norm, -overlap * 0.3);

            const relV = pA.velocity.clone().sub(pB.velocity).dot(norm);
            if (relV < 0) {
              const imp = -relV * 0.35;
              pA.velocity.addScaledVector(norm, imp);
              pB.velocity.addScaledVector(norm, -imp);
            }
          }
        }
      }
    }
  }

  getDeathFocusPosition() {
    if (!this.ragdollState || this.ragdollState.parts.length === 0) return null;
    const torso = this.ragdollState.parts.find((p) => p.name === "Torso");
    if (torso) return torso.mesh.position.clone();
    const head = this.ragdollState.parts.find((p) => p.name === "Head");
    if (head) return head.mesh.position.clone();
    return this.ragdollState.parts[0].mesh.position.clone();
  }

  stopRagdoll() {
    if (this.ragdollState) {
      this.ragdollState.parts.forEach(({ mesh }) => {
        mesh.parent?.remove(mesh);
      });
      this.ragdollState = null;
    }
    this.group.visible = true;
  }

  applyPose(pose) {
    if (!pose) return;
    for (const [jointName, tr] of Object.entries(pose)) {
      const m = new THREE.Matrix4().compose(
        tr.position || new THREE.Vector3(),
        tr.quaternion || new THREE.Quaternion(),
        new THREE.Vector3(1, 1, 1)
      );
      this.applyTransform(jointName, m);
    }
  }

  applyTransform(jointName, transformMatrix) {
    const jointInfo = R6_JOINTS[jointName];
    if (!jointInfo) return;

    const node = this.nodes[jointName];
    if (!node) return;

    if (jointName === "HumanoidRootPart") {
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      transformMatrix.decompose(pos, quat, scale);

      node.position.set(pos.x, 3.0 + pos.y, pos.z);
      node.quaternion.copy(quat);
      return;
    }

    const localMat = new THREE.Matrix4();
    localMat.multiplyMatrices(jointInfo.c0, transformMatrix);
    localMat.multiply(jointInfo.c1Inv);

    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    localMat.decompose(pos, quat, scale);

    node.position.copy(pos);
    node.quaternion.copy(quat);

    if (this.jointHelpers[jointName]) {
      const c0Pos = new THREE.Vector3();
      const c0Quat = new THREE.Quaternion();
      const c0Scale = new THREE.Vector3();
      jointInfo.c0.decompose(c0Pos, c0Quat, c0Scale);
      this.jointHelpers[jointName].position.copy(c0Pos);
    }
  }

  evaluateAnimation(animData, time) {
    const pose = getAnimationPose(animData, time);
    if (pose) {
      this.applyPose(pose);
    }
  }
}
