export const DEFAULT_FACE_ID = null;
export const WORN_FACE_STORAGE_KEY = "world-hq-worn-face";

export const FACE_ITEMS = [
  {
      id: "face-braces",
      name: "Braces",
      description: "Dude...gum is going to taste so good when I get these off!",
      creator: "Roblox",
      created: "07/13/2010",
      price: 12,
      thumbnail: "uploads/Braces.png",
      faceImage: "uploads/Braces.png",
      catalogId: 30394484
    },
  {
      id: "face-skeptic",
      name: "Skeptic",
      description: "Hmmm... that doesn't seem accurate.",
      creator: "Roblox",
      created: "07/20/2010",
      price: 27,
      thumbnail: "uploads/Skeptic.png",
      faceImage: "uploads/Skeptic.png",
      catalogId: 31117267
    },
  {
      id: "face-smile-v2",
      name: "Smile V2",
      description: "The standard Stevie head.",
      creator: "Roblox",
      created: "01/27/2014",
      price: 0,
      thumbnail: "uploads/SmileV2.png",
      faceImage: "uploads/SmileV2.png",
      catalogId: 144075659,
      researchNote: "The supplied Smile V2 filename matched the official Smile/Stevie Standard record most closely."
    },
  {
      id: "face-man",
      name: "Man Face",
      description: "Hey there, handsome!",
      creator: "Roblox",
      created: "07/26/2012",
      price: 0,
      thumbnail: "uploads/Man_Face.png",
      faceImage: "uploads/Man_Face.png",
      catalogId: 86487700
    },
  {
      id: "face-mr-chuckles",
      name: "Mr. Chuckles",
      description: "Don't let his disarming grin fool you. This man is dangerous.",
      creator: "Roblox",
      created: "05/20/2009",
      price: 43,
      thumbnail: "uploads/Mr._Chuckles.png",
      faceImage: "uploads/Mr._Chuckles.png",
      catalogId: 10907541
    }

];

export const FACE_ITEMS_BY_ID = new Map(FACE_ITEMS.map((item) => [item.id, item]));

export function registerFaceItem(faceItem) {
  if (!faceItem?.id || !faceItem?.thumbnail) return null;
  FACE_ITEMS_BY_ID.set(faceItem.id, faceItem);
  return faceItem;
}

export const DEFAULT_FACE_ITEM = {
  id: "default-face",
  name: "Default Face",
  description: "The classic default Roblox face.",
  creator: "Roblox",
  created: "01/01/2006",
  price: 0,
  thumbnail: "uploads/face.png",
  faceImage: null,
  isDefault: true
};

export function isCustomFaceId(faceId) {
  return typeof faceId === "string" && /^face-custom-[a-f0-9-]{20,80}$/i.test(faceId);
}

export function getWornFaceId() {
  try {
    const savedFace = localStorage.getItem(WORN_FACE_STORAGE_KEY);
    return savedFace && FACE_ITEMS_BY_ID.has(savedFace) ? savedFace : DEFAULT_FACE_ID;
  } catch (error) {
    return DEFAULT_FACE_ID;
  }
}

export function saveWornFace(faceId) {
  try {
    const normalizedId = faceId && FACE_ITEMS_BY_ID.has(faceId) ? faceId : "";
    localStorage.setItem(WORN_FACE_STORAGE_KEY, normalizedId);
  } catch (error) {
    // Storage can be unavailable in a restricted browser context.
  }
}

const faceImagePromises = new Map();

export function loadFaceImage(faceItem) {
  if (!faceItem?.faceImage) return Promise.resolve(null);
  if (!faceImagePromises.has(faceItem.id)) {
    faceImagePromises.set(faceItem.id, new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = faceItem.faceImage;
    }));
  }
  return faceImagePromises.get(faceItem.id);
}
