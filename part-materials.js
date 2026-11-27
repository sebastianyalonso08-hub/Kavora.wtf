import * as THREE from "https://esm.sh/three@0.160.0";

// These are the material texture files that are actually shipped with the
// project. Roblox materials without a dedicated texture keep their normal
// solid-color rendering, while aliases reuse the closest available map.
export const PART_MATERIALS = Object.freeze([
  "Plastic",
  "Wood",
  "Slate",
  "Concrete",
  "CorrodedMetal",
  "DiamondPlate",
  "Foil",
  "Grass",
  "Ice",
  "Brick",
  "Granite",
  "Marble",
  "Sand",
  "Fabric",
  "SmoothPlastic",
  "Metal",
  "WoodPlanks",
  "Cobblestone",
  "Pebble",
  "Neon",
  "Glass"
]);

const MATERIAL_TEXTURE_KEYS = Object.freeze({
  Plastic: "plastic",
  Wood: "wood",
  Slate: "slate",
  Concrete: "concrete",
  CorrodedMetal: "rust",
  DiamondPlate: "diamondplate",
  Foil: "aluminium",
  Grass: "grass",
  Ice: "ice",
  Brick: "brick",
  Granite: "granite",
  Marble: "marble",
  Sand: "sand",
  Fabric: "fabric",
  SmoothPlastic: "plastic",
  Metal: "metal",
  WoodPlanks: "woodplanks",
  Cobblestone: "cobblestone",
  Pebble: "pebble",
  // These materials do not have a matching diffuse file in the shipped set.
  Neon: null,
  Glass: "glass"
});

const MATERIAL_NORMAL_KEYS = Object.freeze({
  Brick: "brick",
  Cobblestone: "cobblestone",
  Concrete: "concrete",
  CorrodedMetal: "rust",
  DiamondPlate: "diamond-plate",
  Fabric: "fabric",
  Granite: "granite",
  Grass: "grass",
  Ice: "ice",
  Marble: "marble",
  Metal: "metal",
  Rust: "rust",
  Sand: "sand",
  Slate: "slate",
  Wood: "wood",
  WoodPlanks: "woodplanks"
});

const MATERIAL_NUMERIC_NAMES = Object.freeze({
  256: "Plastic",
  272: "SmoothPlastic",
  288: "Neon",
  512: "Wood",
  528: "WoodPlanks",
  784: "Marble",
  800: "Slate",
  816: "Concrete",
  832: "Granite",
  848: "Brick",
  864: "Pebble",
  880: "Cobblestone",
  1024: "CorrodedMetal",
  1040: "DiamondPlate",
  1056: "Foil",
  1072: "Metal",
  1088: "Rust",
  1280: "Grass",
  1296: "Sand",
  1312: "Fabric",
  1536: "Ice",
  1568: "Glass"
});

let materialTexturesPromise;

export function normalizePartMaterial(value, fallback = "Plastic") {
  if (value && typeof value === "object") {
    value = value.Name ?? value.name ?? value.Value ?? value.value;
  }
  if (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value.trim()))) {
    const num = Number(value);
    if (MATERIAL_NUMERIC_NAMES[num]) return MATERIAL_NUMERIC_NAMES[num];
  }
  const raw = String(value ?? "").trim().split(".").at(-1).replace(/[\s_\-]+/g, "").toLowerCase();
  if (!raw) return fallback;
  const match = PART_MATERIALS.find((m) => m.toLowerCase() === raw);
  if (match) return match;
  if (raw === "corrodedmetal" || raw === "rust" || raw === "rusty") return "CorrodedMetal";
  if (raw === "diamondplate" || raw === "diamond") return "DiamondPlate";
  if (raw === "smoothplastic" || raw === "smooth") return "SmoothPlastic";
  if (raw === "woodplanks" || raw === "planks") return "WoodPlanks";
  if (raw === "foil" || raw === "aluminium" || raw === "aluminum") return "Foil";
  if (raw === "cobblestone" || raw === "cobble") return "Cobblestone";
  return fallback;
}

