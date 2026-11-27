/**
 * Minimal collision test world.
 * The only world responsibility is drawing solid boxes and exposing AABBs.
 */
import * as THREE from "https://esm.sh/three@0.160.0";
import { loadRobloxParts } from "./rbxl-place.js";
import { R6_JOINTS } from "./r6-rig.js";
import { mountGameGui } from "./gui-runtime.js";
import {
  createRetroColorFromRgb,
  createRetroMaterial,
  setRetroColorFromRgb
} from "./retro-lighting.js";
import {
  applyPartMaterial,
  loadPartMaterialTextures,
  normalizePartMaterial,
  syncPartMaterialColor,
  updateNeonAura,
  updateNeonInstanceAura
} from "./part-materials.js";

const STUDS_TILE_SIZE = 4;
const SURFACE_TEXTURES = [
  { name: "Weld", value: 2 },
  { name: "Studs", value: 3 },
  { name: "Inlet", value: 4 },
  { name: "Universal", value: 5 }
];
// Use the hybrid Rapier/Cannon backend whenever a scene actually contains
// dynamic bodies. Static imported place geometry does not need a physics
// backend at all.
const ENABLE_ADVANCED_PHYSICS = true;
const PLAYER_TOUCH_PART_NAMES = [
  "HumanoidRootPart",
  "Torso",
  "Head",
  "Left Arm",
  "Right Arm",
  "Left Leg",
  "Right Leg"
];

function getObbAxes(quaternion) {
  return [
    new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion),
    new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion),
    new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion)
  ];
}

// Separating-axis test for two oriented boxes. Script Parts can be rotated,
// and the visible R6 limbs are rotated by their animation pose, so comparing
// only their world-space AABBs either misses contacts or reports false ones.
function obbIntersects(first, second) {
  const firstAxes = getObbAxes(first.quaternion);
  const secondAxes = getObbAxes(second.quaternion);
  const rotation = firstAxes.map((axis) =>
    secondAxes.map((otherAxis) => axis.dot(otherAxis))
  );
  const absoluteRotation = rotation.map((row) =>
    row.map((value) => Math.abs(value) + 1e-6)
  );
  const translation = second.center.clone().sub(first.center);
  const localTranslation = firstAxes.map((axis) => translation.dot(axis));

  for (let axisIndex = 0; axisIndex < 3; axisIndex += 1) {
    const firstRadius = first.halfSize[axisIndex];
    const secondRadius =
      second.halfSize[0] * absoluteRotation[axisIndex][0] +
      second.halfSize[1] * absoluteRotation[axisIndex][1] +
      second.halfSize[2] * absoluteRotation[axisIndex][2];
    if (Math.abs(localTranslation[axisIndex]) > firstRadius + secondRadius) {
      return false;
    }
  }

  for (let axisIndex = 0; axisIndex < 3; axisIndex += 1) {
    const distance = Math.abs(
      translation.dot(secondAxes[axisIndex])
    );
    const firstRadius =
      first.halfSize[0] * absoluteRotation[0][axisIndex] +
      first.halfSize[1] * absoluteRotation[1][axisIndex] +
      first.halfSize[2] * absoluteRotation[2][axisIndex];
    const secondRadius = second.halfSize[axisIndex];
    if (distance > firstRadius + secondRadius) {
      return false;
    }
  }

  for (let firstIndex = 0; firstIndex < 3; firstIndex += 1) {
    const firstNext = (firstIndex + 1) % 3;
    const firstLast = (firstIndex + 2) % 3;
    for (let secondIndex = 0; secondIndex < 3; secondIndex += 1) {
      const secondNext = (secondIndex + 1) % 3;
      const secondLast = (secondIndex + 2) % 3;
      const firstRadius =
        first.halfSize[firstNext] * absoluteRotation[firstLast][secondIndex] +
        first.halfSize[firstLast] * absoluteRotation[firstNext][secondIndex];
      const secondRadius =
        second.halfSize[secondNext] * absoluteRotation[firstIndex][secondLast] +
        second.halfSize[secondLast] * absoluteRotation[firstIndex][secondNext];
      const distance = Math.abs(
        localTranslation[firstLast] * rotation[firstNext][secondIndex] -
        localTranslation[firstNext] * rotation[firstLast][secondIndex]
      );
      if (distance > firstRadius + secondRadius) {
        return false;
      }
    }
  }

  return true;
}

export function normalizeRotationMatrix(rotation) {
  if (Array.isArray(rotation)) {
    if (rotation.length >= 9 && rotation.slice(0, 9).every((v) => Number.isFinite(Number(v)))) {
      return rotation.slice(0, 9).map(Number);
    }
    if (rotation.length >= 3 && rotation.slice(0, 3).every((v) => Number.isFinite(Number(v)))) {
      const [x, y, z] = rotation.slice(0, 3).map((v) => THREE.MathUtils.degToRad(Number(v) || 0));
      const mat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z, "XYZ"));
      const e = mat.elements;
      return [
        e[0], e[4], e[8],
        e[1], e[5], e[9],
        e[2], e[6], e[10]
      ];
    }
  } else if (rotation && typeof rotation === "object") {
    const x = THREE.MathUtils.degToRad(Number(rotation.x) || 0);
    const y = THREE.MathUtils.degToRad(Number(rotation.y) || 0);
    const z = THREE.MathUtils.degToRad(Number(rotation.z) || 0);
    const mat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z, "XYZ"));
    const e = mat.elements;
    return [
      e[0], e[4], e[8],
      e[1], e[5], e[9],
      e[2], e[6], e[10]
    ];
  }
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

export function normalizeRotationEuler(rotation, fallback = [0, 0, 0]) {
  if (Array.isArray(rotation)) {
    if (rotation.length === 3 && rotation.every((v) => Number.isFinite(Number(v)))) {
      return rotation.map(Number);
    }
    if (rotation.length >= 9 && rotation.slice(0, 9).every((v) => Number.isFinite(Number(v)))) {
      const mat = new THREE.Matrix4();
      mat.set(
        rotation[0], rotation[1], rotation[2], 0,
        rotation[3], rotation[4], rotation[5], 0,
        rotation[6], rotation[7], rotation[8], 0,
        0, 0, 0, 1
      );
      const euler = new THREE.Euler().setFromRotationMatrix(mat, "XYZ");
      return [
        Math.round(THREE.MathUtils.radToDeg(euler.x) * 1000) / 1000,
        Math.round(THREE.MathUtils.radToDeg(euler.y) * 1000) / 1000,
        Math.round(THREE.MathUtils.radToDeg(euler.z) * 1000) / 1000
      ];
    }
  } else if (rotation && typeof rotation === "object") {
    return [Number(rotation.x) || 0, Number(rotation.y) || 0, Number(rotation.z) || 0];
  }
  return fallback;
}

function normalizeSurfaceValue(value) {
  if (value && typeof value === "object") {
    value = value.Name ?? value.name ?? value.Value ?? value.value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim().split(".").at(-1).toLowerCase();
    const map = {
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
    if (trimmed in map) return map[trimmed];
  }
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function normalizePartSurfaces(part) {
  const s = part.surfaces || {};
  return {
    top: normalizeSurfaceValue(part.topSurface ?? s.top ?? s.TopSurface ?? s.Top ?? 0),
    bottom: normalizeSurfaceValue(part.bottomSurface ?? s.bottom ?? s.BottomSurface ?? s.Bottom ?? 0),
    left: normalizeSurfaceValue(part.leftSurface ?? s.left ?? s.LeftSurface ?? s.Left ?? 0),
    right: normalizeSurfaceValue(part.rightSurface ?? s.right ?? s.RightSurface ?? s.Right ?? 0),
    front: normalizeSurfaceValue(part.frontSurface ?? s.front ?? s.FrontSurface ?? s.Front ?? 0),
    back: normalizeSurfaceValue(part.backSurface ?? s.back ?? s.BackSurface ?? s.Back ?? 0)
  };
}

let sharedSurfaceTexturesPromise = null;
export async function loadSurfaceTextures() {
  if (!sharedSurfaceTexturesPromise) {
    const surfaceTexturePaths = {
      Weld: "uploads/95865038110339.png",
      Studs: "uploads/6927295847.png",
      Inlet: "uploads/84915900178762.png",
      Universal: "uploads/2026_09_05_0rm_Kleki.png"
    };
    const textureLoader = new THREE.TextureLoader();
    const surfaceTextureEntries = await Promise.all(
      Object.entries(surfaceTexturePaths).map(([surfaceName, path]) => (
        new Promise((resolve) => {
          textureLoader.load(
            path,
            (loadedTexture) => {
              loadedTexture.colorSpace = THREE.SRGBColorSpace;
              loadedTexture.wrapS = THREE.RepeatWrapping;
              loadedTexture.wrapT = THREE.RepeatWrapping;
              resolve([surfaceName, loadedTexture]);
            },
            undefined,
            (error) => {
              console.warn(`Could not load ${surfaceName} surface texture:`, error);
              resolve([surfaceName, null]);
            }
          );
        })
      ))
    );
    sharedSurfaceTexturesPromise = new Map(
      surfaceTextureEntries.filter(([, texture]) => texture)
    );
  }
  return sharedSurfaceTexturesPromise;
}

function getPartMaterialTextureDimensions(dimensions, surfaceMaterials) {
  // BoxGeometry surface materials already scale the shared geometry UVs per
  // face in configureStudsUVs(). Applying a second dimension-based repeat to
  // the base material would minify its map again in Playtest. Parts without
  // surface groups still use the material repeat so their textures tile at
  // the same scale as Studio.
  return surfaceMaterials?.size > 0 ? null : dimensions;
}

function getLightFaceVector(face) {
  switch (String(face || "Front")) {
    case "Back": return new THREE.Vector3(0, 0, 1);
    case "Left": return new THREE.Vector3(-1, 0, 0);
    case "Right": return new THREE.Vector3(1, 0, 0);
    case "Top": return new THREE.Vector3(0, 1, 0);
    case "Bottom": return new THREE.Vector3(0, -1, 0);
    default: return new THREE.Vector3(0, 0, -1);
  }
}

function createOpaqueShadowMaterial() {
  // Surface textures are rendered as transparent overlay groups. Use a
  // texture-free depth material so their alpha cannot punch holes in the
  // shadow; the solid part geometry underneath still casts normally.
  return new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    alphaTest: 0
  });
}

export class World {
  constructor(scene, { playtestGeneration = null, runtimeGeneration = null } = {}) {
    this.scene = scene;
    this.playtestGeneration = Number.isInteger(playtestGeneration)
      ? playtestGeneration
      : null;
    this.runtimeGeneration = Number.isInteger(runtimeGeneration)
      ? runtimeGeneration
      : null;
    this.colliders = [];
    this.physicsBodies = [];
    this.dynamicPhysics = null;
    this.collisionCellSize = 16;
    this.collisionGrid = new Map();
    this.surfaceMeshes = [];
    this.surfaceTextures = new Map();
    this.materialTextures = { diffuse: new Map(), normal: new Map() };
    this.studsTexture = null;
    this.simpleParts = false;
    this.graphicsQuality = 5;
    this.renderDistance = Infinity;
    this.renderDistanceSquared = Infinity;
    this.cullingOrigin = new THREE.Vector3();
    this.cullingCamera = null;
    this.cullingFrustum = new THREE.Frustum();
    this.cullingProjection = new THREE.Matrix4();
    this.loadedPartCount = 0;
    this.loadedClassCount = 0;
    this.spawnLocations = [];
    this.scriptPartRenderers = new Map();
    this.lightRenderers = new Map();
    this.scriptTouchHandler = null;
    this.scriptTouching = new Set();
    this.scriptTouchPlayerParts = [];
    this.scriptStepHandler = null;
    this.ready = this.loadPlace();
  }

  isCurrentPlaytest() {
    return this.playtestGeneration !== null &&
      window.__studioPlaytestActive === true &&
      window.__studioPlaytestGeneration === this.playtestGeneration;
  }

  getPublishedArchive() {
    const archive = window.__publishedGame?.archive;
    return archive?.format === "classicblox-place" &&
      Array.isArray(archive.parts)
      ? archive
      : null;
  }

  isCurrentPublishedGame() {
    return this.runtimeGeneration !== null &&
      window.__publishedGameGeneration === this.runtimeGeneration &&
      Boolean(this.getPublishedArchive());
  }

  isCurrentRuntime() {
    return this.isCurrentPlaytest() || this.isCurrentPublishedGame();
  }

