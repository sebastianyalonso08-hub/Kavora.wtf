const DEFAULT_GAME_ID = "main";
const GAME_ID_PATTERN = /^game-[a-z0-9-]{1,110}$/i;

const MAX_TIP_CREDITS = 1_000_000;
const MAX_DAILY_ROBUX = 100_000;
const MAX_DAILY_GAME_TIME_ROBUX = 3600;
const gameTimeLastClaim = new Map();
const ROBUX_PER_CREDIT = 8;
const ROBUX_PACKAGE_PRICES = new Map([
  [40, 10],
  [80, 10],
  [280, 20],
  [400, 50],
  [800, 100],
  [2000, 250],
  [4480, 560],
  [10000, 1250],
  [22500, 2800]
]);
const MAX_ITEM_PRICE = 1_000_000;
const MAX_GAME_NAME_LENGTH = 80;
const MAX_GAME_DESCRIPTION_LENGTH = 500;
const MAX_GAME_ARCHIVE_BYTES = 4 * 1024 * 1024;
const MAX_GAME_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const MAX_FACE_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_SHIRT_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PANTS_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_HAT_MESH_BYTES = 5 * 1024 * 1024;
const MAX_HAT_TEXTURE_BYTES = 5 * 1024 * 1024;
const GAME_THUMBNAIL_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif"
]);
const FACE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const SHIRT_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const PANTS_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const HAT_TEXTURE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const PAL_HAIR_ITEM_ID = "pal-hair";
const PAL_HAIR_PRICE = 19;
const CATALOG_ITEMS = {
  "pal-hair": {
    name: "Pal Hair",
    description: "Yeah buddy! Pal hair for the win.",
    creator: "ROBLOX",
    created: "10/14/2011",
    price: PAL_HAIR_PRICE
  },
  "true-blue-hair": {
    name: "True Blue Hair",
    description: "I like you best because you're true blue.",
    creator: "ROBLOX",
    created: "07/08/2016",
    price: 0
  },
  "blonde-spiked-hair": {
    name: "Blonde Spiked Hair",
    description: "A winning 'do.",
    creator: "ROBLOX",
    created: "03/02/2016",
    price: 0
  },
  "brown-charmer-hair": {
    name: "Brown Charmer Hair",
    description: "You're a charmer. I can tell by looking at your hair.",
    creator: "ROBLOX",
    created: "03/03/2016",
    price: 0
  },
  "beautiful-brown-hair": {
    name: "Beautiful Brown Hair for Beautiful People",
    description: "Life is all about choices. For beautiful people, a hairstyle is possibly the most important choice.",
    creator: "ROBLOX",
    created: "11/10/2009",
    price: 95
  },
  "lovely-blonde-locks": {
    name: "Lovely Blonde Locks",
    description: "There's locks to love about this awesome blonde hair!",
    creator: "ROBLOX",
    created: "09/10/2015",
    price: 150
  },
  "straight-brunette-hair": {
    name: "Straight Brunette Hair",
    description: "Brunette, all set.",
    creator: "ROBLOX",
    created: "09/05/2019",
    price: 65
  },
  "crazy-game-dev-hair": {
    name: "Crazy Game Dev Hair",
    description: "The better your games, the crazier the hair. I'm looking at you Defaultio! But seriously your hair doesn't have anything to do with the kinds of games you make.",
    creator: "ROBLOX",
    created: "05/14/2015",
    price: 150
  },
  "red-whoosh-with-headphones": {
    name: "Red Whoosh with Headphones",
    description: "It takes 2 hours to get your hair to look like this... but dang your hair looks cool and effortless.",
    creator: "ROBLOX",
    created: "06/13/2014",
    price: 325
  },
  "eye-poppers": {
    name: "Eye Poppers",
    description: "Say whaaaaaaaaaaaaaaaaa!?",
    creator: "Roblox",
    created: "09/12/2009",
    price: 95
  },
  "blue-paintball-mask": {
    name: "Blue Paintball Mask",
    description: "Better dead than red.",
    creator: "Roblox",
    created: "04/24/2009",
    price: 95
  },
  "red-paintball-mask": {
    name: "Red Paintball Mask",
    description: "Better goo than blue.",
    creator: "Roblox",
    created: "04/24/2009",
    price: 95
  },
  "bandit": {
    name: "Bandit",
    description: "Are you a train robbing bandit or a bank robbing bandit? Why should you have to choose?",
    creator: "Roblox",
    created: "01/14/2010",
    price: 95
  },
  "surgeons-mask": {
    name: "Surgeon's Mask",
    description: "The cure is worse than the disease!",
    creator: "Roblox",
    created: "01/03/2012",
    price: 100
  },
  "mouse-nose": {
    name: "Mouse Nose",
    description: "Has anyone ever read \"The Rats in the Walls\"?",
    creator: "Roblox",
    created: "02/06/2010",
    price: 95
  },
  "master-of-disguise-mustache": {
    name: "Master of Disguise Mustache",
    description: "See, once you put on the mustache, no one recognizes you. Unless you already had one, everyone remembers a guy with two mustaches.",
    creator: "Roblox",
    created: "08/18/2017",
    price: 100
  },
  "funny-disguise": {
    name: "Funny Disguise",
    description: "LOL?",
    creator: "Roblox",
    created: "05/20/2009",
    price: 95
  },
  "shirt-144076358": {
    name: "Blue and Black Motorcycle Shirt",
    description: "Shirt",
    creator: "Roblox",
    created: "01/27/2014",
    price: 0
  },
  "shirt-382538059": {
    name: "Green Jersey",
    description: "",
    creator: "Roblox",
    created: "03/15/2016",
    price: 0
  },
  "shirt-382538295": {
    name: "Guitar Tee with Black Jacket",
    description: "",
    creator: "Roblox",
    created: "03/15/2016",
    price: 0
  },
  "shirt-398635081": {
    name: "Blue Plaid Shirt",
    description: "Designed and provided to the community by GPR3 the creator of so many top ROBLOX items. Be sure to check out other items made by GPR3 in the catalog.",
    creator: "Roblox",
    created: "04/14/2016",
    price: 0
  },
  "shirt-6606957613": {
    name: "ROBLOX Jacket",
    description: "Stay stylish in the latest ROBLOX jacket.",
    creator: "Roblox",
    created: "01/10/2017",
    price: 0
  },
  "shirt-duck": {
    name: "duck",
    description: "teh epik duck is coming i think idk i forgot if it still is",
    creator: "iamburrito",
    created: "9/10/2026",
    price: 20
  },
  "pants-144076760": {
    name: "Dark Green Jeans",
    description: "Pants",
    creator: "Roblox",
    created: "01/27/2014",
    price: 0
  },
  "pants-382538503": {
    name: "Black Jeans with Sneakers",
    description: "",
    creator: "Roblox",
    created: "03/15/2016",
    price: 0
  },
  "pants-129458426": {
    name: "Jeans",
    description: "Everyday comfort and style!",
    creator: "Roblox",
    created: "09/12/2013",
    price: 5
  },
  "face-braces": {
    name: "Braces",
    description: "Dude...gum is going to taste so good when I get these off!",
    creator: "Roblox",
    created: "07/13/2010",
    price: 12
  },
  "face-skeptic": {
    name: "Skeptic",
    description: "Hmmm... that doesn't seem accurate.",
    creator: "Roblox",
    created: "07/20/2010",
    price: 27
  },
  "face-smile-v2": {
    name: "Smile V2",
    description: "The standard Stevie head.",
    creator: "Roblox",
    created: "01/27/2014",
    price: 0
  },
  "face-man": {
    name: "Man Face",
    description: "Hey there, handsome!",
    creator: "Roblox",
    created: "07/26/2012",
    price: 0
  },
  "face-mr-chuckles": {
    name: "Mr. Chuckles",
    description: "Don't let his disarming grin fool you. This man is dangerous.",
    creator: "Roblox",
    created: "05/20/2009",
    price: 43
  },
  "face-not-amused": {
    name: "I Am Not Amused",
    description: "Remember, you ARE on teh internets. LOL!",
    creator: "Roblox",
    created: "01/16/2009",
    price: 250
  },
  "face-hate-noobs": {
    name: "I Hate Noobs",
    description: "Everyone on the internet is a noob but me.",
    creator: "Roblox",
    created: "08/04/2009",
    price: 70
  },
  "face-finn-mccool": {
    name: "Finn McCool",
    description: "Finn McCool is lookin' good.",
    creator: "Roblox",
    created: "05/20/2009",
    price: 20
  },
  "face-glee": {
    name: "Glee",
    description: "Hehe!",
    creator: "Roblox",
    created: "01/14/2009",
    price: 75
  },
  "face-drool": {
    name: "Drool",
    description: "Nom Nom Nom Nom",
    creator: "Roblox",
    created: "01/14/2009",
    price: 15
  },
  "face-err": {
    name: "Err...",
    description: "What's with this guy?",
    creator: "Roblox",
    created: "08/01/2010",
    price: 300
  },
  "face-happy-d": {
    name: ":D",
    description: "Times when the :D is appropriate: 1) it's a snow day! 2) free ice cream! 3) you found this really cool online game where you can build stuff and then blow it up!",
    creator: "Roblox",
    created: "09/22/2009",
    price: 15
  },
  "face-sad-d": {
    name: "D:",
    description: "The ultimate emoticon for indicating feelings of utter, soul-crushing despair. D:",
    creator: "Roblox",
    created: "08/20/2009",
    price: 50
  },
  "face-daring": {
    name: "Daring",
    description: "Fortune favors the bold.",
    creator: "Roblox",
    created: "02/27/2009",
    price: 100
  }
};
const BODY_PART_NAMES = [
  "Head",
  "Torso",
  "Left Arm",
  "Right Arm",
  "Left Leg",
  "Right Leg"
];

function normalizeRoomGameId(value) {
  const gameId = String(value || "").trim();
  return gameId === DEFAULT_GAME_ID || GAME_ID_PATTERN.test(gameId)
    ? gameId
    : DEFAULT_GAME_ID;
}

function sanitizeBodyColors(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(
    BODY_PART_NAMES.flatMap((partName) => {
      const rawColor = value[partName];
      const colorName = typeof rawColor === "string" ? rawColor : rawColor?.name;
      return typeof colorName === "string" && colorName.length <= 64
        ? [[partName, colorName]]
        : [];
    })
  );
}

function sanitizeAccessory(value) {
  return (
    typeof value === "string" &&
    CATALOG_ITEMS[value] &&
    !FACE_ITEM_IDS.has(value)
  ) ? value : null;
}

