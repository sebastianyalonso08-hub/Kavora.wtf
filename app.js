/**
 * Small movement-engine preview:
 * a camera, one player, and a handful of solid collision boxes.
 */
import * as THREE from "https://esm.sh/three@0.160.0";
import {
  R6Rig,
  parseObjGeometries,
  getAnimationPose,
  AnimationPriority
} from "./r6-rig.js";
import { parseRbxmxAnimation } from "./rbxmx-parser.js";
import { World } from "./world.js";
import { PlayerController } from "./player-controller.js";
import { CameraController } from "./camera-controller.js";
import { SoundManager } from "./sound-manager.js";
import {
  FACE_ITEMS_BY_ID,
  WORN_FACE_STORAGE_KEY,
  getWornFaceId,
  isCustomFaceId,
  loadFaceImage,
  registerFaceItem
} from "./avatar-catalog.js";
import {
  getAccessoryAttachmentData,
  getHeadAttachmentPosition
} from "./accessory-attachment-data.js";
import {
  configureRetroRenderer,
  configureRetroScene,
  createRetroLights,
  createRetroComposer,
  configureRetroAmbientOcclusion,
  softenRetroSkybox
} from "./retro-lighting.js";

const BODY_COLOR_STORAGE_KEY = "world-hq-body-colors";
const SIMPLE_PARTS_STORAGE_KEY = "world-hq-simple-parts";
const PAL_HAIR_ITEM_ID = "pal-hair";
const PAL_HAIR_WEAR_STORAGE_KEY = "world-hq-pal-hair-wearing";
const WORN_ACCESSORY_STORAGE_KEY = "world-hq-worn-accessory";
const WORN_HAIR_STORAGE_KEY = "world-hq-worn-hair";
const WORN_FACE_ACCESSORY_STORAGE_KEY = "world-hq-worn-face-accessory";
const WORN_SHIRT_STORAGE_KEY = "world-hq-worn-shirt";
const WORN_PANTS_STORAGE_KEY = "world-hq-worn-pants";
const CHAT_ENABLED_STORAGE_KEY = "world-hq-chat-enabled";
const NON_PAL_HAIR_VERTICAL_OFFSET = 0.12;
let gameAvatarHydrationPromise = null;

function hydrateGameAvatarLoadout() {
  if (gameAvatarHydrationPromise) return gameAvatarHydrationPromise;
  gameAvatarHydrationPromise = Promise.all([
    fetch("/api/catalog/faces", { cache: "no-store" }),
    fetch("/api/catalog/shirts", { cache: "no-store" }),
    fetch("/api/avatar/loadout", { cache: "no-store" })
  ]).then(async ([facesResponse, shirtsResponse, loadoutResponse]) => {
    if (facesResponse.ok) {
      const facesData = await facesResponse.json();
      (Array.isArray(facesData.faces) ? facesData.faces : []).forEach((face) => {
        registerFaceItem(face);
      });
    }
    if (shirtsResponse.ok) {
      const shirtsData = await shirtsResponse.json();
      (Array.isArray(shirtsData.shirts) ? shirtsData.shirts : []).forEach((shirt) => {
        if (shirt?.id && shirt?.texture) {
          GAME_CLOTHING[shirt.id] = {
            type: "shirt",
            texture: shirt.texture
          };
        }
      });
    }
    if (!loadoutResponse.ok) return;
    const loadoutData = await loadoutResponse.json();
    const loadout = loadoutData?.loadout;
    if (!loadoutData?.signedIn || !loadout) return;
    try {
      localStorage.setItem(WORN_FACE_STORAGE_KEY, loadout.face || "");
      localStorage.setItem(WORN_HAIR_STORAGE_KEY, loadout.hair || "");
      localStorage.setItem(WORN_FACE_ACCESSORY_STORAGE_KEY, loadout.faceAccessory || "");
      localStorage.setItem(WORN_ACCESSORY_STORAGE_KEY, loadout.faceAccessory || "");
      localStorage.setItem(WORN_SHIRT_STORAGE_KEY, loadout.shirt || "");
      localStorage.setItem(WORN_PANTS_STORAGE_KEY, loadout.pants || "");
      localStorage.setItem(BODY_COLOR_STORAGE_KEY, JSON.stringify(loadout.bodyColors || {}));
    } catch {
      // Keep the local/offline equipment when browser storage is unavailable.
    }
  }).catch(() => {
    // The game can still load the local avatar if the persistence API is unavailable.
  });
  return gameAvatarHydrationPromise;
}