  async getScriptPlayerRuntime() {
    if (!this.isCurrentRuntime()) {
      return window.__studioPlayerRuntime || null;
    }

    // World construction begins loading asynchronously, before MovementCore
    // has finished creating the local player controller. This applies to
    // published games as well as Studio playtests; without the wait, a
    // published script's Touched callback receives nil instead of the
    // player's HumanoidRootPart.
    const deadline = performance.now() + 2000;
    while (
      this.isCurrentRuntime() &&
      !window.__studioPlayerRuntime &&
      performance.now() < deadline
    ) {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
    }
    return window.__studioPlayerRuntime || null;
  }

  async loadPlace() {
    const isPlaytest = this.isCurrentPlaytest();
    const publishedArchive = this.getPublishedArchive();
    const studioParts = isPlaytest && Array.isArray(window.__studioPlaceParts)
      ? window.__studioPlaceParts
      : publishedArchive?.parts || null;
    const [place, paletteResponse, materialTextures, surfaceTextures] = await Promise.all([
      studioParts
        ? Promise.resolve({
            parts: studioParts,
            spawnLocations: studioParts.filter((part) => part.isSpawnLocation || part.type === "SpawnLocation"),
            classCount: 6
          })
        : loadRobloxParts("uploads/ROBLOX-World-Headquarters.rbxl"),
      fetch("brickcolors.json"),
      loadPartMaterialTextures(),
      loadSurfaceTextures()
    ]);
    if (!paletteResponse.ok) {
      throw new Error("The BrickColor palette could not be loaded.");
    }

    // A stopped or superseded playtest must not finish loading into the
    // current session or start its scripts after a newer playtest began.
    if (
      (this.playtestGeneration !== null && !this.isCurrentPlaytest()) ||
      (this.runtimeGeneration !== null && !this.isCurrentPublishedGame())
    ) {
      return null;
    }

    const palette = await paletteResponse.json();
    this.materialTextures = materialTextures;
    this.surfaceTextures = surfaceTextures;
    this.studsTexture = surfaceTextures.get("Studs") || null;
    this.place = place;
    const scripts = this.isCurrentPlaytest()
      ? window.__studioScripts
      : (publishedArchive?.scripts || []);
    const authoredInstances = this.isCurrentPlaytest()
      ? (window.__studioInstances || [])
      : (publishedArchive?.instances || []);
    const scriptParentIds = new Set(
      (Array.isArray(scripts) ? scripts : [])
        .map((script) => String(script?.parentId || ""))
        .filter(Boolean)
    );
    const scriptParentLookup = new Map(
      authoredInstances.map((instance) => [
        String(instance.id),
        instance.parentId == null ? null : String(instance.parentId)
      ])
    );
    const lightParentIds = new Set(
      authoredInstances
        .filter((instance) => (
          instance?.className === "PointLight" ||
          instance?.className === "SpotLight"
        ))
        .map((instance) => String(instance.parentId || ""))
        .filter(Boolean)
    );
    const scriptedPartIds = new Set();
    (Array.isArray(place.parts) ? place.parts : []).forEach((part) => {
      const partId = String(part.id || "");
      let parentId = scriptParentIds.has(partId) || lightParentIds.has(partId)
        ? partId
        : String(part.parentId || "");
      const visited = new Set();
      while (parentId && !visited.has(parentId)) {
        if (scriptParentIds.has(parentId) || lightParentIds.has(parentId)) {
          scriptedPartIds.add(partId);
          break;
        }
        visited.add(parentId);
        parentId = scriptParentLookup.get(parentId) || "";
      }
    });
    this.loadedClassCount = place.classCount;
    this.loadedPartCount = place.parts.length;
    this.spawnLocations = place.spawnLocations;
    this.buildImportedParts(place.parts, palette, scriptedPartIds);
    this.buildLights(authoredInstances);
    // StarterGui contents (ScreenGui and friends) are drawn over the game view.
    try {
      document.getElementById("kavora-game-gui-layer")?.remove();
      this.guiLayer = mountGameGui(document.getElementById("game-shell"), authoredInstances);
    } catch (error) {
      console.warn("Could not build the game GUI:", error);
    }
    const hasDynamicBodies = this.physicsBodies.length > 0;
    this.dynamicPhysics = null;
    this.physicsReady = ENABLE_ADVANCED_PHYSICS && hasDynamicBodies
      ? import("./physics-backends.js")
        .then(({ createHybridPhysicsBackend }) => createHybridPhysicsBackend(
          this.colliders,
          this.physicsBodies
        ))
        .then((backend) => {
          this.dynamicPhysics = backend;
          return backend;
        })
        .catch((error) => {
          console.warn("Advanced physics is unavailable; using the built-in solver.", error);
          this.dynamicPhysics = null;
          return null;
        })
      : Promise.resolve(null);
    // Build the authored scene before starting scripts. Script property
    // updates are live, so starting the VM first can otherwise update a part
    // before its renderer exists and lose the first change (including Color).
    if (Array.isArray(scripts) && scripts.length > 0) {
      const scriptPlayerRuntime = await this.getScriptPlayerRuntime();
      if (!this.isCurrentRuntime()) return null;
      const runtimeParts = this.isCurrentPlaytest() &&
        Array.isArray(window.__studioRuntimeParts)
        ? window.__studioRuntimeParts
        : place.parts;
      void import("./luau-runtime.js")
        .then(({ runLuauSources }) => runLuauSources(scripts, runtimeParts, {
          playtestGeneration: this.playtestGeneration,
          runtimeGeneration: this.runtimeGeneration,
          brickColors: palette,
          instances: this.isCurrentPlaytest()
            ? (window.__studioInstances || [])
            : (publishedArchive?.instances || []),
          onTouchReady: (handler) => {
            if (this.isCurrentRuntime()) {
              this.scriptTouchHandler = handler;
            }
          },
          onStepReady: (handler) => {
            if (this.isCurrentRuntime()) {
              this.scriptStepHandler = handler;
            }
          },
          onLog: (entry) => {
            if (!this.isCurrentRuntime()) return;
            window.dispatchEvent(new CustomEvent("luau:output", {
              detail: { ...entry }
            }));
          },
          onChange: (record) => {
            if (!this.isCurrentRuntime()) return;
            if (record?.playerCharacter || record?.playerHumanoid) return;
            if (record?.className === "PointLight" || record?.className === "SpotLight") {
              this.updateScriptLight(record);
            } else {
              this.updateScriptPart(record);
            }
          },
          playerRuntime: scriptPlayerRuntime
        }))
        .catch((error) => {
          console.error("Could not run Luau scripts:", error);
          window.dispatchEvent(new CustomEvent("luau:output", {
            detail: {
              level: "error",
              text: `Luau runtime: ${error?.message || error}`
            }
          }));
        });
    }
    return place;
  }

  getRandomSpawnPosition() {
    const enabledSpawns = this.spawnLocations.filter((spawn) => spawn.enabled !== false);
    if (enabledSpawns.length === 0) return null;

    const spawn = enabledSpawns[Math.floor(Math.random() * enabledSpawns.length)];
    const margin = 0.7;
    const size = Array.isArray(spawn.size) ? spawn.size : [4, 1, 4];
    const position = Array.isArray(spawn.position) ? spawn.position : [0, 0, 0];
    const rotation = normalizeRotationMatrix(spawn.rotation || spawn.rotationEuler);
    const xLimit = Math.max(0, (Number(size[0]) || 4) * 0.5 - margin);
    const zLimit = Math.max(0, (Number(size[2]) || 4) * 0.5 - margin);
    const localX = (Math.random() * 2 - 1) * xLimit;
    const localZ = (Math.random() * 2 - 1) * zLimit;
    const localY = (Number(size[1]) || 1) * 0.5 + 0.08;

    return new THREE.Vector3(
      position[0] +
        rotation[0] * localX +
        rotation[1] * localY +
        rotation[2] * localZ,
      position[1] +
        rotation[3] * localX +
        rotation[4] * localY +
        rotation[5] * localZ,
      position[2] +
        rotation[6] * localX +
        rotation[7] * localY +
        rotation[8] * localZ
    );
  }

  getSurfaceEntries(surfaces) {
    const normalizedValues = Object.values(surfaces || {}).map((surface) => {
      if (surface && typeof surface === "object") {
        surface = surface.Name ?? surface.name ?? surface.Value ?? surface.value;
      }
      if (typeof surface === "string") {
        const trimmed = surface.trim();
        const enumName = trimmed.split(".").at(-1);
        const matchingName = SURFACE_TEXTURES.find(
          ({ name }) => name.toLowerCase() === enumName.toLowerCase()
        );
        if (matchingName) return matchingName.value;
      }
      return Number(surface);
    });

    return SURFACE_TEXTURES.filter(({ value }) =>
      normalizedValues.some((surface) => surface === value)
    );
  }

  createSurfaceMaterials(geometry, dimensions, surfaces, baseMaterial) {
    const entries = this.getSurfaceEntries(surfaces);
    if (geometry.type !== "BoxGeometry" || entries.length === 0) {
      return {
        materials: baseMaterial,
        surfaceMaterials: new Map()
      };
    }

    // Keep the unscaled UVs so a standalone scripted part can be resized
    // repeatedly without multiplying the previous repeat into the next one.
    const uv = geometry.getAttribute("uv");
    geometry.userData.partSurfaceBaseUv = uv?.array?.slice?.() || null;
    geometry.userData.partSurfaceMapping = {
      type: "box",
      dimensions: [...dimensions],
      tileSize: STUDS_TILE_SIZE
    };
    this.configureStudsUVs(geometry, geometry.userData.partSurfaceMapping);
    this.configureSurfaceFaceGroups(geometry, surfaces, entries);

    const surfaceMaterials = new Map();
    const materials = [baseMaterial];
    entries.forEach(({ name }) => {
      const surfaceMaterial = new THREE.MeshBasicMaterial({
        map: this.surfaceTextures.get(name) || null,
        color: baseMaterial.color.clone(),
        transparent: true,
        alphaTest: 0.01,
        depthWrite: false,
        depthTest: true,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      });
      surfaceMaterials.set(name, surfaceMaterial);
      materials.push(surfaceMaterial);
    });

    return { materials, surfaceMaterials };
  }

