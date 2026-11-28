import * as THREE from "https://esm.sh/three@0.160.0";
import { R6Rig, parseObjGeometries } from "./r6-rig.js";
import {
  DEFAULT_FACE_ID,
  DEFAULT_FACE_ITEM,
  FACE_ITEMS,
  FACE_ITEMS_BY_ID,
  WORN_FACE_STORAGE_KEY,
  getWornFaceId,
  isCustomFaceId,
  loadFaceImage,
  registerFaceItem,
  saveWornFace
} from "./avatar-catalog.js";
import {
  getAccessoryAttachmentData,
  getHeadAttachmentPosition
} from "./accessory-attachment-data.js";

const main = document.querySelector("main");
const characterLink = document.querySelector(".sidebar-button--character");
const homeLink = document.querySelector(".sidebar-button--home");
const gamesLink = document.querySelector(".primary-nav a[href='/games']");
const catalogLink = document.querySelector(".primary-nav a[href='/catalog']");
const developLink = document.querySelector(".primary-nav a[href='/develop']");
const robuxLink = document.querySelector(".primary-nav a[href='/credits']");
const homeSearchButton = document.querySelector(".home-search-button");
const mobileTabLinks = document.querySelectorAll(".mobile-tab");
const moreTab = document.querySelector(".mobile-tab--more");
let activePreview = null;
let purchasePreview = null;
let previewRequest = 0;
let profilePreview = null;
let homePreview = null;
let rigAssetsPromise = null;
let currentUsername = "Guest";
let gamesPlayerCountTimer = null;
const onlineBadgeTimers = new Set();
let gameModulePromise = null;
let studioModulePromise = null;
let robuxSetupPromise = null;
let gameRewardTimer = null;
let avatarLoadoutHydrationPromise = null;
let avatarLoadoutSavePromise = Promise.resolve();
let activeRouteKey = null;
if (!Number.isInteger(window.__publishedGameGeneration)) {
  window.__publishedGameGeneration = 0;
}