const HAIR_ACCESSORY_IDS = new Set([
  "pal-hair",
  "true-blue-hair",
  "blonde-spiked-hair",
  "brown-charmer-hair",
  "beautiful-brown-hair",
  "lovely-blonde-locks",
  "straight-brunette-hair",
  "crazy-game-dev-hair",
  "red-whoosh-with-headphones"
]);
const FACE_ACCESSORY_IDS = new Set([
  "eye-poppers",
  "blue-paintball-mask",
  "red-paintball-mask",
  "bandit",
  "surgeons-mask",
  "mouse-nose",
  "master-of-disguise-mustache",
  "funny-disguise"
]);
const SHIRT_CLOTHING_IDS = new Set([
  "shirt-144076358",
  "shirt-382538059",
  "shirt-382538295",
  "shirt-398635081",
  "shirt-6606957613",
  "shirt-duck"
]);
const PANTS_CLOTHING_IDS = new Set([
  "pants-144076760",
  "pants-382538503",
  "pants-129458426"
]);

function sanitizeAccessoryForSlot(value, slot) {
  const accessoryId = sanitizeAccessory(value);
  if (!accessoryId) return null;
  const allowed = slot === "hair" ? HAIR_ACCESSORY_IDS : FACE_ACCESSORY_IDS;
  return allowed.has(accessoryId) ? accessoryId : null;
}

function sanitizeClothingForSlot(value, slot) {
  if (typeof value !== "string" || !CATALOG_ITEMS[value]) return null;
  const allowed = slot === "shirt" ? SHIRT_CLOTHING_IDS : PANTS_CLOTHING_IDS;
  return allowed.has(value) ? value : null;
}

function isCustomShirtId(value) {
  return typeof value === "string" && /^shirt-custom-[a-f0-9-]{20,80}$/i.test(value);
}

function isCustomPantsId(value) {
  return typeof value === "string" && /^pants-custom-[a-f0-9-]{20,80}$/i.test(value);
}

function isCustomHatId(value) {
  return typeof value === "string" && /^hat-custom-[a-f0-9-]{20,80}$/i.test(value);
}

const FACE_ITEM_IDS = new Set([
  "face-braces",
  "face-skeptic",
  "face-smile-v2",
  "face-man",
  "face-mr-chuckles",
  "face-not-amused",
  "face-hate-noobs",
  "face-finn-mccool",
  "face-glee",
  "face-drool",
  "face-err",
  "face-happy-d",
  "face-sad-d",
  "face-daring"
]);

function sanitizeFace(value) {
  return typeof value === "string" && FACE_ITEM_IDS.has(value) ? value : null;
}

function signedInUserId(request) {
  return request.headers.get("x-websim-user-id") || request.headers.get("x-kavora-user-id") || "";
}

function signedInUsername(request) {
  return request.headers.get("x-websim-username") || request.headers.get("x-kavora-username") || "";
}

function normalizeFriendUsername(value) {
  return String(value ?? "")
    .trim()
    .replace(/^@+/, "")
    .slice(0, 32);
}