  buildImportedParts(parts, palette, scriptedPartIds = new Set()) {
    const colorByNumber = new Map(
      palette.map((entry) => [Number(entry.number), entry.rgb])
    );
    const batches = new Map();
    const rounded = (value) => Math.round(value * 1000) / 1000;
    const colorForPart = (part) => {
      if (Array.isArray(part.color) && part.color.length === 3) {
        return part.color.map((value) => Math.max(0, Math.min(255, Number(value) || 0)));
      }
      return colorByNumber.get(Number(part.brickColor || part.brickColorNumber)) || [180, 180, 180];
    };
    const surfaceKeyForPart = (part) => {
      const surfaces = part.surfaces || {};
      return [
        surfaces.right || 0,
        surfaces.left || 0,
        surfaces.top || 0,
        surfaces.bottom || 0,
        surfaces.front || 0,
        surfaces.back || 0
      ].join(",");
    };

    const anchoredParts = [];
    const unanchoredParts = [];
    const scriptedParts = [];
    // The shipped place contains thousands of decorative parts marked as
    // unanchored. Simulating all of them in the normal game route creates
    // thousands of meshes and an O(n²) dynamic collision pass, which can
    // monopolize the main thread before the loading screen completes.
    // Studio playtest scenes are intentionally kept fully physical; the
    // published game treats the imported place as a static environment.
    const simulateDynamicParts =
      window.__studioPlaytestActive === true ||
      Boolean(this.getPublishedArchive());

    for (const part of parts) {
      const size = (Array.isArray(part.size) && part.size.length === 3 ? part.size : [4, 1.2, 2]).map((value) => Math.max(0.05, Number(value) || 0.05));
      const position = Array.isArray(part.position) && part.position.length === 3 ? part.position.map(Number) : [0, 0, 0];
      const rotation = normalizeRotationMatrix(part.rotation || part.rotationEuler);
      const color = colorForPart(part);
      const transparency = THREE.MathUtils.clamp(Number(part.transparency) || 0, 0, 1);
      const material = normalizePartMaterial(part.material);
      const shape = Number.isFinite(Number(part.shape)) ? Number(part.shape) : 1;
      const surfaces = normalizePartSurfaces(part);
      const surfaceKey = surfaceKeyForPart({ surfaces });
      part.position = position;
      part.rotation = rotation;
      part.size = size;
      part.shape = shape;
      part.color = color;
      part.material = material;
      part.transparency = transparency;
      part.surfaces = surfaces;
      part.surfaceKey = surfaceKey;

      if (scriptedPartIds.has(String(part.id))) {
        scriptedParts.push(part);
      } else if (part.anchored === false && simulateDynamicParts) {
        unanchoredParts.push(part);
      } else {
        anchoredParts.push(part);
      }
    }

    for (const part of anchoredParts) {
      const key = [
        part.color.join(","),
        part.material,
        rounded(part.transparency),
        part.shape,
        part.size.map(rounded).join(","),
        part.surfaceKey
      ].join("|");

      let batch = batches.get(key);
      if (!batch) {
        batch = {
          size: part.size,
          color: part.color,
          material: part.material,
          transparency: part.transparency,
          shape: part.shape,
          surfaceValues: { ...(part.surfaces || {}) },
          parts: []
        };
        batches.set(key, batch);
      }
      batch.parts.push(part);
    }

    const matrix = new THREE.Matrix4();
    const rotationMatrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();

    for (const batch of batches.values()) {
      const material = createRetroMaterial(
        createRetroColorFromRgb(batch.color),
        {
          transparent: batch.transparency > 0.001,
          opacity: 1 - batch.transparency,
          depthWrite: batch.transparency < 0.35
        }
      );
      const geometry = this.createPartGeometry(batch.shape);
      const { materials: meshMaterials, surfaceMaterials } =
        this.createSurfaceMaterials(
          geometry,
          batch.size,
          batch.surfaceValues,
          material
        );
      applyPartMaterial(
        material,
        batch.material,
        this.materialTextures,
        getPartMaterialTextureDimensions(batch.size, surfaceMaterials)
      );
      const studsMaterial = surfaceMaterials.get("Studs") || null;
      const mesh = new THREE.InstancedMesh(
        geometry,
        meshMaterials,
        batch.parts.length
      );
      mesh.name = `ImportedParts_${this.surfaceMeshes.length}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = createOpaqueShadowMaterial();
      mesh.userData.brickColorNumber = batch.parts[0].brickColor;
      mesh.userData.partMaterial = batch.material;
      mesh.userData.partDimensions = batch.size;
      // Keep the authored Studio color separate from the palette metadata.
      // setBrickColors() runs after the place is built and must not repaint a
      // custom-colored batch from its first BrickColor entry.
      mesh.userData.partColor = batch.color.slice();
      mesh.userData.partCount = batch.parts.length;
      mesh.userData.shape = batch.shape;
      mesh.userData.studsMaterial = studsMaterial;
      mesh.userData.surfaceMaterials = surfaceMaterials;
      mesh.userData.renderInstances = [];

      batch.parts.forEach((part, index) => {
        const rotation = normalizeRotationMatrix(part.rotation || part.rotationEuler);
        rotationMatrix.set(
          rotation[0], rotation[1], rotation[2], 0,
          rotation[3], rotation[4], rotation[5], 0,
          rotation[6], rotation[7], rotation[8], 0,
          0, 0, 0, 1
        );
        quaternion.setFromRotationMatrix(rotationMatrix);
        matrix.compose(
          new THREE.Vector3(...part.position),
          quaternion,
          new THREE.Vector3(...part.size)
        );
        const auraMatrix = matrix.clone().scale(new THREE.Vector3(1.075, 1.075, 1.075));
        mesh.setMatrixAt(index, matrix);
        mesh.userData.renderInstances.push({
          partId: String(part.id || ""),
          position: new THREE.Vector3(...part.position),
          matrix: matrix.clone(),
          auraMatrix,
          boundingSphere: new THREE.Sphere(
            new THREE.Vector3(...part.position),
            new THREE.Vector3(...part.size).length() * 0.5
          )
        });
        const collider = part.canCollide !== false
          ? this.addRotatedPartCollider(part.position, part.size, rotation, mesh, part.shape)
          : null;
        this.scriptPartRenderers.set(String(part.id || ""), {
          kind: "instanced",
          mesh,
          index,
          part,
          renderInstance: mesh.userData.renderInstances.at(-1),
          collider
        });
      });

      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      this.scene.add(mesh);
      updateNeonInstanceAura(
        mesh,
        mesh.userData.renderInstances.map((instance) => instance.auraMatrix),
        batch.material,
        material.color,
        true
      );
      this.surfaceMeshes.push(mesh);
    }

    // Scripted authored parts need independent materials. Instanced meshes
    // share one texture repeat, so scaling one scripted part would otherwise
    // change the material tiling for every part in its batch.
    scriptedParts.forEach((part) => this.addRuntimePart(part));

    // Build Unanchored Dynamic Physics Parts
    for (const part of unanchoredParts) {
      const material = createRetroMaterial(
        createRetroColorFromRgb(part.color),
        {
          transparent: part.transparency > 0.001,
          opacity: 1 - part.transparency,
          depthWrite: part.transparency < 0.35
        }
      );
      const geometry = this.createPartGeometry(part.shape);
      const surfaces = normalizePartSurfaces(part);
      const { materials, surfaceMaterials } = this.createSurfaceMaterials(
        geometry,
        part.size,
        surfaces,
        material
      );
      applyPartMaterial(
        material,
        part.material,
        this.materialTextures,
        getPartMaterialTextureDimensions(part.size, surfaceMaterials)
      );
      const mesh = new THREE.Mesh(geometry, materials);
      mesh.userData.partMaterial = part.material;
      mesh.userData.partDimensions = part.size;
      mesh.userData.partColor = part.color.slice();
      mesh.userData.surfaceMaterials = surfaceMaterials;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = createOpaqueShadowMaterial();
      mesh.scale.set(...part.size);

      const rotation = normalizeRotationMatrix(part.rotation || part.rotationEuler);
      rotationMatrix.set(
        rotation[0], rotation[1], rotation[2], 0,
        rotation[3], rotation[4], rotation[5], 0,
        rotation[6], rotation[7], rotation[8], 0,
        0, 0, 0, 1
      );
      quaternion.setFromRotationMatrix(rotationMatrix);
      mesh.position.set(...part.position);
      mesh.quaternion.copy(quaternion);
      this.scene.add(mesh);
      updateNeonAura(mesh, part.material, part.transparency);

      const body = new PhysicsBody({
        mesh,
        position: new THREE.Vector3(...part.position),
        quaternion: quaternion.clone(),
        size: new THREE.Vector3(...part.size),
        shape: part.shape,
        canCollide: part.canCollide !== false
      });

      if (part.canCollide !== false) {
        const collider = this.addRotatedPartCollider(
          part.position,
          part.size,
          rotation,
          mesh,
          part.shape
        );
        collider.body = body;
        body.collider = collider;
      }

      this.physicsBodies.push(body);
      this.scriptPartRenderers.set(String(part.id || ""), {
        kind: "body",
        mesh,
        body,
        part,
        collider: body.collider || null
      });
    }
  }

  addRuntimePart(part) {
    if (!part?.id || !Array.isArray(part.position) || !Array.isArray(part.size)) return;
    if (this.scriptPartRenderers.has(String(part.id))) return;
    part.material = normalizePartMaterial(part.material);

    const color = Array.isArray(part.color) && part.color.length === 3
      ? part.color
      : [180, 180, 180];
    const material = createRetroMaterial(
      createRetroColorFromRgb(color),
      {
        transparent: Number(part.transparency) > 0.001,
        opacity: 1 - (Number(part.transparency) || 0),
        depthWrite: Number(part.transparency) < 0.35
      }
    );
    const geometry = this.createPartGeometry(part.shape);
    const surfaces = normalizePartSurfaces(part);
    const { materials, surfaceMaterials } = this.createSurfaceMaterials(
      geometry,
      part.size,
      surfaces,
      material
    );
    applyPartMaterial(
      material,
      part.material,
      this.materialTextures,
      getPartMaterialTextureDimensions(part.size, surfaceMaterials)
    );
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.userData.partMaterial = part.material;
    mesh.userData.partDimensions = part.size;
    mesh.userData.surfaceMaterials = surfaceMaterials;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = createOpaqueShadowMaterial();

    const rotation = normalizeRotationMatrix(part.rotation || part.rotationEuler);
    const rotationMatrix = new THREE.Matrix4().set(
      rotation[0], rotation[1], rotation[2], 0,
      rotation[3], rotation[4], rotation[5], 0,
      rotation[6], rotation[7], rotation[8], 0,
      0, 0, 0, 1
    );
    mesh.position.set(...part.position);
    mesh.scale.set(...part.size);
    mesh.quaternion.setFromRotationMatrix(rotationMatrix);
    this.scene.add(mesh);
    updateNeonAura(mesh, part.material, part.transparency);

    if (part.anchored !== false) {
      const collider = part.canCollide !== false
        ? this.addRotatedPartCollider(part.position, part.size, rotation, mesh, part.shape)
        : null;
      if (collider && this.dynamicPhysics) {
        this.dynamicPhysics.addStaticColliders([collider]);
      }
      this.scriptPartRenderers.set(String(part.id), {
        kind: "runtime-static",
        mesh,
        part,
        collider
      });
      return;
    }

    const body = new PhysicsBody({
      mesh,
      position: new THREE.Vector3(...part.position),
      quaternion: mesh.quaternion.clone(),
      size: new THREE.Vector3(...part.size),
      shape: part.shape,
      canCollide: part.canCollide !== false
    });
    if (part.canCollide !== false) {
      const collider = this.addRotatedPartCollider(
        part.position,
        part.size,
        rotation,
        mesh,
        part.shape
      );
      collider.body = body;
      body.collider = collider;
    }
    this.physicsBodies.push(body);
    if (this.dynamicPhysics) this.dynamicPhysics.addBody(body);
    this.scriptPartRenderers.set(String(part.id), {
      kind: "body",
      mesh,
      body,
      part,
      collider: body.collider || null
    });
  }

  disposeLightRenderer(lightId) {
    const entry = this.lightRenderers.get(String(lightId));
    if (!entry) return;
    const hasOtherLight = [...this.lightRenderers.entries()].some(
      ([otherId, other]) =>
        otherId !== String(lightId) &&
        other.parentEntry === entry.parentEntry
    );
    if (!hasOtherLight) entry.parentEntry.mesh.castShadow = entry.parentCastShadow;
    entry.anchor?.parent?.remove(entry.anchor);
    entry.light?.target?.parent?.remove(entry.light.target);
    this.lightRenderers.delete(String(lightId));
  }

  syncLightRenderer(record) {
    if (!record || !["PointLight", "SpotLight"].includes(record.className)) return;
    const lightId = String(record.id || "");
    const parentId = record.parentId == null ? null : String(record.parentId);
    const parentEntry = parentId ? this.scriptPartRenderers.get(parentId) : null;
    if (!parentEntry?.mesh) {
      this.disposeLightRenderer(lightId);
      return;
    }

    let entry = this.lightRenderers.get(lightId);
    if (
      !entry ||
      entry.className !== record.className ||
      entry.parentId !== parentId
    ) {
      this.disposeLightRenderer(lightId);
      const color = createRetroColorFromRgb(record.color || [255, 255, 255]);
      const light = record.className === "SpotLight"
        ? new THREE.SpotLight(
            color,
            Math.max(0, Number(record.brightness) || 1),
            Math.max(0, Number(record.range) || 16),
            THREE.MathUtils.degToRad(Math.max(
              0,
              Math.min(
                179,
                Number.isFinite(Number(record.angle)) ? Number(record.angle) : 90
              )
            )),
            0.15,
            2
          )
        : new THREE.PointLight(
            color,
            Math.max(0, Number(record.brightness) || 1),
            Math.max(0, Number(record.range) || 16),
            2
          );
      const anchor = new THREE.Object3D();
      const target = record.className === "SpotLight"
        ? new THREE.Object3D()
        : null;
      anchor.add(light);
      if (target) {
        anchor.add(target);
        light.target = target;
      }
      this.scene.add(anchor);
      const parentCastShadow = parentEntry.mesh.castShadow;
      parentEntry.mesh.castShadow = false;
      entry = {
        className: record.className,
        parentId,
        parentEntry,
        parentCastShadow,
        record,
        anchor,
        light,
        target
      };
      this.lightRenderers.set(lightId, entry);
    }
    entry.record = record;

    parentEntry.mesh.updateMatrixWorld(true);
    const direction = record.className === "SpotLight"
      ? getLightFaceVector(record.face)
      : new THREE.Vector3(0, 1, 0);
    const localOffset = direction.clone().multiplyScalar(0.5).add(new THREE.Vector3(
      Math.sign(direction.x) * 0.025,
      Math.sign(direction.y) * 0.025,
      Math.sign(direction.z) * 0.025
    ));
    entry.anchor.position.copy(parentEntry.mesh.localToWorld(localOffset));
    entry.anchor.quaternion.copy(parentEntry.mesh.getWorldQuaternion(new THREE.Quaternion()));
    entry.anchor.scale.setScalar(1);
    entry.light.color.copy(
      createRetroColorFromRgb(record.color || [255, 255, 255])
    );
    entry.light.intensity = Math.max(0, Number(record.brightness) || 0);
    entry.light.distance = Math.max(0, Number(record.range) || 0);
    entry.light.castShadow = Boolean(record.shadows);
    entry.light.visible = record.enabled !== false;
    if (entry.className === "SpotLight") {
      entry.light.angle = THREE.MathUtils.degToRad(
        THREE.MathUtils.clamp(
          Number.isFinite(Number(record.angle)) ? Number(record.angle) : 90,
          0,
          179
        )
      );
      entry.target?.position.copy(getLightFaceVector(record.face));
    }
    entry.anchor.updateMatrixWorld(true);
    entry.target?.updateMatrixWorld(true);
    entry.light.updateMatrixWorld(true);
  }

  buildLights(instances = []) {
    const liveIds = new Set();
    (Array.isArray(instances) ? instances : []).forEach((record) => {
      if (!["PointLight", "SpotLight"].includes(record?.className)) return;
      liveIds.add(String(record.id));
      this.syncLightRenderer(record);
    });
    [...this.lightRenderers.keys()]
      .filter((id) => !liveIds.has(id))
      .forEach((id) => this.disposeLightRenderer(id));
  }

  updateScriptLight(record) {
    if (!record) return;
    if (record.destroyed) {
      this.disposeLightRenderer(record.id);
      return;
    }
    this.syncLightRenderer(record);
  }

  refreshLightsForPart(partId) {
    const normalizedId = String(partId || "");
    this.lightRenderers.forEach((entry, lightId) => {
      if (entry.parentId !== normalizedId) return;
      if (entry.record) this.syncLightRenderer(entry.record);
    });
  }

  refreshAllLights() {
    this.lightRenderers.forEach((entry) => {
      if (entry.record) this.syncLightRenderer(entry.record);
    });
  }

  updateScriptPart(part) {
    if (!part) return;
    if (part.playerCharacter || part.playerHumanoid) return;
    if (part.runtimeCreated && part.parentId == null) return;
    let entry = this.scriptPartRenderers.get(String(part.id || ""));
    if (!entry && Array.isArray(part.position) && Array.isArray(part.size)) {
      this.addRuntimePart(part);
      entry = this.scriptPartRenderers.get(String(part.id || ""));
    }
    if (!entry) return;
    const previousMaterial = normalizePartMaterial(entry.part?.material);
    const previousSize = Array.isArray(entry.part?.size)
      ? entry.part.size
      : null;
    const dimensionsChanged = !previousSize ||
      previousSize.length !== part.size?.length ||
      previousSize.some((value, index) => Number(value) !== Number(part.size?.[index]));
    entry.part = part;

    const rotation = Array.isArray(part.rotation) && part.rotation.length >= 9
      ? part.rotation
      : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const rotationMatrix = new THREE.Matrix4().set(
      rotation[0], rotation[1], rotation[2], 0,
      rotation[3], rotation[4], rotation[5], 0,
      rotation[6], rotation[7], rotation[8], 0,
      0, 0, 0, 1
    );
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(rotationMatrix);
    const position = new THREE.Vector3(...part.position);
    const size = new THREE.Vector3(...part.size);
    const matrix = new THREE.Matrix4().compose(position, quaternion, size);

    if (entry.collider) {
      this.updatePartCollider(entry.collider, part.position, part.size, rotation);
    }

    if (dimensionsChanged && entry.kind !== "instanced") {
      const geometry = entry.mesh?.geometry;
      const uv = geometry?.getAttribute?.("uv");
      const baseUv = geometry?.userData?.partSurfaceBaseUv;
      const mapping = geometry?.userData?.partSurfaceMapping;
      if (uv?.array && baseUv && mapping) {
        uv.array.set(baseUv);
        this.configureStudsUVs(geometry, {
          ...mapping,
          dimensions: part.size.slice(0, 3)
        });
      }
    }

    if (entry.kind === "runtime-static") {
      entry.mesh.position.copy(position);
      entry.mesh.quaternion.copy(quaternion);
      entry.mesh.scale.copy(size);
    } else if (entry.kind === "instanced") {
      entry.renderInstance.position.copy(position);
      entry.renderInstance.matrix.copy(matrix);
      entry.renderInstance.boundingSphere.center.copy(position);
      entry.renderInstance.boundingSphere.radius = size.length() * 0.5;
      entry.mesh.setMatrixAt(entry.index, matrix);
      entry.mesh.instanceMatrix.needsUpdate = true;
      entry.mesh.computeBoundingSphere();
      entry.renderInstance.auraMatrix = matrix.clone().scale(
        new THREE.Vector3(1.075, 1.075, 1.075)
      );
    } else {
      entry.mesh.position.copy(position);
      entry.mesh.quaternion.copy(quaternion);
      entry.mesh.scale.copy(size);
      entry.body.position.copy(position);
      entry.body.quaternion.copy(quaternion);
      entry.body.size.copy(size);
      entry.body.boundingRadius = size.length() * 0.5;
      this.dynamicPhysics?.applyPosition(entry.body);
      this.dynamicPhysics?.applyRotation(entry.body);
    }
    this.refreshLightsForPart(part.id);

    // Luau updates the runtime record before it reaches the renderer. Apply
    // every visual/physics property here as well as the transform above.
    const transparency = THREE.MathUtils.clamp(
      Number(part.transparency) || 0,
      0,
      1
    );
    const color = Array.isArray(part.color) && part.color.length === 3
      ? part.color.map((value) => Math.max(0, Math.min(255, Number(value) || 0)))
      : null;
    const nextMaterial = normalizePartMaterial(part.material);
    entry.mesh.userData.partMaterial = nextMaterial;
    entry.mesh.userData.partDimensions = part.size;
    const materials = Array.isArray(entry.mesh.material)
      ? entry.mesh.material
      : [entry.mesh.material];
    const surfaceMaterials = entry.mesh.userData.surfaceMaterials;
    const surfaceMaterialSet = new Set(surfaceMaterials?.values?.() || []);
    materials.filter(Boolean).forEach((material) => {
      const isSurfaceMaterial = surfaceMaterialSet.has(material);
      // Surface maps have their own alpha channel. Keep blending enabled even
      // when the part itself is opaque, otherwise a script update can turn
      // transparent pixels in a Studs/Weld/Inlet map into a solid rectangle.
      material.transparent = isSurfaceMaterial || transparency > 0;
      material.opacity = 1 - transparency;
      material.depthWrite = isSurfaceMaterial
        ? false
        : transparency < 0.35;
      if (color && material.color) {
        setRetroColorFromRgb(material.color, color);
        syncPartMaterialColor(material);
      }
      material.needsUpdate = true;
    });
    if (materials[0] && (
      entry.kind !== "instanced" ||
      previousMaterial !== nextMaterial
    )) {
      applyPartMaterial(
        materials[0],
        nextMaterial,
        this.materialTextures,
        getPartMaterialTextureDimensions(part.size, surfaceMaterials)
      );
    }
    if (entry.kind === "instanced") {
      updateNeonInstanceAura(
        entry.mesh,
        entry.mesh.userData.renderInstances.map((instance) => instance.auraMatrix),
        nextMaterial,
        materials[0]?.color,
        entry.mesh.visible
      );
    } else {
      updateNeonAura(entry.mesh, nextMaterial, transparency);
    }
    surfaceMaterials?.forEach((material, surfaceName) => {
      material.map = this.surfaceTextures.get(surfaceName) || material.map || null;
      material.visible = !this.simpleParts;
      material.needsUpdate = true;
    });
    // Instanced meshes share materials across their batch. Avoid hiding all
    // instances when one part changes visibility.
    if (entry.kind !== "instanced") {
      entry.mesh.visible = transparency < 1;
    }
    if (entry.body) {
      entry.body.canCollide = part.canCollide !== false;
    }
    if (
      part.canCollide !== false &&
      !entry.collider &&
      Array.isArray(part.position) &&
      Array.isArray(part.size)
    ) {
      const collider = this.addRotatedPartCollider(
        part.position,
        part.size,
        rotation,
        entry.mesh,
        part.shape
      );
      entry.collider = collider;
      if (entry.body) {
        collider.body = entry.body;
        entry.body.collider = collider;
      } else {
        this.dynamicPhysics?.addStaticColliders([collider]);
      }
    }
    if (entry.collider) {
      entry.collider.disabled = part.canCollide === false;
      if (entry.collider.disabled) {
        this.removeColliderFromIndex(entry.collider);
      } else if (entry.collider.gridKeys?.size === 0) {
        this.indexCollider(entry.collider);
      }
    }

    if (this.cullingCamera) {
      this.updateRenderCulling(this.cullingOrigin, this.cullingCamera);
    }
  }

  updateScriptTouches(playerController) {
    if (!this.scriptTouchHandler || !playerController?.position) return;

    const rig = playerController.rig;
    const playerParts = [];
    const playerPartId = (name) => name === "HumanoidRootPart"
      ? "runtime-humanoid-root-part"
      : `runtime-${name.toLowerCase().replaceAll(" ", "-")}`;

    if (rig?.nodes) {
      // Animation updates the limb nodes independently of the controller's
      // movement capsule. Use their world transforms so hands, feet, head,
      // and torso can all trigger Touched just like the root part.
      rig.group.updateWorldMatrix(true, true);
      PLAYER_TOUCH_PART_NAMES.forEach((name) => {
        const node = rig.nodes[name];
        const joint = R6_JOINTS[name];
        if (!node || !joint) return;

        const scale = node.getWorldScale(new THREE.Vector3());
        playerParts.push({
          id: playerPartId(name),
          center: node.getWorldPosition(new THREE.Vector3()),
          halfSize: joint.size.map((value, index) =>
            Math.max(0.025, Math.abs(Number(value) || 0) *
              Math.abs(scale.getComponent(index)) * 0.5)
          ),
          quaternion: node.getWorldQuaternion(new THREE.Quaternion())
        });
      });
    }

    // Keep a controller-only fallback for non-rendered or headless callers.
    // Normal play uses the complete R6 list above.
    if (playerParts.length === 0) {
      const radius = Math.max(0.1, Number(playerController.playerRadius) || 0.56);
      const height = Math.max(0.1, Number(playerController.playerHeight) || 5.25);
      playerParts.push({
        id: "runtime-humanoid-root-part",
        center: playerController.position.clone().add(
          new THREE.Vector3(0, height * 0.5, 0)
        ),
        halfSize: [radius, height * 0.5, radius],
        quaternion: new THREE.Quaternion()
      });
    }

    const previousPlayerParts = this.scriptTouchPlayerParts;
    const previousById = new Map(
      previousPlayerParts.map((part) => [part.id, part])
    );
    const intersectsDuringMovement = (target, playerPart) => {
      if (obbIntersects(target, playerPart)) return true;
      const previous = previousById.get(playerPart.id);
      if (!previous || obbIntersects(target, previous)) return true;

      const delta = playerPart.center.clone().sub(previous.center);
      const distance = delta.length();
      if (distance < 1e-4) return false;

      // Step-up and jump movement can cross a short Part between the two
      // poses sampled by the render frame. Test a small bounded sweep so the
      // contact is not lost without turning touch checks into an unbounded
      // physics pass.
      const smallestExtent = Math.max(
        0.08,
        Math.min(...playerPart.halfSize) * 0.5
      );
      const sampleCount = Math.min(12, Math.ceil(distance / smallestExtent));
      const sampled = {
        center: new THREE.Vector3(),
        halfSize: playerPart.halfSize,
        quaternion: new THREE.Quaternion()
      };
      for (let index = 1; index < sampleCount; index += 1) {
        const alpha = index / sampleCount;
        sampled.center.lerpVectors(previous.center, playerPart.center, alpha);
        sampled.quaternion.slerpQuaternions(
          previous.quaternion,
          playerPart.quaternion,
          alpha
        );
        if (obbIntersects(target, sampled)) return true;
      }
      return false;
    };

    const nextTouching = new Set();

    for (const entry of this.scriptPartRenderers.values()) {
      const part = entry.part;
      if (
        !part ||
        part.destroyed ||
        !Array.isArray(part.position) ||
        !Array.isArray(part.size)
      ) {
        continue;
      }

      const partId = String(part.id || "");
      if (!partId) continue;

      const rotation = Array.isArray(part.rotation) && part.rotation.length >= 9
        ? part.rotation
        : [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const rotationMatrix = new THREE.Matrix4().set(
        rotation[0], rotation[1], rotation[2], 0,
        rotation[3], rotation[4], rotation[5], 0,
        rotation[6], rotation[7], rotation[8], 0,
        0, 0, 0, 1
      );
      const target = {
        center: new THREE.Vector3(...part.position),
        halfSize: part.size.map((value) =>
          Math.max(0.025, Math.abs(Number(value) || 0) * 0.5)
        ),
        quaternion: new THREE.Quaternion().setFromRotationMatrix(rotationMatrix)
      };

      for (const playerPart of playerParts) {
        if (!intersectsDuringMovement(target, playerPart)) continue;
        const touchKey = `${partId}\u0000${playerPart.id}`;
        nextTouching.add(touchKey);
        if (!this.scriptTouching.has(touchKey)) {
          this.scriptTouchHandler(partId, playerPart.id, true);
        }
      }
    }

    for (const touchKey of this.scriptTouching) {
      if (nextTouching.has(touchKey)) continue;
      const separatorIndex = touchKey.indexOf("\u0000");
      if (separatorIndex < 0) continue;
      this.scriptTouchHandler(
        touchKey.slice(0, separatorIndex),
        touchKey.slice(separatorIndex + 1),
        false
      );
    }
    this.scriptTouching = nextTouching;
    this.scriptTouchPlayerParts = playerParts.map((part) => ({
      id: part.id,
      center: part.center.clone(),
      halfSize: [...part.halfSize],
      quaternion: part.quaternion.clone()
    }));
  }

  updatePhysics(delta, playerController = null, allowPlayerInteraction = true) {
    this.scriptStepHandler?.(delta);
    if (this.dynamicPhysics) {
      this.dynamicPhysics.step(delta);
      if (allowPlayerInteraction) {
        this.updateDynamicPlayerInteraction(delta, playerController);
      }
      this.syncDynamicPhysicsBodies();
      this.refreshAllLights();
      return;
    }

    if (!this.physicsBodies || this.physicsBodies.length === 0) {
      this.refreshAllLights();
      return;
    }

    const dt = Math.min(delta, 0.05);
    const subSteps = 4;
    const subDt = dt / subSteps;
    const gravity = -140;

    for (let step = 0; step < subSteps; step++) {
      // 1. Integration & Forces
      for (const body of this.physicsBodies) {
        if (body.isSleeping) continue;

        body.isGrounded = false;
        body.velocity.y += gravity * subDt;
        body.velocity.multiplyScalar(Math.pow(0.996, subDt * 60));
        body.angularVelocity.multiplyScalar(Math.pow(0.98, subDt * 60));

        body.position.addScaledVector(body.velocity, subDt);

        const omega = body.angularVelocity;
        const omegaLen = omega.length();
        if (omegaLen > 1e-5) {
          const omegaQuat = new THREE.Quaternion(
            omega.x * 0.5 * subDt,
            omega.y * 0.5 * subDt,
            omega.z * 0.5 * subDt,
            0
          );
          const quaternionDelta = omegaQuat.multiply(body.quaternion);
          body.quaternion.set(
            body.quaternion.x + quaternionDelta.x,
            body.quaternion.y + quaternionDelta.y,
            body.quaternion.z + quaternionDelta.z,
            body.quaternion.w + quaternionDelta.w
          ).normalize();
          body.updateRotationMatrix();
        }
      }

      // 2. Collision with Floor (y=0) and Static Colliders
      for (const body of this.physicsBodies) {
        if (!body.canCollide || body.isSleeping) continue;

        const vertices = body.getVertices();

        // Floor collision at y = 0
        const lowestY = Math.min(...vertices.map((pt) => pt.y));
        if (lowestY < 0) {
          body.isGrounded = true;
          const correction = -lowestY;
          body.position.y += correction;
          const normal = new THREE.Vector3(0, 1, 0);

          const contactTolerance = Math.min(0.08, Math.max(0.015, correction * 0.5 + 0.02));
          const contactPoints = [];
          for (const origPt of vertices) {
            const currentY = origPt.y + correction;
            if (currentY <= contactTolerance) {
              contactPoints.push(new THREE.Vector3(origPt.x, currentY, origPt.z));
            }
          }
          if (contactPoints.length === 0) {
            const minPt = vertices.find((p) => p.y === lowestY) || vertices[0];
            contactPoints.push(new THREE.Vector3(minPt.x, minPt.y + correction, minPt.z));
          }

          const numContacts = contactPoints.length;

          for (const pt of contactPoints) {
            const r = pt.clone().sub(body.position);
            const vContact = body.velocity.clone().add(body.angularVelocity.clone().cross(r));
            const vn = vContact.y;

            if (vn < -1e-4) {
              const rxn = r.clone().cross(normal);
              const invI_rxn = body.applyInvInertia(rxn);
              const denom = body.invMass + invI_rxn.cross(r).dot(normal);

              const e = Math.abs(vn) < 2.5 ? 0.0 : 0.18;
              const jn = (-(1 + e) * vn) / Math.max(0.0001, denom * numContacts);

              body.velocity.y += jn * body.invMass;
              body.angularVelocity.add(
                body.applyInvInertia(r.clone().cross(normal.clone().multiplyScalar(jn)))
              );

              // Tangential contact friction
              const vTan = new THREE.Vector3(vContact.x, 0, vContact.z);
              const vTanLen = vTan.length();
              if (vTanLen > 0.01) {
                const tDir = vTan.clone().normalize();
                const rxt = r.clone().cross(tDir);
                const invI_rxt = body.applyInvInertia(rxt);
                const denomT = body.invMass + invI_rxt.cross(r).dot(tDir);
                const mu = 0.65;
                const jt = THREE.MathUtils.clamp(
                  -vTanLen / Math.max(0.0001, denomT * numContacts),
                  -mu * jn,
                  mu * jn
                );
                body.velocity.x += tDir.x * jt * body.invMass;
                body.velocity.z += tDir.z * jt * body.invMass;
                body.angularVelocity.add(
                  body.applyInvInertia(r.clone().cross(tDir.clone().multiplyScalar(jt)))
                );
              }
            }
          }
        }

        // Static Collider Collision
        const nearby = this.getNearbyColliders(body.position, body.boundingRadius + 2);
        for (const col of nearby) {
          if (col.type === "floor" || col.body) continue;

          const cx = col.partPosition ? col.partPosition[0] : col.center.x;
          const cy = col.partPosition ? col.partPosition[1] : col.center.y;
          const cz = col.partPosition ? col.partPosition[2] : col.center.z;
          const hx = (col.partSize ? col.partSize[0] : col.size.x) * 0.5;
          const hy = (col.partSize ? col.partSize[1] : col.size.y) * 0.5;
          const hz = (col.partSize ? col.partSize[2] : col.size.z) * 0.5;
          const rot = col.rotation;
          const isRotated =
            rot &&
            rot.length >= 9 &&
            (Math.abs(rot[0] - 1) > 1e-4 ||
              Math.abs(rot[4] - 1) > 1e-4 ||
              Math.abs(rot[8] - 1) > 1e-4 ||
              Math.abs(rot[1]) > 1e-4 ||
              Math.abs(rot[2]) > 1e-4 ||
              Math.abs(rot[3]) > 1e-4);

          const contacts = [];
          let maxPen = 0;
          let bestWorldNorm = new THREE.Vector3(0, 1, 0);

          for (const pt of vertices) {
            let lx = pt.x - cx,
              ly = pt.y - cy,
              lz = pt.z - cz;
            if (isRotated) {
              const dx = lx,
                dy = ly,
                dz = lz;
              lx = rot[0] * dx + rot[3] * dy + rot[6] * dz;
              ly = rot[1] * dx + rot[4] * dy + rot[7] * dz;
              lz = rot[2] * dx + rot[5] * dy + rot[8] * dz;
            }

            if (Math.abs(lx) <= hx && Math.abs(ly) <= hy && Math.abs(lz) <= hz) {
              const dLeft = lx - -hx;
              const dRight = hx - lx;
              const dBottom = ly - -hy;
              const dTop = hy - ly;
              const dBack = lz - -hz;
              const dFront = hz - lz;

              let minD = dLeft;
              let locNorm = new THREE.Vector3(-1, 0, 0);
              if (dRight < minD) { minD = dRight; locNorm.set(1, 0, 0); }
              if (dBottom < minD) { minD = dBottom; locNorm.set(0, -1, 0); }
              if (dTop < minD) { minD = dTop; locNorm.set(0, 1, 0); }
              if (dBack < minD) { minD = dBack; locNorm.set(0, 0, -1); }
              if (dFront < minD) { minD = dFront; locNorm.set(0, 0, 1); }

              let worldNorm = locNorm.clone();
              if (isRotated) {
                worldNorm.set(
                  rot[0] * locNorm.x + rot[1] * locNorm.y + rot[2] * locNorm.z,
                  rot[3] * locNorm.x + rot[4] * locNorm.y + rot[5] * locNorm.z,
                  rot[6] * locNorm.x + rot[7] * locNorm.y + rot[8] * locNorm.z
                ).normalize();
              }

              if (minD > maxPen) {
                maxPen = minD;
                bestWorldNorm = worldNorm;
              }
              contacts.push({ pt, worldNorm, minD });
            }
          }

          if (contacts.length > 0) {
            if (bestWorldNorm.y > 0.5) body.isGrounded = true;
            body.position.addScaledVector(bestWorldNorm, maxPen * 0.8);

            const numColContacts = contacts.length;
            for (const c of contacts) {
              const pt = c.pt.clone().addScaledVector(bestWorldNorm, maxPen * 0.8);
              const r = pt.clone().sub(body.position);
              const vContact = body.velocity.clone().add(body.angularVelocity.clone().cross(r));
              const vn = vContact.dot(c.worldNorm);

              if (vn < -1e-4) {
                const rxn = r.clone().cross(c.worldNorm);
                const invI_rxn = body.applyInvInertia(rxn);
                const denom = body.invMass + invI_rxn.cross(r).dot(c.worldNorm);

                const e = Math.abs(vn) < 2.5 ? 0.0 : 0.18;
                const jn = (-(1 + e) * vn) / Math.max(0.0001, denom * numColContacts);

                body.velocity.addScaledVector(c.worldNorm, jn * body.invMass);
                body.angularVelocity.add(
                  body.applyInvInertia(r.clone().cross(c.worldNorm.clone().multiplyScalar(jn)))
                );

                // Friction
                const vTan = vContact.clone().sub(c.worldNorm.clone().multiplyScalar(vn));
                const vTanLen = vTan.length();
                if (vTanLen > 0.01) {
                  const tDir = vTan.clone().normalize();
                  const rxt = r.clone().cross(tDir);
                  const invI_rxt = body.applyInvInertia(rxt);
                  const denomT = body.invMass + invI_rxt.cross(r).dot(tDir);
                  const mu = 0.65;
                  const jt = THREE.MathUtils.clamp(
                    -vTanLen / Math.max(0.0001, denomT * numColContacts),
                    -mu * jn,
                    mu * jn
                  );
                  body.velocity.addScaledVector(tDir, jt * body.invMass);
                  body.angularVelocity.add(
                    body.applyInvInertia(r.clone().cross(tDir.clone().multiplyScalar(jt)))
                  );
                }
              }
            }
          }
        }
      }

      // 3. Dynamic vs Dynamic Body Collisions
      // Keep the fallback solver bounded in Studio scenes with a large
      // number of loose parts. Static collisions and player interaction
      // still work when this safety limit is reached.
      if (this.physicsBodies.length <= 256) {
        for (let i = 0; i < this.physicsBodies.length; i++) {
          for (let j = i + 1; j < this.physicsBodies.length; j++) {
          const bA = this.physicsBodies[i];
          const bB = this.physicsBodies[j];
          if (!bA.canCollide || !bB.canCollide) continue;
          if (bA.isSleeping && bB.isSleeping) continue;

          const dist = bA.position.distanceTo(bB.position);
          if (dist > bA.boundingRadius + bB.boundingRadius) continue;

          const vertsA = bA.getVertices();
          let maxPen = 0;
          let bestNorm = null;
          const contacts = [];

          for (const pt of vertsA) {
            const dx = pt.x - bB.position.x;
            const dy = pt.y - bB.position.y;
            const dz = pt.z - bB.position.z;
            const rotB = bB.rotation;
            const lx = rotB[0] * dx + rotB[3] * dy + rotB[6] * dz;
            const ly = rotB[1] * dx + rotB[4] * dy + rotB[7] * dz;
            const lz = rotB[2] * dx + rotB[5] * dy + rotB[8] * dz;
            const hx = bB.size.x * 0.5, hy = bB.size.y * 0.5, hz = bB.size.z * 0.5;

            if (Math.abs(lx) <= hx && Math.abs(ly) <= hy && Math.abs(lz) <= hz) {
              const dLeft = lx - (-hx), dRight = hx - lx;
              const dBottom = ly - (-hy), dTop = hy - ly;
              const dBack = lz - (-hz), dFront = hz - lz;
              let minD = dLeft;
              let locNorm = new THREE.Vector3(-1, 0, 0);
              if (dRight < minD) { minD = dRight; locNorm.set(1, 0, 0); }
              if (dBottom < minD) { minD = dBottom; locNorm.set(0, -1, 0); }
              if (dTop < minD) { minD = dTop; locNorm.set(0, 1, 0); }
              if (dBack < minD) { minD = dBack; locNorm.set(0, 0, -1); }
              if (dFront < minD) { minD = dFront; locNorm.set(0, 0, 1); }

              const worldNorm = new THREE.Vector3(
                rotB[0] * locNorm.x + rotB[1] * locNorm.y + rotB[2] * locNorm.z,
                rotB[3] * locNorm.x + rotB[4] * locNorm.y + rotB[5] * locNorm.z,
                rotB[6] * locNorm.x + rotB[7] * locNorm.y + rotB[8] * locNorm.z
              ).normalize();

              if (minD > maxPen) {
                maxPen = minD;
                bestNorm = worldNorm;
              }
              contacts.push({ pt, worldNorm, minD });
            }
          }

          if (contacts.length > 0 && bestNorm) {
            bA.wake();
            bB.wake();
            const sep = maxPen * 0.5;
            bA.position.addScaledVector(bestNorm, sep);
            bB.position.addScaledVector(bestNorm, -sep);

            const numDynContacts = contacts.length;
            for (const c of contacts) {
              const rA = c.pt.clone().sub(bA.position);
              const rB = c.pt.clone().sub(bB.position);
              const vA = bA.velocity.clone().add(bA.angularVelocity.clone().cross(rA));
              const vB = bB.velocity.clone().add(bB.angularVelocity.clone().cross(rB));
              const vRel = vA.sub(vB);
              const vn = vRel.dot(bestNorm);

              if (vn < 0) {
                const e = 0.2;
                const jn = -(1 + e) * vn / ((bA.invMass + bB.invMass) * numDynContacts);
                bA.velocity.addScaledVector(bestNorm, jn * bA.invMass);
                bB.velocity.addScaledVector(bestNorm, -jn * bB.invMass);
              }
            }
          }
          }
        }
      }

      // 4. Player vs Dynamic Parts Interaction
      if (allowPlayerInteraction && playerController && !playerController.isDead) {
        const px = playerController.position.x;
        const py = playerController.position.y;
        const pz = playerController.position.z;
        const pRadius = playerController.playerRadius || 0.56;
        const pHeight = playerController.playerHeight || 5.25;

        for (const body of this.physicsBodies) {
          if (!body.canCollide) continue;

          const horizontalContact = this.getDynamicBodyHorizontalContact(
            body,
            px,
            pz,
            pRadius,
            0.08,
            py + pHeight * 0.5
          );

          if (
            horizontalContact &&
            body.position.y + body.size.y * 0.5 > py - 0.1 &&
            body.position.y - body.size.y * 0.5 < py + pHeight
          ) {
            body.wake();
            const topY = body.position.y + body.size.y * 0.5;
            if (py >= topY - 0.35 && py <= topY + 0.45) {
              // Player is standing on the unanchored part
              body.velocity.y -= 25 * subDt;
              playerController.position.x += body.velocity.x * subDt;
              playerController.position.z += body.velocity.z * subDt;
            } else {
              // Player is pushing the unanchored part horizontally
              const pushDir = horizontalContact.pushDirection;
              const pen = horizontalContact.penetration;
              body.position.x += pushDir.x * pen * 0.5;
              body.position.z += pushDir.z * pen * 0.5;

              const pSpeed = Math.max(5, playerController.velocity.length() * 1.8);
              const pushImpulse = pSpeed * (body.invMass * 16) * subDt;
              body.velocity.addScaledVector(pushDir, pushImpulse);
              const torqueImpulse = horizontalContact.contactPoint
                .clone()
                .sub(body.position)
                .cross(pushDir.clone().multiplyScalar(pushImpulse * 0.35));
              body.angularVelocity.add(body.applyInvInertia(torqueImpulse));
            }
          }
        }
      }

      // 5. Grounded Stabilization & Anti-Drift (Settling / Sleeping)
      for (const body of this.physicsBodies) {
        if (!body.isGrounded || body.isSleeping) continue;

        const groundLinearFriction = Math.pow(0.82, subDt * 60);
        body.velocity.x *= groundLinearFriction;
        body.velocity.z *= groundLinearFriction;

        const groundAngularFriction = Math.pow(0.76, subDt * 60);
        body.angularVelocity.multiplyScalar(groundAngularFriction);

        if (Math.abs(body.velocity.y) < 0.4) {
          body.velocity.y = 0;
        }

        const hSpeed = Math.hypot(body.velocity.x, body.velocity.z);
        const angSpeed = body.angularVelocity.length();

        if (hSpeed < 0.15) {
          body.velocity.x = 0;
          body.velocity.z = 0;
        }
        if (angSpeed < 0.2) {
          body.angularVelocity.set(0, 0, 0);
        }

        if (hSpeed < 0.05 && angSpeed < 0.05 && Math.abs(body.velocity.y) < 0.1) {
          body.sleepTimer = (body.sleepTimer || 0) + subDt;
          if (body.sleepTimer > 0.1) {
            body.isSleeping = true;
            body.velocity.set(0, 0, 0);
            body.angularVelocity.set(0, 0, 0);
          }
        } else {
          body.sleepTimer = 0;
        }
      }
    }

    // 6. Final sync to meshes and colliders
    for (const body of this.physicsBodies) {
      body.mesh.position.copy(body.position);
      body.mesh.quaternion.copy(body.quaternion);

      if (body.collider) {
        body.collider.center.copy(body.position);
        body.collider.partPosition = [body.position.x, body.position.y, body.position.z];
        body.collider.rotation = body.rotation.slice();

        const halfX = body.size.x * 0.5;
        const halfY = body.size.y * 0.5;
        const halfZ = body.size.z * 0.5;
        const r = body.rotation;
        const extentX = Math.abs(r[0]) * halfX + Math.abs(r[1]) * halfY + Math.abs(r[2]) * halfZ;
        const extentY = Math.abs(r[3]) * halfX + Math.abs(r[4]) * halfY + Math.abs(r[5]) * halfZ;
        const extentZ = Math.abs(r[6]) * halfX + Math.abs(r[7]) * halfY + Math.abs(r[8]) * halfZ;
        body.collider.min.set(body.position.x - extentX, body.position.y - extentY, body.position.z - extentZ);
        body.collider.max.set(body.position.x + extentX, body.position.y + extentY, body.position.z + extentZ);
      }
    }
    this.refreshAllLights();
  }

  getDynamicBodyHorizontalContact(
    body,
    playerX,
    playerZ,
    playerRadius,
    contactPadding = 0,
    playerCenterY = body.position.y
  ) {
    if (body.shape === 1) {
      const halfX = body.size.x * 0.5;
      const halfY = body.size.y * 0.5;
      const halfZ = body.size.z * 0.5;
      const inverseRotation = body.quaternion.clone().invert();
      const localPlayer = new THREE.Vector3(playerX, playerCenterY, playerZ)
        .sub(body.position)
        .applyQuaternion(inverseRotation);
      const closestLocal = new THREE.Vector3(
        THREE.MathUtils.clamp(localPlayer.x, -halfX, halfX),
        THREE.MathUtils.clamp(localPlayer.y, -halfY, halfY),
        THREE.MathUtils.clamp(localPlayer.z, -halfZ, halfZ)
      );
      let localDelta = closestLocal.clone().sub(localPlayer);
      let distance = Math.hypot(localDelta.x, localDelta.z);

      if (distance < 1e-6) {
        const xGap = halfX - Math.abs(localPlayer.x);
        const zGap = halfZ - Math.abs(localPlayer.z);
        if (xGap <= zGap) {
          closestLocal.set(Math.sign(localPlayer.x || 1) * halfX, 0, localPlayer.z);
        } else {
          closestLocal.set(localPlayer.x, 0, Math.sign(localPlayer.z || 1) * halfZ);
        }
        localDelta = closestLocal.clone().sub(localPlayer);
        distance = Math.hypot(localDelta.x, localDelta.z);
      }

      if (distance >= playerRadius + contactPadding) return null;
      const contactPoint = closestLocal
        .clone()
        .applyQuaternion(body.quaternion)
        .add(body.position);
      const worldDelta = localDelta.applyQuaternion(body.quaternion);
      const normal = new THREE.Vector3(worldDelta.x, 0, worldDelta.z);
      if (normal.lengthSq() < 1e-8) normal.set(1, 0, 0);
      else normal.normalize();
      const pushDirection = new THREE.Vector3(
        body.position.x - contactPoint.x,
        body.position.y - contactPoint.y,
        body.position.z - contactPoint.z
      );
      if (pushDirection.lengthSq() < 1e-8) pushDirection.copy(normal);
      else pushDirection.normalize();
      return {
        normal,
        pushDirection,
        contactPoint,
        penetration: Math.max(0, playerRadius - distance) + contactPadding
      };
    }

    const horizontalRadius = body.shape === 0
      ? Math.min(body.size.x, body.size.y, body.size.z) * 0.5
      : Math.hypot(body.size.x, body.size.z) * 0.5;
    const normal = new THREE.Vector3(
      body.position.x - playerX,
      0,
      body.position.z - playerZ
    );
    const distance = normal.length();
    if (distance >= horizontalRadius + playerRadius + contactPadding) return null;
    if (distance < 1e-6) normal.set(0, 0, 1);
    else normal.normalize();
    const contactPoint = body.position.clone().addScaledVector(normal, -horizontalRadius);
    contactPoint.y = THREE.MathUtils.clamp(
      playerCenterY,
      body.position.y - body.size.y * 0.5,
      body.position.y + body.size.y * 0.5
    );
    const pushDirection = body.position.clone().sub(contactPoint);
    if (pushDirection.lengthSq() < 1e-8) pushDirection.copy(normal);
    else pushDirection.normalize();
    return {
      normal,
      pushDirection,
      contactPoint,
      penetration: Math.max(0, horizontalRadius + playerRadius - distance) + contactPadding
    };
  }

  updateDynamicPlayerInteraction(delta, playerController) {
    if (!playerController || playerController.isDead) return;

    const dt = Math.min(Math.max(Number(delta) || 0, 0), 0.05);
    const playerRadius = playerController.playerRadius || 0.56;
    const playerHeight = playerController.playerHeight || 5.25;

    for (const body of this.physicsBodies) {
      if (!body.canCollide) continue;

      const horizontalContact = this.getDynamicBodyHorizontalContact(
        body,
        playerController.position.x,
        playerController.position.z,
        playerRadius,
        0.08,
        playerController.position.y + playerHeight * 0.5
      );
      const topY = body.position.y + body.size.y * 0.5;
      const bottomY = body.position.y - body.size.y * 0.5;

      if (
        !horizontalContact ||
        topY <= playerController.position.y - 0.1 ||
        bottomY >= playerController.position.y + playerHeight
      ) {
        continue;
      }

      body.wake();
      const standingOnBody =
        playerController.position.y >= topY - 0.4 &&
        playerController.position.y <= topY + 0.5 &&
        playerController.velocity.y <= 1;

      if (standingOnBody) {
        playerController.position.x += body.velocity.x * dt;
        playerController.position.z += body.velocity.z * dt;
        continue;
      }

      const normal = horizontalContact.normal;
      const pushDir = horizontalContact.pushDirection;
      const penetration = horizontalContact.penetration;
      body.position.x += normal.x * penetration * 0.55;
      body.position.z += normal.z * penetration * 0.55;

      const incomingSpeed = Math.max(
        2,
        playerController.velocity.clone().setY(0).length()
      );
      const pushImpulse = incomingSpeed * Math.min(1.4, body.invMass * 18) * dt;
      body.velocity.x += pushDir.x * pushImpulse;
      body.velocity.z += pushDir.z * pushImpulse;
      const torqueImpulse = horizontalContact.contactPoint
        .clone()
        .sub(body.position)
        .cross(new THREE.Vector3(pushDir.x, 0, pushDir.z)
          .multiplyScalar(pushImpulse * 0.25));
      body.angularVelocity.add(body.applyInvInertia(torqueImpulse));
      this.dynamicPhysics.applyPosition(body);
      this.dynamicPhysics.applyVelocity(body);
    }
  }

  syncDynamicPhysicsBodies() {
    for (const body of this.physicsBodies) {
      body.mesh.position.copy(body.position);
      body.mesh.quaternion.copy(body.quaternion);

      if (!body.collider) continue;

      body.collider.center.copy(body.position);
      body.collider.partPosition = [
        body.position.x,
        body.position.y,
        body.position.z
      ];
      body.collider.rotation = body.rotation.slice();

      const halfX = body.size.x * 0.5;
      const halfY = body.size.y * 0.5;
      const halfZ = body.size.z * 0.5;
      const rotation = body.rotation;
      const extentX =
        Math.abs(rotation[0]) * halfX +
        Math.abs(rotation[1]) * halfY +
        Math.abs(rotation[2]) * halfZ;
      const extentY =
        Math.abs(rotation[3]) * halfX +
        Math.abs(rotation[4]) * halfY +
        Math.abs(rotation[5]) * halfZ;
      const extentZ =
        Math.abs(rotation[6]) * halfX +
        Math.abs(rotation[7]) * halfY +
        Math.abs(rotation[8]) * halfZ;
      body.collider.min.set(
        body.position.x - extentX,
        body.position.y - extentY,
        body.position.z - extentZ
      );
      body.collider.max.set(
        body.position.x + extentX,
        body.position.y + extentY,
        body.position.z + extentZ
      );
    }
  }

  getPhysicsState() {
    return this.physicsBodies.map((body) => ({
      position: body.position.toArray(),
      quaternion: [
        body.quaternion.x,
        body.quaternion.y,
        body.quaternion.z,
        body.quaternion.w
      ],
      velocity: body.velocity.toArray(),
      angularVelocity: body.angularVelocity.toArray()
    }));
  }

  applyPhysicsState(states) {
    if (!Array.isArray(states)) return;

    states.forEach((state, index) => {
      const body = this.physicsBodies[index];
      if (!body || !state) return;

      if (Array.isArray(state.position) && state.position.length === 3) {
        body.position.set(
          Number(state.position[0]) || 0,
          Number(state.position[1]) || 0,
          Number(state.position[2]) || 0
        );
      }
      if (Array.isArray(state.quaternion) && state.quaternion.length === 4) {
        body.quaternion.set(
          Number(state.quaternion[0]) || 0,
          Number(state.quaternion[1]) || 0,
          Number(state.quaternion[2]) || 0,
          Number(state.quaternion[3]) || 1
        ).normalize();
        body.updateRotationMatrix();
      }
      if (Array.isArray(state.velocity) && state.velocity.length === 3) {
        body.velocity.set(
          Number(state.velocity[0]) || 0,
          Number(state.velocity[1]) || 0,
          Number(state.velocity[2]) || 0
        );
      }
      if (Array.isArray(state.angularVelocity) && state.angularVelocity.length === 3) {
        body.angularVelocity.set(
          Number(state.angularVelocity[0]) || 0,
          Number(state.angularVelocity[1]) || 0,
          Number(state.angularVelocity[2]) || 0
        );
      }
      body.wake();
      this.dynamicPhysics?.applyPosition(body);
      this.dynamicPhysics?.applyRotation(body);
      this.dynamicPhysics?.applyVelocity(body);
    });

    this.syncDynamicPhysicsBodies();
  }

  createPartGeometry(shape) {
    if (shape === 0) {
      return new THREE.SphereGeometry(0.5, 24, 16);
    }

    if (shape === 2) {
      // Roblox cylinders use their local X axis as the cylinder axis.
      const geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
      geometry.rotateZ(Math.PI * 0.5);
      return geometry;
    }

    return new THREE.BoxGeometry(1, 1, 1);
  }

  addRotatedPartCollider(position, size, rotation, mesh, shape = 1) {
    const halfX = size[0] * 0.5;
    const halfY = size[1] * 0.5;
    const halfZ = size[2] * 0.5;
    const extentX =
      Math.abs(rotation[0]) * halfX +
      Math.abs(rotation[1]) * halfY +
      Math.abs(rotation[2]) * halfZ;
    const extentY =
      Math.abs(rotation[3]) * halfX +
      Math.abs(rotation[4]) * halfY +
      Math.abs(rotation[5]) * halfZ;
    const extentZ =
      Math.abs(rotation[6]) * halfX +
      Math.abs(rotation[7]) * halfY +
      Math.abs(rotation[8]) * halfZ;

    return this.addBoxCollider(
      new THREE.Vector3(...position),
      new THREE.Vector3(extentX * 2, extentY * 2, extentZ * 2),
      "solid",
      mesh,
      {
        shape,
        rotation: rotation.slice(),
        partPosition: position.slice(),
        partSize: size.slice()
      }
    );
  }

  updatePartCollider(collider, position, size, rotation) {
    this.removeColliderFromIndex(collider);
    const halfX = size[0] * 0.5;
    const halfY = size[1] * 0.5;
    const halfZ = size[2] * 0.5;
    const nextSize = new THREE.Vector3(
      (
        Math.abs(rotation[0]) * halfX +
        Math.abs(rotation[1]) * halfY +
        Math.abs(rotation[2]) * halfZ
      ) * 2,
      (
        Math.abs(rotation[3]) * halfX +
        Math.abs(rotation[4]) * halfY +
        Math.abs(rotation[5]) * halfZ
      ) * 2,
      (
        Math.abs(rotation[6]) * halfX +
        Math.abs(rotation[7]) * halfY +
        Math.abs(rotation[8]) * halfZ
      ) * 2
    );
    collider.center.set(...position);
    collider.size.copy(nextSize);
    collider.min.copy(collider.center).sub(nextSize.clone().multiplyScalar(0.5));
    collider.max.copy(collider.center).add(nextSize.clone().multiplyScalar(0.5));
    collider.rotation = rotation.slice();
    collider.partPosition = position.slice();
    collider.partSize = size.slice();
    this.indexCollider(collider);
    this.dynamicPhysics?.updateStaticCollider(collider);
  }

  createBaseplate() {
    const size = 100;
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      createRetroMaterial(0xffffff)
    );
    ground.userData.brickColorName = "Bright green";
    ground.scale.set(size, 1, size);
    ground.position.y = -0.5;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.registerSurfaceMesh(ground, {
      type: "box",
      dimensions: [size, 1, size],
      tileSize: STUDS_TILE_SIZE
    });
    this.addMeshCollider(ground, "floor");
  }

  createBlock(x, y, z, width, height, depth, brickColorName, colliderOptions = null) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      createRetroMaterial(0xffffff)
    );
    mesh.userData.brickColorName = brickColorName;
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.registerSurfaceMesh(mesh, {
      type: "box",
      dimensions: [width, height, depth],
      tileSize: STUDS_TILE_SIZE
    });
    this.addMeshCollider(mesh, "solid", colliderOptions);
  }

  registerSurfaceMesh(mesh, mapping) {
    mesh.userData.studsMapping = mapping;
    mesh.userData.renderPosition = mesh.position.clone();
    mesh.geometry.computeBoundingSphere();
    const maxScale = Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z);
    mesh.userData.renderSphere = new THREE.Sphere(
      mesh.position.clone(),
      (mesh.geometry.boundingSphere?.radius || 0) * maxScale
    );
    this.surfaceMeshes.push(mesh);
    if (this.studsTexture) this.addStudsOverlay(mesh);
  }

  setSurfaceTextures(textures) {
    this.surfaceTextures = textures instanceof Map
      ? textures
      : new Map(Object.entries(textures || {}));
    this.studsTexture = this.surfaceTextures.get("Studs") || null;

    this.surfaceTextures.forEach((texture) => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
    });

    const updatedMeshes = new Set();
    const updateMeshSurfaceMaterials = (mesh) => {
      if (!mesh || updatedMeshes.has(mesh)) return;
      updatedMeshes.add(mesh);
      const baseMaterial = Array.isArray(mesh.material)
        ? mesh.material[0]
        : mesh.material;
      if (baseMaterial && mesh.userData.partMaterial) {
        applyPartMaterial(
          baseMaterial,
          mesh.userData.partMaterial,
          this.materialTextures,
          getPartMaterialTextureDimensions(
            mesh.userData.partDimensions,
            mesh.userData.surfaceMaterials
          )
        );
      }
      const surfaceMaterials = mesh.userData.surfaceMaterials;
      if (!surfaceMaterials) {
        const studsMaterial = mesh.userData.studsMaterial;
        if (studsMaterial) {
          studsMaterial.map = this.studsTexture;
          studsMaterial.visible = !this.simpleParts;
          studsMaterial.needsUpdate = true;
        }
        if (mesh.userData.studsOverlay) {
          mesh.userData.studsOverlay.visible = mesh.visible && !this.simpleParts;
        }
        return;
      }
      surfaceMaterials.forEach((material, surfaceName) => {
        material.map = this.surfaceTextures.get(surfaceName) || null;
        material.visible = !this.simpleParts;
        material.needsUpdate = true;
      });
      if (mesh.userData.studsOverlay) {
        mesh.userData.studsOverlay.visible = mesh.visible && !this.simpleParts;
      }
    };

    this.surfaceMeshes.forEach(updateMeshSurfaceMaterials);
    this.physicsBodies.forEach((body) => updateMeshSurfaceMaterials(body.mesh));
    // Script-created anchored parts are not physics bodies or imported
    // surface meshes, but they still need to receive textures loaded after
    // the script runs.
    this.scriptPartRenderers.forEach((entry) => {
      updateMeshSurfaceMaterials(entry.mesh);
    });
  }

  setStudsTexture(texture) {
    this.setSurfaceTextures(new Map([["Studs", texture]]));
  }

  setSimpleParts(enabled) {
    this.simpleParts = Boolean(enabled);
    this.surfaceMeshes.forEach((mesh) => {
      if (mesh.userData.studsMaterial) {
        mesh.userData.studsMaterial.visible = !this.simpleParts;
      }
      mesh.userData.surfaceMaterials?.forEach((material) => {
        material.visible = !this.simpleParts;
      });
      if (mesh.userData.studsOverlay) {
        mesh.userData.studsOverlay.visible = mesh.visible && !this.simpleParts;
      }
    });
    this.physicsBodies.forEach((body) => {
      body.mesh.userData.surfaceMaterials?.forEach((material) => {
        material.visible = !this.simpleParts;
      });
    });
  }

  setGraphicsQuality(level) {
    this.graphicsQuality = THREE.MathUtils.clamp(Math.round(Number(level) || 5), 1, 5);
    this.renderDistance = this.graphicsQuality === 5
      ? Infinity
      : [0, 64, 112, 176, 272][this.graphicsQuality];
    this.renderDistanceSquared = Number.isFinite(this.renderDistance)
      ? this.renderDistance * this.renderDistance
      : Infinity;
    this.updateRenderCulling(this.cullingOrigin, this.cullingCamera);
  }

  updateRenderCulling(position, camera = this.cullingCamera) {
    if (!position || !camera) return;
    this.cullingCamera = camera;
    this.cullingOrigin.copy(position);
    camera.updateMatrixWorld();
    this.cullingProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.cullingFrustum.setFromProjectionMatrix(this.cullingProjection);

    this.surfaceMeshes.forEach((mesh) => {
      const instances = mesh.userData.renderInstances;
      if (instances) {
        let visibleCount = 0;
        instances.forEach((instance) => {
          const dx = instance.position.x - this.cullingOrigin.x;
          const dz = instance.position.z - this.cullingOrigin.z;
          const outsideRenderDistance = this.renderDistanceSquared !== Infinity &&
            dx * dx + dz * dz > this.renderDistanceSquared;
          const outsideCameraFrustum = !this.cullingFrustum.intersectsSphere(
            instance.boundingSphere
          );
          if (outsideRenderDistance && outsideCameraFrustum) {
            return;
          }

          mesh.setMatrixAt(visibleCount, instance.matrix);
          if (mesh.userData.neonAura) {
            mesh.userData.neonAura.setMatrixAt(
              visibleCount,
              instance.auraMatrix || instance.matrix
            );
          }
          visibleCount += 1;
        });

        mesh.count = visibleCount;
        mesh.visible = visibleCount > 0;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        if (mesh.userData.neonAura) {
          mesh.userData.neonAura.count = visibleCount;
          mesh.userData.neonAura.visible = mesh.visible;
          mesh.userData.neonAura.instanceMatrix.needsUpdate = true;
          mesh.userData.neonAura.computeBoundingSphere();
        }
        return;
      }

      const renderPosition = mesh.userData.renderPosition;
      if (renderPosition) {
        const dx = renderPosition.x - this.cullingOrigin.x;
        const dz = renderPosition.z - this.cullingOrigin.z;
        const outsideRenderDistance = this.renderDistanceSquared !== Infinity &&
          dx * dx + dz * dz > this.renderDistanceSquared;
        const outsideCameraFrustum = mesh.userData.renderSphere
          ? !this.cullingFrustum.intersectsSphere(mesh.userData.renderSphere)
          : !this.cullingFrustum.containsPoint(renderPosition);
        mesh.visible = !(outsideRenderDistance && outsideCameraFrustum);
      } else {
        mesh.visible = true;
      }
      if (mesh.userData.studsOverlay) {
        mesh.userData.studsOverlay.visible = mesh.visible && !this.simpleParts;
      }
      if (mesh.userData.neonAura) {
        mesh.userData.neonAura.visible = mesh.visible;
      }
    });
  }

  setBrickColors(brickColors) {
    const colorByNumber = new Map(
      brickColors.map((brickColor) => [Number(brickColor.number), brickColor])
    );
    const colorByName = new Map(
      brickColors.map((brickColor) => [brickColor.name.toLowerCase(), brickColor])
    );

    this.surfaceMeshes.forEach((mesh) => {
      let brickColor = null;
      if (mesh.userData.brickColorNumber !== undefined) {
        brickColor = colorByNumber.get(Number(mesh.userData.brickColorNumber));
      }
      if (!brickColor && mesh.userData.brickColorName) {
        brickColor = colorByName.get(mesh.userData.brickColorName.toLowerCase());
      }

      const rgb = Array.isArray(mesh.userData.partColor)
        ? mesh.userData.partColor
        : brickColor?.rgb;
      if (!Array.isArray(rgb) || rgb.length < 3) return;
      const [red, green, blue] = rgb.map((value) =>
        Math.max(0, Math.min(255, Number(value) || 0))
      );
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const baseMaterial = materials[0];
      const materialName = normalizePartMaterial(
        mesh.userData.partMaterial || baseMaterial?.userData?.partMaterial
      );
      if (baseMaterial) {
        applyPartMaterial(
          baseMaterial,
          materialName,
          this.materialTextures,
          getPartMaterialTextureDimensions(
            mesh.userData.partDimensions,
            mesh.userData.surfaceMaterials
          )
        );
      }
      materials.forEach((material) => material?.color?.setHex((red << 16) | (green << 8) | blue));
      if (mesh.userData.neonAura?.material?.color) {
        mesh.userData.neonAura.material.color.setHex((red << 16) | (green << 8) | blue);
        mesh.userData.neonAura.material.needsUpdate = true;
      }
      const overlay = mesh.userData.studsOverlay;
      if (overlay?.material?.color) overlay.material.color.copy(mesh.material.color);
    });
  }

  addStudsOverlay(mesh) {
    if (!this.studsTexture || mesh.userData.studsOverlay) return;

    const geometry = mesh.geometry.clone();
    this.configureStudsUVs(geometry, mesh.userData.studsMapping);

    const texture = this.studsTexture.clone();
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;

    const overlay = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        map: texture,
        color: mesh.material?.color || 0xffffff,
        transparent: true,
        alphaTest: 0.01,
        depthWrite: false,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.FrontSide
      })
    );
    overlay.name = `${mesh.name || "Surface"}_StudsOverlay`;
    overlay.position.copy(mesh.position);
    overlay.quaternion.copy(mesh.quaternion);
    overlay.scale.copy(mesh.scale);
    overlay.castShadow = false;
    overlay.receiveShadow = false;
    overlay.renderOrder = 2;
    overlay.visible = !this.simpleParts;
    this.scene.add(overlay);
    mesh.userData.studsOverlay = overlay;
  }

  configureSurfaceFaceGroups(geometry, surfaces, entries) {
    const faceSurfaceValues = [
      Number(surfaces?.right) || 0,
      Number(surfaces?.left) || 0,
      Number(surfaces?.top) || 0,
      Number(surfaces?.bottom) || 0,
      Number(surfaces?.front) || 0,
      Number(surfaces?.back) || 0
    ];
    const originalGroups = geometry.groups.slice();
    geometry.clearGroups();
    originalGroups.forEach((group, faceIndex) => {
      const surfaceIndex = entries.findIndex(
        ({ value }) => value === faceSurfaceValues[faceIndex]
      );
      // Keep the opaque part face underneath the texture. Surface images
      // contain transparent pixels, so assigning them as the only material
      // would make those pixels reveal the scene instead of the part.
      geometry.addGroup(group.start, group.count, 0);
      if (surfaceIndex >= 0) {
        geometry.addGroup(group.start, group.count, surfaceIndex + 1);
      }
    });
  }

  configureStudsUVs(geometry, mapping) {
    const uv = geometry.getAttribute("uv");
    if (!uv || !mapping) return;

    if (mapping.type === "plane") {
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * mapping.repeat[0], uv.getY(i) * mapping.repeat[1]);
      }
    } else if (mapping.type === "box") {
      const [width, height, depth] = mapping.dimensions;
      const tileSize = mapping.tileSize || STUDS_TILE_SIZE;
      const faceRepeats = [
        [depth / tileSize, height / tileSize],
        [depth / tileSize, height / tileSize],
        [width / tileSize, depth / tileSize],
        [width / tileSize, depth / tileSize],
        [width / tileSize, height / tileSize],
        [width / tileSize, height / tileSize]
      ];

      for (let face = 0; face < faceRepeats.length; face++) {
        const [repeatU, repeatV] = faceRepeats[face];
        for (let vertex = 0; vertex < 4; vertex++) {
          const index = face * 4 + vertex;
          uv.setXY(index, uv.getX(index) * repeatU, uv.getY(index) * repeatV);
        }
      }
    }

    uv.needsUpdate = true;
  }

  addMeshCollider(mesh, type = "solid", colliderOptions = null) {
    mesh.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(mesh);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    return this.addBoxCollider(center, size, type, mesh, colliderOptions);
  }

  addBoxCollider(center, size, type = "solid", mesh = null, colliderOptions = null) {
    const halfSize = size.clone().multiplyScalar(0.5);
    const min = center.clone().sub(halfSize);
    const max = center.clone().add(halfSize);
    const collider = {
      center: center.clone(),
      size: size.clone(),
      min,
      max,
      type,
      mesh,
      gridKeys: new Set(),
      ...(colliderOptions || {})
    };
    this.colliders.push(collider);
    this.indexCollider(collider);
    return collider;
  }

  getCollisionCellKey(cellX, cellZ) {
    return `${cellX},${cellZ}`;
  }

  indexCollider(collider) {
    const cellSize = this.collisionCellSize;
    const minCellX = Math.floor(collider.min.x / cellSize);
    const maxCellX = Math.floor(collider.max.x / cellSize);
    const minCellZ = Math.floor(collider.min.z / cellSize);
    const maxCellZ = Math.floor(collider.max.z / cellSize);

    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const key = this.getCollisionCellKey(cellX, cellZ);
        let cell = this.collisionGrid.get(key);
        if (!cell) {
          cell = [];
          this.collisionGrid.set(key, cell);
        }
        cell.push(collider);
        collider.gridKeys?.add(key);
      }
    }
  }

  removeColliderFromIndex(collider) {
    if (!collider?.gridKeys) return;
    collider.gridKeys.forEach((key) => {
      const cell = this.collisionGrid.get(key);
      if (!cell) return;
      const next = cell.filter((entry) => entry !== collider);
      if (next.length > 0) this.collisionGrid.set(key, next);
      else this.collisionGrid.delete(key);
    });
    collider.gridKeys.clear();
  }

  getNearbyColliders(position, radius = 0) {
    if (!position) return [];

    const cellSize = this.collisionCellSize;
    const minCellX = Math.floor((position.x - radius) / cellSize);
    const maxCellX = Math.floor((position.x + radius) / cellSize);
    const minCellZ = Math.floor((position.z - radius) / cellSize);
    const maxCellZ = Math.floor((position.z + radius) / cellSize);
    const nearby = [];
    const seen = new Set();

    if (this.collisionGrid.size > 0) {
      for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
        for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
          const cell = this.collisionGrid.get(this.getCollisionCellKey(cellX, cellZ));
          if (!cell) continue;

          for (const collider of cell) {
            // Dynamic colliders are indexed at their spawn position. They
            // are added below from the live PhysicsBody transform instead.
            if (collider.body) continue;
            if (collider.disabled) continue;
            if (seen.has(collider)) continue;
            seen.add(collider);
            nearby.push(collider);
          }
        }
      }
    }

    if (this.physicsBodies) {
      for (const body of this.physicsBodies) {
        if (
          !body.collider ||
          !body.canCollide ||
          body.collider.disabled ||
          seen.has(body.collider)
        ) continue;
        const dist = body.position.distanceTo(position);
        if (dist <= radius + body.boundingRadius) {
          seen.add(body.collider);
          nearby.push(body.collider);
        }
      }
    }

    return nearby;
  }
}

export class PhysicsBody {
  constructor({
    mesh,
    position,
    quaternion,
    size,
    shape = 1,
    canCollide = true
  }) {
    this.mesh = mesh;
    this.position = position.clone();
    this.quaternion = quaternion.clone();
    this.size = size.clone();
    this.shape = shape;
    this.canCollide = canCollide;
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.angularVelocity = new THREE.Vector3(0, 0, 0);
    this.isGrounded = false;
    this.isSleeping = false;
    this.sleepTimer = 0;

    const volume = Math.max(0.01, this.size.x * this.size.y * this.size.z);
    this.mass = Math.max(0.3, volume * 0.75);
    this.invMass = 1 / this.mass;

    const sx = this.size.x, sy = this.size.y, sz = this.size.z;
    this.inertia = new THREE.Vector3(
      (1 / 12) * this.mass * (sy * sy + sz * sz),
      (1 / 12) * this.mass * (sx * sx + sz * sz),
      (1 / 12) * this.mass * (sx * sx + sy * sy)
    );
    this.invInertia = new THREE.Vector3(
      1 / Math.max(0.01, this.inertia.x),
      1 / Math.max(0.01, this.inertia.y),
      1 / Math.max(0.01, this.inertia.z)
    );

    this.boundingRadius = this.size.length() * 0.5;
    this.collider = null;
    this.backend = null;
    this.rotation = new Array(9);
    this.updateRotationMatrix();
  }

  wake() {
    this.isSleeping = false;
    this.sleepTimer = 0;
    this.backend?.wake(this);
  }

  applyInvInertia(vec) {
    const invQ = this.quaternion.clone().invert();
    const v = vec.clone().applyQuaternion(invQ);
    v.x *= this.invInertia.x;
    v.y *= this.invInertia.y;
    v.z *= this.invInertia.z;
    return v.applyQuaternion(this.quaternion);
  }

  updateRotationMatrix() {
    const rotMat = new THREE.Matrix4().makeRotationFromQuaternion(this.quaternion);
    const e = rotMat.elements;
    this.rotation[0] = e[0]; this.rotation[1] = e[4]; this.rotation[2] = e[8];
    this.rotation[3] = e[1]; this.rotation[4] = e[5]; this.rotation[5] = e[9];
    this.rotation[6] = e[2]; this.rotation[7] = e[6]; this.rotation[8] = e[10];
  }

  getVertices() {
    const hx = this.size.x * 0.5;
    const hy = this.size.y * 0.5;
    const hz = this.size.z * 0.5;

    if (this.shape === 0) {
      const r = Math.min(hx, hy, hz);
      const pts = [
        new THREE.Vector3(0, -r, 0),
        new THREE.Vector3(0, r, 0),
        new THREE.Vector3(-r, 0, 0),
        new THREE.Vector3(r, 0, 0),
        new THREE.Vector3(0, 0, -r),
        new THREE.Vector3(0, 0, r)
      ];
      return pts.map((v) => v.applyQuaternion(this.quaternion).add(this.position));
    }

    if (this.shape === 2) {
      const rad = hy;
      const hl = hx;
      const pts = [];
      const segments = 8;
      for (let i = 0; i < segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        const cy = Math.cos(theta) * rad;
        const cz = Math.sin(theta) * rad;
        pts.push(new THREE.Vector3(-hl, cy, cz));
        pts.push(new THREE.Vector3(hl, cy, cz));
      }
      return pts.map((v) => v.applyQuaternion(this.quaternion).add(this.position));
    }

    const verts = [
      new THREE.Vector3(-hx, -hy, -hz),
      new THREE.Vector3(hx, -hy, -hz),
      new THREE.Vector3(-hx, hy, -hz),
      new THREE.Vector3(hx, hy, -hz),
      new THREE.Vector3(-hx, -hy, hz),
      new THREE.Vector3(hx, -hy, hz),
      new THREE.Vector3(-hx, hy, hz),
      new THREE.Vector3(hx, hy, hz)
    ];
    return verts.map((v) => v.applyQuaternion(this.quaternion).add(this.position));
  }

  getBoxVertices() {
    return this.getVertices();
  }
}