function bumpPublishedGameGeneration() {
  window.__publishedGameGeneration += 1;
  return window.__publishedGameGeneration;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatGameCreatedAt(value) {
  if (!value) return "Date unavailable";
  const rawValue = String(value);
  const normalizedValue = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(rawValue)
    ? `${rawValue.replace(" ", "T")}Z`
    : rawValue;
  const date = new Date(normalizedValue);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function getCurrentPath() {
  const path = window.location.pathname.replace(/\/+$/, "");
  return path || "/";
}

function migrateLegacyHashRoute() {
  const hash = window.location.hash;
  if (!hash) return;
  const legacyPath = hash.slice(1);
  const nextPath = legacyPath ? `/${legacyPath}` : "/";
  window.history.replaceState({}, "", nextPath);
}

function navigateTo(path, { replace = false } = {}) {
  const nextPath = String(path || "/").startsWith("/")
    ? String(path || "/")
    : `/${String(path || "")}`;
  const normalizedPath = nextPath.replace(/\/+$/, "") || "/";
  if (getCurrentPath() === normalizedPath) {
    return;
  }
  window.history[replace ? "replaceState" : "pushState"]({}, "", normalizedPath);
  renderRoute();
}

window.__worldHqNavigate = navigateTo;

document.addEventListener("click", (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) return;
  const link = event.target.closest?.("a[href]");
  if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  event.preventDefault();
  navigateTo(`${url.pathname}${url.search}`);
});

function getPublishedGameId() {
  const path = getCurrentPath();
  if (!path.startsWith("/game/")) return "";
  try {
    return decodeURIComponent(path.slice("/game/".length));
  } catch {
    return "";
  }
}

function getPlayableGameId() {
  const path = getCurrentPath();
  if (path === "/play") return "";
  if (!path.startsWith("/play/")) return "";
  try {
    return decodeURIComponent(path.slice("/play/".length));
  } catch {
    return "";
  }
}

function setMobileTabActive(tabName) {
  mobileTabLinks.forEach((link) => {
    if (link.dataset.mobileTab === tabName) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

function updatePageContext(path = getCurrentPath()) {
  const page = path === "/SignUp" ? "signup" : path === "/profile" ? "profile" : path === "/games"
    ? "games"
    : path === "/character"
      ? "character"
      : path === "/catalog" || path.startsWith("/catalog/")
        ? "catalog"
        : path === "/game" || path.startsWith("/game/")
          ? "game-detail"
          : "home";
  document.body.dataset.page = page;
  document.body.classList.toggle("page-signup", page === "signup");
  document.body.classList.toggle("page-profile", page === "profile");
  document.body.classList.toggle("page-games", page === "games");
  document.body.classList.toggle("page-character", page === "character");
  document.body.classList.toggle("page-catalog", page === "catalog");
  document.body.classList.toggle("page-game-detail", page === "game-detail");
  const mobileToolbarTitle = document.querySelector(".mobile-avatar-toolbar-title");
  if (mobileToolbarTitle) {
    mobileToolbarTitle.textContent = page === "catalog" ? "Catalog" : "Avatar";
  }
}

const PAL_HAIR_PRICE = 19;
const PAL_HAIR_WEAR_STORAGE_KEY = "world-hq-pal-hair-wearing";
const WORN_ACCESSORY_STORAGE_KEY = "world-hq-worn-accessory";
const WORN_HAIR_STORAGE_KEY = "world-hq-worn-hair";
const WORN_FACE_ACCESSORY_STORAGE_KEY = "world-hq-worn-face-accessory";
const WORN_HAT_STORAGE_KEY = "world-hq-worn-hat";
const WORN_SHIRT_STORAGE_KEY = "world-hq-worn-shirt";
const WORN_PANTS_STORAGE_KEY = "world-hq-worn-pants";
const NON_PAL_HAIR_VERTICAL_OFFSET = 0.12;
const ROBUX_PACKAGES = [
  { amount: 40, credits: 10 },
  { amount: 80, credits: 10 },
  { amount: 280, credits: 20 },
  { amount: 400, credits: 50 },
  { amount: 800, credits: 100 },
  { amount: 2000, credits: 250 },
  { amount: 4480, credits: 560 },
  { amount: 10000, credits: 1250 },
  { amount: 22500, credits: 2800 }
];
const CATALOG_ITEMS = [
  {
      id: "pal-hair",
      category: "Accessories",
      accessorySlot: "hair",
      attachmentMount: "HairAttachment",
      name: "Pal Hair",
      description: "Yeah buddy! Pal hair for the win.",
      creator: "ROBLOX",
      created: "10/14/2011",
      price: PAL_HAIR_PRICE,
      thumbnail: "uploads/pal-hair.png",
      mesh: "uploads/pal-hair.mesh",
      texture: "uploads/pal-hair-texture.png"
    },
  {
      id: "true-blue-hair",
      category: "Accessories",
      accessorySlot: "hair",
      attachmentMount: "HairAttachment",
      name: "True Blue Hair",
      description: "I like you best because you're true blue.",
      creator: "ROBLOX",
      created: "07/08/2016",
      price: 0,
      thumbnail: "uploads/true-blue-hair.png",
      mesh: "uploads/true-blue-hair.mesh",
      texture: "uploads/true-blue-hair-texture.png"
    },
  {
      id: "blonde-spiked-hair",
      category: "Accessories",
      accessorySlot: "hair",
      attachmentMount: "HairAttachment",
      name: "Blonde Spiked Hair",
      description: "A winning 'do.",
      creator: "ROBLOX",
      created: "03/02/2016",
      price: 0,
      wearScale: 0.29,
      thumbnail: "uploads/blonde-spiked-hair.png",
      mesh: "uploads/blonde-spiked-hair.mesh",
      texture: "uploads/blonde-spiked-hair-texture.png"
    },
  {
      id: "eye-poppers",
      category: "Accessories",
      accessorySlot: "face",
      attachmentMount: "FaceFrontAttachment",
      attachmentPosition: [3.93629307e-9, -0.300000191, -0.40027231],
      preserveOrigin: true,
      name: "Eye Poppers",
      description: "Say whaaaaaaaaaaaaaaaaa!?",
      creator: "Roblox",
      created: "09/12/2009",
      price: 95,
      catalogId: 15727015,
      sourceAssetId: 15727015,
      robloxUrl: "https://www.roblox.com/catalog/15727015/Eye-Poppers",
      thumbnail: "uploads/catalog/eye-poppers-thumbnail.png",
      mesh: "uploads/catalog/eye-poppers.mesh",
      texture: "uploads/catalog/eye-poppers-texture.png",
      wearScale: 0.483,
      verticalOffset: 0
    },
  {
      id: "blue-paintball-mask",
      category: "Accessories",
      accessorySlot: "face",
      attachmentMount: "HatAttachment",
      attachmentPosition: [8.65838956e-9, 0.5, -0.000272244215],
      preserveOrigin: true,
      name: "Blue Paintball Mask",
      description: "Better dead than red.",
      creator: "Roblox",
      created: "04/24/2009",
      price: 95,
      catalogId: 10130979,
      sourceAssetId: 10130979,
      robloxUrl: "https://www.roblox.com/catalog/10130979/Blue-Paintball-Mask",
      thumbnail: "uploads/catalog/blue-paintball-mask-thumbnail.png",
      mesh: "uploads/catalog/paintball-mask.mesh",
      texture: "uploads/catalog/blue-paintball-mask-texture.png",
      wearScale: 0.65,
      verticalOffset: 0
    },
  {
      id: "shirt-144076358",
      category: "Clothing",
      type: "shirt",
      name: "Blue and Black Motorcycle Shirt",
      description: "Shirt",
      creator: "Roblox",
      created: "01/27/2014",
      price: 0,
      catalogId: 144076358,
      sourceAssetId: 144076358,
      robloxUrl: "https://www.roblox.com/catalog/144076358/Blue-and-Black-Motorcycle-Shirt",
      thumbnail: "uploads/catalog/blue-and-black-motorcycle-shirt-thumbnail.png",
      model: "uploads/catalog/blue-and-black-motorcycle-shirt.xml",
      texture: "uploads/catalog/blue-and-black-motorcycle-shirt-texture.png"
    },
  {
      id: "shirt-382538059",
      category: "Clothing",
      type: "shirt",
      name: "Green Jersey",
      description: "",
      creator: "Roblox",
      created: "03/15/2016",
      price: 0,
      catalogId: 382538059,
      sourceAssetId: 382538059,
      robloxUrl: "https://www.roblox.com/catalog/382538059/Green-Jersey",
      thumbnail: "uploads/catalog/green-jersey-thumbnail.png",
      model: "uploads/catalog/green-jersey.xml",
      texture: "uploads/catalog/green-jersey-texture.png"
    },
  {
      id: "shirt-382538295",
      category: "Clothing",
      type: "shirt",
      name: "Guitar Tee with Black Jacket",
      description: "",
      creator: "Roblox",
      created: "03/15/2016",
      price: 0,
      catalogId: 382538295,
      sourceAssetId: 382538295,
      robloxUrl: "https://www.roblox.com/catalog/382538295/Guitar-Tee-with-Black-Jacket",
      thumbnail: "uploads/catalog/guitar-tee-black-jacket-thumbnail.png",
      model: "uploads/catalog/guitar-tee-black-jacket.xml",
      texture: "uploads/catalog/guitar-tee-black-jacket-texture.png"
    },
  {
      id: "pants-144076760",
      category: "Clothing",
      type: "pants",
      name: "Dark Green Jeans",
      description: "Pants",
      creator: "Roblox",
      created: "01/27/2014",
      price: 0,
      catalogId: 144076760,
      sourceAssetId: 144076760,
      robloxUrl: "https://www.roblox.com/catalog/144076760/Dark-Green-Jeans",
      thumbnail: "uploads/catalog/dark-green-jeans-thumbnail.png",
      model: "uploads/catalog/dark-green-jeans.xml",
      texture: "uploads/catalog/dark-green-jeans-texture.png"
    },
  {
      id: "pants-382538503",
      category: "Clothing",
      type: "pants",
      name: "Black Jeans with Sneakers",
      description: "",
      creator: "Roblox",
      created: "03/15/2016",
      price: 0,
      catalogId: 382538503,
      sourceAssetId: 382538503,
      robloxUrl: "https://www.roblox.com/catalog/382538503/Black-Jeans-with-Sneakers",
      thumbnail: "uploads/catalog/black-jeans-sneakers-thumbnail.png",
      model: "uploads/catalog/black-jeans-sneakers.xml",
      texture: "uploads/catalog/black-jeans-sneakers-texture.png"
    }

];
CATALOG_ITEMS.push(
  ...FACE_ITEMS.map((item) => ({ ...item, category: "Faces", type: "face" }))
);
const CATALOG_ITEMS_BY_ID = new Map(CATALOG_ITEMS.map((item) => [item.id, item]));
const clothingTexturePromises = new Map();

const BODY_PARTS = [
  { name: "Head", label: "Head", className: "body-part--head" },
  { name: "Torso", label: "Torso", className: "body-part--torso" },
  { name: "Left Arm", label: "Left arm", className: "body-part--left-arm" },
  { name: "Right Arm", label: "Right arm", className: "body-part--right-arm" },
  { name: "Left Leg", label: "Left leg", className: "body-part--left-leg" },
  { name: "Right Leg", label: "Right leg", className: "body-part--right-leg" }
];

const DEFAULT_BODY_COLORS = {
  "Head": "Bright yellow",
  "Torso": "Bright blue",
  "Left Arm": "Bright yellow",
  "Right Arm": "Bright yellow",
  "Left Leg": "Br. yellowish green",
  "Right Leg": "Br. yellowish green"
};
const BODY_COLOR_STORAGE_KEY = "world-hq-body-colors";

function colorDistance(first, second) {
  return Math.sqrt(
    first.rgb.reduce((total, value, index) => {
      const difference = value - second.rgb[index];
      return total + difference * difference;
    }, 0)
  );
}

function arrangeBrickColors(colors) {
  const remaining = [...colors];
  const arranged = [];

  while (remaining.length) {
    if (!arranged.length) {
      arranged.push(remaining.shift());
      continue;
    }

    const current = arranged[arranged.length - 1];
    let closestIndex = 0;
    let closestDistance = colorDistance(current, remaining[0]);
    for (let index = 1; index < remaining.length; index += 1) {
      const distance = colorDistance(current, remaining[index]);
      if (distance < closestDistance) {
        closestIndex = index;
        closestDistance = distance;
      }
    }
    arranged.push(remaining.splice(closestIndex, 1)[0]);
  }

  return arranged;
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
    BODY_PARTS.map((part) => {
      const saved = savedColors?.[part.name];
      const savedColor = saved && typeof saved === "object"
        ? colorsByNumber.get(String(saved.number)) || colorsByName.get(String(saved.name || "").toLowerCase())
        : colorsByName.get(String(saved || "").toLowerCase());
      const defaultColor = colorsByName.get(DEFAULT_BODY_COLORS[part.name].toLowerCase());
      return [part.name, savedColor || defaultColor || brickColors[0]];
    })
  );
}

function readStoredBodyColors() {
  try {
    return JSON.parse(localStorage.getItem(BODY_COLOR_STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function persistAvatarLoadout() {
  const payload = {
    face: getWornFaceId(),
    hair: getWornHairId(),
    faceAccessory: getWornFaceAccessoryId(),
    hat: getWornAccessoryId("hat"),
    shirt: getWornClothingId("shirt"),
    pants: getWornClothingId("pants"),
    bodyColors: readStoredBodyColors()
  };
  avatarLoadoutSavePromise = avatarLoadoutSavePromise
    .catch(() => {})
    .then(() => fetch("/api/avatar/loadout", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      }))
    .catch(() => {
      // Local storage remains the offline fallback when the account API is unavailable.
    });
}

async function loadCustomFacesFromServer() {
  try {
    const response = await fetch("/api/catalog/faces", { cache: "no-store" });
    if (!response.ok) return [];
    const data = await response.json();
    const faces = Array.isArray(data.faces) ? data.faces : [];
    faces.forEach((face) => {
      registerFaceItem(face);
      if (!CATALOG_ITEMS_BY_ID.has(face.id)) {
        CATALOG_ITEMS.push(face);
        CATALOG_ITEMS_BY_ID.set(face.id, face);
      }
    });
    return faces;
  } catch {
    return [];
  }
}

async function loadCustomShirtsFromServer() {
  try {
    const response = await fetch("/api/catalog/shirts", { cache: "no-store" });
    if (!response.ok) return [];
    const data = await response.json();
    const shirts = Array.isArray(data.shirts) ? data.shirts : [];
    shirts.forEach((shirt) => {
      if (!CATALOG_ITEMS_BY_ID.has(shirt.id)) {
        CATALOG_ITEMS.push(shirt);
        CATALOG_ITEMS_BY_ID.set(shirt.id, shirt);
      }
    });
    return shirts;
  } catch {
    return [];
  }
}

async function loadCustomPantsFromServer() {
  try {
    const response = await fetch("/api/catalog/pants", { cache: "no-store" });
    if (!response.ok) return [];
    const data = await response.json();
    const pants = Array.isArray(data.pants) ? data.pants : [];
    pants.forEach((item) => {
      if (!CATALOG_ITEMS_BY_ID.has(item.id)) {
        CATALOG_ITEMS.push(item);
        CATALOG_ITEMS_BY_ID.set(item.id, item);
      }
    });
    return pants;
  } catch {
    return [];
  }
}

async function loadCustomHatsFromServer() {
  try {
    const response = await fetch("/api/catalog/hats", { cache: "no-store" });
    if (!response.ok) return [];
    const data = await response.json();
    const hats = Array.isArray(data.hats) ? data.hats : [];
    hats.forEach((item) => {
      if (!CATALOG_ITEMS_BY_ID.has(item.id)) {
        CATALOG_ITEMS.push(item);
        CATALOG_ITEMS_BY_ID.set(item.id, item);
      }
    });
    return hats;
  } catch {
    return [];
  }
}

function withTimeout(promise, ms, fallback) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = window.setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([Promise.resolve(promise).catch(() => fallback), timeout])
    .finally(() => window.clearTimeout(timer));
}

function hydrateServerAvatarLoadout() {
  if (avatarLoadoutHydrationPromise) return avatarLoadoutHydrationPromise;
  avatarLoadoutHydrationPromise = Promise.all([
    withTimeout(loadCustomFacesFromServer(), 8000, []),
    withTimeout(loadCustomShirtsFromServer(), 8000, []),
    withTimeout(loadCustomPantsFromServer(), 8000, []),
    withTimeout(loadCustomHatsFromServer(), 8000, []),
    withTimeout(fetch("/api/avatar/loadout", { cache: "no-store" }), 8000, null)
  ]).then(async ([, , , , response]) => {
    if (!response || !response.ok) return;
    const data = await response.json();
    const loadout = data?.loadout;
    if (!data?.signedIn || !loadout) return;
    try {
      localStorage.setItem(WORN_FACE_STORAGE_KEY, loadout.face || "");
      localStorage.setItem(WORN_HAIR_STORAGE_KEY, loadout.hair || "");
      localStorage.setItem(WORN_FACE_ACCESSORY_STORAGE_KEY, loadout.faceAccessory || "");
      if (loadout.hat !== undefined) {
        localStorage.setItem(WORN_HAT_STORAGE_KEY, loadout.hat || "");
      }
      localStorage.setItem(WORN_ACCESSORY_STORAGE_KEY, loadout.faceAccessory || "");
      localStorage.setItem(WORN_SHIRT_STORAGE_KEY, loadout.shirt || "");
      localStorage.setItem(WORN_PANTS_STORAGE_KEY, loadout.pants || "");
      localStorage.setItem(BODY_COLOR_STORAGE_KEY, JSON.stringify(loadout.bodyColors || {}));
      if (!loadout.updatedAt) persistAvatarLoadout();
    } catch {
      // Continue with the in-memory/default loadout if storage is unavailable.
    }
  }).catch(() => {
    // Anonymous visitors and unpublished backends can use local storage normally.
  });
  return avatarLoadoutHydrationPromise;
}

function saveBodyColors(bodyColors) {
  try {
    const savedColors = Object.fromEntries(
      Object.entries(bodyColors).map(([partName, color]) => [
        partName,
        { name: color.name, number: color.number }
      ])
    );
    localStorage.setItem(BODY_COLOR_STORAGE_KEY, JSON.stringify(savedColors));
    persistAvatarLoadout();
  } catch (error) {
    // Storage can be unavailable in a restricted browser context.
  }
}

function loadRigAssets() {
  if (!rigAssetsPromise) {
    rigAssetsPromise = (async () => {
      const [objResponse, brickColorResponse] = await Promise.all([
        fetch("/uploads/rig_r6_clothing_uv_bevels_r6_fixed2.obj"),
        fetch("/brickcolors.json")
      ]);
      if (!objResponse.ok || !brickColorResponse.ok) {
        throw new Error("The avatar preview assets could not be loaded.");
      }

      const [objText, brickColors] = await Promise.all([
        objResponse.text(),
        brickColorResponse.json()
      ]);
      const texture = await new Promise((resolve, reject) => {
        new THREE.TextureLoader().load(
          "/uploads/Rig1_diff.png",
          (loadedTexture) => {
            loadedTexture.colorSpace = THREE.SRGBColorSpace;
            loadedTexture.flipY = true;
            resolve(loadedTexture);
          },
          undefined,
          reject
        );
      });
      const faceImage = await new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = "/uploads/face.png";
      });

      return {
        geometries: parseObjGeometries(objText),
        brickColors,
        texture,
        faceImage
      };
    })().catch((error) => {
      rigAssetsPromise = null;
      throw error;
    });
  }
  return rigAssetsPromise;
}

function disposePreview(state) {
  if (!state) return;

  state.disposed = true;
  cancelAnimationFrame(state.animationFrame);
  if (state.idleResetTimer) {
    clearTimeout(state.idleResetTimer);
    state.idleResetTimer = null;
  }
  state.removeInteractionListeners?.();
  state.resizeObserver?.disconnect();
  state.renderer?.forceContextLoss?.();
  state.renderer?.dispose();
  state.hair?.geometry?.dispose?.();
  ["hairAccessory", "faceAccessory", "hatAccessory"].forEach((key) => {
    if (!state[key]) return;
    disposeAccessory(state[key]);
    state[key] = null;
  });

  const disposedMaterials = new Set();
  state.scene?.traverse((object) => {
    if (object.material) {
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      materials.forEach((material) => {
        if (disposedMaterials.has(material)) return;
        disposedMaterials.add(material);
        material.map?.dispose();
        material.dispose();
      });
    }
  });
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
    const position = groups[index];
    const normal = groups[index + 1];
    const uv = groups[index + 2];
    positions.push(...position);
    normals.push(...normal);
    // Roblox's mesh UV origin is at the top of the texture.
    uvs.push(uv[0], 1 - uv[1]);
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

const accessoryAssetsPromises = new Map();

function loadAccessoryAssets(item) {
  if (!accessoryAssetsPromises.has(item.id)) {
    const assetsPromise = (async () => {
      const [meshResponse, texture] = await Promise.all([
        fetch(item.mesh),
        new Promise((resolve, reject) => {
          new THREE.TextureLoader().load(
            item.texture,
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
      const meshText = await meshResponse.text();
      return {
        geometry: parseRobloxMesh(meshText, item.preserveOrigin !== true),
        texture
      };
    })();
    accessoryAssetsPromises.set(item.id, assetsPromise);
  }
  return accessoryAssetsPromises.get(item.id);
}

function loadPalHairAssets() {
  return loadAccessoryAssets(CATALOG_ITEMS_BY_ID.get("pal-hair"));
}

function getPalHairWearing() {
  try {
    return getWornHairId() === "pal-hair";
  } catch (error) {
    return false;
  }
}

function savePalHairWearing(wearing) {
  saveWornAccessory("hair", wearing ? "pal-hair" : null);
}

function getWornAccessoryStorageKey(slot) {
  if (slot === "hair") return WORN_HAIR_STORAGE_KEY;
  if (slot === "hat") return WORN_HAT_STORAGE_KEY;
  return WORN_FACE_ACCESSORY_STORAGE_KEY;
}

function getWornAccessoryId(slot = "face") {
  const storageKey = getWornAccessoryStorageKey(slot);
  try {
    const savedAccessory = localStorage.getItem(storageKey);
    if (savedAccessory && CATALOG_ITEMS_BY_ID.get(savedAccessory)?.accessorySlot === slot) {
      return savedAccessory;
    }
    const legacyAccessory = localStorage.getItem(WORN_ACCESSORY_STORAGE_KEY);
    if (legacyAccessory && CATALOG_ITEMS_BY_ID.get(legacyAccessory)?.accessorySlot === slot) {
      return legacyAccessory;
    }
    if (slot === "hair" && localStorage.getItem(PAL_HAIR_WEAR_STORAGE_KEY) === "true") {
      return "pal-hair";
    }
    return null;
  } catch (error) {
    return null;
  }
}

function getWornHairId() {
  return getWornAccessoryId("hair");
}

function getWornFaceAccessoryId() {
  return getWornAccessoryId("face");
}

function saveWornAccessory(slotOrId, maybeAccessoryId) {
  const slot = maybeAccessoryId === undefined
    ? CATALOG_ITEMS_BY_ID.get(slotOrId)?.accessorySlot || "face"
    : slotOrId;
  const accessoryId = maybeAccessoryId === undefined ? slotOrId : maybeAccessoryId;
  const storageKey = getWornAccessoryStorageKey(slot);
  try {
    const normalizedId = accessoryId &&
      CATALOG_ITEMS_BY_ID.get(accessoryId)?.accessorySlot === slot
      ? accessoryId
      : "";
    localStorage.setItem(storageKey, normalizedId);
    if (slot === "hair") {
      localStorage.setItem(PAL_HAIR_WEAR_STORAGE_KEY, normalizedId === "pal-hair" ? "true" : "false");
    }
    // Keep the legacy key aligned with the face slot for older game clients.
    localStorage.setItem(WORN_ACCESSORY_STORAGE_KEY, slot === "face" ? normalizedId : (
      localStorage.getItem(WORN_FACE_ACCESSORY_STORAGE_KEY) || ""
    ));
    persistAvatarLoadout();
  } catch (error) {
    // Storage can be unavailable in a restricted browser context.
  }
}

function getWornClothingId(type) {
  const storageKey = type === "shirt"
    ? WORN_SHIRT_STORAGE_KEY
    : WORN_PANTS_STORAGE_KEY;
  try {
    const savedId = localStorage.getItem(storageKey);
    return CATALOG_ITEMS_BY_ID.get(savedId)?.type === type ? savedId : null;
  } catch (error) {
    return null;
  }
}

function saveWornClothing(type, clothingId) {
  const storageKey = type === "shirt"
    ? WORN_SHIRT_STORAGE_KEY
    : WORN_PANTS_STORAGE_KEY;
  try {
    const normalizedId = clothingId &&
      CATALOG_ITEMS_BY_ID.get(clothingId)?.type === type
      ? clothingId
      : "";
    localStorage.setItem(storageKey, normalizedId);
    persistAvatarLoadout();
  } catch (error) {
    // Storage can be unavailable in a restricted browser context.
  }
}

function loadClothingTexture(item) {
  if (!item?.texture || (item.type !== "shirt" && item.type !== "pants")) {
    return Promise.reject(new Error("Unknown clothing item."));
  }
  if (!clothingTexturePromises.has(item.id)) {
    const texturePromise = new Promise((resolve, reject) => {
      new THREE.TextureLoader().load(
        item.texture,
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
      clothingTexturePromises.delete(item.id);
      throw error;
    });
    clothingTexturePromises.set(item.id, texturePromise);
  }
  return clothingTexturePromises.get(item.id);
}

function disposeAccessory(accessory) {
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

function createAccessoryAttachment(
  assets,
  headMesh,
  itemOrScale = null,
  legacyVerticalOffset = 0
) {
  const item = itemOrScale && typeof itemOrScale === "object" ? itemOrScale : null;
  const wearScale = item?.wearScale || (
    typeof itemOrScale === "number" ? itemOrScale : 0.49
  );
  const verticalOffset = item?.verticalOffset ?? (
    typeof itemOrScale === "number"
      ? legacyVerticalOffset
      : item?.accessorySlot === "hair" && item.id !== "pal-hair"
        ? NON_PAL_HAIR_VERTICAL_OFFSET
        : 0
  );
  const attachmentData = getAccessoryAttachmentData(item);
  const attachmentMount = attachmentData.name;
  const effectiveWearScale = attachmentMount === "FaceFrontAttachment"
    ? wearScale * 1.05
    : wearScale;
  const attachment = new THREE.Group();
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
    roughness: 0.68,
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

function createPalHairAttachment(assets, headMesh) {
  return createAccessoryAttachment(assets, headMesh);
}

async function setPreviewAccessory(state, slot, accessoryId) {
  if (!state?.rig) return false;
  if (slot !== "hair" && slot !== "face" && slot !== "hat") return false;
  const stateKey = slot === "hair"
    ? "hairAccessory"
    : slot === "hat"
      ? "hatAccessory"
      : "faceAccessory";
  if (state[stateKey]) {
    disposeAccessory(state[stateKey]);
    state[stateKey] = null;
  }
  if (!accessoryId) {
    state.render?.();
    return true;
  }

  const item = CATALOG_ITEMS_BY_ID.get(accessoryId);
  if (!item || item.accessorySlot !== slot) return false;
  const assets = await loadAccessoryAssets(item);
  if (!state.rig) return false;
  const headNode = state.rig.nodes.Head;
  if (!headNode) return false;
  state[stateKey] = createAccessoryAttachment(
    assets,
    state.rig.meshContainers.Head,
    item
  );
  // Parenting to the named Roblox mount on the Head node keeps hair and face
  // accessories in independent slots so both can be worn at once.
  headNode.add(state[stateKey]);
  state.render?.();
  return true;
}

async function setPreviewClothing(state, type, clothingId) {
  if (!state?.rig || !state.faceAssets) return false;
  if (type !== "shirt" && type !== "pants") return false;

  const item = clothingId ? CATALOG_ITEMS_BY_ID.get(clothingId) : null;
  if (clothingId && item?.type !== type) return false;

  let texture = null;
  try {
    if (item) texture = await loadClothingTexture(item);
  } catch (error) {
    console.error(`Could not load ${type} texture:`, error);
    return false;
  }

  if (!state.clothingAssets) {
    state.clothingAssets = { shirt: null, pants: null };
  }
  state.clothingAssets[type] = item && texture
    ? { id: item.id, texture }
    : null;

  const faceImage = state.faceAssets.currentFaceImage || state.faceAssets.defaultFaceImage;
  state.rig.applyCustomModel(
    state.faceAssets.geometries,
    state.faceAssets.texture,
    faceImage,
    state.clothingAssets.shirt?.texture || null,
    state.clothingAssets.pants?.texture || null
  );
  state.render?.();
  return true;
}

async function setPreviewFace(state, faceId) {
  if (!state?.rig || !state.faceAssets) return false;
  const faceItem = faceId ? FACE_ITEMS_BY_ID.get(faceId) : null;
  if (faceId && !faceItem) return false;
  const faceImage = faceItem
    ? await loadFaceImage(faceItem)
    : state.faceAssets.defaultFaceImage;
  if (!state.rig || !state.faceAssets) return false;
  state.faceAssets.currentFaceImage = faceImage;
  state.rig.applyCustomModel(
    state.faceAssets.geometries,
    state.faceAssets.texture,
    faceImage,
    state.clothingAssets?.shirt?.texture || null,
    state.clothingAssets?.pants?.texture || null
  );
  state.render?.();
  return true;
}

async function syncPreviewAccessory(state, slot, accessoryId) {
  if (!state?.accessoryReady) return;
  await state.accessoryReady;
  if (typeof state.setAccessoryWearing === "function") {
    await state.setAccessoryWearing(slot, accessoryId);
  }
}

async function syncPreviewFace(state, faceId) {
  if (!state?.faceReady) return;
  await state.faceReady;
  if (typeof state.setFaceWearing === "function") {
    await state.setFaceWearing(faceId);
  }
}

async function syncPreviewClothing(state, type, clothingId) {
  if (!state?.clothingReady) return;
  await state.clothingReady;
  if (typeof state.setClothingWearing === "function") {
    await state.setClothingWearing(type, clothingId);
  }
}

function stopGamesPlayerCountUpdates() {
  if (gamesPlayerCountTimer) {
    clearInterval(gamesPlayerCountTimer);
    gamesPlayerCountTimer = null;
  }
  onlineBadgeTimers.forEach((timer) => clearInterval(timer));
  onlineBadgeTimers.clear();
}

function renderRobuxBalance(balance) {
  const count = document.querySelector("#robux-count");
  if (!count) return;
  const safeBalance = Number.isSafeInteger(Number(balance))
    ? Math.max(0, Number(balance))
    : 0;
  count.textContent = safeBalance.toLocaleString();
  count.parentElement?.setAttribute(
    "aria-label",
    `${safeBalance.toLocaleString()} Robux`
  );
}

async function refreshRobuxBalance() {
  try {
    const response = await fetch("/api/robux", { cache: "no-store" });
    if (!response.ok) throw new Error(`Robux balance request failed: ${response.status}`);
    const data = await response.json();
    renderRobuxBalance(data.balance);
  } catch (error) {
    // Keep the counter usable while the backend is unavailable.
    renderRobuxBalance(0);
  }
}

function setupRobuxCounter() {
  if (robuxSetupPromise) return robuxSetupPromise;
  robuxSetupPromise = refreshRobuxBalance().catch((error) => {
    robuxSetupPromise = null;
    console.warn("Could not initialize KAVORA balance:", error);
  });
  return robuxSetupPromise;
}

function showHomepageSurface() {
  if (gameRewardTimer) { window.clearInterval(gameRewardTimer); gameRewardTimer = null; }
  disposePurchasePreview();
  bumpPublishedGameGeneration();
  window.app?.deactivate?.();
  window.app = null;
  window.__publishedGame = null;
  window.__publishedGameLoading = null;
  document.getElementById("homepage-shell")?.removeAttribute("hidden");
  document.getElementById("game-shell")?.setAttribute("hidden", "");
  const gameStylesheet = document.getElementById("game-stylesheet");
  if (gameStylesheet) gameStylesheet.disabled = true;
  document.body.classList.remove("game-active");
}

function disposePurchasePreview() {
  if (!purchasePreview) return;
  disposePreview(purchasePreview);
  purchasePreview = null;
}

function loadGameModule() {
  if (!gameModulePromise) {
    gameModulePromise = import("./app.js").catch((error) => {
      gameModulePromise = null;
      console.error("Could not start the game:", error);
      if (getCurrentPath() === "/play" || getCurrentPath().startsWith("/play/")) {
        navigateTo(window.__studioPlaytestActive ? "/studio" : "/games");
      }
      return null;
    });
  }
  return gameModulePromise;
}

function loadStudioModule() {
  if (!studioModulePromise) {
    studioModulePromise = new Promise((resolve, reject) => {
      let stylesheet = document.querySelector("link[data-studio-stylesheet]");
      if (!stylesheet) {
        stylesheet = document.createElement("link");
        stylesheet.rel = "stylesheet";
        stylesheet.href = "studio.css";
        stylesheet.dataset.studioStylesheet = "true";
        document.head.append(stylesheet);
      }
      const loadModule = () => {
        import("./studio.js").then(resolve).catch(reject);
      };
      if (stylesheet.sheet) {
        loadModule();
      } else {
        stylesheet.addEventListener("load", loadModule, { once: true });
        stylesheet.addEventListener("error", () => reject(new Error("Could not load Studio styles.")), { once: true });
      }
    }).catch((error) => {
      studioModulePromise = null;
      console.error("Could not load Studio:", error);
    });
  }
  return studioModulePromise;
}

function gameLikeRate(id) {
  let hash = 0;
  const input = String(id || "");
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return 86 + (hash % 14);
}

function formatPlayerCount(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`;
  return String(n);
}

function formatGamePlays(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return "0";
  return Math.floor(n).toLocaleString();
}

function buildGameBadges(game, likeRate) {
  const filledSegments = Math.max(1, Math.min(7, Math.round(likeRate / 14)));
  const ratingSegments = Array.from({ length: 7 }, (_, index) => (
    `<span class="game-card-rating-segment${index < filledSegments ? " is-filled" : ""}" aria-hidden="true"></span>`
  )).join("");
  return `
    <div class="game-card-media">
      <img class="game-card-thumbnail" src="${escapeHtml(game.thumbnailUrl)}" alt="${escapeHtml(game.name)}">
    </div>
    <div class="game-card-stats">
      <p class="game-card-online-line" aria-label="Online players" aria-live="polite">
        <span class="game-card-badge-dot" aria-hidden="true"></span>
        <span class="game-card-badge-online-count">0</span>
        <span>Players Online</span>
      </p>
      <div class="game-card-like-line" aria-label="${likeRate}% like rate">
        <span class="game-card-like-icon game-icon game-icon--thumb-up" aria-hidden="true"></span>
        <span class="game-card-rating-bar">${ratingSegments}</span>
        <span class="game-card-like-rate">${likeRate}%</span>
      </div>
    </div>
  `;
}

function refreshOnlineBadge(card, gameId) {
  const countEl = card?.querySelector(".game-card-badge-online-count");
  if (!countEl) return;
  const tick = async () => {
    try {
      const response = await fetch(`/api/player-count?gameId=${encodeURIComponent(gameId)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("count request failed");
      const data = await response.json();
      countEl.textContent = formatPlayerCount(data?.count);
    } catch (error) {
      countEl.textContent = "0";
    }
  };
  tick();
  const timer = window.setInterval(tick, 10000);
  onlineBadgeTimers.add(timer);
}

function recordGamePlay(gameId) {
  return fetch(`/api/games/${encodeURIComponent(gameId)}/play`, {
    method: "POST",
    cache: "no-store"
  }).catch(() => null);
}

function createPublishedGameCard(game) {
  if (!game?.id || !game.name) return null;
  const card = document.createElement("a");
  card.className = "game-card game-card--published";
  card.href = `/game/${encodeURIComponent(game.id)}`;
  card.setAttribute("aria-label", `Play ${game.name}`);
  card.innerHTML = `
    ${buildGameBadges(game, gameLikeRate(game.id))}
    <div class="game-card-details">
      <h2 class="game-card-title">${escapeHtml(game.name)}</h2>
      <p class="game-card-creator">By ${escapeHtml(game.creator || "Creator")}</p>
    </div>
  `;
  refreshOnlineBadge(card, game.id);
  return card;
}

function filterGameCards(grid, query) {
  if (!grid) return;
  const normalizedQuery = String(query || "").trim().toLowerCase();
  grid.querySelectorAll(".game-card").forEach((card) => {
    card.hidden = Boolean(normalizedQuery) &&
      !card.textContent.toLowerCase().includes(normalizedQuery);
  });
}

function setupGamesSearch(view) {
  const form = document.querySelector(".search-form");
  const input = form?.querySelector("input");
  const grid = view.querySelector("[data-games-grid]");
  if (!form || !input || !grid) return;

  const applySearch = () => filterGameCards(grid, input.value);
  input.oninput = applySearch;
  form.onsubmit = (event) => {
    event.preventDefault();
    applySearch();
  };
  applySearch();
}

function setupFriendSearch(view) {
  const addButton = view.querySelector(".home-friends-add");
  const panel = view.querySelector(".friend-search-panel");
  const form = view.querySelector(".friend-search-form");
  const input = view.querySelector(".friend-search-input");
  const closeButton = view.querySelector(".friend-search-close");
  const result = view.querySelector(".friend-search-result");
  if (!addButton || !panel || !form || !input || !closeButton || !result) return;

  const closeSearch = () => {
    panel.hidden = true;
    result.replaceChildren();
  };

  addButton.addEventListener("click", () => {
    panel.hidden = false;
    input.focus();
  });
  closeButton.addEventListener("click", closeSearch);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const username = input.value.trim().replace(/^@+/, "");
    if (!username) {
      result.textContent = "Enter a username to search.";
      return;
    }
    if (!/^[a-zA-Z0-9_]{1,32}$/.test(username)) {
      result.textContent = "Use a valid username.";
      return;
    }

    result.textContent = "Checking who has played this game…";
    fetch(`/api/friends/search?gameId=main&username=${encodeURIComponent(username)}`, {
      cache: "no-store"
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not search players.");
      result.replaceChildren();
      if (!data.user) {
        result.textContent = "No KAVORA account found with that username.";
        return;
      }

      const row = document.createElement("div");
      row.className = "friend-search-match";
      const avatar = document.createElement("canvas");
      avatar.className = "friend-search-avatar friend-search-avatar--3d";
      avatar.setAttribute("aria-label", `${data.user.username} avatar`);
      const profileLink = document.createElement("a");
      profileLink.className = "friend-search-result-link";
      profileLink.href = `/profile?username=${encodeURIComponent(data.user.username)}`;
      profileLink.target = "_blank";
      profileLink.rel = "noopener";
      profileLink.textContent = `@${data.user.username}`;
      const requestButton = document.createElement("button");
      requestButton.type = "button";
      requestButton.className = "friend-search-request";
      requestButton.textContent = data.user.relationship === "pending"
        ? "Pending"
        : data.user.relationship === "accepted"
          ? "Friends"
          : "Send request";
      requestButton.disabled = ["pending", "accepted"].includes(data.user.relationship);
      requestButton.addEventListener("click", async () => {
        requestButton.disabled = true;
        requestButton.textContent = "Sending…";
        try {
          const requestResponse = await fetch("/api/friends/requests", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              recipientId: data.user.id,
              gameId: "main"
            })
          });
          const requestData = await requestResponse.json().catch(() => ({}));
          if (!requestResponse.ok) throw new Error(requestData.error || "Could not send request.");
          requestButton.textContent = "Pending";
        } catch (error) {
          requestButton.disabled = false;
          requestButton.textContent = "Send request";
          result.append(` ${error.message || "Could not send request."}`);
        }
      });
      row.append(avatar, profileLink, requestButton);
      result.append(row);
      fetch(`/api/profile?username=${encodeURIComponent(data.user.username)}`, { cache: "no-store" })
        .then(response => response.ok ? response.json() : null)
        .then(profile => {
          if (!profile?.user || !avatar.isConnected) return;
          if (profilePreview) disposePreview(profilePreview);
          void mountProfilePreview(avatar, false, profile.user.loadout || null);
        })
        .catch(() => {});
    }).catch((error) => {
      result.textContent = error.message || "Could not search players.";
    });
  });
}

function createHomeFriendCard(friend) {
  const card = document.createElement("a");
  card.className = "home-friend-card home-friend-card--profile";
  card.href = `/profile?username=${encodeURIComponent(friend.username)}`;
  card.target = "_blank";
  card.rel = "noopener";
  const avatar = document.createElement("img");
  avatar.className = "home-friend-avatar-image";
  avatar.src = "uploads/kavora-default-avatar.svg";
  avatar.alt = "";
  const name = document.createElement("strong");
  name.textContent = friend.username;
  card.append(avatar, name);
  return card;
}

async function loadHomeFriends(view) {
  const list = view.querySelector(".home-friends-list");
  const addButton = view.querySelector(".home-friends-add");
  const count = view.querySelector(".home-friends-count");
  if (!list || !addButton || !count) return;
  try {
    const response = await fetch("/api/friends?gameId=main", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not load friends.");
    const friends = Array.isArray(data.friends) ? data.friends : [];
    count.textContent = `(${friends.length})`;
    const empty = document.createElement("p");
    empty.className = "home-friends-empty";
    empty.textContent = data.signedIn
      ? friends.length ? "" : "No friends yet."
      : "Sign in to add friends.";
    list.replaceChildren(addButton, ...friends.map(createHomeFriendCard));
    if (empty.textContent) list.append(empty);
  } catch (error) {
    count.textContent = "(0)";
    list.replaceChildren(addButton);
    const empty = document.createElement("p");
    empty.className = "home-friends-empty";
    empty.textContent = "Sign in to add friends.";
    list.append(empty);
  }
}

async function refreshNotifications() {
  const panel = document.querySelector("#notifications-panel");
  const list = panel?.querySelector(".notifications-list");
  const badge = document.querySelector(".notifications-badge");
  if (!panel || !list || !badge) return;
  try {
    const response = await fetch("/api/notifications", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not load notifications.");
    const notifications = Array.isArray(data.notifications) ? data.notifications : [];
    const unread = Number(data.unread) || 0;
    badge.textContent = String(unread);
    badge.hidden = unread < 1;
    const button = document.querySelector(".notifications-button");
    button?.setAttribute("aria-label", unread ? `Notifications (${unread})` : "Notifications");
    list.replaceChildren();
    if (!notifications.length) {
      const empty = document.createElement("p");
      empty.textContent = data.signedIn ? "No new notifications." : "Sign in to receive notifications.";
      list.append(empty);
      return;
    }
    notifications.forEach((notification) => {
      const item = document.createElement("article");
      item.className = "notification-item";
      const title = document.createElement("strong");
      title.textContent = notification.title || "Notification";
      const body = document.createElement("p");
      body.textContent = notification.body || "";
      item.append(title, body);
      if (notification.kind === "friend_request" && notification.reference_id) {
        const actions = document.createElement("div");
        actions.className = "notification-request-actions";
        for (const action of ["accept", "decline"]) {
          const actionButton = document.createElement("button");
          actionButton.type = "button";
          actionButton.textContent = action === "accept" ? "Accept" : "Decline";
          actionButton.dataset.requestAction = action;
          actionButton.addEventListener("click", async () => {
            actionButton.disabled = true;
            const response = await fetch(
              `/api/friends/requests/${encodeURIComponent(notification.reference_id)}/respond`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ action })
              }
            );
            if (!response.ok) {
              actionButton.disabled = false;
              return;
            }
            await refreshNotifications();
            const homeView = document.querySelector(".home-view");
            if (homeView) await loadHomeFriends(homeView);
          });
          actions.append(actionButton);
        }
        item.append(actions);
      }
      list.append(item);
    });
  } catch {
    badge.hidden = true;
    list.replaceChildren();
    const empty = document.createElement("p");
    empty.textContent = "Notifications are unavailable right now.";
    list.append(empty);
  }
}

async function loadHomeGames(view) {
  const grid = view.querySelector("[data-home-games-grid]");
  if (!grid) return;
  try {
    const response = await fetch("/api/games", { cache: "no-store" });
    if (!response.ok) throw new Error(`Published games request failed: ${response.status}`);
    const data = await response.json();
    if (!view.isConnected) return;
    (Array.isArray(data.games) ? data.games : []).forEach((game) => {
      const card = createPublishedGameCard(game);
      if (card) grid.append(card);
    });
  } catch (error) {
    console.warn("Could not load home games:", error);
  }
}

const BUILT_IN_GAME = {
  id: "main",
  name: "Roblox HQ",
  description: "Explore the headquarters, build your own place, and hang out with other players.",
  creator: "Shedletsky",
  thumbnailUrl: "uploads/2026_09_04_0gn_Kleki.png",
  createdAt: "2008-03-30T00:00:00Z",
  updatedAt: "2015-09-07T00:00:00Z",
  plays: 0
};

function buildGameDetailView(game) {
  const safeGame = game || BUILT_IN_GAME;
  const gameId = safeGame.id || "main";
  const playPath = gameId === "main"
    ? "/play"
    : `/play/${encodeURIComponent(gameId)}`;
  const likeRate = gameLikeRate(gameId);
  const description = safeGame.description ||
    "Jump into this KAVORA place and make your own adventure.";
  const created = formatGameCreatedAt(safeGame.createdAt);
  const updated = formatGameCreatedAt(safeGame.updatedAt);

  return `
    <div class="game-detail-shell">
      <a class="game-detail-back" href="/games">&larr; All Games</a>
      <section class="game-detail-hero" aria-labelledby="game-detail-title">
        <div class="game-detail-art-wrap">
          <img
            class="game-detail-art"
            src="${escapeHtml(safeGame.thumbnailUrl || BUILT_IN_GAME.thumbnailUrl)}"
            alt="${escapeHtml(safeGame.name || BUILT_IN_GAME.name)} thumbnail"
          >
        </div>
        <div class="game-detail-summary">
          <h1 id="game-detail-title">${escapeHtml(safeGame.name || BUILT_IN_GAME.name)}</h1>
          <p class="game-detail-creator">By <span>${escapeHtml(safeGame.creator || "Creator")}</span></p>
          <a class="game-detail-play" href="${playPath}">Play</a>
          <div class="game-detail-reactions" aria-label="Game ratings">
            <span class="game-detail-reaction game-detail-reaction--favorite"><span class="game-icon game-icon--star" aria-hidden="true"></span> 594K+</span>
            <span class="game-detail-reaction game-detail-reaction--like"><span class="game-icon game-icon--thumb-up" aria-hidden="true"></span> 120K+</span>
            <span class="game-detail-reaction game-detail-reaction--dislike"><span class="game-icon game-icon--thumb-down" aria-hidden="true"></span> 8,554</span>
            <button class="game-detail-share" type="button" aria-label="Share game"><span class="game-icon game-icon--share" aria-hidden="true"></span></button>
          </div>
          <div class="game-detail-like-meter" aria-label="${likeRate}% like rate">
            <span style="width: ${likeRate}%"></span>
          </div>
        </div>
      </section>
      <nav class="game-detail-tabs" aria-label="Game sections">
        <button class="is-active" type="button">About</button>
        <button type="button">Store</button>
        <button type="button">Leaderboards</button>
        <button type="button">Servers</button>
      </nav>
      <section id="about" class="game-detail-about" aria-labelledby="game-detail-description-title">
        <h2 id="game-detail-description-title">Description</h2>
        <p>${escapeHtml(description)}</p>
        <div class="game-detail-facts">
          <div><span>Plays</span><strong data-game-detail-plays>${formatGamePlays(safeGame.plays)}</strong></div>
          <div><span>Created</span><strong>${escapeHtml(created)}</strong></div>
          <div><span>Updated</span><strong>${escapeHtml(updated)}</strong></div>
          <div><span>Max Players</span><strong>12</strong></div>
          <div><span>Genre</span><strong>Town and City</strong></div>
          <div><span>Online</span><strong data-game-detail-online aria-live="polite">0</strong></div>
        </div>
      </section>
    </div>
  `;
}

function refreshGameDetailOnline(view, gameId) {
  const countEl = view?.querySelector("[data-game-detail-online]");
  if (!countEl) return;
  const tick = async () => {
    try {
      const response = await fetch(`/api/player-count?gameId=${encodeURIComponent(gameId)}`, {
        cache: "no-store"
      });
      if (!response.ok) throw new Error("count request failed");
      const data = await response.json();
      countEl.textContent = formatPlayerCount(data?.count);
      const playsEl = view.querySelector("[data-game-detail-plays]");
      if (playsEl && data?.plays !== undefined) {
        playsEl.textContent = formatGamePlays(data.plays);
      }
    } catch {
      countEl.textContent = "0";
    }
  };
  void tick();
  const timer = window.setInterval(tick, 10000);
  onlineBadgeTimers.add(timer);
}

function setupGameDetail(view) {
  view.querySelectorAll(".game-detail-tabs button").forEach((button) => {
    button.addEventListener("click", () => {
      view.querySelectorAll(".game-detail-tabs button").forEach((tab) => {
        tab.classList.toggle("is-active", tab === button);
      });
    });
  });
  const shareButton = view.querySelector(".game-detail-share");
  shareButton?.addEventListener("click", async () => {
    const shareData = {
      title: view.querySelector("#game-detail-title")?.textContent || "Game",
      url: window.location.href
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(window.location.href);
        shareButton.innerHTML = '<span class="game-icon game-icon--check" aria-hidden="true"></span>';
        window.setTimeout(() => {
          shareButton.innerHTML = '<span class="game-icon game-icon--share" aria-hidden="true"></span>';
        }, 1200);
      }
    } catch {
      // Sharing can be dismissed by the visitor.
    }
  });
}

async function showGameDetails() {
  previewRequest += 1;
  const requestId = previewRequest;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;
  disposePreview(profilePreview);
  profilePreview = null;

  const view = document.createElement("section");
  view.className = "content-view game-detail-view";
  view.innerHTML = `
    <div class="game-detail-loading" role="status">Loading game...</div>
  `;
  main.replaceChildren(view);
  homeLink?.removeAttribute("aria-current");
  characterLink?.removeAttribute("aria-current");
  gamesLink?.setAttribute("aria-current", "page");
  catalogLink?.removeAttribute("aria-current");
  robuxLink?.removeAttribute("aria-current");
  setMobileTabActive("games");

  const publishedId = getPublishedGameId();
  const gameId = publishedId || "main";
  let game = BUILT_IN_GAME;
  if (publishedId) {
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(publishedId)}`, {
        cache: "no-store"
      });
      if (!response.ok) throw new Error("Game not found");
      const data = await response.json();
      game = data.game;
    } catch (error) {
      if (requestId !== previewRequest) return;
      console.error("Could not load game details:", error);
      navigateTo("/games");
      return;
    }
  }

  if (requestId !== previewRequest || !view.isConnected) return;
  view.innerHTML = buildGameDetailView(game);
  setupGameDetail(view);
  refreshGameDetailOnline(view, gameId);
}

function showHome() {
  previewRequest += 1;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;

  const view = document.createElement("section");
  view.className = "content-view home-view";
  view.innerHTML = `
    <div class="home-welcome">
      <canvas class="home-avatar-preview" aria-label="Avatar profile picture"></canvas>
      <p class="home-greeting">
        <span class="home-greeting-prefix">Hello, </span>
        <span class="home-greeting-username"></span><span class="home-greeting-suffix">!</span>
      </p>
    </div>
    <section class="home-friends-bar" aria-labelledby="friends-heading">
      <div class="home-friends-heading">
        <h2 id="friends-heading">Friends <span class="home-friends-count">(0)</span></h2>
        <div class="home-friends-actions">
          <button class="home-friends-see-all" type="button">See All</button>
        </div>
      </div>
      <div class="home-friends-list" aria-label="Friends">
        <button class="home-friend-card home-friend-card--add home-friends-add" type="button">
          <span class="home-friend-add-icon" aria-hidden="true">
            <img src="uploads/tab_icon_profile.png" alt="">
          </span>
          <span>Add Friends</span>
        </button>
        <p class="home-friends-empty">No friends yet.</p>
      </div>
      <div class="friend-search-panel" hidden>
        <form class="friend-search-form">
          <input class="friend-search-input" type="search" autocomplete="off" placeholder="Search by username" aria-label="Search friends">
          <button type="submit">Search</button>
          <button class="friend-search-close" type="button" aria-label="Close friend search">&times;</button>
        </form>
        <p class="friend-search-result" role="status" aria-live="polite"></p>
      </div>
    </section>
    <section class="home-games-section" aria-labelledby="home-games-heading">
      <div class="home-games-heading">
        <h2 id="home-games-heading">GAMES</h2>
        <a class="home-games-see-all" href="/games">See All</a>
      </div>
      <div class="games-grid home-games-grid" data-home-games-grid>
        <a class="game-card" href="/game" aria-label="Play Roblox HQ">
          ${buildGameBadges(BUILT_IN_GAME, gameLikeRate("main"))}
          <div class="game-card-details">
            <h2 class="game-card-title">Roblox HQ</h2>
            <p class="game-card-creator">By Shedletsky</p>
          </div>
        </a>
      </div>
    </section>
  `;
  view.querySelector(".home-greeting-username").textContent = currentUsername;
  main.replaceChildren();
  main.append(view);
  homeLink?.setAttribute("aria-current", "page");
  characterLink?.removeAttribute("aria-current");
  robuxLink?.removeAttribute("aria-current");
  setMobileTabActive("home");
  if (!profilePreview) {
    mountProfilePreview(document.querySelector(".profile-avatar-preview"));
  }
  mountProfilePreview(view.querySelector(".home-avatar-preview"), true);
  setupFriendSearch(view);
  void loadHomeFriends(view);
  void refreshNotifications();
  refreshOnlineBadge(view.querySelector(".home-games-grid .game-card"), "main");
  void loadHomeGames(view);
}

async function showGames() {
  previewRequest += 1;
  const requestId = previewRequest;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;

  const view = document.createElement("section");
  view.className = "content-view games-view";
  view.innerHTML = `
    <h1>ALL GAMES</h1>
    <div class="games-grid" data-games-grid>
      <a class="game-card" href="/game" aria-label="Play Roblox HQ">
        ${buildGameBadges(BUILT_IN_GAME, gameLikeRate("main"))}
        <div class="game-card-details">
          <h2 class="game-card-title">Roblox HQ</h2>
          <p class="game-card-creator">By Shedletsky</p>
        </div>
      </a>
    </div>
  `;
  main.replaceChildren(view);
  setupGamesSearch(view);
  homeLink?.removeAttribute("aria-current");
  characterLink?.removeAttribute("aria-current");
  gamesLink?.setAttribute("aria-current", "page");
  catalogLink?.removeAttribute("aria-current");
  robuxLink?.removeAttribute("aria-current");
  setMobileTabActive("games");

  refreshOnlineBadge(view.querySelector("[data-games-grid] .game-card"), "main");

  try {
    const response = await fetch("/api/games", { cache: "no-store" });
    if (!response.ok) throw new Error(`Published games request failed: ${response.status}`);
    const data = await response.json();
    if (requestId !== previewRequest || !view.isConnected) return;
    const games = Array.isArray(data.games) ? data.games : [];
    const grid = view.querySelector("[data-games-grid]");
    games.forEach((game) => {
      if (!game?.id || !game.name) return;
      const card = createPublishedGameCard(game);
      if (card) {
        grid?.append(card);
        filterGameCards(grid, document.querySelector(".search-form input")?.value);
      }
    });
  } catch (error) {
    // The built-in game remains available if the publishing service is offline.
    console.warn("Could not load published games:", error);
  }
}

function setupCatalogCategories(view) {
  const buttons = [...view.querySelectorAll("button[data-catalog-category]")];
  const cards = [...view.querySelectorAll(".catalog-card")];
  const applyCategory = (category) => {
    view.dataset.catalogCategory = category;
    buttons.forEach((button) => {
      const isActive = button.dataset.catalogCategory === category;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-selected", String(isActive));
    });
    cards.forEach((card) => {
      card.hidden = category !== "All" && card.dataset.catalogCategory !== category;
    });
  };

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      applyCategory(button.dataset.catalogCategory || "All");
    });
  });
  applyCategory("All");
}

async function showCatalog() {
  previewRequest += 1;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;
  await Promise.all([
    loadCustomFacesFromServer(),
    loadCustomShirtsFromServer(),
    loadCustomPantsFromServer(),
    loadCustomHatsFromServer()
  ]);
  if (getCurrentPath() !== "/catalog") return;

  const view = document.createElement("section");
  view.className = "content-view catalog-view";
  view.innerHTML = `
    <div class="catalog-layout">
      <div class="catalog-heading-row">
        <h1>Catalog</h1>
        <div class="catalog-heading-actions">
          <button class="catalog-add-item-button" type="button">+ Add Item</button>
          <a class="catalog-buy-button" href="/credits">Credits</a>
        </div>
      </div>
      <div class="catalog-separator" aria-hidden="true"></div>
      <div class="catalog-content">
        <div class="catalog-tools">
          <button class="catalog-filter-button" type="button" aria-label="Show catalog categories" aria-expanded="false"><span aria-hidden="true"></span></button>
          <label class="catalog-search">
            <span class="sr-only">Search catalog</span>
            <input type="search" placeholder="" aria-label="Search catalog">
            <span class="catalog-search-icon" aria-hidden="true"></span>
          </label>
          <button class="catalog-sort" type="button" aria-label="Sort catalog items">Featured <span aria-hidden="true">⌄</span></button>
          <button class="catalog-submit" type="button" aria-label="Search catalog"><span class="catalog-search-icon" aria-hidden="true"></span></button>
        </div>
        <h2><span class="catalog-heading-desktop">Featured Items on KAVORA</span><span class="catalog-heading-mobile">Featured Items on KAVORA</span></h2>
        <div class="catalog-categories" role="tablist" aria-label="Catalog categories">
          <button type="button" role="tab" data-catalog-category="All" aria-selected="true">View All Featured Items</button>
          <div class="catalog-category-heading">Featured</div>
          <button type="button" role="tab" data-catalog-category="All" aria-selected="true">All Featured Items</button>
          <button type="button" role="tab" data-catalog-category="Accessories" aria-selected="false">Featured Accessories</button>
          <button type="button" role="tab" data-catalog-category="Faces" aria-selected="false">Featured Faces</button>
          <button type="button" role="tab" data-catalog-category="Gear" aria-selected="false">Featured Gear</button>
          <button type="button" role="tab" data-catalog-category="Packages" aria-selected="false">Featured Packages</button>
          <div class="catalog-category-heading catalog-category-heading--expandable">Clothing <span aria-hidden="true">+</span></div>
          <div class="catalog-category-heading catalog-category-heading--expandable">Body Parts <span aria-hidden="true">+</span></div>
          <div class="catalog-category-heading">Gear</div>
        </div>
        <div class="catalog-items">
          ${CATALOG_ITEMS.map((item) => {
            const safeName = escapeHtml(item.name);
            const safeId = escapeHtml(item.id);
            const safeCategory = escapeHtml(item.category);
            const safeThumbnail = escapeHtml(item.thumbnail);
            return `
            <a
              class="catalog-card"
              href="/catalog/${safeId}"
              data-catalog-category="${safeCategory}"
              data-catalog-name="${escapeHtml(String(item.name).toLowerCase())}"
              data-catalog-price="${Number(item.price) || 0}"
              aria-label="View ${safeName}"
            >
              <img
                class="catalog-card-thumbnail"
                src="${safeThumbnail}"
                data-avatar-item-id="${safeId}"
                alt="${safeName}"
              >
              <div class="catalog-card-details">
                <p class="catalog-card-name">${safeName}</p>
                <div class="catalog-card-price" aria-label="${item.price ? `${item.price} Robux` : "Free"}">
                  ${item.price
                    ? `<img src="uploads/img-robux.png" alt=""><span>${item.price}</span>`
                    : "<span>Free</span>"}
                </div>
              </div>
              ${item.price ? '<span class="catalog-sale-badge"><span aria-hidden="true">◷</span>Sale</span>' : ""}
            </a>
          `;
          }).join("")}
        </div>
      </div>
    </div>
    <div class="catalog-add-overlay" hidden>
      <form class="catalog-add-dialog" aria-labelledby="catalog-add-heading">
        <h2 id="catalog-add-heading">Add Face</h2>
        <p>Upload a face image, set its Robux price, and earn 70% of each paid sale.</p>
        <label class="catalog-add-name">
          <span>Name</span>
          <input name="name" type="text" maxlength="60" value="Custom Face" required>
        </label>
        <label class="catalog-add-file">
          <span>Face image</span>
          <input name="image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" required>
        </label>
        <label class="catalog-add-name">
          <span>Price (Robux)</span>
          <input name="price" type="number" min="0" max="1000000" step="1" value="0" inputmode="numeric">
        </label>
        <p class="catalog-add-status" aria-live="polite"></p>
        <div class="catalog-add-actions">
          <button class="catalog-add-cancel" type="button">Cancel</button>
          <button class="catalog-add-submit" type="submit">Upload Face</button>
        </div>
      </form>
    </div>
  `;
  main.replaceChildren(view);
  setupCatalogCategories(view);
  void hydrateAvatarItemThumbnailImages(
    view.querySelectorAll(".catalog-card-thumbnail")
  );
  const searchInput = view.querySelector(".catalog-search input");
  const filterButton = view.querySelector(".catalog-filter-button");
  const categories = view.querySelector(".catalog-categories");
  const addButton = view.querySelector(".catalog-add-item-button");
  const addOverlay = view.querySelector(".catalog-add-overlay");
  const addForm = view.querySelector(".catalog-add-dialog");
  const addCancel = view.querySelector(".catalog-add-cancel");
  const addStatus = view.querySelector(".catalog-add-status");
  const addSubmit = view.querySelector(".catalog-add-submit");
  const applySearch = () => {
    const query = searchInput?.value.trim().toLowerCase() || "";
    const category = view.dataset.catalogCategory || "All";
    view.querySelectorAll(".catalog-card").forEach((card) => {
      const matchesSearch = !query || card.dataset.catalogName?.includes(query);
      const matchesCategory = category === "All" || card.dataset.catalogCategory === category;
      card.hidden = !matchesSearch || !matchesCategory;
    });
  };
  searchInput?.addEventListener("input", applySearch);
  view.querySelector(".catalog-submit")?.addEventListener("click", () => {
    applySearch();
    searchInput?.focus();
  });
  searchInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      applySearch();
    }
  });

  // Sort menu (Featured keeps the original order).
  const sortButton = view.querySelector(".catalog-sort");
  const catalogItemsGrid = view.querySelector(".catalog-items");
  if (sortButton && catalogItemsGrid) {
    const sortCards = [...catalogItemsGrid.querySelectorAll(".catalog-card")];
    sortCards.forEach((card, index) => { card.dataset.catalogIndex = String(index); });
    const sortOptions = [
      ["featured", "Featured"],
      ["price-asc", "Price: Low to High"],
      ["price-desc", "Price: High to Low"],
      ["name", "Name: A–Z"]
    ];
    const sortMenu = document.createElement("div");
    sortMenu.className = "catalog-sort-menu";
    sortMenu.hidden = true;
    sortMenu.setAttribute("role", "menu");
    sortOptions.forEach(([value, label]) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "catalog-sort-option";
      option.dataset.catalogSort = value;
      option.setAttribute("role", "menuitemradio");
      option.setAttribute("aria-checked", String(value === "featured"));
      option.textContent = label;
      sortMenu.append(option);
    });
    sortButton.parentElement.append(sortMenu);
    sortButton.setAttribute("aria-haspopup", "menu");
    sortButton.setAttribute("aria-expanded", "false");
    const closeSortMenu = () => {
      sortMenu.hidden = true;
      sortButton.setAttribute("aria-expanded", "false");
    };
    const applySort = (mode) => {
      const price = (card) => Number(card.dataset.catalogPrice) || 0;
      const index = (card) => Number(card.dataset.catalogIndex) || 0;
      const compare = {
        featured: (a, b) => index(a) - index(b),
        "price-asc": (a, b) => price(a) - price(b) || index(a) - index(b),
        "price-desc": (a, b) => price(b) - price(a) || index(a) - index(b),
        name: (a, b) => (a.dataset.catalogName || "").localeCompare(b.dataset.catalogName || "")
      }[mode] || ((a, b) => index(a) - index(b));
      [...sortCards].sort(compare).forEach((card) => catalogItemsGrid.append(card));
      const label = sortOptions.find(([value]) => value === mode)?.[1] || "Featured";
      sortButton.firstChild.textContent = `${mode === "featured" ? "Featured" : label.split(":")[0]} `;
      sortMenu.querySelectorAll(".catalog-sort-option").forEach((option) => {
        option.setAttribute("aria-checked", String(option.dataset.catalogSort === mode));
      });
    };
    sortButton.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = sortMenu.hidden;
      sortMenu.hidden = !willOpen;
      sortButton.setAttribute("aria-expanded", String(willOpen));
    });
    sortMenu.addEventListener("click", (event) => {
      const option = event.target.closest(".catalog-sort-option");
      if (!option) return;
      applySort(option.dataset.catalogSort);
      closeSortMenu();
    });
    view.addEventListener("click", (event) => {
      if (!event.target.closest(".catalog-sort, .catalog-sort-menu")) closeSortMenu();
    });
  }
  filterButton?.addEventListener("click", () => {
    const isOpen = view.classList.toggle("catalog-filters-open");
    filterButton.setAttribute("aria-expanded", String(isOpen));
    categories?.toggleAttribute("hidden", !isOpen);
  });
  view.querySelectorAll("button[data-catalog-category]").forEach((button) => {
    button.addEventListener("click", () => {
      applySearch();
    });
  });
  addButton?.addEventListener("click", () => {
    addOverlay.hidden = false;
    view.querySelector(".catalog-add-name input")?.focus();
  });
  if (new URLSearchParams(window.location.search).get("create") === "1") {
    addOverlay.hidden = false;
    view.querySelector(".catalog-add-name input")?.focus();
  }
  addCancel?.addEventListener("click", () => {
    addOverlay.hidden = true;
    addStatus.textContent = "";
  });
  addOverlay?.addEventListener("click", (event) => {
    if (event.target === addOverlay && !addSubmit?.disabled) addOverlay.hidden = true;
  });
  addForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(addForm);
    const file = formData.get("image");
    const name = String(formData.get("name") || "Custom Face").trim();
    const price = String(formData.get("price") || "0").trim();
    if (!(file instanceof File) || !file.size) {
      addStatus.textContent = "Choose an image first.";
      return;
    }
    addSubmit.disabled = true;
    addStatus.textContent = "Uploading face…";
    try {
      const response = await fetch("/api/catalog/faces", {
        method: "POST",
        headers: {
          "content-type": file.type,
          "x-face-name": name,
          "x-item-price": price || "0"
        },
        body: file
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not upload the face.");
      addStatus.textContent = "Face added to the catalog.";
      addOverlay.hidden = true;
      await loadCustomFacesFromServer();
      renderRoute(true);
    } catch (error) {
      addStatus.textContent = error.message || "Could not upload the face.";
    } finally {
      addSubmit.disabled = false;
    }
  });
  homeLink?.removeAttribute("aria-current");
  characterLink?.removeAttribute("aria-current");
  gamesLink?.removeAttribute("aria-current");
  catalogLink?.setAttribute("aria-current", "page");
  robuxLink?.removeAttribute("aria-current");
  setMobileTabActive("catalog");
}

async function showDevelop() {
  previewRequest += 1;
  const requestId = previewRequest;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;

  const view = document.createElement("section");
  view.className = "content-view develop-view";
  view.innerHTML = `
    <div class="develop-layout">
      <div class="develop-side">
        <div class="develop-heading">
          <h1>DEVELOP</h1>
        </div>
        <div class="develop-panel" aria-label="Develop categories">
          <div class="develop-panel-tab">My Games</div>
          <button class="develop-category-button" type="button" data-develop-action="games">My Games</button>
          <div class="develop-panel-tab">Creator</div>
          <button class="develop-category-button" type="button" data-develop-action="avatar">Avatar Creator</button>
          <button class="develop-category-button" type="button" data-develop-action="catalog">Catalog Creator</button>
        </div>
        <button class="develop-studio-button" type="button">Open Studio</button>
      </div>
      <div class="develop-separator" aria-hidden="true"></div>
      <div class="develop-main">
        <h2>My Games</h2>
        <p class="develop-tools-note">Create avatar items and publish them to the KAVORA Catalog.</p>
        <div class="develop-creator-actions">
          <button type="button" class="develop-creator-card" data-develop-action="avatar"><strong>Avatar Creator</strong><span>Create faces, heads, shirts, pants and hats.</span></button>
          <button type="button" class="develop-creator-card" data-develop-action="catalog"><strong>Catalog Creator</strong><span>Publish a face to the public catalog and set its price.</span></button>
        </div>
        <div class="my-games-list" data-my-games-list></div>
      </div>
    </div>
  `;
  main.replaceChildren(view);
  homeLink?.removeAttribute("aria-current");
  characterLink?.removeAttribute("aria-current");
  gamesLink?.removeAttribute("aria-current");
  catalogLink?.removeAttribute("aria-current");
  developLink?.setAttribute("aria-current", "page");
  robuxLink?.removeAttribute("aria-current");
  setMobileTabActive(null);
  view.querySelector(".develop-studio-button")?.addEventListener("click", () => {
    window.__studioPendingGame = null;
    navigateTo("/studio");
  });
  view.querySelectorAll("[data-develop-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.developAction;
      if (action === "avatar") navigateTo("/character?create=1");
      else if (action === "catalog") navigateTo("/catalog?create=1");
      else view.querySelector("[data-my-games-list]")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  try {
    const response = await fetch("/api/games?mine=1", { cache: "no-store" });
    if (!response.ok) throw new Error(`My games request failed: ${response.status}`);
    const data = await response.json();
    if (requestId !== previewRequest || !view.isConnected) return;
    const list = view.querySelector("[data-my-games-list]");
    const games = Array.isArray(data.games) ? data.games : [];
    if (games.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "my-games-empty";
      emptyState.textContent = "You haven't published any games yet.";
      list?.append(emptyState);
      return;
    }

    games.forEach((game) => {
      if (!game?.id || !game.name) return;
      const item = document.createElement("article");
      item.className = "my-game-item";
      item.innerHTML = `
        <a class="my-game-thumbnail-link" href="/game/${encodeURIComponent(game.id)}" aria-label="Play ${escapeHtml(game.name)}">
          <img class="my-game-thumbnail" src="${escapeHtml(game.thumbnailUrl)}" alt="${escapeHtml(game.name)}">
        </a>
        <div class="my-game-details">
          <h3 class="my-game-title">${escapeHtml(game.name)}</h3>
          <p class="my-game-created">Created ${escapeHtml(formatGameCreatedAt(game.createdAt))}</p>
        </div>
        <div class="my-game-actions" aria-label="${escapeHtml(game.name)} actions">
          <button class="my-game-action my-game-edit-button" type="button" data-game-action="edit" data-game-id="${escapeHtml(game.id)}">Edit</button>
          <a class="my-game-action my-game-play-button" href="/play/${encodeURIComponent(game.id)}">Play</a>
        </div>
      `;
      list?.append(item);
    });

    list?.addEventListener("click", (event) => {
      const editButton = event.target.closest("[data-game-action='edit']");
      if (!editButton) return;
      const game = games.find((entry) => entry?.id === editButton.dataset.gameId);
      if (!game) return;
      window.__studioPendingGame = game;
      navigateTo("/studio");
    });
  } catch (error) {
    console.warn("Could not load your published games:", error);
  }
}

function showStudio() {
  previewRequest += 1;
  bumpPublishedGameGeneration();
  stopGamesPlayerCountUpdates();
  window.__studioStopPlaytest?.();
  window.__studioRestoreGameShell?.();
  window.__studioPlaytestActive = false;
  window.__publishedGame = null;
  window.__publishedGameLoading = null;
  if (!window.__studioPendingGame) {
    window.__studioResetRequested = true;
  }
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;
  document.getElementById("homepage-shell")?.setAttribute("hidden", "");
  document.getElementById("game-shell")?.setAttribute("hidden", "");
  setMobileTabActive(null);
  void loadStudioModule();
}

function setupRobuxPurchases(view) {
  const status = view.querySelector(".robux-tip-status");
  const buttons = view.querySelectorAll(".robux-buy-button");

  buttons.forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;

      const packageIndex = Number(button.dataset.packageIndex);
      const packageInfo = ROBUX_PACKAGES[packageIndex];
      if (!packageInfo) return;

      button.disabled = true;
      status?.classList.remove("is-error");
      if (status) status.textContent = "";

      try {
        throw new Error("Robux top-ups are not available yet.");
      } catch (error) {
        if (status) {
          status.textContent = error.message || "Could not open the tip payment.";
          status.classList.add("is-error");
        }
      } finally {
        button.disabled = false;
      }
    });
  });
}

function showRobux() {
  previewRequest += 1;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;

  const view = document.createElement("section");
  view.className = "content-view credits-view";
  view.innerHTML = `
    <h1 class="robux-page-title">KAVORA Credits</h1>
    <p class="credits-disclaimer">KAVORA is an independent Roblox fangame and is not affiliated with Roblox Corporation. Roblox trademarks and related rights belong to their respective owners. This page recognizes community contributors.</p>
    <div class="credits-groups">
      <section class="credits-group"><h2>OWNERS</h2><ul><li>Seb</li><li>ESPARTAN</li></ul></section>
      <section class="credits-group"><h2>HELPERS</h2><ul><li>ESPARTAN</li></ul></section>
    </div>
  `;
  main.replaceChildren(view);
  homeLink?.removeAttribute("aria-current");
  characterLink?.removeAttribute("aria-current");
  gamesLink?.removeAttribute("aria-current");
  catalogLink?.removeAttribute("aria-current");
  robuxLink?.setAttribute("aria-current", "page");
  setMobileTabActive(null);
}

function setupCatalogPurchase(view, item) {
  const buyButton = view.querySelector(".item-buy-button");
  const ownershipStatus = view.querySelector(".item-ownership-status");
  const overlay = view.querySelector(".purchase-overlay");
  const purchasePreviewCanvas = view.querySelector(".purchase-avatar-preview");
  const dialogStatus = view.querySelector(".purchase-dialog-status");
  const cancelButton = view.querySelector(".purchase-cancel-button");
  const confirmButton = view.querySelector(".purchase-confirm-button");
  if (!buyButton || !ownershipStatus || !overlay || !dialogStatus || !cancelButton || !confirmButton) {
    return;
  }

  let dialogState = "confirm";
  let purchaseInProgress = false;
  const priceLabel = item.price ? `${item.price} Robux` : "Free";

  const markOwned = () => {
    buyButton.textContent = "Owned ✓";
    buyButton.disabled = true;
    buyButton.classList.add("is-owned");
    ownershipStatus.textContent = "✓ Purchase verified";
    ownershipStatus.classList.add("is-verified");
  };

  const closeDialog = () => {
    disposePurchasePreview();
    overlay.hidden = true;
    dialogState = "confirm";
    purchaseInProgress = false;
    dialogStatus.textContent = "";
    dialogStatus.classList.remove("is-error");
    cancelButton.hidden = false;
    confirmButton.hidden = false;
    confirmButton.disabled = false;
    confirmButton.textContent = item.price ? "Confirm purchase" : "Confirm";
  };

  const readResponse = async (response) => {
    try {
      return await response.json();
    } catch (error) {
      return {};
    }
  };

  const verifyOwnership = async () => {
    try {
      const response = await fetch(`/api/catalog/${item.id}`, { cache: "no-store" });
      const data = await readResponse(response);
      if (!response.ok) return;
      if (data.signedIn && Number.isFinite(Number(data.balance))) {
        renderRobuxBalance(data.balance);
      }
      if (data.owned && data.verified) markOwned();
    } catch (error) {
      // The purchase dialog performs another verification before spending.
    }
  };

  buyButton.addEventListener("click", () => {
    if (buyButton.disabled) return;
    disposePurchasePreview();
    dialogState = "confirm";
    dialogStatus.textContent = "";
    dialogStatus.classList.remove("is-error");
    overlay.hidden = false;
    if (purchasePreviewCanvas) {
      void mountAvatarItemPreview(
        purchasePreviewCanvas,
        item,
        { useCurrentAvatar: true, primary: false }
      ).then((state) => {
        if (!state) return;
        if (overlay.hidden) {
          disposePreview(state);
          return;
        }
        purchasePreview = state;
      });
    }
    confirmButton.focus();
  });

  cancelButton.addEventListener("click", closeDialog);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay && !purchaseInProgress) closeDialog();
  });
  view.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !overlay.hidden && !purchaseInProgress) {
      closeDialog();
    }
  });

  confirmButton.addEventListener("click", async () => {
    if (dialogState === "success") {
      closeDialog();
      return;
    }
    if (purchaseInProgress) return;

    purchaseInProgress = true;
    cancelButton.disabled = true;
    confirmButton.disabled = true;
    confirmButton.textContent = "Verifying…";
    dialogStatus.classList.remove("is-error");
    dialogStatus.textContent = "Checking your account…";
    try {
      const verificationResponse = await fetch(`/api/catalog/${item.id}`, {
        cache: "no-store"
      });
      const verification = await readResponse(verificationResponse);
      if (!verificationResponse.ok) {
        throw new Error(verification.error || "Could not verify the item.");
      }
      if (!verification.signedIn) {
        throw new Error("Sign in to purchase catalog items.");
      }
      if (verification.owned && verification.verified) {
        markOwned();
        throw new Error(`You already own ${item.name}.`);
      }
      if (item.price && Number(verification.balance) < item.price) {
        throw new Error(`You need ${item.price} Robux to buy this item.`);
      }

      confirmButton.textContent = "Purchasing…";
      dialogStatus.textContent = "Completing purchase…";
      const purchaseResponse = await fetch("/api/catalog/purchase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId: item.id })
      });
      const purchase = await readResponse(purchaseResponse);
      if (!purchaseResponse.ok) {
        throw new Error(purchase.error || "Purchase could not be completed.");
      }

      const finalVerificationResponse = await fetch(`/api/catalog/${item.id}`, {
        cache: "no-store"
      });
      const finalVerification = await readResponse(finalVerificationResponse);
      if (
        !finalVerificationResponse.ok ||
        !finalVerification.owned ||
        !finalVerification.verified
      ) {
        throw new Error("Purchase verification failed. Please try again.");
      }

      renderRobuxBalance(finalVerification.balance);
      markOwned();
      dialogState = "success";
      purchaseInProgress = false;
      cancelButton.hidden = true;
      confirmButton.disabled = false;
      confirmButton.textContent = "Done";
      dialogStatus.textContent = "✓ Purchase verified";
    } catch (error) {
      purchaseInProgress = false;
      cancelButton.disabled = false;
      confirmButton.disabled = false;
      confirmButton.textContent = "Try again";
      dialogStatus.textContent = error.message || "Purchase could not be completed.";
      dialogStatus.classList.add("is-error");
    }
  });

  void verifyOwnership();
}

async function loadCharacterAccessories(view, slot) {
  const shelfName = slot === "hair"
    ? "hairs"
    : slot === "hat"
      ? "hats"
      : "accessories";
  const accessories = view.querySelector(`[data-character-shelf="${shelfName}"]`);
  if (!accessories) return;

  try {
    const ownedItems = (await Promise.all(
      CATALOG_ITEMS
        .filter((item) => item.accessorySlot === slot)
        .map(async (item) => {
          const response = await fetch(`/api/catalog/${item.id}`, { cache: "no-store" });
          if (!response.ok) return null;
          const data = await response.json();
          return data.owned && data.verified ? item : null;
        })
    )).filter(Boolean);
    if (!ownedItems.length) return;

    let wearingId = getWornAccessoryId(slot);
    if (!ownedItems.some((item) => item.id === wearingId)) {
      wearingId = null;
      saveWornAccessory(slot, null);
    }
    const cards = ownedItems.map((item) => {
      const card = document.createElement("article");
      card.className = "character-accessory-card";
      card.dataset.itemId = item.id;
      card.innerHTML = `
        <div class="character-accessory-thumbnail">
          <img
            src="${item.thumbnail}"
            data-avatar-item-id="${item.id}"
            alt="${item.name}"
          >
          <button class="character-accessory-wear" type="button" aria-pressed="false">Wear</button>
        </div>
        <p>${item.name}</p>
      `;
      return card;
    });
    accessories.replaceChildren(...cards);

    const renderWearStates = () => {
      cards.forEach((card) => {
        const button = card.querySelector(".character-accessory-wear");
        const isWearing = card.dataset.itemId === wearingId;
        card.classList.toggle("is-wearing", isWearing);
        button.textContent = isWearing ? "Wearing" : "Wear";
        button.setAttribute("aria-pressed", String(isWearing));
      });
    };
    renderWearStates();
    void hydrateAvatarItemThumbnailImages(
      accessories.querySelectorAll("[data-avatar-item-id]")
    );
    cards.forEach((card) => {
      const item = CATALOG_ITEMS_BY_ID.get(card.dataset.itemId);
      const wearButton = card.querySelector(".character-accessory-wear");
      wearButton.addEventListener("click", async () => {
        const preview = activePreview;
        wearButton.disabled = true;
        if (preview?.accessoryReady) await preview.accessoryReady;
        const nextWearingId = wearingId === item.id ? null : item.id;
        const canRender = preview && activePreview === preview && typeof preview.setAccessoryWearing === "function";
        // If the 3D preview is unavailable the item is still equipped and saved.
        const changed = canRender
          ? await preview.setAccessoryWearing(slot, nextWearingId)
          : true;
        if (changed) {
          await Promise.all([
            syncPreviewAccessory(profilePreview, slot, nextWearingId),
            syncPreviewAccessory(homePreview, slot, nextWearingId)
          ]);
          wearingId = nextWearingId;
          saveWornAccessory(slot, wearingId);
          renderWearStates();
        }
        wearButton.disabled = false;
      });
    });

    if (wearingId) {
      const preview = activePreview;
      if (preview?.accessoryReady) {
        await preview.accessoryReady;
        if (activePreview === preview && typeof preview.setAccessoryWearing === "function") {
          await preview.setAccessoryWearing(slot, wearingId);
        }
      }
    }
  } catch (error) {
    // An unavailable ownership check leaves the accessory shelf empty.
  }
}

async function loadCharacterClothing(view, type) {
  const shelfName = type === "shirt" ? "shirts" : "pants";
  const shelf = view.querySelector(`[data-character-shelf="${shelfName}"]`);
  if (!shelf) return;

  const clothingItems = CATALOG_ITEMS.filter((item) => item.type === type);
  try {
    const ownedItems = (await Promise.all(
      clothingItems.map(async (item) => {
        const response = await fetch(`/api/catalog/${item.id}`, { cache: "no-store" });
        if (!response.ok) return null;
        const data = await response.json();
        return data.owned && data.verified ? item : null;
      })
    )).filter(Boolean);
    if (!ownedItems.length) return;

    let wearingId = getWornClothingId(type);
    if (!ownedItems.some((item) => item.id === wearingId)) {
      wearingId = null;
      saveWornClothing(type, null);
    }

    const cards = ownedItems.map((item) => {
      const card = document.createElement("article");
      card.className = "character-accessory-card character-clothing-card";
      card.dataset.itemId = item.id;
      card.innerHTML = `
        <div class="character-accessory-thumbnail">
          <img
            src="${item.thumbnail}"
            data-avatar-item-id="${item.id}"
            alt="${item.name}"
          >
          <button class="character-accessory-wear" type="button" aria-pressed="false">Wear</button>
        </div>
        <p>${item.name}</p>
      `;
      return card;
    });
    shelf.replaceChildren(...cards);

    const renderWearStates = () => {
      cards.forEach((card) => {
        const button = card.querySelector(".character-accessory-wear");
        const isWearing = card.dataset.itemId === wearingId;
        card.classList.toggle("is-wearing", isWearing);
        button.textContent = isWearing ? "Wearing" : "Wear";
        button.setAttribute("aria-pressed", String(isWearing));
      });
    };
    renderWearStates();
    void hydrateAvatarItemThumbnailImages(
      shelf.querySelectorAll("[data-avatar-item-id]")
    );

    cards.forEach((card) => {
      const item = CATALOG_ITEMS_BY_ID.get(card.dataset.itemId);
      const wearButton = card.querySelector(".character-accessory-wear");
      wearButton.addEventListener("click", async () => {
        const preview = activePreview;
        wearButton.disabled = true;
        if (preview?.clothingReady) await preview.clothingReady;

        const nextWearingId = wearingId === item.id ? null : item.id;
        const canRender = preview && activePreview === preview && typeof preview.setClothingWearing === "function";
        const changed = canRender
          ? await preview.setClothingWearing(type, nextWearingId)
          : true;
        if (changed) {
          await Promise.all([
            syncPreviewClothing(profilePreview, type, nextWearingId),
            syncPreviewClothing(homePreview, type, nextWearingId)
          ]);
          wearingId = nextWearingId;
          saveWornClothing(type, wearingId);
          renderWearStates();
        }
        wearButton.disabled = false;
      });
    });

    if (wearingId) {
      const preview = activePreview;
      if (preview?.clothingReady) {
        await preview.clothingReady;
        if (activePreview === preview && typeof preview.setClothingWearing === "function") {
          await preview.setClothingWearing(type, wearingId);
        }
      }
    }
  } catch (error) {
    // An unavailable ownership check leaves the clothing shelf empty.
  }
}

function setupCharacterCategories(view) {
  const buttons = [...view.querySelectorAll("[data-character-category]")];
  const shelves = [...view.querySelectorAll("[data-character-shelf]")];
  const shelfGroups = {
    all: new Set(["head-accessories", "clothing"]),
    "head-accessories": new Set(["head-accessories"]),
    clothing: new Set(["clothing"])
  };
  const selectCategory = (category) => {
    buttons.forEach((button) => {
      const isActive = button.dataset.characterCategory === category;
      button.classList.toggle("character-preview-category--active", isActive);
      if (isActive) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });
    const visibleShelves = shelfGroups[category] || shelfGroups.all;
    shelves.forEach((shelf) => {
      shelf.hidden = !visibleShelves.has(shelf.dataset.characterShelf);
    });
  };
  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      selectCategory(button.dataset.characterCategory);
    });
  });
  selectCategory("all");
}

function mergeCharacterShelves(view, targetName, sourceNames) {
  const target = view.querySelector(`[data-character-shelf="${targetName}"]`);
  if (!target) return;

  const cards = sourceNames.flatMap((sourceName) => {
    const source = view.querySelector(`[data-character-shelf="${sourceName}"]`);
    if (!source) return [];
    return [...source.children];
  });
  target.replaceChildren(...cards);
}

function setupAvatarUploads(view) {
  const forms = [...view.querySelectorAll("[data-avatar-upload]")];
  const uploadItem = async (form, kind, status, allForms = forms) => {
    const formData = new FormData(form);
    const file = formData.get(kind === "hat" ? "texture" : "image");
    const mesh = formData.get("mesh");
    const name = String(formData.get("name") || "").trim();
    const price = String(formData.get("price") || "0").trim();
    const endpoint = kind === "face"
      ? "/api/catalog/faces"
      : kind === "shirt"
      ? "/api/catalog/shirts"
      : kind === "pants"
        ? "/api/catalog/pants"
        : kind === "hat"
          ? "/api/catalog/hats"
          : "/api/catalog/heads";
    const nameHeader = kind === "face"
      ? "x-face-name"
      : kind === "shirt"
      ? "x-shirt-name"
      : kind === "pants"
        ? "x-pants-name"
        : kind === "hat"
          ? null
          : "x-face-name";
    if (!(file instanceof File) || !file.size) {
      if (status) status.textContent = kind === "hat"
        ? "Choose a hat texture first."
        : "Choose an image first.";
      return;
    }
    if (kind === "hat" && (!(mesh instanceof File) || !mesh.size)) {
      if (status) status.textContent = "Choose a hat mesh file too.";
      return;
    }
    if (!name) {
      if (status) status.textContent = "Give your upload a name.";
      return;
    }

    allForms.forEach((entry) => {
      entry.querySelector("button[type='submit']")?.setAttribute("disabled", "");
    });
    if (status) {
      status.textContent = kind === "face"
        ? "Publishing face…"
        : kind === "shirt"
        ? "Publishing T-shirt…"
        : kind === "pants"
          ? "Publishing pants…"
          : kind === "hat"
            ? "Publishing hat…"
            : "Publishing custom head…";
    }
    try {
      const requestHeaders = {
        "x-item-price": price || "0"
      };
      if (nameHeader) requestHeaders[nameHeader] = name;
      const requestBody = kind === "hat"
        ? formData
        : file;
      if (kind === "hat") {
        formData.set("name", name);
        formData.set("price", price || "0");
      }
      const response = await fetch(endpoint, {
        method: "POST",
        headers: requestHeaders,
        body: requestBody
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not publish the item.");
      await Promise.all([
        loadCustomFacesFromServer(),
        loadCustomShirtsFromServer(),
        loadCustomPantsFromServer(),
        loadCustomHatsFromServer()
      ]);
      renderRoute(true);
    } catch (error) {
      if (status) status.textContent = error.message || "Could not publish the item.";
    } finally {
      allForms.forEach((entry) => {
        entry.querySelector("button[type='submit']")?.removeAttribute("disabled");
      });
    }
  };

  forms.forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      await uploadItem(form, form.dataset.avatarUpload, view.querySelector(".avatar-upload-status"));
    });
  });

  const publishOverlay = view.querySelector(".publish-item-overlay");
  const publishForm = view.querySelector(".publish-item-form");
  const publishType = publishForm?.querySelector("[name='type']");
  const publishFileLabel = publishForm?.querySelector(".publish-item-file-label");
  const publishMeshLabel = publishForm?.querySelector(".publish-item-mesh-label");
  const publishSubmit = publishForm?.querySelector("button[type='submit']");
  const updatePublishFields = () => {
    if (!publishType) return;
    const type = publishType.value;
    const isFace = type === "face";
    const isShirt = type === "shirt";
    const isPants = type === "pants";
    const isHat = type === "hat";
    if (publishFileLabel) {
      publishFileLabel.querySelector("span").textContent = isFace
        ? "Face image"
        : isShirt
        ? "T-shirt texture"
        : isPants
          ? "Pants texture"
          : isHat
            ? "Hat texture"
            : "Head image";
      publishFileLabel.querySelector("input").name = isHat ? "texture" : "image";
      publishFileLabel.hidden = false;
    }
    if (publishMeshLabel) {
      publishMeshLabel.hidden = !isHat;
      publishMeshLabel.querySelector("input").required = isHat;
    }
    if (publishSubmit) {
      publishSubmit.textContent = isFace
        ? "Publish face"
        : isShirt
        ? "Publish T-shirt"
        : isPants
          ? "Publish pants"
          : isHat
            ? "Publish hat"
            : "Publish head";
    }
  };
  const closePublishOverlay = () => {
    if (publishOverlay) publishOverlay.hidden = true;
    publishForm?.reset();
    updatePublishFields();
    const status = publishForm?.querySelector(".publish-item-status");
    if (status) status.textContent = "";
  };
  view.querySelector(".avatar-preview-publish")?.addEventListener("click", () => {
    if (!publishOverlay) return;
    publishOverlay.hidden = false;
    publishForm?.querySelector("[name='name']")?.focus();
  });
  publishOverlay?.addEventListener("click", (event) => {
    if (event.target === publishOverlay) closePublishOverlay();
  });
  view.querySelector(".publish-item-close")?.addEventListener("click", closePublishOverlay);
  view.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && publishOverlay && !publishOverlay.hidden) {
      closePublishOverlay();
    }
  });
  publishType?.addEventListener("change", updatePublishFields);
  updatePublishFields();
  if (new URLSearchParams(window.location.search).get("create") === "1") {
    publishOverlay.hidden = false;
    publishForm?.querySelector("[name='type']")?.focus();
  }
  publishForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    await uploadItem(
      publishForm,
      publishType?.value || "head",
      publishForm.querySelector(".publish-item-status"),
      [...forms, publishForm]
    );
  });
}

async function loadCharacterFaces(view) {
  const faces = view.querySelector(".character-preview-faces");
  if (!faces) return;

  const ownedFaces = (await Promise.all(
    FACE_ITEMS.map(async (item) => {
      try {
        const response = await fetch(`/api/catalog/${item.id}`, { cache: "no-store" });
        if (!response.ok) return null;
        const data = await response.json();
        return data.owned && data.verified ? item : null;
      } catch (error) {
        return null;
      }
    })
  )).filter(Boolean);
  const customFaces = await loadCustomFacesFromServer();
  const availableFaces = [...ownedFaces, ...customFaces];
  const items = [DEFAULT_FACE_ITEM, ...availableFaces];
  let wearingId = getWornFaceId() || "";
  if (wearingId && !availableFaces.some((item) => item.id === wearingId)) {
    wearingId = "";
    saveWornFace(DEFAULT_FACE_ID);
  }
  const cards = items.map((item) => {
    const card = document.createElement("article");
      card.className = "character-accessory-card character-face-card";
      card.dataset.itemId = item.isDefault ? "" : item.id;
      card.innerHTML = `
        <div class="character-accessory-thumbnail">
          <img
            src="${item.thumbnail}"
            ${item.isDefault ? "" : `data-avatar-item-id="${item.id}"`}
            alt="${item.name}"
          >
          <button class="character-accessory-wear character-face-wear" type="button" aria-pressed="false">Wear</button>
        </div>
      <p>${item.name}</p>
    `;
    return card;
  });
  faces.replaceChildren(...cards);

  const renderWearStates = () => {
    cards.forEach((card) => {
      const button = card.querySelector(".character-face-wear");
      const isWearing = card.dataset.itemId === wearingId;
      card.classList.toggle("is-wearing", isWearing);
      button.textContent = isWearing ? "Wearing" : "Wear";
      button.setAttribute("aria-pressed", String(isWearing));
    });
  };
  renderWearStates();
  void hydrateAvatarItemThumbnailImages(
    faces.querySelectorAll("[data-avatar-item-id]")
  );

  cards.forEach((card) => {
    const faceId = card.dataset.itemId || null;
    const wearButton = card.querySelector(".character-face-wear");
    wearButton.addEventListener("click", async () => {
      const preview = activePreview;
      wearButton.disabled = true;
      if (preview?.faceReady) await preview.faceReady;
      const nextWearingId = faceId === wearingId ? null : faceId;
      const canRender = preview && activePreview === preview && typeof preview.setFaceWearing === "function";
      const changed = canRender
        ? await preview.setFaceWearing(nextWearingId)
        : true;
      if (changed) {
        await Promise.all([
          syncPreviewFace(profilePreview, nextWearingId),
          syncPreviewFace(homePreview, nextWearingId)
        ]);
        wearingId = nextWearingId || "";
        saveWornFace(wearingId || DEFAULT_FACE_ID);
        renderWearStates();
      }
      wearButton.disabled = false;
    });
  });
}

function showCatalogItem(item) {
  previewRequest += 1;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;

  const priceLabel = item.price ? `${item.price} Robux` : "Free";
  const itemTypeLabel = item.type === "face"
    ? "Face"
    : item.type === "shirt"
      ? "Classic Shirt"
      : item.type === "pants"
      ? "Classic Pants"
      : "Hat";
  const safeItemName = escapeHtml(item.name);
  const safeItemCreator = escapeHtml(item.creator);
  const safeItemCreated = escapeHtml(item.created);
  const safeItemDescription = escapeHtml(item.description);
  const view = document.createElement("section");
  view.className = "content-view item-detail-view";
  view.innerHTML = `
    <a class="item-back-link" href="/catalog">‹ Catalog</a>
    <section class="item-purchase-panel" aria-labelledby="item-heading">
      <h1 id="item-heading">${safeItemName}</h1>
      <p class="item-type">ROBLOX ${itemTypeLabel}</p>
      <div class="item-detail-layout">
        <div class="item-preview-frame">
          <canvas class="item-preview" aria-label="Spinning 3D ${safeItemName} preview"></canvas>
        </div>
        <div class="item-meta">
          <p><span>Creator:</span> <b>${safeItemCreator}</b></p>
          <p><span>Created:</span> <strong>${safeItemCreated}</strong></p>
          <p class="item-description">${safeItemDescription}</p>
        </div>
        <div class="item-purchase-actions">
          <div class="item-buy-panel">
            <div class="item-price" aria-label="${priceLabel}">
              <span class="item-price-label">Price:</span>
              ${item.price
                ? `<img src="uploads/img-robux.png" alt=""><span>${item.price}</span>`
                : "<span class=\"item-free-label\">Free</span>"}
            </div>
            <button class="item-buy-button" type="button">${item.price ? "Buy with R$" : "Get for Free"}</button>
            <p class="item-ownership-status" aria-live="polite"></p>
          </div>
        </div>
      </div>
    </section>
    <div class="purchase-overlay" hidden>
      <section class="purchase-dialog" role="dialog" aria-modal="true" aria-labelledby="purchase-heading">
        <h2 id="purchase-heading">Confirm purchase</h2>
        <p class="purchase-dialog-copy">
          ${item.price
            ? `Buy ${safeItemName} for <strong>${item.price} Robux</strong>?`
            : `Get ${safeItemName} for <strong>free</strong>?`}
        </p>
        <div class="purchase-avatar-preview-frame">
          <canvas
            class="purchase-avatar-preview"
            aria-label="Your avatar wearing ${safeItemName}"
          ></canvas>
        </div>
        <p class="purchase-dialog-status" aria-live="polite"></p>
        <div class="purchase-dialog-actions">
          <button class="purchase-cancel-button" type="button">Cancel</button>
          <button class="purchase-confirm-button" type="button">Confirm purchase</button>
        </div>
      </section>
    </div>
  `;
  main.replaceChildren(view);
  homeLink?.removeAttribute("aria-current");
  characterLink?.removeAttribute("aria-current");
  gamesLink?.removeAttribute("aria-current");
  catalogLink?.setAttribute("aria-current", "page");
  robuxLink?.removeAttribute("aria-current");
  setMobileTabActive("catalog");

  setupCatalogPurchase(view, item);
  void mountAvatarItemPreview(
    view.querySelector(".item-preview"),
    item,
    { useCurrentAvatar: false, primary: true }
  );
}

async function showGame() {
  previewRequest += 1;
  const requestId = previewRequest;
  const runtimeGeneration = bumpPublishedGameGeneration();
  stopGamesPlayerCountUpdates();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;
  disposePreview(profilePreview);
  profilePreview = null;

  document.getElementById("homepage-shell")?.setAttribute("hidden", "");
  document.getElementById("game-shell")?.removeAttribute("hidden");
  const gameId = getPlayableGameId();
  window.__publishedGameLoading = gameId || null;
  window.app?.deactivate?.();
  window.app = null;
  window.__publishedGame = null;
  window.__publishedGameGeneration = runtimeGeneration;

  if (gameId) {
    try {
      const metadataResponse = await fetch(`/api/games/${encodeURIComponent(gameId)}`, {
        cache: "no-store"
      });
      if (!metadataResponse.ok) throw new Error("Game not found");
      const metadata = await metadataResponse.json();
      const archiveResponse = await fetch(`/api/games/${encodeURIComponent(gameId)}/archive`, {
        cache: "no-store"
      });
      if (!archiveResponse.ok) throw new Error("The game project is unavailable");
      const archive = await archiveResponse.json();
      if (requestId !== previewRequest || !getCurrentPath().startsWith("/play/")) return;
      window.__publishedGame = {
        ...(metadata.game || {}),
        archive
      };
    } catch (error) {
      if (requestId !== previewRequest) return;
      console.error("Could not load published game:", error);
      window.__publishedGameLoading = null;
      navigateTo("/games");
      return;
    }
  }

  if (requestId !== previewRequest || !getCurrentPath().startsWith("/play")) return;
  window.__publishedGameLoading = null;
  void recordGamePlay(gameId || "main");
  if (gameRewardTimer) window.clearInterval(gameRewardTimer);
  const claimGameTimeRobux = () => fetch("/api/robux/game-time", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" },
    body: JSON.stringify({ gameId: gameId || "main" })
  }).then(async (response) => {
    if (!response.ok) return;
    const data = await response.json();
    if (Number.isFinite(Number(data.balance))) renderRobuxBalance(data.balance);
  }).catch(() => {});
  void claimGameTimeRobux();
  gameRewardTimer = window.setInterval(claimGameTimeRobux, 1000);
  const gameModule = await loadGameModule();
  gameModule?.syncGameRoute?.();
}

function createCharacterView() {
  previewRequest += 1;
  stopGamesPlayerCountUpdates();
  showHomepageSurface();
  disposePreview(activePreview);
  activePreview = null;
  disposePreview(homePreview);
  homePreview = null;

  const view = document.createElement("section");
  view.className = "content-view character-view";
  view.innerHTML = `
    <h1 class="character-view-title">Character Customizer</h1>
    <h2>Avatar</h2>
    <div class="character-preview-row">
      <div class="avatar-preview-frame">
        <canvas class="avatar-preview" aria-label="Spinning player avatar preview"></canvas>
        <div class="avatar-preview-actions" aria-label="Avatar preview actions">
          <button
            class="avatar-preview-action avatar-preview-colors"
            type="button"
            aria-label="Open avatar colour customizer"
            title="Avatar colours"
          ><span aria-hidden="true"></span></button>
          <button
            class="avatar-preview-action avatar-preview-publish"
            type="button"
            aria-label="Create an avatar item"
            title="Create an item"
          ><span aria-hidden="true">+</span></button>
        </div>
        <button class="avatar-preview-fullscreen" type="button" aria-label="Toggle fullscreen avatar preview">
          <span aria-hidden="true"></span>
        </button>
      </div>
      <div class="character-preview-divider">
        <div class="character-preview-tabs" aria-label="Character sections">
          <span class="character-preview-tab character-preview-tab--active">Wardrobe</span>
          <span class="character-preview-tab character-preview-tab--inactive" aria-disabled="true">Outfits</span>
        </div>
        <div class="character-preview-separator" aria-hidden="true"></div>
        <div class="character-preview-categories" aria-label="Character categories">
          <button
            class="character-preview-category character-preview-category--active"
            type="button"
            data-character-category="all"
            aria-current="page"
          ><span class="character-category-icon character-category-icon--accessories" aria-hidden="true"></span><span>All</span></button>
            <button
              class="character-preview-category"
              type="button"
              data-character-category="head-accessories"
            ><span class="character-category-icon character-category-icon--faces" aria-hidden="true"></span><span>Head Accessories</span></button>
            <button
              class="character-preview-category"
              type="button"
              data-character-category="clothing"
            ><span class="character-category-icon character-category-icon--shirts" aria-hidden="true"></span><span>Clothing</span></button>
          </div>
        <div class="character-shelf-heading" aria-hidden="true">
          <span>RECENT</span>
          <span class="is-active">ALL</span>
        </div>
        <div class="character-preview-head-accessories character-preview-shelf" data-character-shelf="head-accessories"></div>
        <div class="character-preview-clothing character-preview-shelf" data-character-shelf="clothing" hidden></div>
        <div class="character-preview-accessories character-preview-shelf" data-character-shelf="accessories"></div>
        <div class="character-preview-hairs character-preview-shelf" data-character-shelf="hairs" hidden></div>
        <div class="character-preview-hats character-preview-shelf" data-character-shelf="hats" hidden></div>
        <div class="character-preview-faces character-preview-shelf" data-character-shelf="faces" hidden></div>
        <div class="character-preview-shirts character-preview-shelf" data-character-shelf="shirts" hidden></div>
        <div class="character-preview-pants character-preview-shelf" data-character-shelf="pants" hidden></div>
      </div>
    </div>
    <section class="body-colors" aria-labelledby="body-colors-heading">
      <h2 id="body-colors-heading">Body Colors</h2>
      <p>Click a body part to change its color</p>
      <div class="body-color-rig" aria-label="2D avatar body part color preview">
        ${BODY_PARTS.map((part) => `
          <button
            class="body-part ${part.className}"
            type="button"
            data-body-part="${part.name}"
            aria-label="${part.label}, click to change color"
          ></button>
        `).join("")}
      </div>
    </section>
    <div class="publish-item-overlay" hidden>
      <section class="publish-item-panel" role="dialog" aria-modal="true" aria-labelledby="publish-item-heading">
        <button class="publish-item-close" type="button" aria-label="Close publish item dialog">&times;</button>
        <h2 id="publish-item-heading">Create an item</h2>
        <p>Create a face, head, shirt, pants texture, or 3D hat. Set a price and earn 70% of each paid sale.</p>
        <form class="publish-item-form">
          <label>
            <span>Item type</span>
            <select name="type">
              <option value="face">Face</option>
              <option value="head">Custom head</option>
              <option value="shirt">T-shirt</option>
              <option value="pants">Pants</option>
              <option value="hat">Hat</option>
            </select>
          </label>
          <label>
            <span>Name</span>
            <input name="name" type="text" maxlength="60" placeholder="Item name" required>
          </label>
          <label class="publish-item-file-label">
            <span>Head image</span>
            <input name="image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" required>
          </label>
          <label class="publish-item-mesh-label" hidden>
            <span>Hat mesh (.mesh)</span>
            <input name="mesh" type="file" accept=".mesh,text/plain,application/octet-stream">
          </label>
          <label>
            <span>Price (Robux)</span>
            <input name="price" type="number" min="0" max="1000000" step="1" value="0" inputmode="numeric">
          </label>
          <p class="publish-item-status" aria-live="polite"></p>
          <button type="submit">Publish head</button>
        </form>
      </section>
    </div>
    <div class="brickcolor-overlay" hidden>
      <section class="brickcolor-panel" role="dialog" aria-modal="true" aria-labelledby="brickcolor-heading">
        <button class="brickcolor-close" type="button" aria-label="Close BrickColor panel">&times;</button>
        <h3 id="brickcolor-heading">BrickColor</h3>
        <div class="brickcolor-part-selector" role="group" aria-label="Choose body part to edit">
          ${BODY_PARTS.map((part) => `
            <button
              class="brickcolor-part-button"
              type="button"
              data-body-part="${part.name}"
            >${part.label}</button>
          `).join("")}
        </div>
        <div class="brickcolor-grid"></div>
      </section>
    </div>
  `;
  main.replaceChildren(view);
  homeLink?.removeAttribute("aria-current");
  characterLink?.setAttribute("aria-current", "page");
  gamesLink?.removeAttribute("aria-current");
  catalogLink?.removeAttribute("aria-current");
  robuxLink?.removeAttribute("aria-current");
  setMobileTabActive("avatar");
  const colorButton = view.querySelector(".avatar-preview-colors");
  colorButton?.addEventListener("click", () => {
    if (activePreview?.openColorPicker) {
      activePreview.openColorPicker("Head");
      return;
    }
    view.querySelector(".body-colors")?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  const fullscreenButton = view.querySelector(".avatar-preview-fullscreen");
  fullscreenButton?.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
      } else {
        await view.querySelector(".avatar-preview-frame")?.requestFullscreen?.();
      }
    } catch {
      // Fullscreen can be unavailable in an embedded preview.
    }
  });
  setupCharacterCategories(view);
  setupAvatarUploads(view);
  void hydrateServerAvatarLoadout().then(() => {
    if (!view.isConnected) return;
    const previewCanvas = view.querySelector(".avatar-preview");
    mountCharacterPreview(previewCanvas, view).catch((error) => {
      console.error("Could not start avatar preview:", error);
      showAvatarPreviewFallback(previewCanvas, error);
    });
    return Promise.all([
      loadCharacterAccessories(view, "face"),
      loadCharacterAccessories(view, "hair"),
      loadCharacterAccessories(view, "hat"),
      loadCharacterFaces(view),
      loadCharacterClothing(view, "shirt"),
      loadCharacterClothing(view, "pants")
    ]);
  }).then(() => {
    if (!view.isConnected) return;
    mergeCharacterShelves(view, "head-accessories", ["accessories", "hairs", "hats", "faces"]);
    mergeCharacterShelves(view, "clothing", ["shirts", "pants"]);
  });
}

async function loadSidebarUsername() {
  const username = document.querySelector(".sidebar-username");
  if (!username) return;

  try {
    const user = await window.kavora?.getUser();
    currentUsername = user?.username || "Guest";
    username.textContent = currentUsername === "Guest"
      ? "Guest"
      : `@${currentUsername}`;
  } catch (error) {
    currentUsername = "Guest";
    username.textContent = "Guest";
  }

  document.querySelectorAll(".home-greeting-username").forEach((greetingUsername) => {
    greetingUsername.textContent = currentUsername;
  });
}

async function mountProfilePreview(canvas, isHomePreview = false, remoteLoadout = null) {
  let resolveAccessoryReady;
  const accessoryReady = new Promise((resolve) => {
    resolveAccessoryReady = resolve;
  });
  const state = {
    canvas,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(22, 1, 0.1, 100),
    renderer: new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true
    }),
    animationFrame: 0,
    resizeObserver: null,
    rig: null,
    hairAccessory: null,
    faceAccessory: null,
    hatAccessory: null,
    accessoryReady,
    clothingReady: accessoryReady,
    clothingAssets: { shirt: null, pants: null },
    faceReady: accessoryReady,
    faceAssets: null,
    setAccessoryWearing: null,
    setFaceWearing: null,
    setClothingWearing: null
  };
  if (isHomePreview) {
    homePreview = state;
  } else {
    profilePreview = state;
  }

  state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  state.renderer.setClearColor(0x000000, 0);
  state.renderer.outputColorSpace = THREE.SRGBColorSpace;
  state.scene.add(new THREE.HemisphereLight(0xffffff, 0xb7c0cc, 2.2));

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.5);
  keyLight.position.set(-3, 8, 8);
  state.scene.add(keyLight);

  const resize = () => {
    const width = canvas.clientWidth || 46;
    const height = canvas.clientHeight || 46;
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height, false);
  };
  state.resizeObserver = new ResizeObserver(resize);
  state.resizeObserver.observe(canvas);
  resize();

  try {
    const { geometries, brickColors, texture, faceImage } = await loadRigAssets();
    if ((isHomePreview ? homePreview : profilePreview) !== state) {
      resolveAccessoryReady();
      disposePreview(state);
      return;
    }

    state.rig = new R6Rig();
    state.rig.setBrickColors(brickColors);
    if (remoteLoadout?.body_colors) {
      try {
        const previous = localStorage.getItem(BODY_COLOR_STORAGE_KEY);
        localStorage.setItem(BODY_COLOR_STORAGE_KEY, typeof remoteLoadout.body_colors === "string" ? remoteLoadout.body_colors : JSON.stringify(remoteLoadout.body_colors));
        state.bodyColors = getSavedBodyColors(brickColors);
        if (previous === null) localStorage.removeItem(BODY_COLOR_STORAGE_KEY);
        else localStorage.setItem(BODY_COLOR_STORAGE_KEY, previous);
      } catch { state.bodyColors = getSavedBodyColors(brickColors); }
    } else state.bodyColors = getSavedBodyColors(brickColors);
    Object.entries(state.bodyColors).forEach(([partName, color]) => {
      state.rig.bodyColors[partName] = color.name;
    });
    state.faceAssets = {
      geometries,
      texture,
      defaultFaceImage: faceImage
    };
    state.rig.applyCustomModel(geometries, texture, faceImage);
    state.rig.group.rotation.y = Math.PI - 0.24;
    state.scene.add(state.rig.group);
    state.camera.position.set(0, 5.05, 7);
    const profileCameraDrop = Math.tan(THREE.MathUtils.degToRad(3.5)) * 7;
    state.camera.lookAt(0, 5.05 - profileCameraDrop, 0);
    state.setAccessoryWearing = (slot, accessoryId) => (
      setPreviewAccessory(state, slot, accessoryId)
    );
    state.setFaceWearing = (faceId) => setPreviewFace(state, faceId);
    state.setClothingWearing = (type, clothingId) => (
      setPreviewClothing(state, type, clothingId)
    );
    const wornFaceId = remoteLoadout ? (remoteLoadout.face_id || null) : getWornFaceId();
    if (wornFaceId) {
      await state.setFaceWearing(wornFaceId);
    }
    const wornShirtId = remoteLoadout ? (remoteLoadout.shirt_id || null) : getWornClothingId("shirt");
    if (wornShirtId) {
      await state.setClothingWearing("shirt", wornShirtId);
    }
    const wornPantsId = remoteLoadout ? (remoteLoadout.pants_id || null) : getWornClothingId("pants");
    if (wornPantsId) {
      await state.setClothingWearing("pants", wornPantsId);
    }
    const wornHairId = remoteLoadout ? (remoteLoadout.hair_id || null) : getWornHairId();
    if (wornHairId) {
      await state.setAccessoryWearing("hair", wornHairId);
    }
    const wornFaceAccessoryId = remoteLoadout ? (remoteLoadout.face_accessory_id || null) : getWornFaceAccessoryId();
    if (wornFaceAccessoryId) {
      await state.setAccessoryWearing("face", wornFaceAccessoryId);
    }
    const wornHatId = remoteLoadout ? (remoteLoadout.hat_id || null) : getWornAccessoryId("hat");
    if (wornHatId) {
      await state.setAccessoryWearing("hat", wornHatId);
    }
    resolveAccessoryReady();
    state.render = () => state.renderer.render(state.scene, state.camera);
    state.render();
  } catch (error) {
    resolveAccessoryReady();
    console.error("Could not load profile avatar:", error);
  }
}

function setupColorPicker(state, view) {
  const overlay = view.querySelector(".brickcolor-overlay");
  const grid = view.querySelector(".brickcolor-grid");
  const heading = view.querySelector("#brickcolor-heading");
  const closeButton = view.querySelector(".brickcolor-close");
  const partButtons = view.querySelectorAll(".body-part");
  const partSelectorButtons = view.querySelectorAll(".brickcolor-part-button");

  const closePicker = () => {
    state.selectedPart = null;
    overlay.hidden = true;
  };

  const renderBodyParts = () => {
    partButtons.forEach((button) => {
      const color = state.bodyColors[button.dataset.bodyPart];
      if (!color) return;
      const colorValue = `rgb(${color.rgb.join(", ")})`;
      button.style.backgroundColor = colorValue;
      button.style.setProperty("--part-color", colorValue);
      button.setAttribute(
        "aria-label",
        `${button.dataset.bodyPart}, ${color.name}. Click to change color`
      );
    });
  };

  const selectPart = (partName) => {
    if (!BODY_PARTS.some((part) => part.name === partName)) return;
    state.selectedPart = partName;
    heading.textContent = `BrickColor · ${partName}`;
    partSelectorButtons.forEach((button) => {
      const isSelected = button.dataset.bodyPart === partName;
      button.classList.toggle("is-selected", isSelected);
      button.setAttribute("aria-pressed", String(isSelected));
    });
  };

  partButtons.forEach((button) => {
    button.addEventListener("click", () => {
      selectPart(button.dataset.bodyPart);
      overlay.hidden = false;
    });
  });
  partSelectorButtons.forEach((button) => {
    button.addEventListener("click", () => {
      selectPart(button.dataset.bodyPart);
    });
  });

  closeButton.addEventListener("click", closePicker);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) closePicker();
  });
  view.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !overlay.hidden) closePicker();
  });

  state.renderBodyParts = renderBodyParts;
  state.openColorPicker = (partName = "Head") => {
    const selectedPart = BODY_PARTS.some((part) => part.name === partName)
      ? partName
      : "Head";
    selectPart(selectedPart);
    overlay.hidden = false;
  };
  state.populateColors = (brickColors) => {
    grid.replaceChildren(
      ...arrangeBrickColors(brickColors).map((color) => {
        const swatch = document.createElement("button");
        swatch.className = "brickcolor-swatch";
        swatch.type = "button";
        swatch.dataset.colorNumber = String(color.number);
        swatch.style.backgroundColor = `rgb(${color.rgb.join(", ")})`;
        swatch.title = color.name;
        swatch.setAttribute("aria-label", color.name);
        swatch.addEventListener("click", () => {
          if (!state.selectedPart) return;
          state.bodyColors[state.selectedPart] = color;
          state.rig?.setBodyColor(state.selectedPart, color);
          profilePreview?.rig?.setBodyColor(state.selectedPart, color);
          homePreview?.rig?.setBodyColor(state.selectedPart, color);
          profilePreview?.render?.();
          homePreview?.render?.();
          saveBodyColors(state.bodyColors);
          state.renderBodyParts();
          closePicker();
        });
        return swatch;
      })
    );
  };
  renderBodyParts();
}

function createPreviewRenderer(canvas) {
  // Try progressively simpler WebGL setups: some browsers/GPUs reject
  // antialiasing or alpha contexts, which used to blank the whole preview.
  const attempts = [
    { canvas, alpha: true, antialias: true },
    { canvas, alpha: true, antialias: false },
    { canvas, alpha: false, antialias: false, powerPreference: "low-power" }
  ];
  let lastError = null;
  for (const options of attempts) {
    try {
      return new THREE.WebGLRenderer(options);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("WebGL is not available");
}

function showAvatarPreviewFallback(canvas, error) {
  // Shown when WebGL or the rig assets are unavailable, so the customizer
  // never ends up as an empty box. Colours, items and shelves still work.
  const frame = canvas?.closest(".avatar-preview-frame");
  if (!frame || frame.querySelector(".avatar-preview-fallback")) return;
  const fallback = document.createElement("div");
  fallback.className = "avatar-preview-fallback";
  fallback.style.cssText = "position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:12px;pointer-events:none;";
  fallback.innerHTML = `
    <img src="/uploads/kavora-default-avatar.svg" alt="" style="max-width:55%;max-height:60%;">
    <span style="font-size:13px;opacity:.8;">3D preview unavailable. You can still change colors and equip items.</span>
    <span class="avatar-preview-fallback-reason" style="font-size:11px;opacity:.6;word-break:break-word;"></span>
  `;
  const reason = fallback.querySelector(".avatar-preview-fallback-reason");
  if (reason) reason.textContent = error ? String(error.message || error).slice(0, 160) : "";
  canvas.style.visibility = "hidden";
  frame.appendChild(fallback);
}

async function mountCharacterPreview(canvas, view) {
  const requestId = ++previewRequest;
  let resolveAccessoryReady;
  const accessoryReady = new Promise((resolve) => {
    resolveAccessoryReady = resolve;
  });
  const state = {
    canvas,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(28, 1, 0.1, 100),
    renderer: createPreviewRenderer(canvas),
    animationFrame: 0,
    resizeObserver: null,
    rig: null,
    hairAccessory: null,
    faceAccessory: null,
    hatAccessory: null,
    accessoryReady,
    clothingReady: accessoryReady,
    clothingAssets: { shirt: null, pants: null },
    faceReady: accessoryReady,
    faceAssets: null,
    setAccessoryWearing: null,
    setFaceWearing: null,
    setClothingWearing: null,
    idleResetTimer: null,
    removeInteractionListeners: null,
    selectedPart: null,
    bodyColors: Object.fromEntries(
      BODY_PARTS.map((part) => {
        const fallbackRgb = part.name === "Torso"
          ? [13, 105, 172]
          : [245, 205, 48];
        const legColor = part.name === "Left Leg" || part.name === "Right Leg";
        return [part.name, {
          name: DEFAULT_BODY_COLORS[part.name],
          number: legColor ? 119 : part.name === "Torso" ? 23 : 24,
          rgb: legColor ? [164, 189, 71] : fallbackRgb
        }];
      })
    )
  };
  activePreview = state;
  setupColorPicker(state, view);

  state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  state.renderer.setClearColor(0x000000, 0);
  state.renderer.outputColorSpace = THREE.SRGBColorSpace;
  state.scene.add(new THREE.HemisphereLight(0xffffff, 0xb7c0cc, 2.2));

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.5);
  keyLight.position.set(-4, 8, 8);
  state.scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x8fc4ff, 1.1);
  fillLight.position.set(5, 4, 5);
  state.scene.add(fillLight);

  const resize = () => {
    const width = canvas.clientWidth || 520;
    const height = canvas.clientHeight || 360;
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height, false);
  };
  state.resizeObserver = new ResizeObserver(resize);
  state.resizeObserver.observe(canvas);
  resize();

  try {
    const { geometries, brickColors, texture, faceImage } = await loadRigAssets();

    if (requestId !== previewRequest || activePreview !== state) {
      resolveAccessoryReady();
      disposePreview(state);
      return;
    }

    if (remoteLoadout?.body_colors) {
      try {
        const previous = localStorage.getItem(BODY_COLOR_STORAGE_KEY);
        localStorage.setItem(BODY_COLOR_STORAGE_KEY, typeof remoteLoadout.body_colors === "string" ? remoteLoadout.body_colors : JSON.stringify(remoteLoadout.body_colors));
        state.bodyColors = getSavedBodyColors(brickColors);
        if (previous === null) localStorage.removeItem(BODY_COLOR_STORAGE_KEY);
        else localStorage.setItem(BODY_COLOR_STORAGE_KEY, previous);
      } catch { state.bodyColors = getSavedBodyColors(brickColors); }
    } else state.bodyColors = getSavedBodyColors(brickColors);
    state.populateColors(brickColors);
    state.renderBodyParts();

    state.rig = new R6Rig();
    state.rig.setBrickColors(brickColors);
    Object.entries(state.bodyColors).forEach(([partName, color]) => {
      state.rig.bodyColors[partName] = color.name;
    });
    state.faceAssets = {
      geometries,
      texture,
      defaultFaceImage: faceImage
    };
    state.rig.applyCustomModel(geometries, texture, faceImage);
    // The source mesh is authored facing away from the camera at rotation 0.
    // Start the customizer preview facing forward, then let the idle spin begin.
    const defaultAvatarYaw = Math.PI;
    state.rig.group.rotation.y = defaultAvatarYaw;
    state.scene.add(state.rig.group);
    state.camera.position.set(0, 3.05, 13.2);
    state.camera.lookAt(0, 3.05, 0);

    state.setAccessoryWearing = async (slot, accessoryId) => {
      if (activePreview !== state) return false;
      return setPreviewAccessory(state, slot, accessoryId);
    };
    state.setFaceWearing = async (faceId) => {
      if (activePreview !== state) return false;
      return setPreviewFace(state, faceId);
    };
    state.setClothingWearing = async (type, clothingId) => {
      if (activePreview !== state) return false;
      return setPreviewClothing(state, type, clothingId);
    };
    // Render the base R6 rig immediately. Wearable assets are optional:
    // a failed or slow catalog asset must never leave the entire preview blank.
    resolveAccessoryReady();
    const applyWornItem = (promise, label) => {
      Promise.resolve(promise).catch((error) => {
        console.warn(`Could not apply avatar ${label}:`, error);
      });
    };
    const wornFaceId = getWornFaceId();
    if (wornFaceId) applyWornItem(state.setFaceWearing(wornFaceId), "face");
    const wornShirtId = getWornClothingId("shirt");
    if (wornShirtId) applyWornItem(state.setClothingWearing("shirt", wornShirtId), "shirt");
    const wornPantsId = getWornClothingId("pants");
    if (wornPantsId) applyWornItem(state.setClothingWearing("pants", wornPantsId), "pants");
    const wornHairId = getWornHairId();
    if (wornHairId) applyWornItem(state.setAccessoryWearing("hair", wornHairId), "hair");
    const wornFaceAccessoryId = getWornFaceAccessoryId();
    if (wornFaceAccessoryId) applyWornItem(state.setAccessoryWearing("face", wornFaceAccessoryId), "face accessory");
    const wornHatId = getWornAccessoryId("hat");
    if (wornHatId) applyWornItem(state.setAccessoryWearing("hat", wornHatId), "hat");

    let isDragging = false;
    let activePointerId = null;
    let lastPointerX = 0;
    let isReturningToIdle = false;
    let isIdleSpinning = true;
    let returnStartedAt = 0;
    let returnStartOffset = 0;
    const returnDuration = 650;
    const idleDelay = 3000;

    const normalizeAngle = (angle) => {
      const fullTurn = Math.PI * 2;
      return ((angle - defaultAvatarYaw + Math.PI) % fullTurn + fullTurn) % fullTurn - Math.PI;
    };

    const finishIdleReset = () => {
      if (!state.rig || isDragging || activePreview !== state) return;
      state.rig.group.rotation.y = defaultAvatarYaw;
      isReturningToIdle = false;
      isIdleSpinning = true;
    };

    const beginIdleReset = () => {
      state.idleResetTimer = null;
      if (isDragging || activePreview !== state || !state.rig) return;
      isReturningToIdle = true;
      isIdleSpinning = false;
      returnStartedAt = performance.now();
      returnStartOffset = normalizeAngle(state.rig.group.rotation.y);
    };

    const scheduleIdleReset = () => {
      if (state.idleResetTimer) clearTimeout(state.idleResetTimer);
      isReturningToIdle = false;
      isIdleSpinning = false;
      state.idleResetTimer = window.setTimeout(beginIdleReset, idleDelay);
    };

    const handlePointerDown = (event) => {
      if (event.button !== 0 || !state.rig) return;
      event.preventDefault();
      isDragging = true;
      activePointerId = event.pointerId;
      lastPointerX = event.clientX;
      isReturningToIdle = false;
      isIdleSpinning = false;
      if (state.idleResetTimer) {
        clearTimeout(state.idleResetTimer);
        state.idleResetTimer = null;
      }
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add("is-dragging");
    };

    const handlePointerMove = (event) => {
      if (!isDragging || event.pointerId !== activePointerId || !state.rig) return;
      event.preventDefault();
      const deltaX = event.clientX - lastPointerX;
      lastPointerX = event.clientX;
      state.rig.group.rotation.y += deltaX * 0.012;
    };

    const stopDragging = (event) => {
      if (!isDragging || (event && event.pointerId !== activePointerId)) return;
      if (event) event.preventDefault();
      const pointerId = activePointerId;
      isDragging = false;
      activePointerId = null;
      canvas.classList.remove("is-dragging");
      if (pointerId !== null) {
        canvas.releasePointerCapture?.(pointerId);
      }
      scheduleIdleReset();
    };

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", stopDragging);
    canvas.addEventListener("pointercancel", stopDragging);
    canvas.addEventListener("lostpointercapture", stopDragging);
    state.removeInteractionListeners = () => {
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", stopDragging);
      canvas.removeEventListener("pointercancel", stopDragging);
      canvas.removeEventListener("lostpointercapture", stopDragging);
    };

    let previousTime = performance.now();
    const animate = (time) => {
      if (activePreview !== state) return;
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      if (isReturningToIdle) {
        const progress = Math.min((time - returnStartedAt) / returnDuration, 1);
        const easedProgress = 1 - Math.pow(1 - progress, 3);
        state.rig.group.rotation.y = defaultAvatarYaw + returnStartOffset * (1 - easedProgress);
        if (progress >= 1) finishIdleReset();
      } else if (isIdleSpinning && !isDragging) {
        state.rig.group.rotation.y += delta * 0.65;
      }
      state.renderer.render(state.scene, state.camera);
      state.animationFrame = requestAnimationFrame(animate);
    };
    state.animationFrame = requestAnimationFrame(animate);
  } catch (error) {
    resolveAccessoryReady();
    if (requestId === previewRequest) {
      console.error("Could not load avatar preview:", error);
      showAvatarPreviewFallback(canvas, error);
    }
  }
}

function getBlankBodyColors(brickColors) {
  const colorsByName = new Map(
    brickColors.map((color) => [color.name.toLowerCase(), color])
  );
  const blankSkinColor = colorsByName.get("white") || brickColors[0];
  return Object.fromEntries(
    BODY_PARTS.map((part) => [
      part.name,
      blankSkinColor
    ])
  );
}

async function mountAvatarItemPreview(
  canvas,
  item,
  { useCurrentAvatar = false, primary = true } = {}
) {
  if (!canvas || !item) return null;

  const state = {
    canvas,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(28, 1, 0.1, 100),
    renderer: new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true
    }),
    animationFrame: 0,
    resizeObserver: null,
    rig: null,
    hairAccessory: null,
    faceAccessory: null,
    removeInteractionListeners: null,
    disposed: false
  };
  if (primary) activePreview = state;

  state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  state.renderer.setClearColor(0x000000, 0);
  state.renderer.outputColorSpace = THREE.SRGBColorSpace;
  state.scene.add(new THREE.HemisphereLight(0xffffff, 0xb7c0cc, 2.1));

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
  keyLight.position.set(-3, 8, 7);
  state.scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x8fc4ff, 1.1);
  fillLight.position.set(4, 3, 5);
  state.scene.add(fillLight);

  const resize = () => {
    const width = canvas.clientWidth || 230;
    const height = canvas.clientHeight || 230;
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height, false);
  };
  state.resizeObserver = new ResizeObserver(resize);
  state.resizeObserver.observe(canvas);
  resize();

  try {
    const assets = await loadRigAssets();
    if (state.disposed || (primary && activePreview !== state)) {
      disposePreview(state);
      return null;
    }

    const bodyColors = useCurrentAvatar
      ? getSavedBodyColors(assets.brickColors)
      : getBlankBodyColors(assets.brickColors);
    const rig = new R6Rig();
    rig.setBrickColors(assets.brickColors);
    Object.entries(bodyColors).forEach(([partName, color]) => {
      rig.bodyColors[partName] = color.name;
    });

    const selectedFace = item.type === "face"
      ? item
      : useCurrentAvatar && getWornFaceId()
        ? FACE_ITEMS_BY_ID.get(getWornFaceId())
        : null;
    const faceImage = selectedFace
      ? await loadFaceImage(selectedFace)
      : assets.faceImage;

    const clothingIds = {
      shirt: useCurrentAvatar ? getWornClothingId("shirt") : null,
      pants: useCurrentAvatar ? getWornClothingId("pants") : null
    };
    if (item.type === "shirt" || item.type === "pants") {
      clothingIds[item.type] = item.id;
    }
    const clothingTextures = { shirt: null, pants: null };
    await Promise.all(
      Object.entries(clothingIds).map(async ([type, clothingId]) => {
        if (!clothingId) return;
        const clothingItem = CATALOG_ITEMS_BY_ID.get(clothingId);
        if (clothingItem) {
          clothingTextures[type] = await loadClothingTexture(clothingItem);
        }
      })
    );

    rig.applyCustomModel(
      assets.geometries,
      assets.texture,
      faceImage,
      clothingTextures.shirt,
      clothingTextures.pants
    );
    rig.group.rotation.y = Math.PI;
    state.rig = rig;
    state.scene.add(rig.group);

    const accessoryIds = {
      hair: useCurrentAvatar ? getWornHairId() : null,
      face: useCurrentAvatar ? getWornFaceAccessoryId() : null,
      hat: useCurrentAvatar ? getWornAccessoryId("hat") : null
    };
    if (
      item.accessorySlot === "hair" ||
      item.accessorySlot === "face" ||
      item.accessorySlot === "hat"
    ) {
      accessoryIds[item.accessorySlot] = item.id;
    }
    for (const [slot, accessoryId] of Object.entries(accessoryIds)) {
      if (!accessoryId) continue;
      const accessoryItem = CATALOG_ITEMS_BY_ID.get(accessoryId);
      if (!accessoryItem) continue;
      const accessoryAssets = await loadAccessoryAssets(accessoryItem);
      if (state.disposed) {
        disposePreview(state);
        return null;
      }
      const accessory = createAccessoryAttachment(
        accessoryAssets,
        rig.meshContainers.Head,
        accessoryItem
      );
      const stateKey = slot === "hair"
        ? "hairAccessory"
        : slot === "hat"
          ? "hatAccessory"
          : "faceAccessory";
      state[stateKey] = accessory;
      rig.nodes.Head.add(accessory);
    }

    state.camera.position.set(0, 3.05, 13.2);
    state.camera.lookAt(0, 3.05, 0);

    let isDragging = false;
    let activePointerId = null;
    let lastPointerX = 0;
    const handlePointerDown = (event) => {
      if (event.button !== 0 || !state.rig) return;
      event.preventDefault();
      isDragging = true;
      activePointerId = event.pointerId;
      lastPointerX = event.clientX;
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add("is-dragging");
    };
    const handlePointerMove = (event) => {
      if (!isDragging || event.pointerId !== activePointerId || !state.rig) return;
      event.preventDefault();
      state.rig.group.rotation.y += (event.clientX - lastPointerX) * 0.012;
      lastPointerX = event.clientX;
    };
    const stopDragging = (event) => {
      if (!isDragging || (event && event.pointerId !== activePointerId)) return;
      event?.preventDefault();
      isDragging = false;
      const pointerId = activePointerId;
      activePointerId = null;
      canvas.classList.remove("is-dragging");
      if (pointerId !== null) canvas.releasePointerCapture?.(pointerId);
    };
    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", stopDragging);
    canvas.addEventListener("pointercancel", stopDragging);
    canvas.addEventListener("lostpointercapture", stopDragging);
    state.removeInteractionListeners = () => {
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", stopDragging);
      canvas.removeEventListener("pointercancel", stopDragging);
      canvas.removeEventListener("lostpointercapture", stopDragging);
    };

    let previousTime = performance.now();
    const animate = (time) => {
      if (state.disposed) return;
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      if (!isDragging && state.rig) {
        state.rig.group.rotation.y += delta * 0.65;
      }
      state.renderer.render(state.scene, state.camera);
      state.animationFrame = requestAnimationFrame(animate);
    };
    state.animationFrame = requestAnimationFrame(animate);
    return state;
  } catch (error) {
    disposePreview(state);
    if (primary && activePreview === state) activePreview = null;
    console.error(`Could not load ${item.name} avatar preview:`, error);
    return null;
  }
}

async function hydrateAvatarItemThumbnailImages(elements) {
  const thumbnails = [...elements].filter((thumbnail) => (
    thumbnail?.dataset.avatarItemId
  ));
  for (const thumbnail of thumbnails) {
    const item = CATALOG_ITEMS_BY_ID.get(thumbnail.dataset.avatarItemId);
    if (!item || !thumbnail.isConnected) continue;

    const canvas = document.createElement("canvas");
    canvas.width = 144;
    canvas.height = 144;
    const state = await mountAvatarItemPreview(
      canvas,
      item,
      { useCurrentAvatar: false, primary: false }
    );
    if (!state) continue;

    state.renderer.render(state.scene, state.camera);
    let thumbnailUrl = "";
    try {
      thumbnailUrl = canvas.toDataURL("image/png");
    } catch {
      thumbnailUrl = "";
    }
    disposePreview(state);
    if (thumbnailUrl && thumbnail.isConnected) {
      thumbnail.src = thumbnailUrl;
      thumbnail.classList.add("is-avatar-preview");
    }
  }
}

async function mountClothingPreview(canvas, item) {
  const requestId = ++previewRequest;
  const state = {
    canvas,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(28, 1, 0.1, 100),
    renderer: new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true
    }),
    animationFrame: 0,
    resizeObserver: null,
    rig: null,
    hairAccessory: null,
    faceAccessory: null,
    idleResetTimer: null,
    removeInteractionListeners: null
  };
  activePreview = state;
  state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  state.renderer.setClearColor(0x000000, 0);
  state.renderer.outputColorSpace = THREE.SRGBColorSpace;
  state.scene.add(new THREE.HemisphereLight(0xffffff, 0xb7c0cc, 2.1));

  const keyLight = new THREE.DirectionalLight(0xffffff, 3.1);
  keyLight.position.set(-3, 8, 7);
  state.scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x8fc4ff, 1.25);
  fillLight.position.set(4, 3, 5);
  state.scene.add(fillLight);

  const resize = () => {
    const width = canvas.clientWidth || 230;
    const height = canvas.clientHeight || 230;
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height, false);
  };
  state.resizeObserver = new ResizeObserver(resize);
  state.resizeObserver.observe(canvas);
  resize();

  try {
    const [{ geometries, brickColors, texture, faceImage }, clothingTexture] = await Promise.all([
      loadRigAssets(),
      loadClothingTexture(item)
    ]);
    if (requestId !== previewRequest || activePreview !== state) {
      disposePreview(state);
      return;
    }

    const rig = new R6Rig();
    rig.setBrickColors(brickColors);
    const bodyColors = getSavedBodyColors(brickColors);
    Object.entries(bodyColors).forEach(([partName, color]) => {
      rig.bodyColors[partName] = color.name;
    });

    const wornFaceId = getWornFaceId();
    const wornFaceImage = wornFaceId
      ? await loadFaceImage(FACE_ITEMS_BY_ID.get(wornFaceId))
      : null;
    const otherClothingType = item.type === "shirt" ? "pants" : "shirt";
    const otherClothingId = getWornClothingId(otherClothingType);
    const otherClothingItem = otherClothingId
      ? CATALOG_ITEMS_BY_ID.get(otherClothingId)
      : null;
    const otherClothingTexture = otherClothingItem
      ? await loadClothingTexture(otherClothingItem)
      : null;
    const shirtTexture = item.type === "shirt"
      ? clothingTexture
      : otherClothingTexture;
    const pantsTexture = item.type === "pants"
      ? clothingTexture
      : otherClothingTexture;

    rig.applyCustomModel(
      geometries,
      texture,
      isCustomFaceId(wornFaceId)
        ? wornFaceImage
        : wornFaceImage || faceImage,
      shirtTexture,
      pantsTexture
    );
    rig.group.rotation.y = Math.PI;
    state.rig = rig;
    state.scene.add(rig.group);

    const wornAccessoryIds = [
      ["hair", getWornHairId()],
      ["face", getWornFaceAccessoryId()]
    ];
    for (const [slot, wornAccessoryId] of wornAccessoryIds) {
      if (!wornAccessoryId) continue;
      const accessoryItem = CATALOG_ITEMS_BY_ID.get(wornAccessoryId);
      if (accessoryItem) {
        try {
          const accessoryAssets = await loadAccessoryAssets(accessoryItem);
          const accessory = createAccessoryAttachment(
            accessoryAssets,
            rig.meshContainers.Head,
            accessoryItem
          );
          state[slot === "hair" ? "hairAccessory" : "faceAccessory"] = accessory;
          rig.nodes.Head.add(accessory);
        } catch (error) {
          console.warn("Could not load the worn accessory for the clothing preview:", error);
        }
      }
    }

    state.camera.position.set(0, 3.05, 13.2);
    state.camera.lookAt(0, 3.05, 0);

    let isDragging = false;
    let activePointerId = null;
    let lastPointerX = 0;
    const defaultAvatarYaw = Math.PI;
    const handlePointerDown = (event) => {
      if (event.button !== 0 || !state.rig) return;
      event.preventDefault();
      isDragging = true;
      activePointerId = event.pointerId;
      lastPointerX = event.clientX;
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add("is-dragging");
    };
    const handlePointerMove = (event) => {
      if (!isDragging || event.pointerId !== activePointerId || !state.rig) return;
      event.preventDefault();
      state.rig.group.rotation.y += (event.clientX - lastPointerX) * 0.012;
      lastPointerX = event.clientX;
    };
    const stopDragging = (event) => {
      if (!isDragging || (event && event.pointerId !== activePointerId)) return;
      event?.preventDefault();
      const pointerId = activePointerId;
      isDragging = false;
      activePointerId = null;
      canvas.classList.remove("is-dragging");
      if (pointerId !== null) canvas.releasePointerCapture?.(pointerId);
    };

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", stopDragging);
    canvas.addEventListener("pointercancel", stopDragging);
    canvas.addEventListener("lostpointercapture", stopDragging);
    state.removeInteractionListeners = () => {
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", stopDragging);
      canvas.removeEventListener("pointercancel", stopDragging);
      canvas.removeEventListener("lostpointercapture", stopDragging);
    };

    let previousTime = performance.now();
    const animate = (time) => {
      if (activePreview !== state) return;
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      if (!isDragging && state.rig) {
        state.rig.group.rotation.y += delta * 0.65;
      }
      state.renderer.render(state.scene, state.camera);
      state.animationFrame = requestAnimationFrame(animate);
    };
    state.rig.group.rotation.y = defaultAvatarYaw;
    state.animationFrame = requestAnimationFrame(animate);
  } catch (error) {
    if (requestId === previewRequest) {
      console.error(`Could not load ${item.name} avatar preview:`, error);
    }
  }
}

async function mountAccessoryPreview(canvas, item) {
  const requestId = ++previewRequest;
  const state = {
    canvas,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(28, 1, 0.1, 100),
    renderer: new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true
    }),
    animationFrame: 0,
    resizeObserver: null,
    hair: null,
    idleResetTimer: null,
    removeInteractionListeners: null
  };
  activePreview = state;
  state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  state.renderer.setClearColor(0x000000, 0);
  state.renderer.outputColorSpace = THREE.SRGBColorSpace;
  state.scene.add(new THREE.HemisphereLight(0xffffff, 0xb7c0cc, 2.1));

  const keyLight = new THREE.DirectionalLight(0xffffff, 3.1);
  keyLight.position.set(-3, 5, 7);
  state.scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x8fc4ff, 1.25);
  fillLight.position.set(4, 2, 5);
  state.scene.add(fillLight);

  const resize = () => {
    const width = canvas.clientWidth || 520;
    const height = canvas.clientHeight || 420;
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height, false);
  };
  state.resizeObserver = new ResizeObserver(resize);
  state.resizeObserver.observe(canvas);
  resize();

  try {
    const assets = await loadAccessoryAssets(item);
    const geometry = assets.geometry.clone();
    if (item.preserveOrigin === true) {
      geometry.computeBoundingBox();
      const center = geometry.boundingBox.getCenter(new THREE.Vector3());
      geometry.translate(-center.x, -center.y, -center.z);
    }
    const texture = assets.texture.clone();
    texture.needsUpdate = true;
    if (requestId !== previewRequest || activePreview !== state) {
      disposePreview(state);
      texture.dispose();
      return;
    }

    const material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.68,
      metalness: 0,
      side: THREE.DoubleSide
    });
    state.hair = new THREE.Mesh(geometry, material);
    state.hair.scale.setScalar(0.9);
    state.hair.rotation.y = Math.PI;
    state.scene.add(state.hair);
    state.camera.position.set(0, 0.18, 9.5);
    state.camera.lookAt(0, 0.08, 0);

    let isDragging = false;
    let activePointerId = null;
    let lastPointerX = 0;
    let isReturningToIdle = false;
    let isIdleSpinning = true;
    let returnStartedAt = 0;
    let returnStartOffset = 0;
    const defaultHairYaw = Math.PI;
    const returnDuration = 650;
    const idleDelay = 3000;
    const normalizeAngle = (angle) => {
      const fullTurn = Math.PI * 2;
      return ((angle - defaultHairYaw + Math.PI) % fullTurn + fullTurn) % fullTurn - Math.PI;
    };
    const finishIdleReset = () => {
      if (!state.hair || isDragging || activePreview !== state) return;
      state.hair.rotation.y = defaultHairYaw;
      isReturningToIdle = false;
      isIdleSpinning = true;
    };
    const beginIdleReset = () => {
      state.idleResetTimer = null;
      if (isDragging || activePreview !== state || !state.hair) return;
      isReturningToIdle = true;
      isIdleSpinning = false;
      returnStartedAt = performance.now();
      returnStartOffset = normalizeAngle(state.hair.rotation.y);
    };
    const scheduleIdleReset = () => {
      if (state.idleResetTimer) clearTimeout(state.idleResetTimer);
      isReturningToIdle = false;
      isIdleSpinning = false;
      state.idleResetTimer = window.setTimeout(beginIdleReset, idleDelay);
    };
    const handlePointerDown = (event) => {
      if (event.button !== 0 || !state.hair) return;
      event.preventDefault();
      isDragging = true;
      activePointerId = event.pointerId;
      lastPointerX = event.clientX;
      isReturningToIdle = false;
      isIdleSpinning = false;
      if (state.idleResetTimer) {
        clearTimeout(state.idleResetTimer);
        state.idleResetTimer = null;
      }
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add("is-dragging");
    };
    const handlePointerMove = (event) => {
      if (!isDragging || event.pointerId !== activePointerId || !state.hair) return;
      event.preventDefault();
      state.hair.rotation.y += (event.clientX - lastPointerX) * 0.012;
      lastPointerX = event.clientX;
    };
    const stopDragging = (event) => {
      if (!isDragging || (event && event.pointerId !== activePointerId)) return;
      event?.preventDefault();
      const pointerId = activePointerId;
      isDragging = false;
      activePointerId = null;
      canvas.classList.remove("is-dragging");
      if (pointerId !== null) canvas.releasePointerCapture?.(pointerId);
      scheduleIdleReset();
    };

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", stopDragging);
    canvas.addEventListener("pointercancel", stopDragging);
    canvas.addEventListener("lostpointercapture", stopDragging);
    state.removeInteractionListeners = () => {
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", stopDragging);
      canvas.removeEventListener("pointercancel", stopDragging);
      canvas.removeEventListener("lostpointercapture", stopDragging);
    };

    let previousTime = performance.now();
    const animate = (time) => {
      if (activePreview !== state) return;
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      if (isReturningToIdle) {
        const progress = Math.min((time - returnStartedAt) / returnDuration, 1);
        const easedProgress = 1 - Math.pow(1 - progress, 3);
        state.hair.rotation.y = defaultHairYaw + returnStartOffset * (1 - easedProgress);
        if (progress >= 1) finishIdleReset();
      } else if (isIdleSpinning && !isDragging) {
        state.hair.rotation.y += delta * 0.65;
      }
      state.renderer.render(state.scene, state.camera);
      state.animationFrame = requestAnimationFrame(animate);
    };
    state.animationFrame = requestAnimationFrame(animate);
  } catch (error) {
    if (requestId === previewRequest) {
      console.error(`Could not load ${item.name} preview:`, error);
    }
  }
}

async function showRootLanding() {
  let user = null;
  try { user = await window.kavora?.getUser?.(); } catch {}
  if (getCurrentPath() !== "/") return;
  if (user) showHome();
  else navigateTo("/SignUp", { replace: true });
}

function showSignUp() {
  previewRequest += 1;
  showHomepageSurface();
  disposePreview(activePreview); activePreview = null;
  disposePreview(homePreview); homePreview = null;
  disposePreview(profilePreview); profilePreview = null;
  const view = document.createElement("section");
  view.className = "signup-landing";
  view.innerHTML = `
    <div class="signup-brand"><a href="/SignUp" aria-label="KAVORA"><img src="250841_after.png" alt="KAVORA"></a></div>
    <h1>Join millions of builders</h1>
    <h2>and explore their creations</h2>
    <div class="signup-content">
      <div class="signup-feature">
        <img src="signup-game-preview.png" alt="A colorful KAVORA building game">
        <h3>What will you build?</h3>
      </div>
      <section class="signup-panel" aria-label="Sign up or log in">
        <div class="signup-tabs"><button type="button" class="signup-tab is-active" data-auth-mode="register">Sign up</button><span>|</span><button type="button" class="signup-tab" data-auth-mode="login">Login</button></div>
        <form class="signup-form">
          <label>Username<input name="username" minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" autocomplete="username" required></label>
          <small>3-20 alphanumeric characters, no spaces.</small>
          <label>Password<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label>
          <small>8-128 characters.</small>
          <button class="signup-submit" type="submit">Sign Up</button>
          <p class="signup-status" role="status" aria-live="polite"></p>
        </form>
      </section>
    </div>
    <footer class="signup-footer">KAVORA is an unofficial fan-made project and is not affiliated with or endorsed by Roblox Corporation.</footer>
  `;
  main.replaceChildren(view);
  document.body.classList.add("page-signup");
  const form = view.querySelector(".signup-form");
  const status = view.querySelector(".signup-status");
  const submit = view.querySelector(".signup-submit");
  let mode = "register";
  view.querySelectorAll("[data-auth-mode]").forEach(button => button.addEventListener("click", () => {
    mode = button.dataset.authMode;
    view.querySelectorAll("[data-auth-mode]").forEach(tab => tab.classList.toggle("is-active", tab === button));
    submit.textContent = mode === "register" ? "Sign Up" : "Login";
    form.elements.password.autocomplete = mode === "register" ? "new-password" : "current-password";
    status.textContent = "";
  }));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    submit.disabled = true; status.textContent = mode === "register" ? "Creating account…" : "Signing in…";
    try {
      const response = await fetch(`/api/auth/${mode}`, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({username,password}) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not complete account request.");
      // Persist the new session, then perform a real document navigation.
      // This reruns the app bootstrap and reloads account-backed UI instead of
      // leaving the previous Guest view mounted in the SPA.
      window.kavora?.acceptSession?.(data.token, data.user);
      status.textContent = `Welcome, @${data.user.username}!`;
      window.setTimeout(() => window.location.replace("/"), 250);
    } catch (error) { status.textContent = error.message || "Something went wrong."; }
    finally { submit.disabled = false; }
  });
}

async function showPlayerProfile() {
  previewRequest += 1;
  const requestId = previewRequest;
  showHomepageSurface();
  disposePreview(activePreview); activePreview = null;
  disposePreview(homePreview); homePreview = null;
  disposePreview(profilePreview); profilePreview = null;
  const username = new URLSearchParams(window.location.search).get("username") || "";
  const view = document.createElement("section");
  view.className = "content-view player-profile-view";
  view.innerHTML = `<div class="player-profile-loading">Loading profile…</div>`;
  main.replaceChildren(view);
  try {
    await hydrateServerAvatarLoadout();
    const response = await fetch(`/api/profile?username=${encodeURIComponent(username)}`, { cache:"no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.user) throw new Error(data.error || "This player could not be found.");
    if (requestId !== previewRequest || !view.isConnected) return;
    const user = data.user;
    const games = Array.isArray(user.games) ? user.games : [];
    view.innerHTML = `
      <div class="player-profile-layout">
        <section class="player-profile-main">
          <h1>${escapeHtml(user.username)}'s Profile</h1>
          <div class="player-profile-avatar"><canvas class="player-profile-canvas" aria-label="${escapeHtml(user.username)} avatar"></canvas></div>
          <p class="player-profile-username">@${escapeHtml(user.username)}</p>
          <div class="player-profile-actions"><button type="button" class="profile-message-button" disabled>Message</button><button type="button" class="profile-friend-button" ${user.isSelf ? "disabled" : ""}>${user.relationship === "accepted" ? "Friends" : user.relationship === "pending" ? "Pending" : "Send Friend Request"}</button></div>
          <h2>KAVORA Badges</h2><div class="player-profile-badges"><span>Builder</span><span>Member</span><span>Creator</span></div>
          <h2>${escapeHtml(user.username)}'s Friends</h2><div class="player-profile-friends">${(user.friends || []).map(friend => `<a href="/profile?username=${encodeURIComponent(friend.username)}">${escapeHtml(friend.username)}</a>`).join("") || "No friends to show yet."}</div>
        </section>
        <aside class="player-profile-places"><h2>Active Places</h2><div class="player-profile-game-list">${games.length ? games.map(game => `<a class="player-profile-game" href="/game/${encodeURIComponent(game.id)}"><img src="${escapeHtml(game.thumbnail_url || "uploads/kavora-default-avatar.svg")}" alt=""><strong>${escapeHtml(game.name)}</strong><span>${Number(game.plays || 0).toLocaleString()} visits</span></a>`).join("") : "No active places."}</div></aside>
      </div>`;
    const canvas = view.querySelector(".player-profile-canvas");
    void mountProfilePreview(canvas, false, user.loadout || null);
    const friendButton = view.querySelector(".profile-friend-button");
    if (!user.isSelf && !["accepted", "pending"].includes(user.relationship)) friendButton.addEventListener("click", async () => {
      friendButton.disabled = true; friendButton.textContent = "Sending…";
      try {
        const r = await fetch("/api/friends/requests", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({recipientId:user.id,gameId:"main"}) });
        const result = await r.json().catch(() => ({})); if (!r.ok) throw new Error(result.error || "Could not send request.");
        friendButton.textContent = "Pending";
      } catch (error) { friendButton.disabled = false; friendButton.textContent = error.message || "Try again"; }
    });
  } catch (error) {
    if (requestId === previewRequest && view.isConnected) view.innerHTML = `<div class="player-profile-error">${escapeHtml(error.message || "Could not load profile.")}</div>`;
  }
}

function renderRoute(force = false) {
  const routeKey = getCurrentPath();
  updatePageContext();
  if (!force && activeRouteKey === routeKey) return;
  activeRouteKey = routeKey;
  if (routeKey === "/SignUp") {
    showSignUp();
  } else if (routeKey === "/profile") {
    void showPlayerProfile();
  } else if (routeKey === "/") {
    void showRootLanding();
  } else if (routeKey === "/studio") {
    showStudio();
  } else if (routeKey === "/game" || routeKey.startsWith("/game/")) {
    showGameDetails();
  } else if (routeKey === "/play" || routeKey.startsWith("/play/")) {
    showGame();
  } else if (routeKey === "/games") {
    showGames();
  } else if (routeKey === "/catalog") {
    showCatalog();
  } else if (routeKey === "/develop") {
    showDevelop();
  } else if (routeKey === "/robux" || routeKey === "/credits") {
    showRobux();
  } else if (routeKey.startsWith("/catalog/")) {
    const item = CATALOG_ITEMS_BY_ID.get(routeKey.slice("/catalog/".length));
    if (item) {
      showCatalogItem(item);
    } else {
      showCatalog();
    }
  } else if (routeKey === "/character") {
    createCharacterView();
  } else {
    showHome();
  }
}

const CHAT_ENABLED_STORAGE_KEY = "world-hq-chat-enabled";

function setupSettings() {
  const moreButton = document.getElementById("more-panel")?.closest(".mobile-tab--more") || moreTab;
  const morePanel = document.getElementById("more-panel");
  const homeToolbarTitle = document.querySelector(".home-toolbar-title");
  const notificationsButton = document.querySelector(".notifications-button");
  const notificationsPanel = document.querySelector("#notifications-panel");
  const chatToggle = document.getElementById("chat-enabled-toggle");
  const moreDialogLayer = document.getElementById("more-dialog-layer");
  const moreDialog = morePanel?.querySelector(".more-dialog");
  const moreDialogContents = [...(morePanel?.querySelectorAll("[data-more-dialog]") || [])];

  const restoreCurrentTab = () => {
    const page = document.body.dataset.page;
    if (homeToolbarTitle && page === "home") {
      homeToolbarTitle.textContent = "Home";
    }
    const tab = page === "character"
      ? "avatar"
      : page === "catalog" || page === "games" || page === "home"
        ? page
        : null;
    setMobileTabActive(tab);
  };

  const closeMoreDialog = ({ restoreFocus = false } = {}) => {
    moreDialogLayer?.setAttribute("hidden", "");
    moreDialogContents.forEach((content) => content.setAttribute("hidden", ""));
    if (restoreFocus) morePanel?.querySelector(".more-card")?.focus();
  };

  const closePanel = () => {
    closeMoreDialog();
    moreButton?.setAttribute("aria-expanded", "false");
    morePanel?.setAttribute("hidden", "");
    restoreCurrentTab();
  };

  const readChatPreference = () => {
    try {
      return window.localStorage.getItem(CHAT_ENABLED_STORAGE_KEY) !== "false";
    } catch {
      return true;
    }
  };

  const setChatPreference = (enabled) => {
    const value = Boolean(enabled);
    try {
      window.localStorage.setItem(CHAT_ENABLED_STORAGE_KEY, String(value));
    } catch {
      // Continue with the in-memory setting when storage is unavailable.
    }
    window.dispatchEvent(new CustomEvent("world-hq-chat-setting", {
      detail: { enabled: value }
    }));
  };

  if (chatToggle) {
    chatToggle.checked = readChatPreference();
    chatToggle.addEventListener("change", () => {
      setChatPreference(chatToggle.checked);
    });
  }

  const openMoreDialog = (dialogName) => {
    const content = moreDialogContents.find((entry) => entry.dataset.moreDialog === dialogName);
    if (!content || !moreDialogLayer) return;
    moreDialogContents.forEach((entry) => entry.toggleAttribute("hidden", entry !== content));
    moreDialogLayer.removeAttribute("hidden");
    const heading = content.querySelector("h2");
    if (heading && !heading.id) heading.id = `more-dialog-title-${dialogName}`;
    if (heading) moreDialog?.setAttribute("aria-labelledby", heading.id);
    content.querySelector("input, button, a")?.focus();
  };

  morePanel?.querySelectorAll("[data-more-action]").forEach((card) => {
    card.addEventListener("click", () => {
      const action = card.dataset.moreAction;
      if (action === "profile") {
        closePanel();
        void window.kavora?.getUser?.().then(user => {
          if (user?.username) navigateTo(`/profile?username=${encodeURIComponent(user.username)}`);
          else navigateTo("/SignUp");
        });
      } else if (action === "create-game") {
        closePanel();
        navigateTo("/studio");
      } else if (action === "inventory") {
        closePanel();
        navigateTo("/catalog");
      } else if (action === "settings" || action === "builders" || action === "rules") {
        openMoreDialog(action);
      }
    });
  });

  moreDialogLayer?.addEventListener("click", (event) => {
    if (event.target === moreDialogLayer) closeMoreDialog({ restoreFocus: true });
  });
  morePanel?.querySelector(".more-dialog-close")?.addEventListener("click", () => {
    closeMoreDialog({ restoreFocus: true });
  });
  morePanel?.querySelectorAll("[data-more-dialog-close]").forEach((button) => {
    button.addEventListener("click", () => closeMoreDialog({ restoreFocus: true }));
  });
  morePanel?.querySelector(".settings-create-game")?.addEventListener("click", () => {
    closePanel();
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== CHAT_ENABLED_STORAGE_KEY || !chatToggle) return;
    chatToggle.checked = event.newValue !== "false";
    window.dispatchEvent(new CustomEvent("world-hq-chat-setting", {
      detail: { enabled: chatToggle.checked }
    }));
  });

  moreButton?.addEventListener("click", () => {
    const isOpen = morePanel?.hasAttribute("hidden") ?? true;
    if (!isOpen) closeMoreDialog();
    moreButton.setAttribute("aria-expanded", String(isOpen));
    morePanel?.toggleAttribute("hidden", !isOpen);
    if (isOpen) {
      homeToolbarTitle?.replaceChildren(document.createTextNode("More"));
      setMobileTabActive("more");
    } else {
      restoreCurrentTab();
    }
  });

  notificationsButton?.addEventListener("click", () => {
    const isOpen = !notificationsPanel?.hasAttribute("hidden");
    notificationsButton.setAttribute("aria-expanded", String(!isOpen));
    notificationsPanel?.toggleAttribute("hidden", isOpen);
    if (!isOpen) {
      void refreshNotifications().then(() => (
        fetch("/api/notifications/read", { method: "POST" })
          .then(() => refreshNotifications())
          .catch(() => {})
      ));
    }
  });

  notificationsPanel?.querySelector(".notifications-permission-button")?.addEventListener("click", (event) => {
    const button = event.currentTarget;
    button.textContent = "KAVORA notifications are shown in your inbox";
    button.disabled = true;
    window.setTimeout(() => { button.disabled = false; }, 1800);
  });

  document.querySelector(".sidebar-profile")?.addEventListener("click", () => {
    void window.kavora?.getUser?.().then(user => {
      if (user?.username) navigateTo(`/profile?username=${encodeURIComponent(user.username)}`);
      else navigateTo("/SignUp");
    });
  });

  document.querySelector(".mobile-avatar-back")?.addEventListener("click", (event) => {
    event.preventDefault();
    navigateTo("/");
  });

  document.querySelector(".mobile-avatar-refresh")?.addEventListener("click", () => {
    if (getCurrentPath() === "/character" && activePreview?.rig) {
      activePreview.rig.group.rotation.y = Math.PI;
      activePreview.render?.();
    }
  });

  homeSearchButton?.addEventListener("click", () => {
    navigateTo("/games");
    window.setTimeout(() => {
      document.querySelector(".search-form input")?.focus();
    }, 0);
  });

  window.addEventListener("click", (event) => {
    if (
      !morePanel?.hasAttribute("hidden") &&
      !event.target.closest(".mobile-tab--more") &&
      !event.target.closest("#more-panel")
    ) {
      closePanel();
    }
    if (
      !notificationsPanel?.hasAttribute("hidden") &&
      !event.target.closest(".notifications-wrap")
    ) {
      notificationsPanel.setAttribute("hidden", "");
      notificationsButton?.setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !morePanel?.hasAttribute("hidden")) {
      if (!moreDialogLayer?.hasAttribute("hidden")) {
        closeMoreDialog({ restoreFocus: true });
      } else {
        closePanel();
        moreButton?.focus();
      }
    }
  });

  // The compact (mobile) shell is only for phones/tablets and narrow windows.
  // Desktop browsers keep the full top navigation and sidebar.
  const compactUiQuery = window.matchMedia(
    "(max-width: 700px), ((max-width: 1000px) and (pointer: coarse))"
  );
  const applyCompactUi = () => {
    document.body.classList.toggle("ui--compact", compactUiQuery.matches);
  };
  applyCompactUi();
  if (compactUiQuery.addEventListener) compactUiQuery.addEventListener("change", applyCompactUi);
  else if (compactUiQuery.addListener) compactUiQuery.addListener(applyCompactUi);
}

window.addEventListener("popstate", renderRoute);
loadSidebarUsername();
setupRobuxCounter();
migrateLegacyHashRoute();
if (getCurrentPath() !== "/game") {
  void hydrateServerAvatarLoadout().then(() => {
    mountProfilePreview(document.querySelector(".profile-avatar-preview"));
  });
}
setupSettings();
renderRoute();