export function getPartMaterialTextureKey(materialName) {
  return MATERIAL_TEXTURE_KEYS[normalizePartMaterial(materialName)] || null;
}

export function getPartMaterialNormalKey(materialName) {
  const normalized = normalizePartMaterial(materialName);
  const textureKey = getPartMaterialTextureKey(normalized);
  return MATERIAL_NORMAL_KEYS[normalized] || MATERIAL_NORMAL_KEYS[textureKey] || null;
}

export async function loadPartMaterialTextures() {
  materialTexturesPromise ||= (async () => {
    const textureLoader = new THREE.TextureLoader();
    const diffuseEntries = [...new Set(
      Object.values(MATERIAL_TEXTURE_KEYS).filter(Boolean)
    )].map((key) => [
      key,
      `roblox-part-textures/diffuse/${key}.png`
    ]);
    const normalKeys = [...new Set(Object.values(MATERIAL_NORMAL_KEYS).filter(Boolean))];
    const normalEntries = normalKeys.map((key) => [
      key,
      `roblox-part-textures/normal-maps/${key}.${key === "concrete" ? "jpeg" : "png"}`
    ]);

    const load = ([key, path], isNormal = false) => new Promise((resolve) => {
      textureLoader.load(
        path,
        (texture) => {
          texture.colorSpace = isNormal ? THREE.NoColorSpace : THREE.SRGBColorSpace;
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          resolve([key, texture]);
        },
        undefined,
        () => resolve([key, null])
      );
    });

    const [diffuseResults, normalResults] = await Promise.all([
      Promise.all(diffuseEntries.map((entry) => load(entry))),
      Promise.all(normalEntries.map((entry) => load(entry, true)))
    ]);
    return {
      diffuse: new Map(diffuseResults.filter(([, texture]) => texture)),
      normal: new Map(normalResults.filter(([, texture]) => texture))
    };
  })();
  return materialTexturesPromise;
}

function cloneTexture(sourceTexture, dimensions = null) {
  if (!sourceTexture) return null;
  const texture = sourceTexture.clone();
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (dimensions) {
    const [width, height, depth] = dimensions.map((value) => Math.max(1, Number(value) || 1));
    texture.repeat.set(Math.max(width, depth) / 4, Math.max(height, depth) / 4);
  }
  texture.needsUpdate = true;
  return texture;
}

export function applyPartMaterial(material, materialName, textures, dimensions = null) {
  if (!material) return;
  const normalized = normalizePartMaterial(materialName);
  material.userData.partMaterial = normalized;
  material.map?.dispose?.();
  material.normalMap?.dispose?.();
  material.map = null;
  material.normalMap = null;

  const textureKey = getPartMaterialTextureKey(normalized);
  const normalKey = getPartMaterialNormalKey(normalized);
  material.map = cloneTexture(textures?.diffuse?.get(textureKey), dimensions);
  material.normalMap = cloneTexture(textures?.normal?.get(normalKey), dimensions);
  if (material.map) {
    // Keep material textures in the same color pipeline as BrickColor RGB
    // values. Explicitly setting this after cloning also covers browsers that
    // do not preserve the source texture's color space on clone().
    material.map.colorSpace = THREE.SRGBColorSpace;
    material.map.needsUpdate = true;
  }
  if (material.normalMap) {
    material.normalMap.colorSpace = THREE.NoColorSpace;
    material.normalMap.needsUpdate = true;
  }
  material.normalScale?.set(0.35, 0.35);
  material.toneMapped = normalized !== "Neon";

  if (normalized === "Neon") {
    syncPartMaterialColor(material);
    material.emissiveIntensity = 1.8;
    material.roughness = 0.2;
    material.metalness = 0;
  } else if (normalized === "Glass") {
    material.emissive?.setHex(0x0a0f18);
    material.emissiveIntensity = 0.08;
    material.roughness = 0.08;
    material.metalness = 0;
  } else if (normalized === "Metal" || normalized === "DiamondPlate" || normalized === "Foil") {
    material.emissive?.setHex(0x000000);
    material.emissiveIntensity = 0;
    material.roughness = 0.38;
    material.metalness = 0.5;
  } else {
    material.emissive?.setHex(0x000000);
    material.emissiveIntensity = 0;
    material.roughness = normalized === "SmoothPlastic" ? 0.4 : 0.58;
    material.metalness = 0;
  }
  material.needsUpdate = true;
}