async function createUserNotification(
  env,
  { userId, title, body = "", path = "/", kind = "general", referenceId = "", idempotencyKey }
) {
  if (!userId || !env?.DB) return null;
  const result = await env.DB
    .prepare(`
      INSERT INTO user_notifications
        (user_id, title, body, path, kind, reference_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .bind(
      userId,
      cleanGameText(title, 200),
      cleanGameText(body, 500),
      String(path || "/").slice(0, 200),
      String(kind || "general").slice(0, 40),
      String(referenceId || "").slice(0, 120)
    )
    .run();
  const notificationId = result.meta?.last_row_id;

  if (env.NOTIFICATIONS?.send) {
    try {
      await env.NOTIFICATIONS.send({
        recipients: [userId],
        title: cleanGameText(title, 200),
        body: cleanGameText(body, 500),
        path: String(path || "/").slice(0, 200),
        idempotencyKey: idempotencyKey || `user-notification:${notificationId}`
      });
    } catch (error) {
      console.warn("Could not deliver KAVORA notification:", error);
    }
  }
  return notificationId;
}

function cleanGameText(value, maxLength, fallback = "") {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
    .slice(0, maxLength) || fallback;
}

function catalogPrice(value) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return 0;
  }
  const price = Number(value);
  return Number.isSafeInteger(price) && price >= 0 && price <= MAX_ITEM_PRICE
    ? price
    : null;
}

function gameRecord(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || "",
    thumbnailUrl: row.thumbnail_url || "",
    creator: row.username || "Guest",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    plays: Math.max(0, Number(row.plays) || 0)
  };
}

function customFaceRecord(row, includeOwner = false) {
  const item = {
    id: row.id,
    category: "Faces",
    type: "face",
    name: row.name,
    description: row.description || "A face uploaded to the KAVORA catalog.",
    creator: row.username || "Creator",
    created: row.created_at,
    price: Math.max(0, Number(row.price) || 0),
    thumbnail: row.image_url,
    faceImage: row.image_url
  };
  if (includeOwner) item.ownerId = row.user_id || null;
  return item;
}

function customShirtRecord(row, includeOwner = false) {
  const item = {
    id: row.id,
    category: "Clothing",
    type: "shirt",
    name: row.name,
    description: row.description || "A shirt uploaded to the KAVORA catalog.",
    creator: row.username || "Creator",
    created: row.created_at,
    price: Math.max(0, Number(row.price) || 0),
    thumbnail: row.image_url,
    texture: row.image_url
  };
  if (includeOwner) item.ownerId = row.user_id || null;
  return item;
}

function customPantsRecord(row, includeOwner = false) {
  const item = {
    id: row.id,
    category: "Clothing",
    type: "pants",
    name: row.name,
    description: row.description || "Pants uploaded to the KAVORA catalog.",
    creator: row.username || "Creator",
    created: row.created_at,
    price: Math.max(0, Number(row.price) || 0),
    thumbnail: row.image_url,
    texture: row.image_url
  };
  if (includeOwner) item.ownerId = row.user_id || null;
  return item;
}

function customHatRecord(row, includeOwner = false) {
  const item = {
    id: row.id,
    category: "Accessories",
    type: "hat",
    accessorySlot: "hat",
    attachmentMount: "HatAttachment",
    name: row.name,
    description: row.description || "A hat uploaded to the KAVORA catalog.",
    creator: row.username || "Creator",
    created: row.created_at,
    price: Math.max(0, Number(row.price) || 0),
    thumbnail: row.thumbnail_url || row.texture_url,
    mesh: row.mesh_url,
    texture: row.texture_url
  };
  if (includeOwner) item.ownerId = row.user_id || null;
  return item;
}

async function getCustomFace(env, faceId, includeOwner = false) {
  if (!env?.DB || !faceId) return null;
  const row = await env.DB
    .prepare(`
      SELECT faces.id, faces.user_id, faces.name, faces.description,
             faces.username, faces.image_url, faces.created_at,
             COALESCE(listings.price, 0) AS price
      FROM catalog_custom_faces faces
      LEFT JOIN catalog_item_listings listings ON listings.item_id = faces.id
      WHERE faces.id = ?
    `)
    .bind(faceId)
    .first();
  return row ? customFaceRecord(row, includeOwner) : null;
}

async function getCustomShirt(env, shirtId, includeOwner = false) {
  if (!env?.DB || !shirtId) return null;
  const row = await env.DB
    .prepare(`
      SELECT shirts.id, shirts.user_id, shirts.name, shirts.description,
             shirts.username, shirts.image_url, shirts.created_at,
             COALESCE(listings.price, 0) AS price
      FROM catalog_custom_shirts shirts
      LEFT JOIN catalog_item_listings listings ON listings.item_id = shirts.id
      WHERE shirts.id = ?
    `)
    .bind(shirtId)
    .first();
  return row ? customShirtRecord(row, includeOwner) : null;
}

async function getCustomPants(env, pantsId, includeOwner = false) {
  if (!env?.DB || !pantsId) return null;
  const row = await env.DB
    .prepare(`
      SELECT pants.id, pants.user_id, pants.name, pants.description,
             pants.username, pants.image_url, pants.created_at,
             COALESCE(listings.price, 0) AS price
      FROM catalog_custom_pants pants
      LEFT JOIN catalog_item_listings listings ON listings.item_id = pants.id
      WHERE pants.id = ?
    `)
    .bind(pantsId)
    .first();
  return row ? customPantsRecord(row, includeOwner) : null;
}

async function getCustomHat(env, hatId, includeOwner = false) {
  if (!env?.DB || !hatId) return null;
  const row = await env.DB
    .prepare(`
      SELECT hats.id, hats.user_id, hats.name, hats.description,
             hats.username, hats.mesh_url, hats.texture_url, hats.thumbnail_url,
             hats.created_at, COALESCE(listings.price, 0) AS price
      FROM catalog_custom_hats hats
      LEFT JOIN catalog_item_listings listings ON listings.item_id = hats.id
      WHERE hats.id = ?
    `)
    .bind(hatId)
    .first();
  return row ? customHatRecord(row, includeOwner) : null;
}

function loadoutRecord(row) {
  let bodyColors = {};
  try {
    bodyColors = JSON.parse(row?.body_colors || "{}");
  } catch {
    bodyColors = {};
  }
  return {
    face: row?.face_id || null,
    hair: row?.hair_id || null,
    faceAccessory: row?.face_accessory_id || null,
    hat: row?.hat_id || null,
    shirt: row?.shirt_id || null,
    pants: row?.pants_id || null,
    bodyColors: sanitizeBodyColors(bodyColors),
    updatedAt: row?.updated_at || null
  };
}

async function getGameStats(env, gameId) {
  if (!env?.DB || !gameId) return { plays: 0 };
  const row = await env.DB
    .prepare("SELECT plays FROM game_stats WHERE game_id = ?")
    .bind(gameId)
    .first();
  return { plays: Math.max(0, Number(row?.plays) || 0) };
}

function isKAVORAArchive(value) {
  return Boolean(
    value &&
    value.format === "classicblox-place" &&
    [1, 2, 3].includes(Number(value.version)) &&
    Array.isArray(value.parts) &&
    Array.isArray(value.instances) &&
    Array.isArray(value.scripts)
  );
}

function serializeKAVORAArchive(archive) {
  return JSON.stringify({
    format: "classicblox-place",
    version: 3,
    parts: archive.parts,
    instances: archive.instances,
    scripts: archive.scripts,
    editorState: archive.editorState || null
  });
}

async function getPublishedGame(env, id, userId = "") {
  if (!env?.DB || !id) return null;
  return env.DB
    .prepare(`
      SELECT games.id, games.user_id, games.username, games.name, games.description,
             games.thumbnail_url, games.archive_url, games.created_at, games.updated_at,
             COALESCE(stats.plays, 0) AS plays
      FROM published_games games
      LEFT JOIN game_stats stats ON stats.game_id = games.id
      WHERE games.id = ? ${userId ? "AND games.user_id = ?" : ""}
    `)
    .bind(...(userId ? [id, userId] : [id]))
    .first();
}

function validTipId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

async function getRobuxBalance(env, userId) {
  const balance = await env.DB
    .prepare("SELECT COALESCE(SUM(robux), 0) AS balance FROM robux_ledger WHERE user_id = ?")
    .bind(userId)
    .first("balance");
  return Math.max(0, Number(balance) || 0);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/auth/me") {
      const userId = signedInUserId(request);
      const username = signedInUsername(request);
      if (!userId) return Response.json({ signedIn: false, user: null });
      if (!env?.DB) return Response.json({ error: "Account storage is unavailable" }, { status: 503 });
      try {
        await env.DB.prepare(
          "INSERT INTO kavora_accounts (user_id, username, username_key) VALUES (?, ?, ?) " +
          "ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, username_key = excluded.username_key"
        ).bind(userId, username || "Player", (username || "Player").toLowerCase()).run();
        return Response.json({ signedIn: true, user: { id: userId, username: username || "Player" } });
      } catch (error) {
        console.error("Could not load account:", error);
        return Response.json({ error: "Could not load account" }, { status: 500 });
      }
    }
    if (request.method === "GET" && url.pathname === "/api/notifications") {
      const userId = signedInUserId(request);
      if (!userId) return Response.json({ signedIn: false, notifications: [], unread: 0 });
      if (!env?.DB) return Response.json({ error: "Notification storage is unavailable" }, { status: 503 });
      try {
        const { results } = await env.DB
          .prepare(`
            SELECT id, title, body, path, kind, reference_id, read_at, created_at
            FROM user_notifications
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT 50
          `)
          .bind(userId)
          .all();
        const unread = results.filter((notification) => !notification.read_at).length;
        return Response.json({ signedIn: true, notifications: results, unread });
      } catch (error) {
        console.error("Could not load notifications:", error);
        return Response.json({ error: "Could not load notifications" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/notifications/read") {
      const userId = signedInUserId(request);
      if (!userId) return Response.json({ ok: false, signedIn: false });
      if (!env?.DB) return Response.json({ error: "Notification storage is unavailable" }, { status: 503 });
      try {
        await env.DB
          .prepare(`
            UPDATE user_notifications
            SET read_at = CURRENT_TIMESTAMP
            WHERE user_id = ? AND read_at IS NULL
          `)
          .bind(userId)
          .run();
        return Response.json({ ok: true });
      } catch (error) {
        console.error("Could not mark notifications read:", error);
        return Response.json({ error: "Could not mark notifications read" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/friends") {
      const userId = signedInUserId(request);
      if (!userId) return Response.json({ signedIn: false, friends: [], incoming: [], outgoing: [] });
      if (!env?.DB) return Response.json({ error: "Friend storage is unavailable" }, { status: 503 });
      try {
        const [friendRows, incomingRows, outgoingRows] = await Promise.all([
          env.DB.prepare(`
            SELECT id, user_id, sender_username, recipient_user_id, recipient_username,
                   responded_at
            FROM friend_requests
            WHERE status = 'accepted' AND (user_id = ? OR recipient_user_id = ?)
            ORDER BY responded_at DESC, id DESC
          `).bind(userId, userId).all(),
          env.DB.prepare(`
            SELECT id, user_id, sender_username, created_at
            FROM friend_requests
            WHERE recipient_user_id = ? AND status = 'pending'
            ORDER BY id DESC
          `).bind(userId).all(),
          env.DB.prepare(`
            SELECT id, recipient_user_id, recipient_username, created_at
            FROM friend_requests
            WHERE user_id = ? AND status = 'pending'
            ORDER BY id DESC
          `).bind(userId).all()
        ]);
        const friends = friendRows.results.map((row) => ({
          id: row.user_id === userId ? row.recipient_user_id : row.user_id,
          username: row.user_id === userId ? row.recipient_username : row.sender_username
        }));
        return Response.json({
          signedIn: true,
          friends,
          incoming: incomingRows.results,
          outgoing: outgoingRows.results
        });
      } catch (error) {
        console.error("Could not load friends:", error);
        return Response.json({ error: "Could not load friends" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/friends/search") {
      const userId = signedInUserId(request);
      if (!userId) return Response.json({ signedIn: false, user: null });
      if (!env?.DB) return Response.json({ error: "Friend storage is unavailable" }, { status: 503 });
      const username = normalizeFriendUsername(url.searchParams.get("username"));
      if (!/^[a-zA-Z0-9_]{1,32}$/.test(username)) {
        return Response.json({ user: null });
      }
      try {
        // Friend search is an account directory, not a list of people who
        // happened to launch the same experience. Every registered account
        // must be discoverable by its case-insensitive username.
        const player = await env.DB
          .prepare(`
            SELECT user_id, username
            FROM kavora_accounts
            WHERE user_id != ? AND lower(username_key) = lower(?)
            LIMIT 1
          `)
          .bind(userId, username.toLowerCase())
          .first();
        if (!player) return Response.json({ user: null });
        const relationship = await env.DB
          .prepare(`
            SELECT status
            FROM friend_requests
            WHERE (user_id = ? AND recipient_user_id = ?)
               OR (user_id = ? AND recipient_user_id = ?)
            ORDER BY id DESC
            LIMIT 1
          `)
          .bind(userId, player.user_id, player.user_id, userId)
          .first("status");
        return Response.json({
          user: {
            id: player.user_id,
            username: player.username,
            relationship: relationship || null
          }
        });
      } catch (error) {
        console.error("Could not search friends:", error);
        return Response.json({ error: "Could not search friends" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/friends/requests") {
      const userId = signedInUserId(request);
      const username = signedInUsername(request);
      if (!userId) return Response.json({ error: "Sign in to send friend requests" }, { status: 401 });
      if (!env?.DB) return Response.json({ error: "Friend storage is unavailable" }, { status: 503 });
      let body;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "Invalid request body" }, { status: 400 });
      }
      const recipientId = String(body?.recipientId || "").trim();
      const gameId = normalizeRoomGameId(body?.gameId || DEFAULT_GAME_ID);
      if (!recipientId || recipientId === userId) {
        return Response.json({ error: "That player cannot receive a request" }, { status: 400 });
      }
      try {
        const recipient = await env.DB
          .prepare(`
            SELECT user_id, username
            FROM kavora_accounts
            WHERE user_id = ?
            LIMIT 1
          `)
          .bind(recipientId)
          .first();
        if (!recipient) {
          return Response.json({ error: "That KAVORA account no longer exists" }, { status: 404 });
        }
        const existing = await env.DB
          .prepare(`
            SELECT status
            FROM friend_requests
            WHERE (user_id = ? AND recipient_user_id = ?)
               OR (user_id = ? AND recipient_user_id = ?)
            ORDER BY id DESC
            LIMIT 1
          `)
          .bind(userId, recipientId, recipientId, userId)
          .first();
        if (existing?.status === "accepted") {
          return Response.json({ error: "You are already friends" }, { status: 409 });
        }
        if (existing?.status === "pending") {
          return Response.json({ error: "A friend request is already pending" }, { status: 409 });
        }
        const result = await env.DB
          .prepare(`
            INSERT INTO friend_requests
              (user_id, sender_username, recipient_user_id, recipient_username)
            VALUES (?, ?, ?, ?)
          `)
          .bind(userId, username || "Player", recipientId, recipient.username || "Player")
          .run();
        const requestId = result.meta?.last_row_id;
        await createUserNotification(env, {
          userId: recipientId,
          title: `${username || "A player"} sent you a friend request`,
          body: "Accept or decline it from your notifications.",
          path: "/?notifications=1",
          kind: "friend_request",
          referenceId: String(requestId),
          idempotencyKey: `friend-request:${requestId}:${recipientId}`
        });
        return Response.json({ ok: true, requestId });
      } catch (error) {
        console.error("Could not create friend request:", error);
        return Response.json({ error: "Could not send friend request" }, { status: 500 });
      }
    }

    if (
      request.method === "POST" &&
      url.pathname.startsWith("/api/friends/requests/") &&
      url.pathname.endsWith("/respond")
    ) {
      const userId = signedInUserId(request);
      if (!userId) return Response.json({ error: "Sign in to respond to friend requests" }, { status: 401 });
      if (!env?.DB) return Response.json({ error: "Friend storage is unavailable" }, { status: 503 });
      const requestId = url.pathname.slice("/api/friends/requests/".length, -"/respond".length);
      const action = String((await request.json().catch(() => ({})))?.action || "").toLowerCase();
      const status = action === "accept" ? "accepted" : action === "decline" ? "declined" : "";
      if (!/^\d+$/.test(requestId) || !status) {
        return Response.json({ error: "Invalid friend request response" }, { status: 400 });
      }
      try {
        const friendRequest = await env.DB
          .prepare(`
            SELECT id, user_id, sender_username
            FROM friend_requests
            WHERE id = ? AND recipient_user_id = ? AND status = 'pending'
          `)
          .bind(Number(requestId), userId)
          .first();
        if (!friendRequest) return Response.json({ error: "Friend request not found" }, { status: 404 });
        await env.DB
          .prepare(`
            UPDATE friend_requests
            SET status = ?, responded_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `)
          .bind(status, Number(requestId))
          .run();
        if (status === "accepted") {
          await createUserNotification(env, {
            userId: friendRequest.user_id,
            title: `${signedInUsername(request) || "A player"} accepted your friend request`,
            body: "You are now friends.",
            path: "/?friends=1",
            kind: "friend_accepted",
            referenceId: String(requestId),
            idempotencyKey: `friend-accepted:${requestId}:${friendRequest.user_id}`
          });
        }
        return Response.json({ ok: true, status });
      } catch (error) {
        console.error("Could not respond to friend request:", error);
        return Response.json({ error: "Could not respond to friend request" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/player-count") {
      const gameId = normalizeRoomGameId(url.searchParams.get("gameId") || DEFAULT_GAME_ID);
      let plays = 0;
      try {
        plays = (await getGameStats(env, gameId)).plays;
      } catch (error) {
        console.warn("Could not load game play count:", error);
      }
      return Response.json({ count: Number(env?.GAME_SESSIONS?.count?.(gameId) || 0), gameId, plays });
    }

    if (
      request.method === "POST" &&
      url.pathname.startsWith("/api/games/") &&
      url.pathname.endsWith("/play")
    ) {
      if (!env?.DB) {
        return Response.json({ error: "Game statistics are unavailable" }, { status: 503 });
      }
      const gameId = url.pathname.slice("/api/games/".length, -"/play".length);
      if (
        gameId.length > 120 ||
        (gameId !== DEFAULT_GAME_ID && !GAME_ID_PATTERN.test(gameId))
      ) {
        return Response.json({ error: "Unknown game" }, { status: 404 });
      }
      try {
        const playerUserId = signedInUserId(request);
        const playerUsername = signedInUsername(request);
        let firstPlayForGame = false;
        let gameOwnerId = request.headers.get("x-kavora-project-owner-id") || "";
        if (gameId !== DEFAULT_GAME_ID) {
          const publishedGame = await getPublishedGame(env, gameId);
          gameOwnerId = publishedGame?.user_id || gameOwnerId;
        }
        if (playerUserId) {
          const existingPlay = await env.DB
            .prepare("SELECT user_id FROM game_players WHERE game_id = ? AND user_id = ?")
            .bind(gameId, playerUserId)
            .first();
          await env.DB
            .prepare(`
              INSERT INTO game_players (game_id, user_id, username, last_played_at)
              VALUES (?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(game_id, user_id)
              DO UPDATE SET username = excluded.username, last_played_at = CURRENT_TIMESTAMP
            `)
            .bind(gameId, playerUserId, playerUsername || "Player")
            .run();
          firstPlayForGame = !existingPlay;
        }
        await env.DB
          .prepare(`
            INSERT INTO game_stats (game_id, plays)
            VALUES (?, 1)
            ON CONFLICT(game_id) DO UPDATE SET plays = plays + 1
          `)
          .bind(gameId)
          .run();
        if (firstPlayForGame && gameOwnerId && gameOwnerId !== playerUserId) {
          await createUserNotification(env, {
            userId: gameOwnerId,
            title: `${playerUsername || "A player"} played your game`,
            body: `Someone new played ${gameId === DEFAULT_GAME_ID ? "Roblox HQ" : "your published game"}.`,
            path: `/play${gameId === DEFAULT_GAME_ID ? "" : `/${encodeURIComponent(gameId)}`}`,
            kind: "game_play",
            referenceId: `${gameId}:${playerUserId}`,
            idempotencyKey: `game-play:${gameId}:${playerUserId}:${gameOwnerId}`
          });
        }
        return Response.json({ gameId, ...(await getGameStats(env, gameId)) });
      } catch (error) {
        console.error("Could not record game play:", error);
        return Response.json({ error: "Could not record game play" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/games/thumbnail") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to upload a game thumbnail" }, { status: 401 });
      }
      if (!env?.BLOB || !env?.DB) {
        return Response.json({ error: "Game publishing storage is unavailable" }, { status: 503 });
      }

      const contentType = (request.headers.get("content-type") || "").split(";")[0].toLowerCase();
      if (!GAME_THUMBNAIL_TYPES.has(contentType)) {
        return Response.json({ error: "Upload a PNG, JPG, WEBP, or GIF thumbnail" }, { status: 400 });
      }
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_GAME_THUMBNAIL_BYTES) {
        return Response.json({ error: "Game thumbnails must be between 1 byte and 5 MB" }, { status: 400 });
      }

      try {
        const { url: thumbnailUrl } = await env.BLOB.put(
          `game-thumbnail-${crypto.randomUUID()}`,
          bytes,
          { contentType }
        );
        return Response.json({ thumbnailUrl });
      } catch (error) {
        console.error("Could not store game thumbnail:", error);
        return Response.json({ error: "Could not store the game thumbnail" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/games") {
      if (!env?.DB) {
        return Response.json({ error: "Game storage is unavailable" }, { status: 503 });
      }
      const userId = signedInUserId(request);
      const mine = url.searchParams.get("mine") === "1";
      if (mine && !userId) {
        return Response.json({ games: [] });
      }
      try {
        const query = mine
          ? `
              SELECT games.id, games.username, games.name, games.description,
                     games.thumbnail_url, games.created_at, games.updated_at,
                     COALESCE(stats.plays, 0) AS plays
              FROM published_games games
              LEFT JOIN game_stats stats ON stats.game_id = games.id
              WHERE games.user_id = ?
              ORDER BY games.updated_at DESC
              LIMIT 100
            `
          : `
              SELECT games.id, games.username, games.name, games.description,
                     games.thumbnail_url, games.created_at, games.updated_at,
                     COALESCE(stats.plays, 0) AS plays
              FROM published_games games
              LEFT JOIN game_stats stats ON stats.game_id = games.id
              ORDER BY games.updated_at DESC
              LIMIT 100
            `;
        const result = await env.DB
          .prepare(query)
          .bind(...(mine ? [userId] : []))
          .all();
        return Response.json({ games: result.results.map(gameRecord) });
      } catch (error) {
        console.error("Could not list published games:", error);
        return Response.json({ error: "Could not load published games" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/games") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to publish a game" }, { status: 401 });
      }
      if (!env?.DB || !env?.BLOB) {
        return Response.json({ error: "Game publishing storage is unavailable" }, { status: 503 });
      }

      let body;
      try {
        const rawBody = await request.text();
        if (rawBody.length > MAX_GAME_ARCHIVE_BYTES * 2) {
          return Response.json({ error: "The game project is too large to publish" }, { status: 413 });
        }
        body = JSON.parse(rawBody);
      } catch {
        return Response.json({ error: "Invalid publish request" }, { status: 400 });
      }

      const name = cleanGameText(body?.name, MAX_GAME_NAME_LENGTH);
      const description = cleanGameText(body?.description, MAX_GAME_DESCRIPTION_LENGTH);
      const thumbnailUrl = String(body?.thumbnailUrl || "").trim();
      const archive = body?.archive;
      if (!name) {
        return Response.json({ error: "Give your game a name" }, { status: 400 });
      }
      if (!/^https?:\/\//i.test(thumbnailUrl)) {
        return Response.json({ error: "Upload a game thumbnail before publishing" }, { status: 400 });
      }
      if (!isKAVORAArchive(archive)) {
        return Response.json({ error: "The Studio project payload is invalid" }, { status: 400 });
      }

      const archiveJson = serializeKAVORAArchive(archive);
      const archiveBytes = new TextEncoder().encode(archiveJson);
      if (archiveBytes.byteLength > MAX_GAME_ARCHIVE_BYTES) {
        return Response.json({ error: "The game project is too large to publish (4 MB max)" }, { status: 413 });
      }

      try {
        const gameId = `game-${crypto.randomUUID()}`;
        const { url: archiveUrl } = await env.BLOB.put(
          `game-project-${gameId}.json`,
          archiveBytes,
          { contentType: "application/json" }
        );
        const username = request.headers.get("x-kavora-username") || "Creator";
        await env.DB
          .prepare(`
            INSERT INTO published_games
              (id, user_id, username, name, description, thumbnail_url, archive_url)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .bind(gameId, userId, username, name, description, thumbnailUrl, archiveUrl)
          .run();

        return Response.json({
          game: gameRecord({
            id: gameId,
            username,
            name,
            description,
            thumbnail_url: thumbnailUrl,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })
        });
      } catch (error) {
        console.error("Could not publish game:", error);
        return Response.json({ error: "Could not publish the game" }, { status: 500 });
      }
    }

    if (request.method === "PUT" && url.pathname.startsWith("/api/games/")) {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to publish game changes" }, { status: 401 });
      }
      if (!env?.DB || !env?.BLOB) {
        return Response.json({ error: "Game publishing storage is unavailable" }, { status: 503 });
      }

      const gameId = url.pathname.slice("/api/games/".length);
      if (!gameId || gameId.includes("/") || gameId.length > 120) {
        return Response.json({ error: "Unknown game" }, { status: 404 });
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "Invalid publish changes request" }, { status: 400 });
      }

      const archive = body?.archive;
      if (!isKAVORAArchive(archive)) {
        return Response.json({ error: "The Studio project payload is invalid" }, { status: 400 });
      }

      const archiveBytes = new TextEncoder().encode(serializeKAVORAArchive(archive));
      if (archiveBytes.byteLength > MAX_GAME_ARCHIVE_BYTES) {
        return Response.json({ error: "The game project is too large to publish (4 MB max)" }, { status: 413 });
      }

      try {
        const game = await getPublishedGame(env, gameId, userId);
        if (!game) return Response.json({ error: "Game not found" }, { status: 404 });

        const { url: archiveUrl } = await env.BLOB.put(
          `game-project-${gameId}-${crypto.randomUUID()}.json`,
          archiveBytes,
          { contentType: "application/json" }
        );
        await env.DB
          .prepare(`
            UPDATE published_games
            SET archive_url = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND user_id = ?
          `)
          .bind(archiveUrl, gameId, userId)
          .run();

        const updatedGame = await getPublishedGame(env, gameId, userId);
        return Response.json({ game: gameRecord(updatedGame) });
      } catch (error) {
        console.error("Could not publish game changes:", error);
        return Response.json({ error: "Could not publish game changes" }, { status: 500 });
      }
    }

    if (request.method === "DELETE" && url.pathname.startsWith("/api/games/")) {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to remove a game" }, { status: 401 });
      }
      if (!env?.DB) {
        return Response.json({ error: "Game storage is unavailable" }, { status: 503 });
      }
      const gameId = url.pathname.slice("/api/games/".length);
      if (!gameId || gameId.includes("/")) {
        return Response.json({ error: "Unknown game" }, { status: 404 });
      }
      try {
        const result = await env.DB
          .prepare("DELETE FROM published_games WHERE id = ? AND user_id = ?")
          .bind(gameId, userId)
          .run();
        if (!Number(result.meta?.changes)) {
          return Response.json({ error: "Game not found" }, { status: 404 });
        }
        return Response.json({ ok: true });
      } catch (error) {
        console.error("Could not remove published game:", error);
        return Response.json({ error: "Could not remove the game" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/games/")) {
      if (!env?.DB) {
        return Response.json({ error: "Game storage is unavailable" }, { status: 503 });
      }
      const path = url.pathname.slice("/api/games/".length);
      const archiveRequest = path.endsWith("/archive");
      const gameId = archiveRequest ? path.slice(0, -"/archive".length) : path;
      if (!gameId || gameId.length > 120) {
        return Response.json({ error: "Unknown game" }, { status: 404 });
      }
      try {
        const game = await getPublishedGame(env, gameId);
        if (!game) return Response.json({ error: "Game not found" }, { status: 404 });
        if (archiveRequest) {
          const archiveResponse = await fetch(game.archive_url);
          if (!archiveResponse.ok) {
            return Response.json({ error: "The game project is unavailable" }, { status: 502 });
          }
          return new Response(archiveResponse.body, {
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "public, max-age=60"
            }
          });
        }
        return Response.json({ game: gameRecord(game) });
      } catch (error) {
        console.error("Could not load published game:", error);
        return Response.json({ error: "Could not load the game" }, { status: 500 });
      }
    }

    if (url.pathname === "/api/robux") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ balance: 0, signedIn: false });
      }
      if (!env?.DB) {
        return Response.json({ error: "Robux storage is unavailable" }, { status: 503 });
      }

      try {
        return Response.json({
          balance: await getRobuxBalance(env, userId),
          signedIn: true
        });
      } catch (error) {
        console.error("Could not read Robux balance:", error);
        return Response.json({ error: "Could not read Robux balance" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/robux/game-time") {
      const userId = signedInUserId(request);
      if (!userId) return Response.json({ error: "Sign in to earn game-time Robux" }, { status: 401 });
      if (!env?.DB || !(env.ACTIVE_USERS instanceof Set) || !env.ACTIVE_USERS.has(userId)) {
        return Response.json({ error: "Join a live KAVORA game to earn Robux" }, { status: 409 });
      }
      const now = Date.now();
      const lastClaim = gameTimeLastClaim.get(userId) || 0;
      if (now - lastClaim < 900) return Response.json({ error: "Reward is not ready yet" }, { status: 429 });
      gameTimeLastClaim.set(userId, now);
      const secondKey = Math.floor(now / 1000);
      const sourceId = `${userId}:game-time:${secondKey}`;
      try {
        const daily = await env.DB.prepare(`
          SELECT COALESCE(SUM(robux), 0) AS total FROM robux_ledger
          WHERE user_id = ? AND source_type = 'game_time' AND created_at >= datetime('now', 'start of day')
        `).bind(userId).first("total");
        if (Number(daily) >= MAX_DAILY_GAME_TIME_ROBUX) {
          return Response.json({ error: "Daily game-time reward limit reached" }, { status: 429 });
        }
        await env.DB.prepare(`
          INSERT OR IGNORE INTO robux_ledger (user_id, username, source_type, source_id, credits_spent, robux)
          VALUES (?, ?, 'game_time', ?, 0, 1)
        `).bind(userId, request.headers.get("x-kavora-username") || null, sourceId).run();
        return Response.json({ balance: await getRobuxBalance(env, userId), awarded: true });
      } catch (error) {
        console.error("Could not award game-time Robux:", error);
        return Response.json({ error: "Could not award game-time Robux" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/robux/claim-tip") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to claim tip rewards" }, { status: 401 });
      }
      if (!env?.DB) {
        return Response.json({ error: "Robux storage is unavailable" }, { status: 503 });
      }

      let body;
      try {
        body = await request.json();
      } catch (error) {
        return Response.json({ error: "Invalid request body" }, { status: 400 });
      }

      const tipId = body?.tipId;
      const creditsSpent = Number(body?.creditsSpent);
      const tipAuthorId = body?.tipAuthorId;
      const robuxAmount = Number(body?.robuxAmount);
      if (
        !validTipId(tipId) ||
        !Number.isSafeInteger(creditsSpent) ||
        creditsSpent <= 0 ||
        creditsSpent > MAX_TIP_CREDITS ||
        tipAuthorId !== userId
      ) {
        return Response.json({ error: "Invalid tip claim" }, { status: 400 });
      }

      const packagePrice = ROBUX_PACKAGE_PRICES.get(robuxAmount);
      const robuxReward = packagePrice === creditsSpent
        ? robuxAmount
        : creditsSpent * ROBUX_PER_CREDIT;
      try {
        const dailyTotal = await env.DB
          .prepare(`
            SELECT COALESCE(SUM(robux), 0) AS total
            FROM robux_ledger
            WHERE user_id = ? AND created_at >= datetime('now', 'start of day')
          `)
          .bind(userId)
          .first("total");
        if (Number(dailyTotal) + robuxReward > MAX_DAILY_ROBUX) {
          return Response.json(
            { error: "Daily Robux reward limit reached" },
            { status: 429 }
          );
        }

        // The unique source key makes retries and page reloads harmless. The
        // ledger is the source of truth, so the balance cannot be double-added.
        const insertResult = await env.DB
          .prepare(`
            INSERT OR IGNORE INTO robux_ledger
              (user_id, username, source_type, source_id, credits_spent, robux)
            VALUES (?, ?, ?, ?, ?, ?)
          `)
          .bind(
            userId,
            request.headers.get("x-kavora-username") || null,
            "kavora_tip",
            tipId,
            creditsSpent,
            robuxReward
          )
          .run();

        const balance = await getRobuxBalance(env, userId);
        return Response.json({
          balance,
          claimed: Number(insertResult.meta?.changes) > 0
        });
      } catch (error) {
        console.error("Could not claim tip reward:", error);
        return Response.json({ error: "Could not claim tip reward" }, { status: 500 });
      }
    }

    if (
      request.method === "GET" &&
      (url.pathname === "/api/catalog/faces" || url.pathname === "/api/catalog/heads")
    ) {
      if (!env?.DB) {
        return Response.json({ error: "Catalog storage is unavailable" }, { status: 503 });
      }
      try {
        const { results } = await env.DB
          .prepare(`
            SELECT faces.id, faces.user_id, faces.name, faces.description,
                   faces.username, faces.image_url, faces.created_at,
                   COALESCE(listings.price, 0) AS price
            FROM catalog_custom_faces faces
            LEFT JOIN catalog_item_listings listings ON listings.item_id = faces.id
            ORDER BY faces.created_at DESC
            LIMIT 100
          `)
          .all();
        return Response.json({ faces: results.map((row) => customFaceRecord(row)) });
      } catch (error) {
        console.error("Could not list custom catalog faces:", error);
        return Response.json({ error: "Could not load custom faces" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/catalog/shirts") {
      if (!env?.DB) {
        return Response.json({ error: "Catalog storage is unavailable" }, { status: 503 });
      }
      try {
        const { results } = await env.DB
          .prepare(`
            SELECT shirts.id, shirts.user_id, shirts.name, shirts.description,
                   shirts.username, shirts.image_url, shirts.created_at,
                   COALESCE(listings.price, 0) AS price
            FROM catalog_custom_shirts shirts
            LEFT JOIN catalog_item_listings listings ON listings.item_id = shirts.id
            ORDER BY shirts.created_at DESC
            LIMIT 100
          `)
          .all();
        return Response.json({ shirts: results.map((row) => customShirtRecord(row)) });
      } catch (error) {
        console.error("Could not list custom catalog shirts:", error);
        return Response.json({ error: "Could not load custom shirts" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/catalog/pants") {
      if (!env?.DB) {
        return Response.json({ error: "Catalog storage is unavailable" }, { status: 503 });
      }
      try {
        const { results } = await env.DB
          .prepare(`
            SELECT pants.id, pants.user_id, pants.name, pants.description,
                   pants.username, pants.image_url, pants.created_at,
                   COALESCE(listings.price, 0) AS price
            FROM catalog_custom_pants pants
            LEFT JOIN catalog_item_listings listings ON listings.item_id = pants.id
            ORDER BY pants.created_at DESC
            LIMIT 100
          `)
          .all();
        return Response.json({ pants: results.map((row) => customPantsRecord(row)) });
      } catch (error) {
        console.error("Could not list custom catalog pants:", error);
        return Response.json({ error: "Could not load custom pants" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/catalog/hats") {
      if (!env?.DB) {
        return Response.json({ error: "Catalog storage is unavailable" }, { status: 503 });
      }
      try {
        const { results } = await env.DB
          .prepare(`
            SELECT hats.id, hats.user_id, hats.name, hats.description,
                   hats.username, hats.mesh_url, hats.texture_url, hats.thumbnail_url,
                   hats.created_at, COALESCE(listings.price, 0) AS price
            FROM catalog_custom_hats hats
            LEFT JOIN catalog_item_listings listings ON listings.item_id = hats.id
            ORDER BY hats.created_at DESC
            LIMIT 100
          `)
          .all();
        return Response.json({ hats: results.map((row) => customHatRecord(row)) });
      } catch (error) {
        console.error("Could not list custom catalog hats:", error);
        return Response.json({ error: "Could not load custom hats" }, { status: 500 });
      }
    }

    if (
      request.method === "POST" &&
      (url.pathname === "/api/catalog/heads" || url.pathname === "/api/catalog/faces")
    ) {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to upload a head" }, { status: 401 });
      }
      if (!env?.DB || !env?.BLOB) {
        return Response.json({ error: "Head upload storage is unavailable" }, { status: 503 });
      }

      const contentType = (request.headers.get("content-type") || "").split(";")[0].toLowerCase();
      if (!FACE_IMAGE_TYPES.has(contentType)) {
        return Response.json({ error: "Upload a PNG, JPG, WEBP, or GIF head image" }, { status: 400 });
      }
      const price = catalogPrice(request.headers.get("x-item-price"));
      if (price === null) {
        return Response.json(
          { error: `Price must be a whole number from 0 to ${MAX_ITEM_PRICE.toLocaleString()}` },
          { status: 400 }
        );
      }
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_FACE_IMAGE_BYTES) {
        return Response.json({ error: "Head images must be between 1 byte and 5 MB" }, { status: 413 });
      }

      const name = cleanGameText(request.headers.get("x-face-name"), 60, "Custom Head");
      const id = `face-custom-${crypto.randomUUID()}`;
      const username = request.headers.get("x-kavora-username") || "Creator";
      try {
        const { url: imageUrl } = await env.BLOB.put(
          `catalog-head-${id}`,
          bytes,
          { contentType }
        );
        await env.DB.batch([
          env.DB
            .prepare(`
              INSERT INTO catalog_custom_faces
                (id, user_id, username, name, description, image_url)
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .bind(
              id,
              userId,
              username,
              name,
              "A custom head uploaded to the KAVORA catalog.",
              imageUrl
            ),
          env.DB
            .prepare(`
              INSERT INTO catalog_item_listings
                (item_id, user_id, username, item_type, price)
              VALUES (?, ?, ?, ?, ?)
            `)
            .bind(id, userId, username, "face", price)
        ]);
        return Response.json({
          face: customFaceRecord({
            id,
            user_id: userId,
            username,
            name,
            description: "A custom head uploaded to the KAVORA catalog.",
            image_url: imageUrl,
            created_at: new Date().toISOString(),
            price
          })
        });
      } catch (error) {
        console.error("Could not store custom catalog head:", error);
        return Response.json({ error: "Could not save the uploaded head" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/catalog/faces") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to upload a face" }, { status: 401 });
      }
      if (!env?.DB || !env?.BLOB) {
        return Response.json({ error: "Face upload storage is unavailable" }, { status: 503 });
      }

      const contentType = (request.headers.get("content-type") || "").split(";")[0].toLowerCase();
      if (!FACE_IMAGE_TYPES.has(contentType)) {
        return Response.json({ error: "Upload a PNG, JPG, WEBP, or GIF face image" }, { status: 400 });
      }
      const price = catalogPrice(request.headers.get("x-item-price"));
      if (price === null) {
        return Response.json(
          { error: `Price must be a whole number from 0 to ${MAX_ITEM_PRICE.toLocaleString()}` },
          { status: 400 }
        );
      }
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_FACE_IMAGE_BYTES) {
        return Response.json({ error: "Face images must be between 1 byte and 5 MB" }, { status: 413 });
      }

      const name = cleanGameText(
        request.headers.get("x-face-name"),
        60,
        "Custom Face"
      );
      const id = `face-custom-${crypto.randomUUID()}`;
      const username = request.headers.get("x-kavora-username") || "Creator";
      try {
        const { url: imageUrl } = await env.BLOB.put(
          `catalog-face-${id}`,
          bytes,
          { contentType }
        );
        await env.DB.batch([
          env.DB
            .prepare(`
              INSERT INTO catalog_custom_faces
                (id, user_id, username, name, description, image_url)
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .bind(
              id,
              userId,
              username,
              name,
              "A face uploaded to the KAVORA catalog.",
              imageUrl
            ),
          env.DB
            .prepare(`
              INSERT INTO catalog_item_listings
                (item_id, user_id, username, item_type, price)
              VALUES (?, ?, ?, ?, ?)
            `)
            .bind(id, userId, username, "face", price)
        ]);
        const item = customFaceRecord({
          id,
          user_id: userId,
          username,
          name,
          description: "A face uploaded to the KAVORA catalog.",
          image_url: imageUrl,
          created_at: new Date().toISOString(),
          price
        });
        return Response.json({ face: item });
      } catch (error) {
        console.error("Could not store custom catalog face:", error);
        return Response.json({ error: "Could not save the uploaded face" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/catalog/shirts") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to upload a shirt" }, { status: 401 });
      }
      if (!env?.DB || !env?.BLOB) {
        return Response.json({ error: "Shirt upload storage is unavailable" }, { status: 503 });
      }

      const contentType = (request.headers.get("content-type") || "").split(";")[0].toLowerCase();
      if (!SHIRT_IMAGE_TYPES.has(contentType)) {
        return Response.json({ error: "Upload a PNG, JPG, WEBP, or GIF shirt texture" }, { status: 400 });
      }
      const price = catalogPrice(request.headers.get("x-item-price"));
      if (price === null) {
        return Response.json(
          { error: `Price must be a whole number from 0 to ${MAX_ITEM_PRICE.toLocaleString()}` },
          { status: 400 }
        );
      }
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_SHIRT_IMAGE_BYTES) {
        return Response.json({ error: "Shirt images must be between 1 byte and 5 MB" }, { status: 413 });
      }

      const name = cleanGameText(request.headers.get("x-shirt-name"), 60, "Custom T-Shirt");
      const id = `shirt-custom-${crypto.randomUUID()}`;
      const username = request.headers.get("x-kavora-username") || "Creator";
      try {
        const { url: imageUrl } = await env.BLOB.put(
          `catalog-shirt-${id}`,
          bytes,
          { contentType }
        );
        await env.DB.batch([
          env.DB
            .prepare(`
              INSERT INTO catalog_custom_shirts
                (id, user_id, username, name, description, image_url)
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .bind(
              id,
              userId,
              username,
              name,
              "A custom T-shirt uploaded to the KAVORA catalog.",
              imageUrl
            ),
          env.DB
            .prepare(`
              INSERT INTO catalog_item_listings
                (item_id, user_id, username, item_type, price)
              VALUES (?, ?, ?, ?, ?)
            `)
            .bind(id, userId, username, "shirt", price)
        ]);
        return Response.json({
          shirt: customShirtRecord({
            id,
            user_id: userId,
            username,
            name,
            description: "A custom T-shirt uploaded to the KAVORA catalog.",
            image_url: imageUrl,
            created_at: new Date().toISOString(),
            price
          })
        });
      } catch (error) {
        console.error("Could not store custom catalog shirt:", error);
        return Response.json({ error: "Could not save the uploaded shirt" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/catalog/pants") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to upload pants" }, { status: 401 });
      }
      if (!env?.DB || !env?.BLOB) {
        return Response.json({ error: "Pants upload storage is unavailable" }, { status: 503 });
      }

      const contentType = (request.headers.get("content-type") || "").split(";")[0].toLowerCase();
      if (!PANTS_IMAGE_TYPES.has(contentType)) {
        return Response.json({ error: "Upload a PNG, JPG, WEBP, or GIF pants texture" }, { status: 400 });
      }
      const price = catalogPrice(request.headers.get("x-item-price"));
      if (price === null) {
        return Response.json(
          { error: `Price must be a whole number from 0 to ${MAX_ITEM_PRICE.toLocaleString()}` },
          { status: 400 }
        );
      }
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_PANTS_IMAGE_BYTES) {
        return Response.json({ error: "Pants images must be between 1 byte and 5 MB" }, { status: 413 });
      }

      const name = cleanGameText(request.headers.get("x-pants-name"), 60, "Custom Pants");
      const id = `pants-custom-${crypto.randomUUID()}`;
      const username = request.headers.get("x-kavora-username") || "Creator";
      try {
        const { url: imageUrl } = await env.BLOB.put(
          `catalog-pants-${id}`,
          bytes,
          { contentType }
        );
        await env.DB.batch([
          env.DB
            .prepare(`
              INSERT INTO catalog_custom_pants
                (id, user_id, username, name, description, image_url)
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .bind(
              id,
              userId,
              username,
              name,
              "Pants uploaded to the KAVORA catalog.",
              imageUrl
            ),
          env.DB
            .prepare(`
              INSERT INTO catalog_item_listings
                (item_id, user_id, username, item_type, price)
              VALUES (?, ?, ?, ?, ?)
            `)
            .bind(id, userId, username, "pants", price)
        ]);
        return Response.json({
          pants: customPantsRecord({
            id,
            user_id: userId,
            username,
            name,
            description: "Pants uploaded to the KAVORA catalog.",
            image_url: imageUrl,
            created_at: new Date().toISOString(),
            price
          })
        });
      } catch (error) {
        console.error("Could not store custom catalog pants:", error);
        return Response.json({ error: "Could not save the uploaded pants" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/catalog/hats") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to upload a hat" }, { status: 401 });
      }
      if (!env?.DB || !env?.BLOB) {
        return Response.json({ error: "Hat upload storage is unavailable" }, { status: 503 });
      }

      const contentType = (request.headers.get("content-type") || "").toLowerCase();
      if (!contentType.startsWith("multipart/form-data")) {
        return Response.json({ error: "Upload a hat mesh and texture" }, { status: 400 });
      }
      let formData;
      try {
        formData = await request.formData();
      } catch {
        return Response.json({ error: "The hat upload was invalid" }, { status: 400 });
      }
      const mesh = formData.get("mesh");
      const texture = formData.get("texture");
      if (!(mesh instanceof File) || !mesh.size) {
        return Response.json({ error: "Choose a .mesh file for the hat" }, { status: 400 });
      }
      if (!(texture instanceof File) || !texture.size) {
        return Response.json({ error: "Choose an image texture for the hat" }, { status: 400 });
      }
      const textureType = (texture.type || "").toLowerCase();
      if (!HAT_TEXTURE_TYPES.has(textureType)) {
        return Response.json({ error: "Hat textures must be PNG, JPG, WEBP, or GIF images" }, { status: 400 });
      }
      if (mesh.size > MAX_HAT_MESH_BYTES || texture.size > MAX_HAT_TEXTURE_BYTES) {
        return Response.json({ error: "Hat files must be 5 MB or smaller" }, { status: 413 });
      }
      const price = catalogPrice(request.headers.get("x-item-price") || formData.get("price"));
      if (price === null) {
        return Response.json(
          { error: `Price must be a whole number from 0 to ${MAX_ITEM_PRICE.toLocaleString()}` },
          { status: 400 }
        );
      }

      const name = cleanGameText(formData.get("name"), 60, "Custom Hat");
      const id = `hat-custom-${crypto.randomUUID()}`;
      const username = request.headers.get("x-kavora-username") || "Creator";
      try {
        const [meshBlob, textureBlob] = await Promise.all([
          env.BLOB.put(`catalog-hat-${id}.mesh`, await mesh.arrayBuffer(), {
            contentType: "text/plain"
          }),
          env.BLOB.put(`catalog-hat-${id}`, await texture.arrayBuffer(), {
            contentType: textureType
          })
        ]);
        await env.DB.batch([
          env.DB
            .prepare(`
              INSERT INTO catalog_custom_hats
                (id, user_id, username, name, description, mesh_url, texture_url, thumbnail_url)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .bind(
              id,
              userId,
              username,
              name,
              "A hat uploaded to the KAVORA catalog.",
              meshBlob.url,
              textureBlob.url,
              textureBlob.url
            ),
          env.DB
            .prepare(`
              INSERT INTO catalog_item_listings
                (item_id, user_id, username, item_type, price)
              VALUES (?, ?, ?, ?, ?)
            `)
            .bind(id, userId, username, "hat", price)
        ]);
        return Response.json({
          hat: customHatRecord({
            id,
            user_id: userId,
            username,
            name,
            description: "A hat uploaded to the KAVORA catalog.",
            mesh_url: meshBlob.url,
            texture_url: textureBlob.url,
            thumbnail_url: textureBlob.url,
            created_at: new Date().toISOString(),
            price
          })
        });
      } catch (error) {
        console.error("Could not store custom catalog hat:", error);
        return Response.json({ error: "Could not save the uploaded hat" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname === "/api/avatar/loadout") {
      const userId = signedInUserId(request);
      if (!userId) return Response.json({ signedIn: false, loadout: null });
      if (!env?.DB) {
        return Response.json({ error: "Avatar storage is unavailable" }, { status: 503 });
      }
      try {
        const row = await env.DB
          .prepare(`
            SELECT face_id, hair_id, face_accessory_id, hat_id, shirt_id, pants_id, body_colors, updated_at
            FROM avatar_loadouts
            WHERE user_id = ?
          `)
          .bind(userId)
          .first();
        return Response.json({ signedIn: true, loadout: loadoutRecord(row) });
      } catch (error) {
        console.error("Could not load avatar loadout:", error);
        return Response.json({ error: "Could not load avatar loadout" }, { status: 500 });
      }
    }

    if (request.method === "PUT" && url.pathname === "/api/avatar/loadout") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to save avatar equipment" }, { status: 401 });
      }
      if (!env?.DB) {
        return Response.json({ error: "Avatar storage is unavailable" }, { status: 503 });
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "Invalid avatar loadout" }, { status: 400 });
      }

      let face = sanitizeFace(body?.face);
      if (body?.face && !face) {
        const customFace = await getCustomFace(env, String(body.face));
        face = customFace?.id || null;
      }
      if (body?.face && !face) {
        return Response.json({ error: "Unknown face" }, { status: 400 });
      }
      let shirt = sanitizeClothingForSlot(body?.shirt, "shirt");
      if (body?.shirt && !shirt && isCustomShirtId(body.shirt)) {
        const customShirt = await getCustomShirt(env, String(body.shirt));
        shirt = customShirt?.id || null;
      }
      if (body?.shirt && !shirt) {
        return Response.json({ error: "Unknown shirt" }, { status: 400 });
      }
      let pants = sanitizeClothingForSlot(body?.pants, "pants");
      if (body?.pants && !pants && isCustomPantsId(body.pants)) {
        const customPants = await getCustomPants(env, String(body.pants));
        pants = customPants?.id || null;
      }
      if (body?.pants && !pants) {
        return Response.json({ error: "Unknown pants" }, { status: 400 });
      }
      let hat = null;
      if (typeof body?.hat === "string" && body.hat) {
        const customHat = await getCustomHat(env, body.hat);
        hat = customHat?.id || null;
      }
      const loadout = {
        face,
        hair: sanitizeAccessoryForSlot(body?.hair, "hair"),
        faceAccessory: sanitizeAccessoryForSlot(body?.faceAccessory, "face"),
        hat,
        shirt,
        pants,
        bodyColors: sanitizeBodyColors(body?.bodyColors)
      };
      try {
        await env.DB
          .prepare(`
            INSERT INTO avatar_loadouts
              (user_id, username, face_id, hair_id, face_accessory_id, hat_id, shirt_id, pants_id, body_colors)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
              username = excluded.username,
              face_id = excluded.face_id,
              hair_id = excluded.hair_id,
              face_accessory_id = excluded.face_accessory_id,
              hat_id = excluded.hat_id,
              shirt_id = excluded.shirt_id,
              pants_id = excluded.pants_id,
              body_colors = excluded.body_colors,
              updated_at = CURRENT_TIMESTAMP
          `)
          .bind(
            userId,
            request.headers.get("x-kavora-username") || null,
            loadout.face,
            loadout.hair,
            loadout.faceAccessory,
            loadout.hat,
            loadout.shirt,
            loadout.pants,
            JSON.stringify(loadout.bodyColors)
          )
          .run();
        return Response.json({ signedIn: true, loadout });
      } catch (error) {
        console.error("Could not save avatar loadout:", error);
        return Response.json({ error: "Could not save avatar loadout" }, { status: 500 });
      }
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/catalog/")) {
      const itemId = decodeURIComponent(url.pathname.slice("/api/catalog/".length));
      const item = CATALOG_ITEMS[itemId] ||
        await getCustomFace(env, itemId, true) ||
        await getCustomShirt(env, itemId, true) ||
        await getCustomPants(env, itemId, true) ||
        await getCustomHat(env, itemId, true);
      if (!item) {
        return Response.json({ error: "Unknown catalog item" }, { status: 404 });
      }
      const ownerId = item.ownerId || null;
      const publicItem = { ...item };
      delete publicItem.ownerId;
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({
          itemId,
          ...publicItem,
          owned: false,
          verified: false,
          balance: 0,
          signedIn: false
        });
      }
      if (!env?.DB) {
        return Response.json({ error: "Catalog storage is unavailable" }, { status: 503 });
      }

      try {
        if (ownerId && ownerId === userId) {
          return Response.json({
            itemId,
            ...publicItem,
            owned: true,
            verified: true,
            balance: await getRobuxBalance(env, userId),
            signedIn: true
          });
        }
        const purchase = await env.DB
          .prepare(`
            SELECT item_id
            FROM catalog_purchases
            WHERE user_id = ? AND item_id = ?
          `)
          .bind(userId, itemId)
          .first();
        return Response.json({
          itemId,
          ...publicItem,
          owned: Boolean(purchase),
          verified: Boolean(purchase),
          balance: await getRobuxBalance(env, userId),
          signedIn: true
        });
      } catch (error) {
        console.error("Could not verify catalog ownership:", error);
        return Response.json({ error: "Could not verify catalog ownership" }, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/catalog/purchase") {
      const userId = signedInUserId(request);
      if (!userId) {
        return Response.json({ error: "Sign in to purchase catalog items" }, { status: 401 });
      }
      if (!env?.DB) {
        return Response.json({ error: "Catalog storage is unavailable" }, { status: 503 });
      }

      let body;
      try {
        body = await request.json();
      } catch (error) {
        return Response.json({ error: "Invalid purchase request" }, { status: 400 });
      }
      const itemId = body?.itemId;
      const item = CATALOG_ITEMS[itemId] ||
        await getCustomFace(env, itemId, true) ||
        await getCustomShirt(env, itemId, true) ||
        await getCustomPants(env, itemId, true) ||
        await getCustomHat(env, itemId, true);
      if (!item) {
        return Response.json({ error: "Unknown catalog item" }, { status: 400 });
      }
      const ownerId = item.ownerId || null;
      const publicItem = { ...item };
      delete publicItem.ownerId;
      if (ownerId && ownerId === userId) {
        return Response.json({
          itemId,
          ...publicItem,
          owned: true,
          verified: true,
          balance: await getRobuxBalance(env, userId),
          alreadyOwned: true
        });
      }

      try {
        const existingPurchase = await env.DB
          .prepare(`
            SELECT item_id
            FROM catalog_purchases
            WHERE user_id = ? AND item_id = ?
          `)
          .bind(userId, itemId)
          .first();
        if (existingPurchase) {
          return Response.json({
            itemId,
            ...publicItem,
            owned: true,
            verified: true,
            balance: await getRobuxBalance(env, userId),
            alreadyOwned: true
          });
        }

        const sourceId = `${userId}:${itemId}`;
        const saleSourceId = `${sourceId}:sale`;
        const username = request.headers.get("x-kavora-username") || null;
        const purchaseStatements = [
          env.DB
            .prepare(`
              INSERT OR IGNORE INTO catalog_purchases
                (user_id, username, item_id, price)
              SELECT ?, ?, ?, ?
              WHERE (
                SELECT COALESCE(SUM(robux), 0)
                FROM robux_ledger
                WHERE user_id = ?
              ) >= ?
            `)
            .bind(
              userId,
              username,
              itemId,
              item.price,
              userId,
              item.price
            ),
          env.DB
            .prepare(`
              INSERT OR IGNORE INTO robux_ledger
                (user_id, username, source_type, source_id, credits_spent, robux)
              SELECT ?, ?, ?, ?, ?, ?
              WHERE EXISTS (
                SELECT 1
                FROM catalog_purchases
                WHERE user_id = ? AND item_id = ?
              )
              AND NOT EXISTS (
                SELECT 1
                FROM robux_ledger
                WHERE source_type = ? AND source_id = ?
              )
            `)
            .bind(
              userId,
              username,
              "catalog_purchase",
              sourceId,
              item.price,
              -item.price,
              userId,
              itemId,
              "catalog_purchase",
              sourceId
            )
        ];
        if (ownerId && ownerId !== userId && item.price > 0) {
          purchaseStatements.push(
            env.DB
              .prepare(`
                INSERT OR IGNORE INTO robux_ledger
                  (user_id, username, source_type, source_id, credits_spent, robux)
                SELECT ?, ?, ?, ?, ?, ?
                WHERE EXISTS (
                  SELECT 1
                  FROM catalog_purchases
                  WHERE user_id = ? AND item_id = ?
                )
                AND NOT EXISTS (
                  SELECT 1
                  FROM robux_ledger
                  WHERE source_type = ? AND source_id = ?
                )
              `)
              .bind(
                ownerId,
                item.creator || null,
                "catalog_sale",
                saleSourceId,
                0,
                Math.max(1, Math.floor(item.price * 0.7)),
                userId,
                itemId,
                "catalog_sale",
                saleSourceId
              )
          );
        }
        await env.DB.batch(purchaseStatements);

        const verifiedPurchase = await env.DB
          .prepare(`
            SELECT item_id
            FROM catalog_purchases
            WHERE user_id = ? AND item_id = ?
          `)
          .bind(userId, itemId)
          .first();
        const balance = await getRobuxBalance(env, userId);
        if (!verifiedPurchase) {
          return Response.json(
            {
              error: balance < item.price
                ? "You do not have enough Robux"
                : "This item is already being processed",
              balance,
              required: item.price
            },
            { status: balance < item.price ? 402 : 409 }
          );
        }
        return Response.json({
          itemId,
          ...publicItem,
          owned: Boolean(verifiedPurchase),
          verified: Boolean(verifiedPurchase),
          balance
        });
      } catch (error) {
        console.error("Could not complete catalog purchase:", error);
        return Response.json({ error: "Could not complete catalog purchase" }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  }
};

export const schema = `
  CREATE TABLE IF NOT EXISTS kavora_accounts (
    user_id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_key TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS kavora_accounts_username ON kavora_accounts (username_key);
  CREATE TABLE IF NOT EXISTS robux_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    username TEXT,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    credits_spent INTEGER NOT NULL,
    robux INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(source_type, source_id)
  );
  CREATE INDEX IF NOT EXISTS robux_ledger_user ON robux_ledger (user_id);
  CREATE TABLE IF NOT EXISTS catalog_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    username TEXT,
    item_id TEXT NOT NULL,
    price INTEGER NOT NULL,
    purchased_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, item_id)
  );
  CREATE INDEX IF NOT EXISTS catalog_purchases_user ON catalog_purchases (user_id);
  CREATE TABLE IF NOT EXISTS catalog_custom_faces (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS catalog_custom_faces_created ON catalog_custom_faces (created_at);
  CREATE TABLE IF NOT EXISTS catalog_custom_shirts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS catalog_custom_shirts_created ON catalog_custom_shirts (created_at);
  CREATE TABLE IF NOT EXISTS catalog_custom_pants (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS catalog_custom_pants_created ON catalog_custom_pants (created_at);
  CREATE TABLE IF NOT EXISTS catalog_custom_hats (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    mesh_url TEXT NOT NULL,
    texture_url TEXT NOT NULL,
    thumbnail_url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS catalog_custom_hats_created ON catalog_custom_hats (created_at);
  CREATE TABLE IF NOT EXISTS catalog_item_listings (
    item_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT,
    item_type TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS catalog_item_listings_user ON catalog_item_listings (user_id);
  CREATE TABLE IF NOT EXISTS avatar_loadouts (
    user_id TEXT PRIMARY KEY,
    username TEXT,
    face_id TEXT,
    hair_id TEXT,
    face_accessory_id TEXT,
    hat_id TEXT,
    shirt_id TEXT,
    pants_id TEXT,
    body_colors TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS published_games (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    thumbnail_url TEXT NOT NULL,
    archive_url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS published_games_user ON published_games (user_id);
  CREATE INDEX IF NOT EXISTS published_games_updated ON published_games (updated_at);
  CREATE TABLE IF NOT EXISTS game_stats (
    game_id TEXT PRIMARY KEY,
    plays INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS game_players (
    game_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    username TEXT,
    last_played_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (game_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS game_players_username
    ON game_players (game_id, username);
  CREATE TABLE IF NOT EXISTS friend_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    sender_username TEXT,
    recipient_user_id TEXT NOT NULL,
    recipient_username TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at TEXT
  );
  CREATE INDEX IF NOT EXISTS friend_requests_recipient
    ON friend_requests (recipient_user_id, status);
  CREATE INDEX IF NOT EXISTS friend_requests_sender
    ON friend_requests (user_id, status);
  CREATE TABLE IF NOT EXISTS user_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL DEFAULT '/',
    kind TEXT NOT NULL DEFAULT 'general',
    reference_id TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS user_notifications_user
    ON user_notifications (user_id, id);
`;


const sessionPlayers = new Map(); // game + stable player id -> one rendered character
const sessionByConnection = new Map(); // socket id -> current player record
const GAME_SESSION_ID = /^game-[a-z0-9-]{1,110}$/i;
const SESSION_STATES = new Set(["idle", "walk", "jump", "fall", "transition", "dead"]);
const SESSION_ANIMATIONS = new Set(["idle", "walk", "jump", "fall", "transition"]);
const sessionClamp = (n, min, max) => Math.min(max, Math.max(min, n));
const sessionNumber = (n, fallback = 0) => Number.isFinite(Number(n)) ? Number(n) : fallback;
const validVector = value => Array.isArray(value) && value.length === 3 && value.every(n => Number.isFinite(Number(n)));
const normalizedGame = value => {
  const id = String(value || "main").slice(0, 120);
  return id === "main" || GAME_SESSION_ID.test(id) ? id : "main";
};
const cleanSessionText = (value, limit = 200) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, limit);
const sessionPublic = player => ({
  id: player.id, username: player.username, model: "r6",
  position: [...player.position], yaw: player.yaw, state: player.state,
  animation: player.animation, animationTime: player.animationTime,
  grounded: player.grounded, moving: player.moving, velocity: [...player.velocity],
  health: player.health, bodyColors: { ...player.bodyColors }, hair: player.hair,
  faceAccessory: player.faceAccessory, accessory: player.faceAccessory || player.hair,
  face: player.face, shirt: player.shirt, pants: player.pants,
  stateSequence: player.sequence, updatedAt: player.updatedAt
});
const sessionPlayerKey = (gameId, playerId) => gameId + "::" + playerId;

export const room = {
  tickMs: 100,
  async onConnect() {},
  async onMessage(conn, raw, liveRoom, env) {
    let input = raw;
    if (typeof raw === "string") {
      try { input = JSON.parse(raw); } catch { return; }
    }
    if (!input || typeof input !== "object") return;
    let player = sessionByConnection.get(conn.id);
    if (input.type === "join") {
      // A re-join on the same socket first removes its previous room record.
      if (player) {
        sessionByConnection.delete(conn.id);
        if (sessionPlayers.get(player.key) === player) {
          sessionPlayers.delete(player.key);
          liveRoom.publish(player.topic, { type: "left", gameId: player.gameId, id: player.id });
        }
        conn.unsubscribe(player.topic);
      }
      const gameId = normalizedGame(input.gameId);
      const playerId = conn.identity === "user" && conn.userId ? String(conn.userId) : String(conn.id);
      const key = sessionPlayerKey(gameId, playerId);
      const topic = "game:" + gameId;
      const data = {
        id: playerId, key, topic, conn,
        username: cleanSessionText(conn.username || (conn.isAnonymous ? "Guest" : "Player"), 20),
        gameId, position: [0, 4, 0], yaw: 0, state: "idle", animation: "idle",
        animationTime: 0, grounded: true, moving: false, velocity: [0, 0, 0],
        health: 100, bodyColors: {}, face: null, hair: null, faceAccessory: null,
        shirt: null, pants: null, sequence: -1, updatedAt: Date.now(), lastPacketAt: 0, hasPosition: false
      };
      if (conn.identity === "user" && conn.userId && env?.DB) {
        try {
          const row = await env.DB.prepare("SELECT face_id, hair_id, face_accessory_id, shirt_id, pants_id, body_colors FROM avatar_loadouts WHERE user_id = ? LIMIT 1").bind(conn.userId).first();
          if (row) {
            data.face = row.face_id || null;
            data.hair = row.hair_id || null;
            data.faceAccessory = row.face_accessory_id || null;
            data.shirt = row.shirt_id || null;
            data.pants = row.pants_id || null;
            try { data.bodyColors = JSON.parse(row.body_colors || "{}"); } catch {}
          }
        } catch (error) { console.warn("Could not load game avatar:", error); }
      }
      // One signed-in account may only contribute one character per game. If a
      // second tab joins, replace its old socket instead of rendering a clone.
      const existing = sessionPlayers.get(key);
      if (existing && existing.conn.id !== conn.id) {
        sessionByConnection.delete(existing.conn.id);
        existing.conn.unsubscribe(existing.topic);
        existing.conn.close(4001, "This account joined from another tab.");
      }
      conn.subscribe(topic);
      player = data;
      sessionPlayers.set(key, player);
      sessionByConnection.set(conn.id, player);
      const roster = [...sessionPlayers.values()].filter(p => p.gameId === gameId && p.key !== key).map(sessionPublic);
      conn.send({ type: "welcome", id: playerId, gameId, players: roster });
      liveRoom.publish(topic, { type: "join", gameId, player: sessionPublic(player) }, { except: [conn.id] });
      return;
    }
    if (!player || sessionByConnection.get(conn.id) !== player || sessionPlayers.get(player.key) !== player) return;
    if (input.gameId && normalizedGame(input.gameId) !== player.gameId) return;
    if (input.type === "state") {
      const now = Date.now();
      if (now - player.lastPacketAt < 40 || !validVector(input.position)) return;
      const sequence = Math.floor(sessionNumber(input.sequence, -1));
      if (sequence <= player.sequence) return;
      const next = input.position.map(n => sessionClamp(sessionNumber(n), -250, 250));
      if (player.hasPosition) {
        const elapsed = sessionClamp((now - player.updatedAt) / 1000, 0.04, 0.5);
        const distance = Math.hypot(next[0] - player.position[0], next[1] - player.position[1], next[2] - player.position[2]);
        if (distance > 70 * elapsed + 3) return;
      }
      player.position = next;
      player.yaw = sessionNumber(input.yaw, player.yaw);
      player.state = SESSION_STATES.has(input.state) ? input.state : "idle";
      player.animation = SESSION_ANIMATIONS.has(input.animation) ? input.animation : "idle";
      player.animationTime = sessionClamp(sessionNumber(input.animationTime), 0, 120);
      player.grounded = Boolean(input.grounded);
      player.moving = Boolean(input.moving);
      player.health = sessionClamp(sessionNumber(input.health, player.health), 0, 100);
      if (validVector(input.velocity)) player.velocity = input.velocity.map(n => sessionClamp(sessionNumber(n), -100, 100));
      player.sequence = sequence;
      player.updatedAt = now;
      player.lastPacketAt = now;
      player.hasPosition = true;
      return;
    }
    if (input.type === "chat") {
      const text = liveRoom.censor(cleanSessionText(input.text, 200));
      if (text) liveRoom.publish(player.topic, {
        type: "chat", gameId: player.gameId, from: player.id,
        username: player.username, text, sentAt: Date.now()
      });
    }
  },
  async onTick(liveRoom) {
    const byGame = new Map();
    for (const player of sessionPlayers.values()) {
      if (!byGame.has(player.gameId)) byGame.set(player.gameId, []);
      byGame.get(player.gameId).push(player);
    }
    for (const [gameId, players] of byGame) {
      liveRoom.publish("game:" + gameId, {
        type: "snapshot", gameId, timestamp: Date.now(), players: players.map(sessionPublic)
      });
    }
  },
  async onClose(conn, liveRoom) {
    const player = sessionByConnection.get(conn.id);
    if (!player) return; // a replaced socket must not remove the new player
    sessionByConnection.delete(conn.id);
    if (sessionPlayers.get(player.key) !== player) return;
    sessionPlayers.delete(player.key);
    conn.unsubscribe(player.topic);
    liveRoom.publish(player.topic, { type: "left", gameId: player.gameId, id: player.id });
  }
};