function readChatEnabledPreference() {
  try {
    return window.localStorage.getItem(CHAT_ENABLED_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}
const GAME_ACCESSORIES = {
  "pal-hair": {
    mesh: "uploads/pal-hair.mesh",
    texture: "uploads/pal-hair-texture.png",
    slot: "hair"
  },
  "true-blue-hair": {
    mesh: "uploads/true-blue-hair.mesh",
    texture: "uploads/true-blue-hair-texture.png",
    slot: "hair"
  },
  "blonde-spiked-hair": {
    mesh: "uploads/blonde-spiked-hair.mesh",
    texture: "uploads/blonde-spiked-hair-texture.png",
    wearScale: 0.29,
    slot: "hair"
  },
  "brown-charmer-hair": {
    mesh: "uploads/brown-charmer-hair.mesh",
    texture: "uploads/brown-charmer-hair-texture.png",
    wearScale: 0.54,
    slot: "hair"
  },
  "beautiful-brown-hair": {
    mesh: "uploads/beautiful-brown-hair.mesh",
    texture: "uploads/beautiful-brown-hair-texture.png",
    wearScale: 0.5313,
    attachmentTargetOffset: [0.12, 0, 0],
    slot: "hair"
  },
  "lovely-blonde-locks": {
    mesh: "uploads/lovely-blonde-locks.mesh",
    texture: "uploads/lovely-blonde-locks-texture.png",
    wearScale: 0.4452,
    verticalOffset: -0.71,
    slot: "hair"
  },
  "straight-brunette-hair": {
    mesh: "uploads/straight-brunette-hair.mesh",
    texture: "uploads/straight-brunette-hair-texture.png",
    wearScale: 0.49,
    verticalOffset: -0.53,
    slot: "hair"
  },
  "crazy-game-dev-hair": {
    mesh: "uploads/crazy-game-dev-hair.mesh",
    texture: "uploads/crazy-game-dev-hair-texture.png",
    wearScale: 0.49,
    slot: "hair"
  },
  "red-whoosh-with-headphones": {
    mesh: "uploads/red-whoosh-with-headphones.mesh",
    texture: "uploads/red-whoosh-with-headphones-texture.png",
    wearScale: 0.396,
    verticalOffset: -0.03,
    attachmentTargetOffset: [0, 0, 0.15],
    slot: "hair"
  },
  "eye-poppers": {
    mesh: "uploads/catalog/eye-poppers.mesh",
    texture: "uploads/catalog/eye-poppers-texture.png",
    wearScale: 0.483,
    verticalOffset: 0,
    attachmentPosition: [3.93629307e-9, -0.300000191, -0.40027231],
    preserveOrigin: true,
    slot: "face"
  },
  "blue-paintball-mask": {
    mesh: "uploads/catalog/paintball-mask.mesh",
    texture: "uploads/catalog/blue-paintball-mask-texture.png",
    wearScale: 0.65,
    verticalOffset: 0,
    attachmentMount: "HatAttachment",
    attachmentPosition: [8.65838956e-9, 0.5, -0.000272244215],
    preserveOrigin: true,
    slot: "face"
  },
  "red-paintball-mask": {
    mesh: "uploads/catalog/paintball-mask.mesh",
    texture: "uploads/catalog/red-paintball-mask-texture.png",
    wearScale: 0.65,
    verticalOffset: 0,
    attachmentMount: "HatAttachment",
    attachmentPosition: [8.65838956e-9, 0.5, -0.000272244215],
    preserveOrigin: true,
    slot: "face"
  },
  "bandit": {
    mesh: "uploads/catalog/bandit.mesh",
    texture: "uploads/catalog/bandit-texture.png",
    wearScale: 0.469,
    verticalOffset: 0,
    attachmentPosition: [3.93629307e-9, 0.300000191, -0.600272298],
    preserveOrigin: true,
    slot: "face"
  },
  "surgeons-mask": {
    mesh: "uploads/catalog/surgeons-mask.mesh",
    texture: "uploads/catalog/surgeons-mask-texture.png",
    wearScale: 0.495,
    verticalOffset: 0,
    attachmentPosition: [3.93538357e-9, 0.230000019, -0.580272317],
    preserveOrigin: true,
    slot: "face"
  },
  "mouse-nose": {
    mesh: "uploads/catalog/mouse-nose.mesh",
    texture: "uploads/catalog/mouse-nose-texture.png",
    wearScale: 0.465,
    verticalOffset: 0,
    attachmentPosition: [3.93538357e-9, 0.0999999046, 0.199727714],
    preserveOrigin: true,
    slot: "face"
  },
  "master-of-disguise-mustache": {
    mesh: "uploads/catalog/master-of-disguise-mustache.mesh",
    texture: "uploads/catalog/master-of-disguise-mustache-texture.png",
    wearScale: 0.488,
    verticalOffset: 0,
    attachmentPosition: [0, 0.0199999996, -0.0299999993],
    preserveOrigin: true,
    slot: "face"
  },
  "funny-disguise": {
    mesh: "uploads/catalog/funny-disguise.mesh",
    texture: "uploads/catalog/funny-disguise-texture.png",
    wearScale: 0.462,
    verticalOffset: 0,
    attachmentPosition: [3.93538357e-9, -0.28000021, -0.300272286],
    preserveOrigin: true,
    slot: "face"
  },
};
const GAME_CLOTHING = {
  "shirt-144076358": {
    type: "shirt",
    texture: "uploads/catalog/blue-and-black-motorcycle-shirt-texture.png"
  },
  "shirt-382538059": {
    type: "shirt",
    texture: "uploads/catalog/green-jersey-texture.png"
  },
  "shirt-382538295": {
    type: "shirt",
    texture: "uploads/catalog/guitar-tee-black-jacket-texture.png"
  },
  "shirt-398635081": {
    type: "shirt",
    texture: "uploads/catalog/blue-plaid-shirt-texture.png"
  },
  "shirt-6606957613": {
    type: "shirt",
    texture: "uploads/catalog/roblox-jacket-texture.png"
  },
  "shirt-duck": {
    type: "shirt",
    texture: "uploads/12194571948.png"
  },
  "pants-144076760": {
    type: "pants",
    texture: "uploads/catalog/dark-green-jeans-texture.png"
  },
  "pants-382538503": {
    type: "pants",
    texture: "uploads/catalog/black-jeans-sneakers-texture.png"
  },
  "pants-129458426": {
    type: "pants",
    texture: "uploads/catalog/jeans-texture.png"
  }
};
const DEFAULT_GRAPHICS_QUALITY = 5;
const GRAPHICS_QUALITY_PROFILES = {
  1: { renderDistance: 64, shadowMapSize: 256, shadowType: THREE.BasicShadowMap, shadowFrustum: 52, shadowFar: 78 },
  2: { renderDistance: 112, shadowMapSize: 512, shadowType: THREE.PCFShadowMap, shadowFrustum: 68, shadowFar: 104 },
  3: { renderDistance: 176, shadowMapSize: 1024, shadowType: THREE.PCFShadowMap, shadowFrustum: 86, shadowFar: 140 },
  4: { renderDistance: 272, shadowMapSize: 1024, shadowType: THREE.PCFSoftShadowMap, shadowFrustum: 106, shadowFar: 184 },
  5: { renderDistance: Infinity, shadowMapSize: 2048, shadowType: THREE.PCFSoftShadowMap, shadowFrustum: 120, shadowFar: 240 }
};
const BODY_PART_NAMES = [
  "Head",
  "Torso",
  "Left Arm",
  "Right Arm",
  "Left Leg",
  "Right Leg"
];
const DEFAULT_BODY_COLORS = {
  "Head": "Bright yellow",
  "Torso": "Bright blue",
  "Left Arm": "Bright yellow",
  "Right Arm": "Bright yellow",
  "Left Leg": "Br. yellowish green",
  "Right Leg": "Br. yellowish green"
};
const CHAT_MAX_LENGTH = 200;
const CHAT_MAX_BUBBLES = 3;
const CHAT_BUBBLE_VISIBLE_MS = 6000;
const CHAT_BUBBLE_FADE_MS = 1400;

function wrapChatText(context, text, maxWidth, maxLines = 3) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";

  words.forEach((word) => {
    const nextLine = line ? `${line} ${word}` : word;
    if (context.measureText(nextLine).width <= maxWidth || !line) {
      line = nextLine;
      return;
    }
    lines.push(line);
    line = word;
  });
  if (line) lines.push(line);

  if (lines.length > maxLines) {
    lines.length = maxLines;
    let lastLine = lines[maxLines - 1];
    while (context.measureText(`${lastLine}…`).width > maxWidth && lastLine.length > 1) {
      lastLine = lastLine.slice(0, -1);
    }
    lines[maxLines - 1] = `${lastLine}…`;
  }
  return lines.length ? lines : [""];
}

function createChatBubble(text) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;

  const fontSize = 36;
  const paddingX = 24;
  const paddingY = 16;
  const maxTextWidth = 330;
  context.font = `700 ${fontSize}px "Source Sans Pro", sans-serif`;
  const lines = wrapChatText(context, String(text).slice(0, CHAT_MAX_LENGTH), maxTextWidth);
  const textWidth = Math.max(...lines.map((line) => context.measureText(line).width), 1);
  const lineHeight = 42;
  const bubbleWidth = Math.ceil(textWidth + paddingX * 2);
  const bubbleHeight = Math.ceil(lines.length * lineHeight + paddingY * 2 + 12);
  canvas.width = bubbleWidth;
  canvas.height = bubbleHeight;

  context.font = `700 ${fontSize}px "Source Sans Pro", sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "rgba(255, 255, 255, 0.96)";
  context.strokeStyle = "rgba(20, 25, 32, 0.82)";
  context.lineWidth = 4;
  const radius = 14;
  const left = 2;
  const top = 2;
  const width = bubbleWidth - 4;
  const height = bubbleHeight - 14;
  context.beginPath();
  context.moveTo(left + radius, top);
  context.lineTo(left + width - radius, top);
  context.quadraticCurveTo(left + width, top, left + width, top + radius);
  context.lineTo(left + width, top + height - radius);
  context.quadraticCurveTo(left + width, top + height, left + width - radius, top + height);
  context.lineTo(left + width / 2 + 10, top + height);
  context.lineTo(left + width / 2, bubbleHeight - 2);
  context.lineTo(left + width / 2 - 10, top + height);
  context.lineTo(left + radius, top + height);
  context.quadraticCurveTo(left, top + height, left, top + height - radius);
  context.lineTo(left, top + radius);
  context.quadraticCurveTo(left, top, left + radius, top);
  context.closePath();
  context.fill();
  context.stroke();

  context.fillStyle = "#111111";
  const firstBaseline = (bubbleHeight - 12 - (lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => {
    context.fillText(line, bubbleWidth / 2, firstBaseline + index * lineHeight);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false
  });
  const sprite = new THREE.Sprite(material);
  sprite.name = "ChatBubble";
  sprite.scale.set(bubbleWidth * 0.009, bubbleHeight * 0.009, 1);
  sprite.renderOrder = 25;
  return sprite;
}

function disposeChatBubble(bubble) {
  if (!bubble) return;
  bubble.sprite?.parent?.remove(bubble.sprite);
  bubble.sprite?.material?.map?.dispose();
  bubble.sprite?.material?.dispose();
}

function addChatBubble(stack, scene, text) {
  const sprite = createChatBubble(text);
  if (!sprite) return;
  while (stack.length >= CHAT_MAX_BUBBLES) {
    disposeChatBubble(stack.shift());
  }
  scene.add(sprite);
  stack.push({ sprite, createdAt: performance.now() });
}

function updateChatBubbleStack(stack, getAnchor) {
  const now = performance.now();
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const bubble = stack[index];
    const age = now - bubble.createdAt;
    if (age >= CHAT_BUBBLE_VISIBLE_MS + CHAT_BUBBLE_FADE_MS) {
      disposeChatBubble(bubble);
      stack.splice(index, 1);
      continue;
    }

    const fadeProgress = age <= CHAT_BUBBLE_VISIBLE_MS
      ? 0
      : (age - CHAT_BUBBLE_VISIBLE_MS) / CHAT_BUBBLE_FADE_MS;
    bubble.sprite.material.opacity = 1 - Math.min(1, fadeProgress);
    const anchor = getAnchor();
    if (!anchor) {
      bubble.sprite.visible = false;
      continue;
    }
    bubble.sprite.visible = true;
    anchor.y += 2.1 + (stack.length - index - 1) * 0.86;
    bubble.sprite.position.copy(anchor);
  }
}

function clearChatBubbleStack(stack) {
  while (stack.length) disposeChatBubble(stack.pop());
}

function setTopbarIconState(button, isActive) {
  const icon = button?.querySelector("img");
  if (!icon) return;
  const source = isActive ? icon.dataset.activeSrc : icon.dataset.defaultSrc;
  if (source && icon.getAttribute("src") !== source) {
    icon.setAttribute("src", source);
  }
}

function isGameRoute() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return path === "/play" ||
    path.startsWith("/play/") ||
    (path === "/studio" && window.__studioPlaytestActive === true);
}

function setGameSurfaceActive(isActive) {
  const homepage = document.getElementById("homepage-shell");
  const gameShell = document.getElementById("game-shell");
  const gameStylesheet = document.getElementById("game-stylesheet");

  homepage?.toggleAttribute("hidden", isActive);
  gameShell?.toggleAttribute("hidden", !isActive);
  if (gameStylesheet) gameStylesheet.disabled = !isActive;
  document.body.classList.toggle("game-active", isActive);
}

function getSavedSimpleParts() {
  try {
    return localStorage.getItem(SIMPLE_PARTS_STORAGE_KEY) === "true";
  } catch (error) {
    return false;
  }
}

function saveSimpleParts(enabled) {
  try {
    localStorage.setItem(SIMPLE_PARTS_STORAGE_KEY, String(Boolean(enabled)));
  } catch (error) {
    // Storage can be unavailable in a restricted browser context.
  }
}

function getSavedWornAccessoryIds() {
  const ids = { hair: null, face: null };
  try {
    const savedHair = localStorage.getItem(WORN_HAIR_STORAGE_KEY);
    const savedFace = localStorage.getItem(WORN_FACE_ACCESSORY_STORAGE_KEY);
    if (savedHair && GAME_ACCESSORIES[savedHair]?.slot === "hair") ids.hair = savedHair;
    if (savedFace && GAME_ACCESSORIES[savedFace]?.slot === "face") ids.face = savedFace;
    const legacy = localStorage.getItem(WORN_ACCESSORY_STORAGE_KEY);
    if (legacy && GAME_ACCESSORIES[legacy]) {
      if (GAME_ACCESSORIES[legacy].slot === "hair" && !ids.hair) ids.hair = legacy;
      if (GAME_ACCESSORIES[legacy].slot === "face" && !ids.face) ids.face = legacy;
    }
    if (!ids.hair && localStorage.getItem(PAL_HAIR_WEAR_STORAGE_KEY) === "true") {
      ids.hair = PAL_HAIR_ITEM_ID;
    }
    return ids;
  } catch (error) {
    return ids;
  }
}

function getSavedWornAccessoryId() {
  return getSavedWornAccessoryIds().face || getSavedWornAccessoryIds().hair;
}

function getSavedWornClothingIds() {
  const ids = { shirt: null, pants: null };
  try {
    const savedShirt = localStorage.getItem(WORN_SHIRT_STORAGE_KEY);
    const savedPants = localStorage.getItem(WORN_PANTS_STORAGE_KEY);
    if (savedShirt && GAME_CLOTHING[savedShirt]?.type === "shirt") {
      ids.shirt = savedShirt;
    }
    if (savedPants && GAME_CLOTHING[savedPants]?.type === "pants") {
      ids.pants = savedPants;
    }
  } catch (error) {
    // Storage can be unavailable in a restricted browser context.
  }
  return ids;
}

function parseRobloxMesh(meshText, centerGeometry = true) {
  const groups = [...meshText.matchAll(/\[([^\]]+)\]/g)]
    .map((match) => match[1].split(",").map(Number));
  if (groups.length < 3 || groups.some((group) => group.length !== 3)) {
    throw new Error("The Pal Hair mesh format is not supported.");
  }

  const positions = [];
  const normals = [];
  const uvs = [];
  for (let index = 0; index < groups.length; index += 3) {
    positions.push(...groups[index]);
    normals.push(...groups[index + 1]);
    uvs.push(groups[index + 2][0], 1 - groups[index + 2][1]);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  if (centerGeometry) {
    const center = geometry.boundingBox.getCenter(new THREE.Vector3());
    geometry.translate(-center.x, -center.y, -center.z);
  }
  return geometry;
}

const gameAccessoryAssetsPromises = new Map();
const gameClothingTexturePromises = new Map();

function loadGameAccessoryAssets(accessoryId) {
  const accessory = GAME_ACCESSORIES[accessoryId];
  if (!accessory) return Promise.reject(new Error("Unknown game accessory."));
  if (!gameAccessoryAssetsPromises.has(accessoryId)) {
    const assetsPromise = (async () => {
      const [meshResponse, texture] = await Promise.all([
        fetch(accessory.mesh),
        new Promise((resolve, reject) => {
          new THREE.TextureLoader().load(
            accessory.texture,
            (loadedTexture) => {
              loadedTexture.colorSpace = THREE.SRGBColorSpace;
              loadedTexture.flipY = false;
              loadedTexture.anisotropy = 4;
              resolve(loadedTexture);
            },
            undefined,
            reject
          );
        })
      ]);
      if (!meshResponse.ok) {
        throw new Error("The Pal Hair mesh could not be loaded.");
      }
      return {
        geometry: parseRobloxMesh(
          await meshResponse.text(),
          accessory.preserveOrigin !== true
        ),
        texture
      };
    })();
    gameAccessoryAssetsPromises.set(accessoryId, assetsPromise);
  }
  return gameAccessoryAssetsPromises.get(accessoryId);
}

function loadGameClothingTexture(clothingId) {
  const clothing = GAME_CLOTHING[clothingId];
  if (!clothing) return Promise.resolve(null);
  if (!gameClothingTexturePromises.has(clothingId)) {
    const texturePromise = new Promise((resolve, reject) => {
      new THREE.TextureLoader().load(
        clothing.texture,
        (loadedTexture) => {
          loadedTexture.colorSpace = THREE.SRGBColorSpace;
          loadedTexture.flipY = true;
          loadedTexture.anisotropy = 4;
          resolve(loadedTexture);
        },
        undefined,
        reject
      );
    }).catch((error) => {
      gameClothingTexturePromises.delete(clothingId);
      throw error;
    });
    gameClothingTexturePromises.set(clothingId, texturePromise);
  }
  return gameClothingTexturePromises.get(clothingId);
}

function disposeGameAccessory(accessory) {
  if (!accessory) return;
  accessory.parent?.remove(accessory);
  const disposedMaterials = new Set();
  accessory.traverse((object) => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];
    materials.forEach((material) => {
      if (disposedMaterials.has(material)) return;
      disposedMaterials.add(material);
      material.map?.dispose?.();
      material.dispose();
    });
  });
}

function createGamePalHairAttachment(
  assets,
  headMesh,
  wearScale = 0.49,
  verticalOffset = 0,
  accessoryId = null
) {
  const attachment = new THREE.Group();
  const accessoryConfig = accessoryId ? GAME_ACCESSORIES[accessoryId] : null;
  const attachmentData = getAccessoryAttachmentData({
    id: accessoryId,
    ...accessoryConfig
  });
  const attachmentMount = attachmentData.name;
  const effectiveWearScale = attachmentMount === "FaceFrontAttachment"
    ? wearScale * 1.05
    : wearScale;
  attachment.name = attachmentMount;
  const headAttachmentPosition = getHeadAttachmentPosition(attachmentMount);
  headAttachmentPosition[0] += attachmentData.targetOffset[0];
  headAttachmentPosition[1] += attachmentData.targetOffset[1];
  headAttachmentPosition[2] += attachmentData.targetOffset[2];
  attachment.position.set(
    (headMesh?.position.x || 0) + headAttachmentPosition[0]
      - attachmentData.position[0] * effectiveWearScale,
    (headMesh?.position.y || 0) + headAttachmentPosition[1]
      - attachmentData.position[1] * effectiveWearScale + verticalOffset,
    (headMesh?.position.z || 0) + headAttachmentPosition[2]
      - attachmentData.position[2] * effectiveWearScale
  );
  attachment.scale.setScalar(effectiveWearScale);

  const texture = assets.texture.clone();
  texture.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.58,
    metalness: 0,
    side: THREE.DoubleSide
  });
  const hair = new THREE.Mesh(assets.geometry.clone(), material);
  hair.name = "PalHairMesh";
  hair.castShadow = true;
  hair.receiveShadow = true;
  attachment.add(hair);
  return attachment;
}

function getSavedBodyColors(brickColors) {
  let savedColors = {};
  try {
    savedColors = JSON.parse(localStorage.getItem(BODY_COLOR_STORAGE_KEY) || "{}");
  } catch (error) {
    savedColors = {};
  }

  const colorsByName = new Map(
    brickColors.map((color) => [color.name.toLowerCase(), color])
  );
  const colorsByNumber = new Map(
    brickColors.map((color) => [String(color.number), color])
  );

  return Object.fromEntries(
    BODY_PART_NAMES.map((partName) => {
      const saved = savedColors[partName];
      const savedColor = saved && typeof saved === "object"
        ? colorsByNumber.get(String(saved.number)) || colorsByName.get(saved.name?.toLowerCase())
        : colorsByName.get(String(saved || "").toLowerCase());
      const defaultColor = colorsByName.get(DEFAULT_BODY_COLORS[partName].toLowerCase());
      return [partName, savedColor || defaultColor || brickColors[0]];
    })
  );
}

class RemotePlayer {
  constructor(data, assets, scene, world) {
    this.id = data.id;
    this.assets = assets;
    this.scene = scene;
    this.world = world;
    this.rig = new R6Rig();
    this.rig.setBrickColors(assets.brickColors);
    this.faceImage = assets.defaultFaceImage || assets.faceImage;
    this.clothingTextures = { shirt: null, pants: null };
    this.clothingIds = { shirt: null, pants: null };
    this.applyBodyColors(data.bodyColors);
    this.rig.applyCustomModel(
      assets.geometries,
      assets.texture,
      this.faceImage,
      this.clothingTextures.shirt,
      this.clothingTextures.pants
    );
    this.scene.add(this.rig.group);

    this.targetPosition = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.targetYaw = 0;
    // Keep a tiny client-side history and render slightly behind the newest
    // packet. This absorbs network jitter without spawning visual copies.
    this.networkSamples = [];
    this.interpolationDelay = 55;
    this.accessories = { hair: null, face: null };
    this.accessoryNames = { hair: null, face: null };
    this.faceId = null;
    this.lastStateSequence = -1;
    this.disposed = false;
    this.animationName = "idle";
    this.animationTime = 0;
    this.state = "idle";
    this.health = 100;
    this.initialized = false;
    this.chatBubbles = [];
    this.chatBubbleAnchor = new THREE.Vector3();
    this.nametag = this.createNametag(data.username || "guest");
    this.receive(data);
    this.rig.group.position.copy(this.targetPosition);
    this.rig.group.rotation.y = this.targetYaw + Math.PI;
    this.initialized = true;
    if (this.state === "dead") {
      this.enterDeadState();
    }
    this.update(0);
  }

  async setFace(faceId) {
    const nextFaceId = faceId && FACE_ITEMS_BY_ID.has(faceId) ? faceId : null;
    if (nextFaceId === this.faceId) return;
    this.faceId = nextFaceId;
    const faceImage = nextFaceId
      ? await loadFaceImage(FACE_ITEMS_BY_ID.get(nextFaceId))
      : this.assets.defaultFaceImage || this.assets.faceImage;
    if (this.disposed || this.faceId !== nextFaceId) return;
    this.faceImage = faceImage;
    this.rig.applyCustomModel(
      this.assets.geometries,
      this.assets.texture,
      faceImage,
      this.clothingTextures.shirt,
      this.clothingTextures.pants
    );
  }

  async setClothing(type, clothingId) {
    if (type !== "shirt" && type !== "pants") return;
    const nextClothingId = clothingId && GAME_CLOTHING[clothingId]?.type === type
      ? clothingId
      : null;
    if (nextClothingId === this.clothingIds[type]) return;
    this.clothingIds[type] = nextClothingId;
    try {
      const texture = nextClothingId
        ? await loadGameClothingTexture(nextClothingId)
        : null;
      if (this.disposed || this.clothingIds[type] !== nextClothingId) return;
      this.clothingTextures[type] = texture;
      this.rig.applyCustomModel(
        this.assets.geometries,
        this.assets.texture,
        this.faceImage,
        this.clothingTextures.shirt,
        this.clothingTextures.pants
      );
    } catch (error) {
      console.warn(`Could not load remote ${type}:`, error);
    }
  }

  applyBodyColors(bodyColors) {
    if (!bodyColors || typeof bodyColors !== "object") return;

    let changed = false;
    BODY_PART_NAMES.forEach((partName) => {
      const requestedName = bodyColors[partName];
      if (typeof requestedName !== "string") return;
      const color = this.rig.brickColors.get(requestedName.toLowerCase());
      if (!color || this.rig.bodyColors[partName] === color.name) return;
      this.rig.bodyColors[partName] = color.name;
      changed = true;
    });

    if (changed && this.rig.customGeometries && this.rig.customTexture) {
      this.rig.applyCustomModel(
        this.rig.customGeometries,
        this.rig.customTexture,
        this.faceImage,
        this.clothingTextures.shirt,
        this.clothingTextures.pants
      );
    }
  }

  setAccessory(slot, accessoryName) {
    if (slot !== "hair" && slot !== "face") return;
    const nextAccessory = accessoryName && GAME_ACCESSORIES[accessoryName]
      && GAME_ACCESSORIES[accessoryName].slot === slot
      ? accessoryName
      : null;
    if (nextAccessory === this.accessoryNames[slot]) return;
    this.accessoryNames[slot] = nextAccessory;
    if (this.accessories[slot]) {
      disposeGameAccessory(this.accessories[slot]);
      this.accessories[slot] = null;
    }
    if (!nextAccessory) return;

    void loadGameAccessoryAssets(nextAccessory).then((assets) => {
      if (this.disposed || this.accessoryNames[slot] !== nextAccessory) return;
      const headNode = this.rig.nodes.Head;
      if (!headNode) return;
      // Two overlapping loads of the same item must never stack two copies.
      if (this.accessories[slot]) {
        disposeGameAccessory(this.accessories[slot]);
        this.accessories[slot] = null;
      }
      this.accessories[slot] = createGamePalHairAttachment(
        assets,
        this.rig.meshContainers.Head,
        GAME_ACCESSORIES[nextAccessory].wearScale || 0.49,
        GAME_ACCESSORIES[nextAccessory].verticalOffset ?? (
          nextAccessory === PAL_HAIR_ITEM_ID ? 0 : NON_PAL_HAIR_VERTICAL_OFFSET
        ),
        nextAccessory
      );
      this.accessories[slot].visible = this.state !== "dead";
      headNode.add(this.accessories[slot]);
    }).catch((error) => {
      console.warn("Could not load a remote Pal Hair accessory:", error);
    });
  }

  createNametag(username) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return null;
    const label = String(username || "guest").slice(0, 32);
    const font = '400 48px "Source Sans Pro", sans-serif';
    context.font = font;
    const textWidth = Math.ceil(context.measureText(label).width);
    const paddingX = 24;
    const paddingY = 14;
    canvas.width = Math.max(96, textWidth + paddingX * 2);
    canvas.height = 80 + paddingY * 2;

    context.font = font;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.strokeStyle = "rgba(0, 0, 0, 0.9)";
    context.lineWidth = 5;
    context.fillStyle = "#ffffff";
    context.lineJoin = "round";
    context.strokeText(label, canvas.width / 2, canvas.height / 2 + 1);
    context.fillText(label, canvas.width / 2, canvas.height / 2 + 1);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      sizeAttenuation: true
    });
    const sprite = new THREE.Sprite(material);
    sprite.name = `${this.id}_Nametag`;
    const tagHeight = 0.85;
    sprite.scale.set(tagHeight * (canvas.width / canvas.height), tagHeight, 1);
    sprite.renderOrder = 20;
    this.scene.add(sprite);
    sprite.userData.username = label;
    return sprite;
  }

  receive(data) {
    if (!Array.isArray(data.position) || data.position.length !== 3) return;
    const position = new THREE.Vector3(
      Number(data.position[0]) || 0,
      Number(data.position[1]) || 0,
      Number(data.position[2]) || 0
    );
    const yaw = Number.isFinite(Number(data.yaw)) ? Number(data.yaw) : this.targetYaw;
    const receivedAt = performance.now();
    const previous = this.networkSamples[this.networkSamples.length - 1];
    if (!previous || receivedAt > previous.time) {
      this.networkSamples.push({ time: receivedAt, position, yaw });
      if (this.networkSamples.length > 8) this.networkSamples.shift();
    }
    this.targetPosition.copy(position);
    this.targetYaw = yaw;
    if (!this.hasRenderedPosition) {
      this.rig.group.position.copy(position);
      this.hasRenderedPosition = true;
    }
    const wasDead = this.state === "dead";
    this.state = data.state || "idle";
    this.model = data.model || "r6";
    this.applyBodyColors(data.bodyColors);
    void this.setFace(data.face);
    void this.setAccessory("hair", data.hair || (
      GAME_ACCESSORIES[data.accessory]?.slot === "hair" ? data.accessory : null
    ));
    void this.setAccessory("face", data.faceAccessory || (
      GAME_ACCESSORIES[data.accessory]?.slot === "face" ? data.accessory : null
    ));
    void this.setClothing("shirt", data.shirt);
    void this.setClothing("pants", data.pants);
    if (Number.isFinite(Number(data.health))) {
      this.health = Math.min(100, Math.max(0, Number(data.health)));
    }
    this.grounded = Boolean(data.grounded);
    this.moving = Boolean(data.moving);
    if (Array.isArray(data.velocity) && data.velocity.length === 3) {
      this.velocity.set(
        Number(data.velocity[0]) || 0,
        Number(data.velocity[1]) || 0,
        Number(data.velocity[2]) || 0
      );
    }
    const username = String(data.username || "guest").slice(0, 32);
    if (this.nametag?.userData.username !== username) {
      this.nametag?.parent?.remove(this.nametag);
      this.nametag?.material?.map?.dispose();
      this.nametag?.material?.dispose();
      this.nametag = this.createNametag(username);
    }

    const nextAnimation = this.assets.animations[data.animation]
      ? data.animation
      : "idle";
    if (nextAnimation !== this.animationName) {
      this.animationName = nextAnimation;
      this.animationTime = Number.isFinite(Number(data.animationTime))
        ? Math.max(0, Number(data.animationTime))
        : 0;
    }

    if (this.initialized && this.state === "dead" && !wasDead) {
      this.enterDeadState();
    } else if (this.initialized && this.state !== "dead" && wasDead) {
      this.rig.stopRagdoll();
      this.rig.group.position.copy(this.targetPosition);
      this.rig.group.rotation.y = this.targetYaw + Math.PI;
    }
  }

  enterDeadState() {
    this.rig.stopRagdoll();
    this.rig.group.position.copy(this.targetPosition);
    this.rig.group.rotation.y = this.targetYaw + Math.PI;
    this.rig.group.visible = true;
    Object.values(this.accessories).forEach((accessory) => {
      if (accessory) accessory.visible = false;
    });
    this.rig.startRagdoll(this.world?.colliders || [], this.velocity);
  }

  updateNametag() {
    if (!this.nametag) return;

    const headPart = this.state === "dead"
      ? this.rig.ragdollState?.parts.find((part) => part.name === "Head")?.mesh
      : this.rig.nodes.Head;
    if (!headPart) {
      this.nametag.visible = false;
      return;
    }

    headPart.getWorldPosition(this.nametag.position);
    this.nametag.position.y += this.state === "dead" ? 0.95 : 1.42;
    this.nametag.visible = true;
  }

  addChatBubble(text) {
    addChatBubble(this.chatBubbles, this.scene, text);
  }

  updateChatBubbles() {
    updateChatBubbleStack(this.chatBubbles, () => {
      const headPart = this.state === "dead"
        ? this.rig.ragdollState?.parts.find((part) => part.name === "Head")?.mesh
        : this.rig.nodes.Head;
      if (!headPart) return null;
      headPart.getWorldPosition(this.chatBubbleAnchor);
      return this.chatBubbleAnchor.clone();
    });
  }

  update(delta) {
    const dt = Math.min(Math.max(delta, 0), 0.05);
    if (this.state === "dead") {
      this.rig.updateRagdoll(dt, this.world?.colliders || []);
      this.updateNametag();
      this.updateChatBubbles();
      return;
    }
    Object.values(this.accessories).forEach((accessory) => {
      if (accessory) accessory.visible = true;
    });

    this.rig.group.visible = true;
    // Interpolate between authoritative snapshots at a small fixed delay.
    // This keeps one rig per remote player and removes the visible stepping
    // caused by rendering each 20-30 Hz network packet directly.
    const renderAt = performance.now() - this.interpolationDelay;
    const samples = this.networkSamples;
    if (samples.length >= 2) {
      let a = samples[0], b = samples[1];
      for (let i = 0; i < samples.length - 1; i++) {
        if (samples[i].time <= renderAt && samples[i + 1].time >= renderAt) {
          a = samples[i]; b = samples[i + 1]; break;
        }
        if (renderAt > samples[i + 1].time) { a = samples[i + 1]; b = samples[i + 1]; }
      }
      const span = Math.max(1, b.time - a.time);
      const alpha = THREE.MathUtils.clamp((renderAt - a.time) / span, 0, 1);
      this.rig.group.position.lerpVectors(a.position, b.position, alpha);
      let yawDeltaSamples = b.yaw - a.yaw;
      while (yawDeltaSamples < -Math.PI) yawDeltaSamples += Math.PI * 2;
      while (yawDeltaSamples > Math.PI) yawDeltaSamples -= Math.PI * 2;
      this.targetYaw = a.yaw + yawDeltaSamples * alpha;
      while (samples.length > 2 && samples[1].time < renderAt - 250) samples.shift();
    } else {
      this.rig.group.position.lerp(this.targetPosition, 1 - Math.exp(-dt * 24));
    }

    let yawDelta = this.targetYaw + Math.PI - this.rig.group.rotation.y;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    this.rig.group.rotation.y += yawDelta * followAlpha;

    if (this.rig.group.visible) {
      const animation = this.assets.animations[this.animationName];
      if (animation) {
        this.animationTime += dt;
        this.rig.applyPose(getAnimationPose(animation, this.animationTime));
      }
    }
    this.updateNametag();
    this.updateChatBubbles();
  }

  dispose() {
    this.disposed = true;
    clearChatBubbleStack(this.chatBubbles);
    Object.keys(this.accessories).forEach((slot) => {
      disposeGameAccessory(this.accessories[slot]);
      this.accessories[slot] = null;
    });
    this.rig.stopRagdoll();
    this.scene.remove(this.rig.group);
    this.scene.remove(this.nametag);
    const materials = new Set();
    this.rig.group.traverse((object) => {
      if (object.material) {
        const list = Array.isArray(object.material) ? object.material : [object.material];
        list.forEach((material) => materials.add(material));
      }
    });
    materials.forEach((material) => {
      if (material.map && material.map !== this.assets.texture) {
        material.map.dispose();
      }
      material.dispose();
    });
    if (this.nametag?.material) {
      this.nametag.material.map?.dispose();
      this.nametag.material.dispose();
    }
  }
}

class MovementCore {
  constructor() {
    setGameSurfaceActive(true);
    this.container = document.getElementById("canvas-container");
    this.clock = new THREE.Clock();
    this.animationFrame = 0;
    this.isActive = true;
    this.eventController = new AbortController();
    this.loadingScreenReady = this.initLoadingScreen();
    this.skyboxReady = Promise.resolve();
    this.gameSessionReady = Promise.resolve(false);
    this.remotePlayers = new Map();
    this.gameStateAccumulator = 0;
    this.gameSession = null;
    this.localPlayerId = null;
    this.gameId = window.__publishedGame?.id || "main";
    this.onlinePlayers = new Map();
    this.gameStateSequence = 0;
    this.isLeavingGame = false;
    this.localChatBubbles = [];
    this.pendingChatBubbles = new Map();
    this.chatPanelOpen = false;
    this.unreadChatCount = 0;
    this.chatEnabled = readChatEnabledPreference();
    this.chatUsername = "guest";
    this.bodyColors = null;
    this.accessories = { hair: null, face: null };
    this.accessoryIds = { hair: null, face: null };
    this.clothingTextures = { shirt: null, pants: null };
    this.clothingIds = { shirt: null, pants: null };
    this.faceId = null;
    this.graphicsQuality = DEFAULT_GRAPHICS_QUALITY;

    this.initScene();
    this.playtestGeneration = window.__studioPlaytestActive === true
      ? window.__studioPlaytestGeneration
      : null;
    this.world = new World(this.scene, {
      playtestGeneration: this.playtestGeneration,
      runtimeGeneration: window.__publishedGame &&
        Number.isInteger(window.__publishedGameGeneration)
        ? window.__publishedGameGeneration
        : null
    });
    this.simpleParts = getSavedSimpleParts();
    this.world.setSimpleParts(this.simpleParts);
    this.world.setGraphicsQuality(this.graphicsQuality);
    this.rig = new R6Rig();
    this.scene.add(this.rig.group);
    this.soundManager = new SoundManager();

    this.cameraController = new CameraController(
      this.camera,
      this.renderer.domElement,
      this.world
    );
    this.playerController = new PlayerController(
      this.rig,
      this.world,
      this.cameraController,
      this.soundManager
    );
    if (window.__studioPlaytestActive === true || window.__publishedGame) {
      this.studioPlayerRuntime = {
        name: "LocalPlayer",
        userId: "",
        controller: this.playerController,
        onChange: (record) => this.handleStudioPlayerRuntimeChange(record)
      };
      window.__studioPlayerRuntime = this.studioPlayerRuntime;
    } else if (window.__studioPlayerRuntime) {
      delete window.__studioPlayerRuntime;
    }

    this.initShiftLockUI();
    this.initHealthUI();
    this.initGameMenu();
    this.initChatUI();
    this.initOnlinePlayersUI();
    this.initMobileControls();
    this.initUserIdentity();
    this.initHeadFaceDebug();
    this.loadPlayerAssets();
    this.animate();
  }

  syncLocalAvatar() {
    const controller = this.playerController;
    const rig = this.rig;
    if (!controller || !rig?.group) return;

    // Keep the local render model independent from the network handshake.
    // A room welcome can arrive before the first movement frame (or be
    // delayed during reconnect), but the local player must still be visible
    // and controllable immediately after its assets are ready.
    rig.group.visible = true;
    rig.group.position.copy(controller.position);
    rig.group.rotation.y = controller.yaw + Math.PI;
  }

  handleStudioPlayerRuntimeChange(record) {
    const controller = this.playerController;
    if (!controller || !record) return;

    if (record.playerHumanoid) {
      const nextMaxHealth = Math.max(1, Number(record.maxHealth) || controller.maxHealth || 100);
      controller.maxHealth = nextMaxHealth;
      controller.walkSpeed = Math.max(0, Number(record.walkSpeed) || 0);
      if (record.useJumpPower !== false && Number.isFinite(Number(record.jumpPower))) {
        controller.jumpForce = Math.max(0, Number(record.jumpPower));
      }
      if (Number.isFinite(Number(record.jumpHeight))) {
        controller.jumpHeight = Math.max(0, Number(record.jumpHeight));
        if (record.useJumpPower === false) {
          controller.jumpForce = Math.sqrt(
            2 * Math.abs(controller.gravity) * controller.jumpHeight
          );
        }
      }
      controller.setHealth(Math.max(0, Number(record.health) || 0));
      if (Number(record.health) <= 0 && !controller.isDead) {
        controller.instantKill();
      }
      return;
    }

    if (
      record.playerPartName &&
      record.playerPartName === "HumanoidRootPart" &&
      Array.isArray(record.position)
    ) {
      controller.position.fromArray(record.position);
      this.rig?.group?.position.copy(controller.position);
    }
    if (record.destroyed && ["HumanoidRootPart", "Torso", "Head"].includes(record.playerPartName)) {
      controller.instantKill();
    }
  }

  deactivate() {
    if (!this.isActive) return;
    this.isActive = false;
    // Teardown can be triggered by hash navigation as well as the in-game
    // Leave button. Prevent the old room from reconnecting and publishing
    // another copy while a new game instance is being created.
    this.isLeavingGame = true;
    const activeLuauRun = window.__activeLuauRun;
    activeLuauRun?.cancel?.();
    window.__activeLuauRun = null;
    const activeLuauStates = Array.isArray(window.__activeLuauStates)
      ? window.__activeLuauStates
      : [];
    window.__activeLuauStates = [];
    if (activeLuauStates.length > 0) {
      window.__luauTeardownPromise = (
        activeLuauRun?.waitForCallbacks?.(1000) || Promise.resolve()
      ).then(() => new Promise((resolve) => {
        globalThis.setTimeout(() => {
          activeLuauStates.forEach((state) => {
            try { state?.destroy?.(); } catch {}
          });
          resolve();
        }, 100);
      }));
    }
    cancelAnimationFrame(this.animationFrame);
    this.playerController?.setInputEnabled(false);
    this.cameraController?.setInputEnabled(false);
    this.playerController?.dispose?.();
    if (window.__studioPlayerRuntime === this.studioPlayerRuntime) {
      delete window.__studioPlayerRuntime;
    }
    this.cameraController?.dispose?.();
    this.soundManager?.dispose?.();
    this.resizeObserver?.disconnect?.();
    this.eventController.abort();
    clearChatBubbleStack(this.localChatBubbles);
    this.pendingChatBubbles.clear();
    const chatPanel = document.getElementById("chat-panel");
    const chatInput = document.getElementById("chat-input");
    chatInput?.blur();
    if (chatPanel) {
      chatPanel.hidden = true;
      chatPanel.setAttribute("aria-hidden", "true");
    }
    document.getElementById("chat-button")?.classList.remove("is-active");
    setTopbarIconState(document.getElementById("chat-button"), false);
    try {
      const room = this.gameSession;
      if (room?.close) {
        void Promise.resolve(room.close()).catch(() => {});
      }
    } catch (error) {
      console.warn("Could not close the game session during unload:", error);
    }
    this.gameSession = null;
    this.localPlayerId = null;
    this.clearRemotePlayers();
    this.clearOnlinePlayers();
    document.body.classList.remove("game-menu-open", "shift-lock-active");
    document.querySelector(".game-menu")?.classList.remove("is-open");
    document.querySelector(".game-menu")?.classList.remove("game-menu--settings-open");
    document.querySelector(".game-menu-backdrop")?.classList.remove("is-open");
    document.querySelector(".game-menu")?.setAttribute("aria-hidden", "true");
    document.querySelector(".game-menu-backdrop")?.setAttribute("aria-hidden", "true");
    document.getElementById("home-button")?.setAttribute("aria-expanded", "false");
    setTopbarIconState(document.getElementById("home-button"), false);
    this.scene?.traverse((object) => {
      object.geometry?.dispose?.();
      object.customDepthMaterial?.dispose?.();
      object.customDistanceMaterial?.dispose?.();
      const materials = Array.isArray(object.material)
        ? object.material
        : object.material
          ? [object.material]
          : [];
      materials.forEach((material) => {
        material.map?.dispose?.();
        material.dispose?.();
      });
    });
    this.scene?.background?.dispose?.();
    this.composer?.dispose?.();
    this.renderer?.dispose();
    this.renderer?.domElement?.remove();
  }

  initLoadingScreen() {
    const screen = document.getElementById("loading-screen");
    const spinner = document.getElementById("loading-spinner-image");
    if (!screen) return Promise.resolve();
    const publishedGame = window.__publishedGame;
    const title = document.querySelector(".loading-credit-title");
    const author = document.querySelector(".loading-credit-author");
    if (publishedGame) {
      if (title) title.textContent = publishedGame.name || "Published Game";
      if (author) author.textContent = publishedGame.creator || "Creator";
    } else {
      if (title) title.textContent = "Roblox HQ";
      if (author) author.textContent = "Shedletsky";
    }
    screen.classList.remove(
      "loading-screen--background-ready",
      "loading-screen--assets-ready",
      "loading-screen--fading"
    );
    screen.removeAttribute("aria-hidden");
    this.setLoadingJoinStatus("Joining server");

    const settleWithin = (promise, timeoutMs, fallback) => Promise.race([
      promise,
      new Promise((resolve) => globalThis.setTimeout(() => resolve(fallback), timeoutMs))
    ]);

    const loadImage = (src) =>
      new Promise((resolve) => {
        const image = new Image();
        let settled = false;
        const finish = (loaded) => {
          if (settled) return;
          settled = true;
          resolve(loaded);
        };
        const timeout = globalThis.setTimeout(() => finish(false), 5000);
        image.onload = () => {
          globalThis.clearTimeout(timeout);
          finish(true);
        };
        image.onerror = () => {
          globalThis.clearTimeout(timeout);
          finish(false);
        };
        image.src = src;
      });

    const preloadFile = (src) => {
      const controller = new AbortController();
      const timeout = globalThis.setTimeout(() => controller.abort(), 8000);
      return fetch(src, { cache: "force-cache", signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.arrayBuffer();
        })
        .then(() => true)
        .catch((error) => {
          console.warn(`Could not preload ${src}:`, error);
          return false;
        })
        .finally(() => globalThis.clearTimeout(timeout));
    };

    const backgroundAsset = "uploads/sprite-1-2.png";
    const spinnerAsset = "uploads/sprite-1-3.png";
    const imageAssets = [
      "uploads/Roblox_Chat.png",
      "uploads/Roblox_ChatDown.png",
      "uploads/Roblox_Menu-Hamburger.png",
      "uploads/Roblox_Menu-HamburgerDown.png",
      "uploads/17837698739-trimmed.png",
      "uploads/17837698739-trimmed__1_.png",
      "uploads/17837698739-trimmed__2_.png",
      "uploads/17837698739-trimmed__3_.png",
      "uploads/6927295847.png",
      "uploads/ArrowCursor.png",
      "uploads/GuiImagePlaceholder.png",
      "uploads/MouseLockedCursor.png",
      "uploads/face.png",
      "uploads/Rig1_diff.png",
      "uploads/advCursor-white.png",
      "uploads/back.png",
      "uploads/bottom.png",
      "uploads/btn_newBlueGlow_2x.png",
      "uploads/btn_newBlue_2x.png",
      "uploads/btn_newGreyGlow_2x.png",
      "uploads/btn_newGrey_2x.png",
      "uploads/btn_newWhiteGlow_2x.png",
      "uploads/btn_newWhite_2x.png",
      "uploads/front.png",
      "uploads/homeButton_2x.png",
      "uploads/image-2.png",
      "uploads/image.png",
      "uploads/left.png",
      "uploads/right.png",
      "uploads/top.png"
    ];
    const fileAssets = [
      "brickcolors.json",
      "uploads/ROBLOX-World-Headquarters.rbxl",
      "uploads/action_falling.mp3",
      "uploads/action_footsteps_plastic.mp3",
      "uploads/action_jump__1_.mp3",
      "uploads/action_jump_land.mp3",
      "uploads/boom.wav",
      "uploads/NewRig1.mtl",
      "uploads/rig_r6_clothing_uv_bevels_r6_fixed2.obj",
      "uploads/sigma.rbxmx",
      "uploads/sigma2.rbxmx",
      "uploads/sigma3.rbxmx",
      "uploads/sigma4.rbxmx",
      "uploads/sigma5.rbxmx",
      "uploads/sigma6.rbxmx",
      "uploads/uuhhh.mp3",
      "sfx/coin.wav",
      "sfx/jump.wav",
      "sfx/land.wav",
      "sfx/spring.wav",
      "sfx/step.wav",
      "SourceSansPro-Bold.otf",
      "SourceSansPro-BoldIt.otf",
      "SourceSansPro-Light.otf",
      "SourceSansPro-LightIt.otf",
      "SourceSansPro-Regular.otf",
      "SourceSansPro-Semibold.otf",
      "SourceSansPro-SemiboldIt.otf"
    ];
    const fontReady = document.fonts?.load
      ? settleWithin(Promise.all([
        document.fonts.load('400 19px "Source Sans Pro"'),
        document.fonts.load('700 19px "Source Sans Pro"'),
        document.fonts.load('400 italic 19px "Source Sans Pro"'),
        document.fonts.load('700 italic 19px "Source Sans Pro"')
      ]).catch(() => []), 3000, [])
      : Promise.resolve();

    const imageLoads = imageAssets.map(loadImage);
    const fileLoads = fileAssets.map(preloadFile);
    const backgroundLoad = loadImage(backgroundAsset);
    const spinnerLoad = loadImage(spinnerAsset);
    return Promise.all([backgroundLoad, spinnerLoad, ...imageLoads, ...fileLoads, fontReady])
      .then(([backgroundLoaded, spinnerLoaded]) => {
        if (backgroundLoaded) {
          screen.classList.add("loading-screen--background-ready");
        }
        if (spinnerLoaded && spinner) {
          spinner.src = spinnerAsset;
        }
        screen.classList.add("loading-screen--assets-ready");
      });
  }

  finishLoadingScreen() {
    const screen = document.getElementById("loading-screen");
    if (!screen || !this.isActive) return;

    const skyboxReady = Promise.race([
      this.skyboxReady,
      new Promise((resolve) => globalThis.setTimeout(resolve, 5000))
    ]);
    Promise.all([this.loadingScreenReady, skyboxReady]).then(() => {
      if (!this.isActive || !isGameRoute()) return;
      requestAnimationFrame(() => {
        if (!this.isActive || !isGameRoute()) return;
        screen.classList.add("loading-screen--fading");
      });
    });
  }

  setLoadingJoinStatus(status) {
    const joinStatus = document.querySelector(".loading-join");
    if (joinStatus) joinStatus.textContent = status;
  }

  setSimpleParts(enabled) {
    this.simpleParts = Boolean(enabled);
    saveSimpleParts(this.simpleParts);
    this.world?.setSimpleParts(this.simpleParts);
  }

  setGraphicsQuality(level) {
    this.graphicsQuality = THREE.MathUtils.clamp(Math.round(Number(level) || 5), 1, 5);
    this.world?.setGraphicsQuality(this.graphicsQuality);

    const profile = GRAPHICS_QUALITY_PROFILES[this.graphicsQuality];
    if (!profile || !this.renderer || !this.keyLight) return;

    this.renderer.shadowMap.type = profile.shadowType;
    this.keyLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
    this.keyLight.shadow.camera.far = profile.shadowFar;
    this.keyLight.shadow.camera.left = -profile.shadowFrustum;
    this.keyLight.shadow.camera.right = profile.shadowFrustum;
    this.keyLight.shadow.camera.top = profile.shadowFrustum;
    this.keyLight.shadow.camera.bottom = -profile.shadowFrustum;
    this.keyLight.shadow.camera.updateProjectionMatrix();
    configureRetroAmbientOcclusion(this.composer, this.graphicsQuality);
    if (this.scene.fog) {
      this.scene.fog.near = this.graphicsQuality === 5
        ? 72
        : Math.max(28, profile.renderDistance * 0.52);
      this.scene.fog.far = this.graphicsQuality === 5
        ? 360
        : profile.renderDistance * 1.02;
    }
  }

  initHeadFaceDebug() {
    window.addEventListener("keydown", (event) => {
      if (event.code !== "Digit1" || event.repeat) return;
      event.preventDefault();
      this.printHeadFrontFace();
    }, { signal: this.eventController.signal });
  }

  printHeadFrontFace() {
    if (!this.isActive || !isGameRoute()) return;

    const headMesh = this.rig?.meshContainers?.Head;
    const geometry = headMesh?.geometry;
    const texture = this.rig?.materials?.Head?.map;
    const uvAttribute = geometry?.getAttribute("uv");
    const normalAttribute = geometry?.getAttribute("normal");
    const source = texture?.image;
    const width = source?.naturalWidth || source?.videoWidth || source?.width;
    const height = source?.naturalHeight || source?.videoHeight || source?.height;

    if (!geometry || !uvAttribute || !normalAttribute || !source || !width || !height) {
      console.warn("Head front face is not ready yet.");
      return;
    }

    let minU = 1;
    let maxU = 0;
    let minV = 1;
    let maxV = 0;
    let foundFrontFace = false;

    // The avatar starts rotated 180 degrees, so its visible facial side uses
    // the head mesh's local -Z-facing hemisphere. Include the surrounding
    // rounded polygons so the complete face decal is present in the crop.
    for (let index = 0; index < normalAttribute.count; index += 3) {
      const normalZ = (
        normalAttribute.getZ(index) +
        normalAttribute.getZ(index + 1) +
        normalAttribute.getZ(index + 2)
      ) / 3;
      if (normalZ > -0.5) continue;

      for (let vertex = index; vertex < index + 3; vertex += 1) {
        const u = uvAttribute.getX(vertex);
        const v = uvAttribute.getY(vertex);
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
      }
      foundFrontFace = true;
    }

    if (!foundFrontFace || maxU <= minU || maxV <= minV) {
      console.warn("Could not locate the head front face UVs.");
      return;
    }

    const sourceTop = texture.flipY ? (1 - maxV) * height : minV * height;
    const sourceLeft = minU * width;
    const sourceWidth = (maxU - minU) * width;
    const sourceHeight = (maxV - minV) * height;
    const output = document.createElement("canvas");
    output.width = Math.max(1, Math.ceil(sourceWidth));
    output.height = Math.max(1, Math.ceil(sourceHeight));
    const context = output.getContext("2d");
    if (!context) {
      console.warn("Could not create a canvas for the head front face.");
      return;
    }

    context.drawImage(
      source,
      sourceLeft,
      sourceTop,
      sourceWidth,
      sourceHeight,
      0,
      0,
      output.width,
      output.height
    );

    const base64 = output.toDataURL("image/png");
    console.log("Head front face PNG as base64:", base64);
  }

  async connectGameSession() {
    if (window.__studioPlaytestActive === true) {
      this.setLoadingJoinStatus("Studio playtest is running locally");
      this.playerController.setInputEnabled(!document.body.classList.contains("game-menu-open"));
      this.syncLocalAvatar();
      return false;
    }

    try {
      const room = await window.KavoraSocket?.joinRoom?.(this.gameId);
      if (!room) throw new Error("KAVORA game-session client is unavailable.");
      if (!this.isActive || !isGameRoute()) { await room.close?.(); return false; }
      this.gameSession = room;
      room.onmessage = event => this.handleGameSessionMessage(event);
      room.onreconnect = () => {
        if (this.isLeavingGame) return;
        // The replacement welcome already contains the current room roster.
        // Keep the monotonically increasing sequence across reconnects.
        this.syncLocalAvatar();
      };
      room.onclose = event => {
        if (this.gameSession === room) this.gameSession = null;
        this.clearRemotePlayers();
        this.clearOnlinePlayers();
        this.clearChatSession();
        if (!this.isLeavingGame) this.setLoadingJoinStatus("Game server disconnected - playing solo");
        if (event?.reason) console.warn(`KAVORA game session closed: ${event.reason}`);
      };
      this.playerController.setInputEnabled(!document.body.classList.contains("game-menu-open"));
      this.syncLocalAvatar();
      this.sendGameState();
      return true;
    } catch (error) {
      this.setLoadingJoinStatus("Game server unavailable - playing solo");
      console.warn("Could not join the KAVORA game session:", error);
      return false;
    }
  }

  handleGameSessionMessage(event) {
    let message;
    try { message = typeof event.data === "string" ? JSON.parse(event.data) : event.data; }
    catch { return; }
    if (!message) return;
    if (message.gameId && message.gameId !== this.gameId) return;

    if (message.type === "welcome") {
      this.localPlayerId = message.id;
      if (Array.isArray(message.players)) this.updateRemotePlayers(message.players);
      this.syncLocalAvatar();
      this.sendGameState();
      return;
    }
    if (message.type === "join") {
      if (message.player && this.playerAssets) this.updateRemotePlayers([message.player], false);
      return;
    }
    if (message.type === "left") {
      this.removeRemotePlayer(message.id);
      return;
    }
    if (message.type === "chat") {
      this.receiveChatMessage(message);
      return;
    }
    if (message.type === "snapshot" && Array.isArray(message.players)) {
      if (this.playerAssets) this.updateRemotePlayers(message.players);
      return;
    }
    if (message.type === "replaced") {
      this.setLoadingJoinStatus("This account is playing in another tab");
    }
  }

  updateRemotePlayers(players, removeMissing = true) {
    if (!Array.isArray(players)) return;
    // A room contains one authoritative record per account ID. Never key a
    // rendered rig by transient socket IDs or browser-tab IDs.
    const unique = new Map();
    for (const state of players) {
      if (!state?.id) continue;
      const previous = unique.get(state.id);
      if (!previous || Number(state.stateSequence || 0) > Number(previous.stateSequence || 0)) {
        unique.set(state.id, state);
      }
    }
    const allStates = [...unique.values()];
    this.updateOnlinePlayers(allStates, removeMissing);
    // IDs normally have the same type, but normalize them here as a final
    // guard so a numeric/string account ID can never make our own avatar
    // become a RemotePlayer.
    const localId = this.localPlayerId == null ? null : String(this.localPlayerId);
    const states = allStates.filter(state => localId == null || String(state.id) !== localId);
    const seen = new Set();
    for (const state of states) {
      const id = String(state.id);
      seen.add(id);
      let remote = this.remotePlayers.get(id);
      if (!remote) {
        remote = new RemotePlayer(state, this.playerAssets, this.scene, this.world);
        this.remotePlayers.set(id, remote);
        const pending = this.pendingChatBubbles.get(id);
        if (this.chatEnabled && pending) {
          pending.forEach(text => remote.addChatBubble(text));
          this.pendingChatBubbles.delete(id);
        }
      } else {
        const sequence = Number(state.stateSequence);
        if (Number.isFinite(sequence) && sequence <= remote.lastStateSequence) continue;
        remote.lastStateSequence = Number.isFinite(sequence) ? sequence : remote.lastStateSequence;
        remote.receive(state);
      }
    }
    if (removeMissing) {
      for (const id of this.remotePlayers.keys()) if (!seen.has(id)) this.removeRemotePlayer(id);
    }
  }

  removeRemotePlayer(id) {
    const remote = this.remotePlayers.get(id);
    if (remote) {
      remote.dispose();
      this.remotePlayers.delete(id);
    }
    this.onlinePlayers.delete(id);
    this.renderOnlinePlayers();
    this.pendingChatBubbles.delete(id);
  }

  clearRemotePlayers() {
    for (const id of this.remotePlayers.keys()) {
      this.removeRemotePlayer(id);
    }
  }

  initOnlinePlayersUI() {
    const button = document.getElementById("online-players-button");
    const panel = document.getElementById("online-players-panel");
    if (!button || !panel) return;

    const setOpen = (open) => {
      const isOpen = Boolean(open);
      button.classList.toggle("is-active", isOpen);
      button.setAttribute("aria-expanded", String(isOpen));
      panel.hidden = !isOpen;
      panel.setAttribute("aria-hidden", String(!isOpen));
    };

    button.addEventListener("click", () => {
      setOpen(panel.hidden);
    }, { signal: this.eventController.signal });
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !panel.hidden) setOpen(false);
    }, { signal: this.eventController.signal });
    setOpen(false);
    this.renderOnlinePlayers();
  }

  updateOnlinePlayers(players, replaceAll = true) {
    if (!Array.isArray(players)) return;
    if (replaceAll) this.onlinePlayers.clear();
    players.forEach((state) => {
      if (!state?.id) return;
      this.onlinePlayers.set(state.id, {
        id: state.id,
        username: String(state.username || "guest").slice(0, 32)
      });
    });
    this.renderOnlinePlayers();
  }

  clearOnlinePlayers() {
    this.onlinePlayers.clear();
    this.renderOnlinePlayers();
  }

  renderOnlinePlayers() {
    const button = document.getElementById("online-players-button");
    const list = document.getElementById("online-players-list");
    const menuList = document.getElementById("game-menu-player-list");
    if (!button || !list) return;

    const players = [...this.onlinePlayers.values()].sort((left, right) => {
      const leftIsLocal = left.id === this.localPlayerId;
      const rightIsLocal = right.id === this.localPlayerId;
      if (leftIsLocal !== rightIsLocal) return leftIsLocal ? -1 : 1;
      return left.username.localeCompare(right.username);
    });
    button.textContent = `Players (${players.length})`;
    button.setAttribute("aria-label", `Players online: ${players.length}`);
    list.replaceChildren();
    menuList?.replaceChildren();

    if (players.length === 0) {
      const empty = document.createElement("div");
      empty.className = "online-players-empty";
      empty.textContent = "No players online";
      list.append(empty);
      if (menuList) {
        const menuEmpty = document.createElement("div");
        menuEmpty.className = "game-menu-empty";
        menuEmpty.textContent = "No players online";
        menuList.append(menuEmpty);
      }
      return;
    }

    players.forEach((player) => {
      const isLocal = player.id === this.localPlayerId;
      const row = document.createElement("div");
      row.className = "online-player";
      row.setAttribute("role", "listitem");

      const dot = document.createElement("span");
      dot.className = "online-player-dot";
      dot.setAttribute("aria-hidden", "true");

      const name = document.createElement("span");
      name.className = "online-player-name";
      name.textContent = player.username;
      row.append(dot, name);

      if (isLocal) {
        const badge = document.createElement("span");
        badge.className = "online-player-badge";
        badge.textContent = "You";
        row.append(badge);
      }
      list.append(row);

      if (menuList) {
        const menuRow = document.createElement("div");
        menuRow.className = "game-menu-player-row";
        menuRow.setAttribute("role", "listitem");

        const menuName = document.createElement("span");
        menuName.className = "player-name";
        menuName.textContent = player.username;
        menuRow.append(menuName);

        if (isLocal) {
          const menuBadge = document.createElement("span");
          menuBadge.className = "player-badge";
          menuBadge.textContent = "You";
          menuRow.append(menuBadge);
        }
        menuList.append(menuRow);
      }
    });
  }

  clearChatSession() {
    clearChatBubbleStack(this.localChatBubbles);
    this.pendingChatBubbles.clear();
    document.getElementById("chat-messages")?.replaceChildren();
    this.setUnreadChatCount(0);
  }

  receiveChatMessage(message) {
    if (!this.chatEnabled) return;
    const text = String(message.text ?? "").trim().slice(0, CHAT_MAX_LENGTH);
    if (!text) return;
    const username = String(message.username || "guest").slice(0, 32);
    const senderId = String(message.from || "");
    const isLocalMessage = senderId && senderId === this.localPlayerId;
    if (!this.chatPanelOpen && !isLocalMessage) {
      this.setUnreadChatCount(this.unreadChatCount + 1);
    }
    this.addChatPanelMessage(username, text);

    if (isLocalMessage) {
      this.addLocalChatBubble(text);
      return;
    }

    const remote = this.remotePlayers.get(senderId);
    if (remote) {
      remote.addChatBubble(text);
      return;
    }

    if (!senderId) return;
    const pending = this.pendingChatBubbles.get(senderId) || [];
    pending.push(text);
    this.pendingChatBubbles.set(senderId, pending.slice(-CHAT_MAX_BUBBLES));
  }

  addLocalChatBubble(text) {
    if (!this.chatEnabled) return;
    addChatBubble(this.localChatBubbles, this.scene, text);
  }

  updateLocalChatBubbles() {
    updateChatBubbleStack(this.localChatBubbles, () => {
      const head = this.rig?.nodes?.Head;
      if (!head) return null;
      const anchor = new THREE.Vector3();
      head.getWorldPosition(anchor);
      return anchor;
    });
  }

  addChatPanelMessage(username, text) {
    const messages = document.getElementById("chat-messages");
    if (!messages) return;
    const messageElement = document.createElement("p");
    messageElement.className = "chat-message";

    const nameElement = document.createElement("span");
    nameElement.className = "chat-message-name";
    nameElement.textContent = `${username}: `;

    const textElement = document.createElement("span");
    textElement.className = "chat-message-text";
    textElement.textContent = text;

    messageElement.append(nameElement, textElement);
    messages.append(messageElement);
    messages.scrollTop = messages.scrollHeight;
  }

  setChatEnabled(enabled) {
    this.chatEnabled = Boolean(enabled);
    const chatButton = document.getElementById("chat-button");
    const chatPanel = document.getElementById("chat-panel");
    if (chatButton) chatButton.hidden = !this.chatEnabled;
    if (!this.chatEnabled) {
      this.chatPanelOpen = false;
      chatButton?.classList.remove("is-active");
      chatButton?.setAttribute("aria-expanded", "false");
      setTopbarIconState(chatButton, false);
      if (chatPanel) {
        chatPanel.hidden = true;
        chatPanel.setAttribute("aria-hidden", "true");
      }
      document.getElementById("chat-input")?.blur();
      const chatInput = document.getElementById("chat-input");
      if (chatInput) chatInput.value = "";
      clearChatBubbleStack(this.localChatBubbles);
      this.pendingChatBubbles.clear();
      this.remotePlayers.forEach((remote) => {
        clearChatBubbleStack(remote.chatBubbles);
      });
      document.getElementById("chat-messages")?.replaceChildren();
      this.setUnreadChatCount(0);
    }
  }

  setUnreadChatCount(count) {
    this.unreadChatCount = Math.max(0, Math.floor(Number(count) || 0));
    const badge = document.querySelector(".chat-unread-badge");
    const chatButton = document.getElementById("chat-button");
    if (!badge || !chatButton) return;

    if (this.unreadChatCount > 0) {
      badge.hidden = false;
      badge.textContent = this.unreadChatCount > 99
        ? "99+"
        : String(this.unreadChatCount);
      chatButton.setAttribute(
        "aria-label",
        `Chat, ${this.unreadChatCount} unread message${this.unreadChatCount === 1 ? "" : "s"}`
      );
    } else {
      badge.hidden = true;
      badge.textContent = "0";
      chatButton.setAttribute("aria-label", "Chat");
    }
  }

  initChatUI() {
    const chatButton = document.getElementById("chat-button");
    const chatPanel = document.getElementById("chat-panel");
    const chatForm = document.getElementById("chat-form");
    const chatInput = document.getElementById("chat-input");
    const chatMessages = document.getElementById("chat-messages");
    if (!chatButton || !chatPanel || !chatForm || !chatInput) return;

    const signal = this.eventController.signal;
    window.addEventListener("world-hq-chat-setting", (event) => {
      this.setChatEnabled(event.detail?.enabled !== false);
    }, { signal });
    window.addEventListener("storage", (event) => {
      if (event.key !== CHAT_ENABLED_STORAGE_KEY) return;
      this.setChatEnabled(event.newValue !== "false");
    }, { signal });
    this.setChatEnabled(this.chatEnabled);

    const setChatOpen = (isOpen) => {
      if (!this.chatEnabled) return;
      this.chatPanelOpen = Boolean(isOpen);
      chatButton.classList.toggle("is-active", this.chatPanelOpen);
      setTopbarIconState(chatButton, this.chatPanelOpen);
      chatButton.setAttribute("aria-expanded", String(this.chatPanelOpen));
      chatPanel.hidden = !this.chatPanelOpen;
      chatPanel.setAttribute("aria-hidden", String(!this.chatPanelOpen));
      if (this.chatPanelOpen) {
        this.setUnreadChatCount(0);
      }
      if (!this.chatPanelOpen) {
        chatInput.blur();
      }
    };

    chatButton.setAttribute("aria-expanded", "false");
    chatButton.addEventListener("click", () => {
      setChatOpen(!this.chatPanelOpen);
    }, { signal });

    chatInput.addEventListener("focus", () => {
      this.playerController?.setInputEnabled(false);
      this.cameraController?.setInputEnabled(false);
    }, { signal });
    chatInput.addEventListener("blur", () => {
      if (!document.body.classList.contains("game-menu-open")) {
        this.playerController?.setInputEnabled(true);
        this.cameraController?.setInputEnabled(true);
      }
    }, { signal });
    chatInput.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      chatForm.requestSubmit();
    }, { signal });

    chatForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!this.chatEnabled) return;
      const text = chatInput.value.trim().slice(0, CHAT_MAX_LENGTH);
      if (!text) {
        chatInput.value = "";
        chatInput.blur();
        return;
      }

      if (this.gameSession) {
        try {
          this.gameSession.send({
            type: "chat",
            gameId: this.gameId,
            text
          });
        } catch (error) {
          console.warn("Could not send chat message:", error);
        }
      } else {
        this.addChatPanelMessage(this.chatUsername, text);
        this.addLocalChatBubble(text);
      }
      chatInput.value = "";
      chatInput.blur();
    }, { signal });

    window.addEventListener("keydown", (event) => {
      if (event.key !== "/" || !this.chatPanelOpen) return;
      if (document.activeElement === chatInput) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      event.preventDefault();
      chatInput.focus();
    }, { signal });

    chatMessages?.replaceChildren();
    this.setUnreadChatCount(0);
    setChatOpen(false);
  }

  getLocalAnimationState() {
    const player = this.playerController;
    if (player.isDead) {
      return { state: "dead", animation: "fall", animationTime: player.fallAnimTime };
    }
    if (!player.isGrounded) {
      if (player.airPhase === "transition") {
        return {
          state: "transition",
          animation: "transition",
          animationTime: player.transitionAnimTime
        };
      }
      if (player.velocity.y > 0.1) {
        return { state: "jump", animation: "jump", animationTime: player.jumpAnimTime };
      }
      return { state: "fall", animation: "fall", animationTime: player.fallAnimTime };
    }
    if (player.isMoving) {
      return { state: "walk", animation: "walk", animationTime: player.walkAnimTime };
    }
    return { state: "idle", animation: "idle", animationTime: player.idleAnimTime };
  }

  async setLocalAccessory(slot, accessoryId) {
    if (slot !== "hair" && slot !== "face") return false;
    if (this.accessories[slot]) {
      disposeGameAccessory(this.accessories[slot]);
      this.accessories[slot] = null;
    }
    this.accessoryIds[slot] = null;
    if (!accessoryId || !this.rig?.nodes.Head) {
      this.accessoryLoadTokens = this.accessoryLoadTokens || {};
      this.accessoryLoadTokens[slot] = (this.accessoryLoadTokens[slot] || 0) + 1;
      return true;
    }
    if (GAME_ACCESSORIES[accessoryId]?.slot !== slot) return false;

    this.accessoryLoadTokens = this.accessoryLoadTokens || {};
    const loadToken = (this.accessoryLoadTokens[slot] || 0) + 1;
    this.accessoryLoadTokens[slot] = loadToken;
    const assets = await loadGameAccessoryAssets(accessoryId);
    if (!this.isActive || !this.rig?.nodes.Head) return false;
    // A newer equip/unequip request for this slot superseded this one.
    if (this.accessoryLoadTokens[slot] !== loadToken) return false;
    if (this.accessories[slot]) {
      disposeGameAccessory(this.accessories[slot]);
      this.accessories[slot] = null;
    }
    this.accessories[slot] = createGamePalHairAttachment(
      assets,
      this.rig.meshContainers.Head,
      GAME_ACCESSORIES[accessoryId]?.wearScale || 0.49,
      GAME_ACCESSORIES[accessoryId]?.verticalOffset ?? (
        accessoryId === PAL_HAIR_ITEM_ID ? 0 : NON_PAL_HAIR_VERTICAL_OFFSET
      ),
      accessoryId
    );
    this.accessoryIds[slot] = accessoryId;
    this.rig.nodes.Head.add(this.accessories[slot]);
    return true;
  }

  sendGameState() {
    if (this.isLeavingGame || !this.gameSession || !this.playerController) return;

    const animationState = this.getLocalAnimationState();
    const sequence = ++this.gameStateSequence;
    try {
      this.gameSession.send({
        type: "state",
        sequence,
        gameId: this.gameId,
        model: "r6",
        position: this.playerController.position.toArray(),
        yaw: this.playerController.yaw,
        state: animationState.state,
        animation: animationState.animation,
        animationTime: animationState.animationTime,
        grounded: this.playerController.isGrounded,
        moving: this.playerController.isMoving,
        health: this.playerController.health,
        velocity: this.playerController.velocity.toArray(),
        accessory: this.accessoryIds.face || this.accessoryIds.hair || null,
        hair: this.accessoryIds.hair || null,
        faceAccessory: this.accessoryIds.face || null,
        face: this.faceId || null,
        shirt: this.clothingIds.shirt || null,
        pants: this.clothingIds.pants || null,
        bodyColors: Object.fromEntries(
          Object.entries(this.bodyColors || this.rig.bodyColors).map(([partName, color]) => [
            partName,
            typeof color === "object" ? color.name : color
          ])
        ),
      });
    } catch (error) {
      console.warn("Could not send game state:", error);
    }
  }

  async initUserIdentity() {
    const username = document.getElementById("kavora-username");
    if (!username) return;

    try {
      const user = await window.kavora?.getUser?.();
      if (user?.username) {
        this.chatUsername = user.username;
        username.textContent = user.username;
      }
    } catch (error) {
      console.warn("Could not load the current KAVORA user:", error);
    }
  }

  initShiftLockUI() {
    const crosshair = document.getElementById("crosshair");
    const shiftLockBtn = document.getElementById("touch-shiftlock-btn");

    this.playerController.onShiftLockChange = (isActive) => {
      document.body.classList.toggle("shift-lock-active", isActive);
      if (crosshair) {
        crosshair.classList.toggle("active", isActive);
      }
      if (shiftLockBtn) {
        shiftLockBtn.classList.toggle("active", isActive);
      }
    };
  }

  initHealthUI() {
    const healthbar = document.querySelector(".healthbar");
    const healthbarFill = document.querySelector(".healthbar-fill");
    if (!healthbar || !healthbarFill) return;

    const updateHealth = (health, maxHealth) => {
      const max = Math.max(1, Number(maxHealth) || 100);
      const current = Math.min(max, Math.max(0, Number(health) || 0));
      const percent = (current / max) * 100;
      healthbarFill.style.width = `${percent}%`;
      healthbar.setAttribute("aria-valuenow", String(Math.round(current)));
    };

    this.playerController.onHealthChange = updateHealth;
    updateHealth(this.playerController.health, this.playerController.maxHealth);
  }

  initGameMenu() {
    const homeButton = document.getElementById("home-button");
    const gameMenu = document.getElementById("game-menu");
    const backdrop = document.getElementById("game-menu-backdrop");
    const resumeButton = document.getElementById("resume-game-button");
    const resetCharacterButton = document.getElementById("reset-character-button");
    const settingsButton = document.getElementById("game-settings-button");
    const settingsBackButton = document.getElementById("game-settings-back-button");
    const menuTabs = [...gameMenu.querySelectorAll(".game-menu-tab[data-game-tab]")];
    const menuPages = [...gameMenu.querySelectorAll(".game-menu-page[data-game-page]")];
    const simplePartsToggle = document.getElementById("simple-parts-toggle");
    const graphicsQualitySlider = document.getElementById("graphics-quality-slider");
    const graphicsQualityValue = document.getElementById("graphics-quality-value");
    const leaveGameButton = document.getElementById("leave-game-button");
    if (!homeButton || !gameMenu || !backdrop || !resumeButton) return;
    const signal = this.eventController.signal;

    const setActiveTab = (tabName) => {
      const nextTab = menuTabs.some((tab) => tab.dataset.gameTab === tabName)
        ? tabName
        : "players";
      menuTabs.forEach((tab) => {
        const isActive = tab.dataset.gameTab === nextTab;
        tab.classList.toggle("is-active", isActive);
        tab.setAttribute("aria-selected", String(isActive));
      });
      menuPages.forEach((page) => {
        const isActive = page.dataset.gamePage === nextTab;
        page.classList.toggle("is-active", isActive);
        page.hidden = !isActive;
        page.setAttribute("aria-hidden", String(!isActive));
      });
      gameMenu.dataset.activeTab = nextTab;
      gameMenu.classList.toggle("game-menu--settings-open", nextTab === "settings");
    };

    const setSettingsOpen = (isOpen) => {
      setActiveTab(isOpen ? "settings" : "players");
    };

    const setMenuOpen = (isOpen) => {
      if (!isOpen) setSettingsOpen(false);
      homeButton.classList.toggle("is-active", isOpen);
      setTopbarIconState(homeButton, isOpen);
      homeButton.setAttribute("aria-expanded", String(isOpen));
      gameMenu.classList.toggle("is-open", isOpen);
      gameMenu.setAttribute("aria-hidden", String(!isOpen));
      gameMenu.inert = !isOpen;
      backdrop.classList.toggle("is-open", isOpen);
      backdrop.setAttribute("aria-hidden", String(!isOpen));
      backdrop.inert = !isOpen;
      document.body.classList.toggle("game-menu-open", isOpen);
      this.playerController?.setInputEnabled(!isOpen);
      this.cameraController?.setInputEnabled(!isOpen);
    };

    const openMenuFromPointer = () => {
      setMenuOpen(true);
    };

    // Pointer-down keeps the pause button responsive even while the render
    // loop is busy and a browser delays the follow-up click event.
    homeButton.addEventListener("pointerdown", openMenuFromPointer, { signal });
    homeButton.addEventListener("click", openMenuFromPointer, { signal });

    menuTabs.forEach((tab) => {
      const activateTab = () => {
        setActiveTab(tab.dataset.gameTab);
      };
      tab.addEventListener("pointerdown", (event) => {
        if (event.button === 0) activateTab();
      }, { signal });
      tab.addEventListener("click", activateTab, { signal });
    });

    resumeButton.addEventListener("click", () => {
      setMenuOpen(false);
      homeButton.focus({ preventScroll: true });
    }, { signal });

    resetCharacterButton?.addEventListener("click", () => {
      this.playerController?.instantKill();
      setMenuOpen(false);
      homeButton.focus({ preventScroll: true });
    }, { signal });

    settingsBackButton?.addEventListener("click", () => {
      setSettingsOpen(false);
      settingsButton?.focus({ preventScroll: true });
    }, { signal });

    if (simplePartsToggle) {
      simplePartsToggle.checked = this.simpleParts;
      simplePartsToggle.addEventListener("change", () => {
        this.setSimpleParts(simplePartsToggle.checked);
      }, { signal });
    }

    if (graphicsQualitySlider) {
      graphicsQualitySlider.value = String(this.graphicsQuality);
      if (graphicsQualityValue) graphicsQualityValue.value = String(this.graphicsQuality);
      const updateGraphicsQuality = () => {
        const quality = Number(graphicsQualitySlider.value);
        this.setGraphicsQuality(quality);
        if (graphicsQualityValue) graphicsQualityValue.value = String(this.graphicsQuality);
      };
      graphicsQualitySlider.addEventListener("input", updateGraphicsQuality, { signal });
      graphicsQualitySlider.addEventListener("change", updateGraphicsQuality, { signal });
    }

    leaveGameButton?.addEventListener("click", () => {
      void this.leaveGame();
    }, { signal });

    window.addEventListener("keydown", (event) => {
      if (event.code !== "Escape" || event.repeat) return;
      event.preventDefault();
      setMenuOpen(!gameMenu.classList.contains("is-open"));
    }, { signal });

    setActiveTab("players");
    setMenuOpen(false);
  }

  async leaveGame() {
    if (this.isLeavingGame) return;
    this.isLeavingGame = true;
    const returnToStudio = window.__studioPlaytestActive === true;
    if (returnToStudio) {
      window.__studioStopPlaytest?.();
      return;
    }
    this.deactivate();
    window.__studioPlaytestActive = false;
      if (typeof window.__worldHqNavigate === "function") {
        window.__worldHqNavigate("/games");
      } else {
        window.history.pushState({}, "", "/games");
      }
  }

  initScene() {
    const viewportWidth = this.container.clientWidth || window.innerWidth;
    const viewportHeight = this.container.clientHeight || window.innerHeight;
    this.scene = new THREE.Scene();
    configureRetroScene(this.scene);
    this.skyboxReady = this.loadSkybox();

    this.camera = new THREE.PerspectiveCamera(
      54,
      viewportWidth / viewportHeight,
      0.1,
      600
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance"
    });
    this.renderer.setSize(viewportWidth, viewportHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    configureRetroRenderer(this.renderer);
    this.container.appendChild(this.renderer.domElement);
    this.composer = createRetroComposer(this.renderer, this.scene, this.camera);

    const { keyLight } = createRetroLights(this.scene);
    this.keyLight = keyLight;
    /*
     * The baseplate is 100x100, while the old 70x70 shadow frustum could
     * truncate shadows near the playable area's edges. Keep the frustum
     * centered over the world and give it enough room for the full
     * baseplate plus the shadows cast by elevated blocks.
     */
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 0.1;
    keyLight.shadow.camera.far = 240;
    keyLight.shadow.camera.left = -120;
    keyLight.shadow.camera.right = 120;
    keyLight.shadow.camera.top = 120;
    keyLight.shadow.camera.bottom = -120;
    keyLight.shadow.camera.updateProjectionMatrix();
    this.setGraphicsQuality(this.graphicsQuality);

    const resizeRenderer = () => {
      const width = this.container.clientWidth || window.innerWidth;
      const height = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
      this.composer?.setSize(width, height);
    };
    this.resizeObserver = new ResizeObserver(resizeRenderer);
    this.resizeObserver.observe(this.container);
    window.addEventListener("resize", resizeRenderer, { signal: this.eventController.signal });
  }

  loadSkybox() {
    return new Promise((resolve) => {
      new THREE.CubeTextureLoader().load(
        [
          "uploads/right.png",
          "uploads/left.png",
          "uploads/bottom.png",
          "uploads/top.png",
          "uploads/front.png",
          "uploads/back.png"
        ],
        (skybox) => {
          if (!this.isActive || !isGameRoute()) {
            skybox.dispose();
            resolve(false);
            return;
          }
          skybox.colorSpace = THREE.SRGBColorSpace;
          softenRetroSkybox(skybox);
          this.scene.background = skybox;
          resolve(true);
        },
        undefined,
        (error) => {
          console.error("Could not load skybox faces:", error);
          resolve(false);
        }
      );
    });
  }

  async loadPlayerAssets() {
    try {
      await this.world.ready;
      await hydrateGameAvatarLoadout();
      if (!this.isActive || !isGameRoute()) return;
      this.playerController.respawn(this.world.getRandomSpawnPosition());

      // Parse every animation clip before requesting the model asset.
      const [
        idleResponse,
        walkResponse,
        jumpResponse,
        fallResponse,
        transitionResponse,
        climbResponse
      ] = await Promise.all([
        fetch("uploads/sigma.rbxmx"),
        fetch("uploads/sigma2.rbxmx"),
        fetch("uploads/sigma3.rbxmx"),
        fetch("uploads/sigma4.rbxmx"),
        fetch("uploads/sigma5.rbxmx"),
        fetch("uploads/sigma6.rbxmx")
      ]);

      if (
        !idleResponse.ok ||
        !walkResponse.ok ||
        !jumpResponse.ok ||
        !fallResponse.ok ||
        !transitionResponse.ok ||
        !climbResponse.ok
      ) {
        throw new Error("A player asset could not be loaded.");
      }

      const [idleXml, walkXml, jumpXml, fallXml, transitionXml, climbXml] = await Promise.all([
        idleResponse.text(),
        walkResponse.text(),
        jumpResponse.text(),
        fallResponse.text(),
        transitionResponse.text(),
        climbResponse.text()
      ]);

      const animations = {
        idle: parseRbxmxAnimation(idleXml),
        walk: parseRbxmxAnimation(walkXml),
        jump: parseRbxmxAnimation(jumpXml),
        fall: parseRbxmxAnimation(fallXml),
        transition: parseRbxmxAnimation(transitionXml),
        climb: parseRbxmxAnimation(climbXml)
      };
      if (Object.values(animations).some((animation) => animation.keyframes.length === 0)) {
        throw new Error("An animation clip did not contain any keyframes.");
      }

      await this.soundManager.ready;
      if (!this.isActive || !isGameRoute()) return;

      const brickColorResponse = await fetch("brickcolors.json");
      if (!brickColorResponse.ok) {
        throw new Error("The BrickColor palette could not be loaded.");
      }
      const brickColors = await brickColorResponse.json();
      if (!Array.isArray(brickColors) || brickColors.length === 0) {
        throw new Error("The BrickColor palette is empty.");
      }
      this.world.setBrickColors(brickColors);
      this.rig.setBrickColors(brickColors);
      this.bodyColors = getSavedBodyColors(brickColors);
      Object.entries(this.bodyColors).forEach(([partName, color]) => {
        this.rig.bodyColors[partName] = color.name;
      });

      this.playerController.setIdleAnimation(animations.idle, AnimationPriority.Idle);
      this.playerController.setWalkAnimation(animations.walk, AnimationPriority.Movement);
      this.playerController.setJumpAnimation(animations.jump, AnimationPriority.Action);
      this.playerController.setFallAnimation(animations.fall, AnimationPriority.Action);
      this.playerController.setTransitionAnimation(
        animations.transition,
        AnimationPriority.Action
      );
      this.playerController.setClimbAnimation(animations.climb, AnimationPriority.Action);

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
                if (!this.isActive || !isGameRoute()) {
                  loadedTexture.dispose();
                  resolve([surfaceName, null]);
                  return;
                }
                loadedTexture.colorSpace = THREE.SRGBColorSpace;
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
      const surfaceTextures = new Map(
        surfaceTextureEntries.filter(([, texture]) => texture)
      );
      if (!surfaceTextures.has("Studs")) {
        throw new Error("The studs texture could not be loaded.");
      }
      this.world.setSurfaceTextures(surfaceTextures);

      // The model is not fetched or attached until all clips have been baked.
      const objResponse = await fetch("uploads/rig_r6_clothing_uv_bevels_r6_fixed2.obj");
      if (!objResponse.ok) {
        throw new Error("The player model could not be loaded.");
      }
      const objText = await objResponse.text();

      const texture = await new Promise((resolve) => {
        new THREE.TextureLoader().load(
          "uploads/Rig1_diff.png",
          (loadedTexture) => {
            if (!this.isActive || !isGameRoute()) {
              loadedTexture.dispose();
              resolve(null);
              return;
            }
            loadedTexture.colorSpace = THREE.SRGBColorSpace;
            loadedTexture.flipY = true;
            resolve(loadedTexture);
          },
          undefined,
          () => resolve(null)
        );
      });
      const faceImage = await new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = "uploads/face.png";
      });

      const geometries = parseObjGeometries(objText);
      if (!this.isActive || !isGameRoute()) return;
      const wornFaceId = getWornFaceId();
      const wornFaceImage = wornFaceId
        ? await loadFaceImage(FACE_ITEMS_BY_ID.get(wornFaceId))
        : null;
      this.faceId = wornFaceId;
      const wornClothingIds = getSavedWornClothingIds();
      const clothingTextures = { shirt: null, pants: null };
      await Promise.all(
        Object.entries(wornClothingIds).map(async ([type, clothingId]) => {
          if (!clothingId) return;
          try {
            clothingTextures[type] = await loadGameClothingTexture(clothingId);
          } catch (error) {
            console.warn(`Could not load the worn ${type} in-game:`, error);
          }
        })
      );
      this.clothingIds = wornClothingIds;
      this.clothingTextures = clothingTextures;
      this.rig.applyCustomModel(
        geometries,
        texture,
        isCustomFaceId(wornFaceId)
          ? wornFaceImage
          : wornFaceImage || faceImage,
        clothingTextures.shirt,
        clothingTextures.pants
      );
      this.syncLocalAvatar();
      const wornAccessoryIds = getSavedWornAccessoryIds();
      for (const [slot, wornAccessoryId] of Object.entries(wornAccessoryIds)) {
        if (!wornAccessoryId) continue;
        try {
          const ownershipResponse = await fetch(`/api/catalog/${wornAccessoryId}`, { cache: "no-store" });
          const ownership = await ownershipResponse.json();
          if (ownershipResponse.ok && ownership.owned && ownership.verified) {
            await this.setLocalAccessory(slot, wornAccessoryId);
          }
        } catch (error) {
          console.warn(`Could not restore the worn ${slot} accessory in-game:`, error);
        }
      }
      this.playerAssets = {
        geometries,
        texture,
        faceImage: isCustomFaceId(wornFaceId)
          ? wornFaceImage
          : wornFaceImage || faceImage,
        defaultFaceImage: faceImage,
        animations,
        brickColors
      };
      this.playerController.setInputEnabled(
        !document.body.classList.contains("game-menu-open")
      );
      this.syncLocalAvatar();
      if (document.fonts?.load) {
        await document.fonts.load('400 42px "Source Sans Pro"');
      }
      if (!this.isActive || !isGameRoute()) return;
      this.gameSessionReady = this.connectGameSession();
      await this.gameSessionReady;
    } catch (error) {
      console.error("Could not load player assets:", error);
    } finally {
      this.finishLoadingScreen();
    }
  }

  initMobileControls() {
    const joystickZone = document.getElementById("joystick-zone");
    const joystickKnob = document.getElementById("joystick-knob");
    const jumpButton = document.getElementById("touch-jump-btn");
    const jumpImage = jumpButton?.querySelector("img");
    if (!joystickZone || !joystickKnob) return;
    const signal = this.eventController.signal;

    let touchId = null;
    let startX = 0;
    let startY = 0;
    const maxRadius = 45;

    joystickZone.addEventListener("touchstart", (event) => {
      event.preventDefault();
      const touch = event.changedTouches[0];
      touchId = touch.identifier;
      const rect = joystickZone.getBoundingClientRect();
      startX = rect.left + rect.width / 2;
      startY = rect.top + rect.height / 2;
    }, { passive: false, signal });

    joystickZone.addEventListener("touchmove", (event) => {
      event.preventDefault();
      for (const touch of event.changedTouches) {
        if (touch.identifier !== touchId) continue;
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const distance = Math.min(Math.hypot(dx, dy), maxRadius);
        const angle = Math.atan2(dy, dx);
        const knobX = Math.cos(angle) * distance;
        const knobY = Math.sin(angle) * distance;
        joystickKnob.style.transform = `translate(${knobX}px, ${knobY}px)`;
        this.playerController.setVirtualInput(knobX / maxRadius, -knobY / maxRadius);
      }
    }, { passive: false, signal });

    const resetJoystick = (event) => {
      for (const touch of event.changedTouches) {
        if (touch.identifier !== touchId) continue;
        touchId = null;
        joystickKnob.style.transform = "translate(0, 0)";
        this.playerController.setVirtualInput(0, 0);
      }
    };
    joystickZone.addEventListener("touchend", resetJoystick, { signal });
    joystickZone.addEventListener("touchcancel", resetJoystick, { signal });

    const setJumpVisual = (pressed) => {
      if (!jumpButton || !jumpImage) return;
      jumpButton.classList.toggle("is-pressed", pressed);
      jumpButton.setAttribute("aria-pressed", String(pressed));
      jumpImage.src = pressed
        ? jumpButton.dataset.pressedSrc
        : jumpButton.dataset.normalSrc;
    };

    const releaseJump = () => {
      this.playerController.setVirtualJump(false);
      setJumpVisual(false);
    };

    jumpButton?.addEventListener("touchstart", (event) => {
      event.preventDefault();
      this.playerController.setVirtualJump(true);
      setJumpVisual(true);
    }, { passive: false, signal });
    jumpButton?.addEventListener("touchend", (event) => {
      event.preventDefault();
      releaseJump();
    }, { passive: false, signal });
    jumpButton?.addEventListener("touchcancel", (event) => {
      event.preventDefault();
      releaseJump();
    }, { signal });
    jumpButton?.addEventListener("touchmove", (event) => {
      event.preventDefault();
    }, { passive: false, signal });
    window.addEventListener("blur", releaseJump, { signal });

    const shiftLockBtn = document.getElementById("touch-shiftlock-btn");
    shiftLockBtn?.addEventListener("touchstart", (event) => {
      event.preventDefault();
      this.playerController.toggleShiftLock();
    }, { passive: false, signal });
    shiftLockBtn?.addEventListener("click", () => {
      this.playerController.toggleShiftLock();
    }, { signal });
  }

  animate() {
    if (!this.isActive || !isGameRoute()) return;
    this.animationFrame = requestAnimationFrame(() => this.animate());
    // Keep every simulation step frame-rate independent and bounded. A tab
    // that was backgrounded can otherwise hand physics a multi-second step.
    const deltaTime = Math.min(this.clock.getDelta(), 0.05);

    this.world?.updatePhysics?.(
      deltaTime,
      this.playerController,
      true
    );
    this.playerController.update(deltaTime);
    // Evaluate script touch events after movement/jump resolution. A jump
    // and a contact can happen in the same frame; checking before the
    // controller update misses that one-frame overlap.
    this.world?.updateScriptTouches?.(this.playerController);
    this.updateLocalChatBubbles();
    this.cameraController.update(deltaTime, this.playerController.position);
    this.world?.updateRenderCulling(this.playerController.position, this.camera);
    for (const remote of this.remotePlayers.values()) {
      remote.update(deltaTime);
    }
    this.gameStateAccumulator += deltaTime;
    if (this.gameStateAccumulator >= 1 / 30) {
      this.gameStateAccumulator %= 1 / 30;
      this.sendGameState();
    }
    if (!this.isActive || !isGameRoute()) return;
    this.composer?.render();
  }
}

export function syncGameRoute() {
  if (isGameRoute()) {
    if (window.__publishedGameLoading) return;
    if (!window.app?.isActive) {
      window.app = new MovementCore();
    }
    return;
  }

  window.app?.deactivate?.();
  window.app = null;
  setGameSurfaceActive(false);
}

window.addEventListener("popstate", syncGameRoute);
if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", syncGameRoute, { once: true });
} else {
  syncGameRoute();
}