export function syncPartMaterialColor(material) {
  if (material?.userData?.partMaterial !== "Neon" || !material.emissive) return;
  material.emissive.copy(material.color).multiplyScalar(1.15);
}

function createNeonAuraGeometry(sourceGeometry) {
  const geometry = sourceGeometry.clone();
  geometry.clearGroups();
  const position = geometry.getAttribute("position");
  geometry.addGroup(0, geometry.index ? geometry.index.count : position.count, 0);
  return geometry;
}

function createNeonAuraMaterial(color) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide,
    toneMapped: false
  });
}

export function disposeNeonAura(object) {
  const aura = object?.userData?.neonAura;
  if (!aura) return;
  aura.parent?.remove(aura);
  aura.geometry?.dispose?.();
  aura.material?.dispose?.();
  delete object.userData.neonAura;
}

// A local expanded shell gives Neon a colored aura without applying a
// full-screen bloom pass to the entire scene.
export function updateNeonAura(object, materialName, transparency = 0) {
  if (!object?.geometry) return;
  const material = Array.isArray(object.material)
    ? object.material[0]
    : object.material;
  const enabled = normalizePartMaterial(materialName) === "Neon";
  if (!enabled) {
    disposeNeonAura(object);
    return;
  }

  let aura = object.userData.neonAura;
  if (!aura) {
    aura = new THREE.Mesh(
      createNeonAuraGeometry(object.geometry),
      createNeonAuraMaterial(material?.color || 0xffffff)
    );
    aura.name = `${object.name || "Part"}_NeonAura`;
    aura.scale.setScalar(1.075);
    aura.renderOrder = 1;
    aura.castShadow = false;
    aura.receiveShadow = false;
    object.add(aura);
    object.userData.neonAura = aura;
  }
  aura.material.color.copy(material?.color || new THREE.Color(0xffffff));
  aura.material.opacity = 0.12 * (1 - THREE.MathUtils.clamp(Number(transparency) || 0, 0, 1));
  aura.visible = object.visible && aura.material.opacity > 0;
  aura.material.needsUpdate = true;
}

export function updateNeonInstanceAura(
  object,
  matrices,
  materialName,
  color,
  visible = true
) {
  if (!object?.geometry || !object.isInstancedMesh) return;
  const enabled = normalizePartMaterial(materialName) === "Neon";
  if (!enabled) {
    disposeNeonAura(object);
    return;
  }

  let aura = object.userData.neonAura;
  if (!aura) {
    aura = new THREE.InstancedMesh(
      createNeonAuraGeometry(object.geometry),
      createNeonAuraMaterial(color || 0xffffff),
      matrices.length
    );
    aura.name = `${object.name || "Parts"}_NeonAura`;
    aura.renderOrder = 1;
    aura.castShadow = false;
    aura.receiveShadow = false;
    object.parent?.add(aura);
    object.userData.neonAura = aura;
  }
  matrices.forEach((matrix, index) => aura.setMatrixAt(index, matrix));
  aura.count = Math.min(matrices.length, Number(object.count) || matrices.length);
  aura.visible = Boolean(visible) && aura.count > 0;
  aura.material.color.copy(color || new THREE.Color(0xffffff));
  aura.material.needsUpdate = true;
  aura.instanceMatrix.needsUpdate = true;
}
