const LUAU_WEB_URL = "https://cdn.jsdelivr.net/npm/luau-web@1.4.0/src/index.js";
import { normalizePartMaterial } from "./part-materials.js";
const WATCHED_MUTABLE_SILENT_SET = Symbol("watchedMutableSilentSet");
const MAX_SIGNAL_CONNECTIONS = 256;
const MAX_SIGNAL_REPLAYS = 8;
const LUAU_STATE_TEARDOWN_DELAY_MS = 100;
// The browser playtest runtime cannot allocate an unbounded number of
// physics bodies. Reuse script-created Parts after this point so an
// intentionally infinite spawn loop remains playable instead of eventually
// exhausting the JS/WASM bridge.
const MAX_RUNTIME_CREATED_PARTS = 128;

let runtimePromise;

function getRuntime() {
  runtimePromise ||= import(LUAU_WEB_URL);
  return runtimePromise;
}

function createWatchedMutable(Mutable, entries, onChange, onNormalize) {
  let initializing = true;
  class WatchedMap extends Map {
    [WATCHED_MUTABLE_SILENT_SET](key, value) {
      return Map.prototype.set.call(this, key, value);
    }

    set(key, value) {
      const nextValue = arguments.length >= 2
        ? (typeof onNormalize === "function" ? onNormalize(key, value) : value)
        : value;
      const result = super.set(key, nextValue);
      // Mutable() adds its internal JS_MUTABLE marker through .set(). That
      // bridge bookkeeping is not a user property write and must not fire
      // callbacks while a watched value is still being constructed.
      if (!initializing) onChange?.(key, nextValue);
      return result;
    }
  }
  const map = new WatchedMap();
  Object.entries(entries).forEach(([key, value]) => {
    Map.prototype.set.call(map, key, value);
  });
  for (const key of Object.keys(entries)) {
    if (!(key in map)) {
      Object.defineProperty(map, key, {
        get() {
          return map.get(key);
        },
        set(val) {
          map.set(key, val);
        },
        configurable: true,
        enumerable: true
      });
    }
  }
  const mutable = Mutable(map);
  initializing = false;
  return mutable;
}

function createLuauArray(Mutable, values = []) {
  return Mutable(new Map(values.map((value, index) => [index + 1, value])));
}

function readVector(vector) {
  if (!vector) return [0, 0, 0];
  if (Array.isArray(vector)) {
    return [
      Number(vector[0]) || 0,
      Number(vector[1]) || 0,
      Number(vector[2]) || 0
    ];
  }
  if (vector instanceof Map || typeof vector.get === "function") {
    return [
      Number(vector.get("X") ?? vector.get("x") ?? vector.X ?? vector.x) || 0,
      Number(vector.get("Y") ?? vector.get("y") ?? vector.Y ?? vector.y) || 0,
      Number(vector.get("Z") ?? vector.get("z") ?? vector.Z ?? vector.z) || 0
    ];
  }
  return [
    Number(vector.X ?? vector.x ?? vector[0]) || 0,
    Number(vector.Y ?? vector.y ?? vector[1]) || 0,
    Number(vector.Z ?? vector.z ?? vector[2]) || 0
  ];
}

function readRotationEuler(rotation) {
  const values = Array.isArray(rotation) ? rotation : [];
  if (values.length >= 3 && values.length < 9) {
    return values.slice(0, 3).map((value) => Number(value) || 0);
  }
  return [0, 0, 0];
}

function readColor(color) {
  if (!color) return [255, 255, 255];
  const values = color instanceof Map || typeof color.get === "function"
    ? [
        color.get("R") ?? color.get("r") ?? color.R ?? color.r,
        color.get("G") ?? color.get("g") ?? color.G ?? color.g,
        color.get("B") ?? color.get("b") ?? color.B ?? color.b
      ]
    : [
        color.R ?? color.r ?? color[0],
        color.G ?? color.g ?? color[1],
        color.B ?? color.b ?? color[2]
      ];
  const normalized = values.map((value) => Number(value) || 0);
  const scale = normalized.every((value) => value >= 0 && value <= 1) ? 255 : 1;
  return normalized.map((value) => Math.max(0, Math.min(255, value * scale)));
}

function normalizeSurfaceValue(value) {
  if (value && typeof value === "object") {
    return String(value.Name ?? value.name ?? value.Value ?? value.value ?? "Smooth");
  }
  return String(value ?? "Smooth");
}

function normalizeMaterialValue(value) {
  return normalizePartMaterial(value);
}

const FALLBACK_BRICK_COLORS = [
  { name: "White", number: 1, rgb: [242, 243, 243] },
  { name: "Grey", number: 2, rgb: [161, 165, 162] },
  { name: "Bright red", number: 21, rgb: [196, 40, 28] },
  { name: "Bright blue", number: 23, rgb: [13, 105, 172] },
  { name: "Bright yellow", number: 24, rgb: [245, 205, 48] },
  { name: "Black", number: 26, rgb: [27, 42, 53] },
  { name: "Bright green", number: 37, rgb: [75, 151, 75] },
  { name: "Medium stone grey", number: 194, rgb: [163, 162, 165] }
];

function normalizeBrickColorEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries
    .map((entry) => ({
      name: String(entry?.name || "").trim(),
      number: Number(entry?.number),
      rgb: Array.isArray(entry?.rgb)
        ? entry.rgb.slice(0, 3).map((value) => Math.max(0, Math.min(255, Number(value) || 0)))
        : []
    }))
    .filter((entry) => (
      entry.name &&
      Number.isFinite(entry.number) &&
      entry.rgb.length === 3
    ));
}

async function loadBrickColorEntries(entries) {
  const normalized = normalizeBrickColorEntries(entries);
  if (normalized.length > 0) return normalized;
  if (typeof fetch !== "function") return FALLBACK_BRICK_COLORS;

  try {
    const response = await fetch("brickcolors.json");
    if (!response.ok) throw new Error(`BrickColor palette request failed (${response.status}).`);
    const fetched = normalizeBrickColorEntries(await response.json());
    return fetched.length > 0 ? fetched : FALLBACK_BRICK_COLORS;
  } catch {
    return FALLBACK_BRICK_COLORS;
  }
}

function createEnumApi(Mutable) {
  const definitions = {
    SurfaceType: [
      ["Smooth", 0],
      ["Glue", 1],
      ["Weld", 2],
      ["Studs", 3],
      ["Inlet", 4],
      ["Universal", 5],
      ["Hinge", 6],
      ["Motor", 7]
    ],
    Material: [
      "Plastic", "Wood", "Slate", "Concrete", "CorrodedMetal", "DiamondPlate",
      "Foil", "Grass", "Ice", "Brick", "Granite", "Marble", "Sand", "Fabric",
      "SmoothPlastic", "Metal", "WoodPlanks", "Cobblestone", "Neon", "Glass",
      "Pebble"
    ],
    PartType: [
      ["Ball", 0],
      ["Block", 1],
      ["Cylinder", 2],
      ["Wedge", 3],
      ["CornerWedge", 4]
    ],
    RigType: [
      ["R6", 0],
      ["R15", 1]
    ],
    HumanoidStateType: [
      "FallingDown", "Ragdoll", "GettingUp", "Jumping", "Swimming", "Freefall",
      "Flying", "Landed", "Running", "RunningNoPhysics", "StrafingNoPhysics",
      "Climbing", "Seated", "PlatformStanding", "Dead", "Physics", "None"
    ],
    EasingStyle: [
      "Linear", "Sine", "Back", "Quad", "Quart", "Quint",
      "Exponential", "Circular", "Elastic", "Bounce", "Cubic"
    ],
    EasingDirection: ["In", "Out", "InOut"],
    NormalId: ["Back", "Bottom", "Front", "Left", "Right", "Top"],
    PlaybackState: ["Begin", "Delayed", "Playing", "Paused", "Completed", "Cancelled"]
  };

  const enumTypes = {};
  Object.entries(definitions).forEach(([enumName, definition]) => {
    const enumItems = definition.map((entry, index) => {
      const [name, value] = Array.isArray(entry) ? entry : [entry, index];
      return { name, value };
    });
    const items = [];
    const enumType = createWatchedMutable(Mutable, {
      Name: enumName,
      GetEnumItems: () => createLuauArray(Mutable, items),
      GetEnumItemsCount: () => items.length
    });

    enumItems.forEach(({ name, value }) => {
      const item = createWatchedMutable(Mutable, {
        Name: name,
        Value: value,
        EnumType: enumType
      });
      items.push(item);
      enumType.set(name, item);
      Object.defineProperty(enumType, name, {
        configurable: true,
        enumerable: true,
        get: () => enumType.get(name),
        set: (nextValue) => enumType.set(name, nextValue)
      });
    });
    enumTypes[enumName] = enumType;
  });

  return createWatchedMutable(Mutable, enumTypes);
}

function createBrickColorApi(Mutable, entries) {
  const palette = normalizeBrickColorEntries(entries);
  const byNumber = new Map(palette.map((entry) => [entry.number, entry]));
  const byName = new Map();
  palette.forEach((entry) => {
    const key = entry.name.toLowerCase();
    // Keep the first matching name, which is also how the Studio picker
    // resolves duplicate legacy BrickColor names.
    if (!byName.has(key)) byName.set(key, entry);
  });
  const defaultEntry =
    byNumber.get(194) ||
    byName.get("medium stone grey") ||
    palette[0] ||
    FALLBACK_BRICK_COLORS.at(-1);

  const createColor = (entry) => createWatchedMutable(Mutable, {
    R: entry.rgb[0] / 255,
    G: entry.rgb[1] / 255,
    B: entry.rgb[2] / 255
  });
  const createValue = (entry) => createWatchedMutable(Mutable, {
    Name: entry.name,
    Number: entry.number,
    Color: createColor(entry)
  });
  const nearestEntry = (color) => {
    const [red, green, blue] = readColor(color);
    return palette.reduce((closest, entry) => {
      if (!closest) return entry;
      const distance = (entry.rgb[0] - red) ** 2 +
        (entry.rgb[1] - green) ** 2 +
        (entry.rgb[2] - blue) ** 2;
      const closestDistance = (closest.rgb[0] - red) ** 2 +
        (closest.rgb[1] - green) ** 2 +
        (closest.rgb[2] - blue) ** 2;
      return distance < closestDistance ? entry : closest;
    }, null) || defaultEntry;
  };

  let api;
  const stripSelf = (args) => args[0] === api ? args.slice(1) : args;
  const construct = (...args) => {
    const values = stripSelf(args);
    if (values.length === 0) return createValue(defaultEntry);
    if (values.length >= 3 && values.slice(0, 3).every((value) => Number.isFinite(Number(value)))) {
      return createValue(nearestEntry(values.slice(0, 3)));
    }

    const value = values[0];
    if (typeof value === "number" || (typeof value === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(value))) {
      return createValue(byNumber.get(Number(value)) || defaultEntry);
    }
    if (typeof value === "string") {
      return createValue(byName.get(value.trim().toLowerCase()) || defaultEntry);
    }
    if (value && typeof value === "object") {
      if (value.Number != null || value.number != null) {
        const number = Number(value.Number ?? value.number);
        if (byNumber.has(number)) return createValue(byNumber.get(number));
      }
      return createValue(nearestEntry(value.Color || value.color || value));
    }
    return createValue(defaultEntry);
  };
  const named = (name) => (...args) => {
    stripSelf(args);
    return createValue(byName.get(name.toLowerCase()) || defaultEntry);
  };

  api = createWatchedMutable(Mutable, {
    new: construct,
    Random: () => createValue(palette[Math.floor(Math.random() * palette.length)] || defaultEntry),
    White: named("White"),
    Black: named("Black"),
    Red: named("Bright red"),
    Blue: named("Bright blue"),
    Green: named("Bright green"),
    Yellow: named("Bright yellow"),
    Grey: named("Grey"),
    Gray: named("Grey")
  });
  return api;
}

function rotationEulerToMatrix(rotation) {
  const [x, y, z] = readRotationEuler(rotation).map((value) => value * Math.PI / 180);
  const sx = Math.sin(x);
  const cx = Math.cos(x);
  const sy = Math.sin(y);
  const cy = Math.cos(y);
  const sz = Math.sin(z);
  const cz = Math.cos(z);
  return [
    cx * cy,
    cx * sy * sz - sx * cz,
    cx * sy * cz + sx * sz,
    sx * cy,
    sx * sy * sz + cx * cz,
    sx * sy * cz - cx * sz,
    -sy,
    cy * sz,
    cy * cz
  ];
}

function makeVector(Mutable, values, onChange) {
  const [x, y, z] = readVector(values);
  const components = { X: x, Y: y, Z: z };
  const vector = {};
  const setComponent = (key, value, notify = true) => {
    const nextValue = Number(value) || 0;
    if (components[key] === nextValue) return;
    components[key] = nextValue;
    if (notify) onChange?.();
  };

  ["X", "Y", "Z"].forEach((key) => {
    Object.defineProperty(vector, key, {
      configurable: true,
      enumerable: true,
      get: () => components[key],
      set: (value) => setComponent(key, value)
    });
  });
  Object.defineProperty(vector, "set", {
    configurable: true,
    enumerable: false,
    value: (key, value) => setComponent(String(key), value)
  });
  Object.defineProperty(vector, WATCHED_MUTABLE_SILENT_SET, {
    configurable: true,
    enumerable: false,
    value: (key, value) => setComponent(String(key), value, false)
  });
  return vector;
}

function lastArgument(args, fallback = null) {
  return args.length ? args.at(-1) : fallback;
}

function formatValue(value) {
  if (typeof value === "string") return value;
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

function createExecutionContext() {
  const pending = new Set();
  const callbackWaiters = new Set();
  let activeCallbacks = 0;
  let cancelled = false;

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    for (const entry of [...pending]) {
      globalThis.clearTimeout(entry.timer);
      pending.delete(entry);
    }
  };

  const wait = (seconds = 0) => {
    const delay = Math.max(0, Math.min(10, Number(seconds) || 0));
    // Do not reject a promise that is currently being awaited by Luau.
    // Rejection crosses luau-web's async bridge and can resume a state while
    // it is being torn down. Leaving the wait suspended is safe: the script
    // can never touch its destroyed state after cancellation.
    if (cancelled) return new Promise(() => {});
    return new Promise((resolve) => {
      const entry = {
        timer: globalThis.setTimeout(() => {
          pending.delete(entry);
          if (!cancelled) {
            resolve();
          }
        }, delay * 1000)
      };
      pending.add(entry);
    });
  };

  const schedule = (callback, seconds = 0) => {
    if (cancelled || typeof callback !== "function") return null;
    const entry = {
      timer: globalThis.setTimeout(() => {
        pending.delete(entry);
        if (!cancelled) void callback();
      }, Math.max(0, Number(seconds) * 1000)),
      reject: null
    };
    pending.add(entry);
    return entry.timer;
  };

  const trackCallbackStart = () => {
    activeCallbacks += 1;
  };
  const trackCallbackEnd = () => {
    activeCallbacks = Math.max(0, activeCallbacks - 1);
    if (activeCallbacks !== 0) return;
    for (const waiter of [...callbackWaiters]) {
      callbackWaiters.delete(waiter);
      globalThis.clearTimeout(waiter.timer);
      waiter.resolve();
    }
  };
  const waitForCallbacks = (timeoutMs = 1000) => {
    if (activeCallbacks === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = {
        resolve,
        timer: globalThis.setTimeout(() => {
          callbackWaiters.delete(waiter);
          resolve();
        }, Math.max(0, Number(timeoutMs) || 0))
      };
      callbackWaiters.add(waiter);
    });
  };

  return {
    get cancelled() { return cancelled; },
    cancel,
    wait,
    schedule,
    trackCallbackStart,
    trackCallbackEnd,
    waitForCallbacks
  };
}

function destroyLuauStates(states) {
  if (!Array.isArray(states)) return;
  states.forEach((state) => {
    try { state?.destroy?.(); } catch {}
  });
}

function destroyLuauStatesAfter(states, waitForCallbacks = null) {
  return (waitForCallbacks?.(1000) || Promise.resolve()).then(() => {
    return new Promise((resolve) => {
      globalThis.setTimeout(() => {
        destroyLuauStates(states);
        resolve();
      }, LUAU_STATE_TEARDOWN_DELAY_MS);
    });
  });
}

async function createLuauStateWithRetry(LuauState, environment, execution) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (execution?.cancelled) return null;
    try {
      return await LuauState.createAsync(environment);
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
      }
    }
  }
  throw lastError;
}

function cloneRuntimeRecords(records) {
  if (!Array.isArray(records)) return [];
  return records.map((record) => {
    if (!record || typeof record !== "object") return record;
    return {
      ...record,
      position: Array.isArray(record.position) ? [...record.position] : record.position,
      size: Array.isArray(record.size) ? [...record.size] : record.size,
      rotationEuler: Array.isArray(record.rotationEuler)
        ? [...record.rotationEuler]
        : record.rotationEuler,
      rotation: Array.isArray(record.rotation) ? [...record.rotation] : record.rotation,
      color: Array.isArray(record.color) ? [...record.color] : record.color,
      worldPivot: Array.isArray(record.worldPivot)
        ? [...record.worldPivot]
        : record.worldPivot,
      surfaces: record.surfaces && typeof record.surfaces === "object"
        ? { ...record.surfaces }
        : record.surfaces
    };
  });
}

// luau-web exposes mutable bridge tables as JS maps. Their functions are
// callable with dot syntax, so normalize Roblox-style method calls at the
// boundary while keeping the editor source idiomatic.
function normalizeBridgeMethods(source) {
  return String(source)
    .replace(
      /#\s*([A-Za-z_][A-Za-z0-9_.]*)\:Get(Children|Descendants)\s*\(\)/g,
      "$1:Get$2Count()"
    )
    .replace(
      /(\))\s*:\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/g,
      "$1.$2("
    )
    .replace(
      /([A-Za-z_][A-Za-z0-9_.\[\]]*)\:([A-Za-z_][A-Za-z0-9_]*)\s*\(/g,
      "$1.$2("
    );
}

function createSignal(Mutable, execution = null) {
  const callbacks = new Set();
  const callbackStates = new Map();
  const emptyConnection = () => ({
    Disconnect() {},
    disconnect() {}
  });
  const connect = (...args) => {
    const callback = lastArgument(args);
    if (typeof callback !== "function") return emptyConnection();
    if (!callbacks.has(callback) && callbacks.size >= MAX_SIGNAL_CONNECTIONS) {
      return emptyConnection();
    }
    callbacks.add(callback);
    if (!callbackStates.has(callback)) {
      callbackStates.set(callback, {
        running: false,
        pending: null
      });
    }
    const connection = {
      Disconnect() {
        callbacks.delete(callback);
        callbackStates.delete(callback);
      }
    };
    connection.disconnect = connection.Disconnect;
    return connection;
  };
  const once = (...args) => {
    const callback = lastArgument(args);
    if (typeof callback !== "function") return emptyConnection();
    let connection = null;
    const wrapped = async (...values) => {
      connection?.Disconnect();
      return callback(...values);
    };
    connection = connect(wrapped);
    return connection;
  };
  const wait = () => new Promise((resolve) => {
    const connection = connect((...values) => {
      connection.Disconnect();
      resolve(values.length <= 1 ? values[0] : values);
    });
  });
  const dispatch = (callback, values) => {
    const state = callbackStates.get(callback);
    if (!state) return Promise.resolve();
    if (state.running) {
      // A slow Heartbeat/Touched callback gets only the newest pending event
      // instead of one queued invocation per frame/contact.
      state.pending = values;
      return Promise.resolve();
    }

    state.running = true;
    execution?.trackCallbackStart?.();
    return (async () => {
      let nextValues = values;
      let replayCount = 0;
      try {
        while (
          nextValues &&
          callbacks.has(callback) &&
          replayCount < MAX_SIGNAL_REPLAYS
        ) {
          state.pending = null;
          replayCount += 1;
          await callback(...nextValues);
          nextValues = state.pending;
        }
      } finally {
        state.running = false;
        state.pending = null;
        execution?.trackCallbackEnd?.();
      }
    })();
  };
  const fire = async (...args) => {
    const values = args.length > 0 && args[0] === signal ? args.slice(1) : args;
    await Promise.all(
      [...callbacks].map((callback) => dispatch(callback, values))
    );
  };
  const signal = createWatchedMutable(Mutable, {
    Connect: connect,
    connect,
    Once: once,
    once,
    Wait: wait,
    wait,
    Fire: fire,
    fire
  });
  signal.__callbacks = callbacks;
  return signal;
}

function createPlayerRuntimeRecords(playerRuntime, records, addRecord) {
  if (!playerRuntime) return null;
  if (!records.has("players")) {
    addRecord({
      id: "players",
      className: "Players",
      name: "Players",
      parentId: null,
      icon: "uploads/Players.png"
    });
  }

  const position = playerRuntime.controller?.position?.toArray?.() ||
    playerRuntime.position ||
    [0, 0, 0];
  const playerName = String(playerRuntime.name || "LocalPlayer");
  const characterId = "runtime-character";
  const humanoidId = "runtime-humanoid";
  const rootPartId = "runtime-humanoid-root-part";
  addRecord({
    id: "runtime-local-player",
    className: "Player",
    name: playerName,
    parentId: "players",
    userId: String(playerRuntime.userId || ""),
    characterId
  });
  addRecord({
    id: characterId,
    className: "Model",
    name: "Character",
    parentId: "runtime-local-player",
    primaryPartId: rootPartId,
    worldPivot: position,
    scale: 1,
    playerCharacter: true
  });

  const partSizes = {
    HumanoidRootPart: [2, 2, 1],
    Torso: [2, 2, 1],
    Head: [2, 1.25, 1.25],
    "Left Arm": [1, 2, 1],
    "Right Arm": [1, 2, 1],
    "Left Leg": [1, 2, 1],
    "Right Leg": [1, 2, 1]
  };
  const bodyPartNames = Object.keys(partSizes);
  bodyPartNames.forEach((name) => {
    addRecord({
      id: name === "HumanoidRootPart" ? rootPartId : `runtime-${name.toLowerCase().replaceAll(" ", "-")}`,
      className: "Part",
      name,
      parentId: characterId,
      position: [...position],
      rotationEuler: [0, 0, 0],
      size: partSizes[name],
      anchored: false,
      canCollide: name === "HumanoidRootPart",
      transparency: 1,
      playerCharacter: true,
      playerPartName: name
    });
  });
  addRecord({
    id: humanoidId,
    className: "Humanoid",
    name: "Humanoid",
    parentId: characterId,
    playerHumanoid: true,
    health: Number(playerRuntime.controller?.health) || 100,
    maxHealth: Number(playerRuntime.controller?.maxHealth) || 100,
    walkSpeed: Number(playerRuntime.controller?.walkSpeed) || 16,
    jumpPower: Number(playerRuntime.controller?.jumpForce) || 52,
    jumpHeight: Number(playerRuntime.controller?.jumpHeight) || 7.2,
    hipHeight: 2,
    autoRotate: true,
    breakJointsOnDeath: true,
    displayName: playerName,
    rigType: "R6",
    useJumpPower: true,
    platformStand: false,
    sit: false,
    state: "Running"
  });
  return {
    playerId: "runtime-local-player",
    characterId,
    humanoidId,
    rootPartId,
    corePartNames: new Set(["HumanoidRootPart", "Torso", "Head"])
  };
}

function cloneCrossStateValue(value, Mutable, targetTree, seen = new Map()) {
  if (value == null || typeof value !== "object") return value;

  let referenceType = null;
  try {
    const referenceText = String(value);
    const match = referenceText.match(/^\[LuaReference (l\w+) /);
    referenceType = match?.[1] || null;
  } catch {}

  if (referenceType === "luserdata") {
    let instanceId = null;
    try {
      instanceId = value.Id ?? value.id;
    } catch {
      return null;
    }
    return instanceId == null
      ? null
      : targetTree?.proxies?.get(String(instanceId)) || null;
  }
  if (referenceType === "ltable") {
    if (seen.has(value)) return seen.get(value);

    let keys = [];
    try {
      keys = typeof value.keys === "function" ? value.keys() : [];
    } catch {
      return null;
    }
    const isArray = keys.length > 0 &&
      keys.every((key, index) => Number(key) === index + 1);
    const output = Mutable(new Map());
    seen.set(value, output);
    keys.forEach((key) => {
      let child = null;
      try {
        child = value.get(key);
      } catch {}
      output.set(isArray ? Number(key) : key, cloneCrossStateValue(
        child,
        Mutable,
        targetTree,
        seen
      ));
    });
    return output;
  }
  if (referenceType) {
    return null;
  }

  // Mutable bridge objects (for example Vector3 values) are already safe to
  // pass between states. Resolve Instance-like objects to the corresponding
  // proxy in the destination tree instead of leaking a source-state value.
  let instanceId = null;
  try {
    instanceId = value.Id ?? value.id;
  } catch {}
  if (instanceId != null && targetTree?.proxies?.has(String(instanceId))) {
    return targetTree.proxies.get(String(instanceId));
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return seen.get(value);
    const output = [];
    seen.set(value, output);
    value.forEach((child, index) => {
      output[index] = cloneCrossStateValue(child, Mutable, targetTree, seen);
    });
    return output;
  }
  if (value instanceof Map) return value;
  return value;
}

class ReplicationBridge {
  constructor(Mutable) {
    this.Mutable = Mutable;
    this.serverTree = null;
    this.clientTree = null;
    this.onLog = null;
  }

  isServerOnly(parentId, records) {
    let currentId = parentId;
    while (currentId) {
      if (currentId === "server-storage" || currentId === "server-script-service") {
        return true;
      }
      const parentRecord = records.get(String(currentId));
      currentId = parentRecord?.parentId || null;
    }
    return false;
  }

  replicateProperty(instanceId, key, value) {
    if (!this.clientTree || !this.serverTree) return;
    const serverRecord = this.serverTree.records.get(String(instanceId));
    if (!serverRecord || this.isServerOnly(serverRecord.parentId, this.serverTree.records)) {
      return;
    }
    this.clientTree.applyReplicatedProperty(
      instanceId,
      key,
      cloneCrossStateValue(value, this.Mutable, this.clientTree)
    );
  }

  replicateDestroy(instanceId) {
    if (!this.clientTree) return;
    this.clientTree.applyReplicatedDestroy(instanceId);
  }

  replicateInstance(record) {
    if (!this.clientTree || !this.serverTree) return;
    if (this.isServerOnly(record.parentId, this.serverTree.records)) return;
    this.clientTree.applyReplicatedInstance(record);
  }

  fireServer(remoteEventId, ...args) {
    if (!this.serverTree) return;
    const serverRemote = this.serverTree.proxies.get(String(remoteEventId));
    if (!serverRemote?.OnServerEvent?.Fire) {
      this.onLog?.("warn", `RemoteEvent ${remoteEventId} not found on server or has no OnServerEvent`);
      return;
    }
    const playerProxy = this.serverTree.serverPlayerProxy ||
      this.serverTree.proxies.get("runtime-local-player") ||
      null;
    const values = args.map((value) => cloneCrossStateValue(
      value,
      this.Mutable,
      this.serverTree
    ));
    void Promise.resolve(serverRemote.OnServerEvent.Fire(playerProxy, ...values))
      .catch((error) => {
        this.onLog?.("error", error?.message || error);
      });
  }

  fireClient(remoteEventId, targetPlayer, ...args) {
    if (!this.clientTree) return;
    const clientRemote = this.clientTree.proxies.get(String(remoteEventId));
    if (!clientRemote?.OnClientEvent?.Fire) return;
    const values = args.map((value) => cloneCrossStateValue(
      value,
      this.Mutable,
      this.clientTree
    ));
    void Promise.resolve(clientRemote.OnClientEvent.Fire(...values))
      .catch((error) => {
        this.onLog?.("error", error?.message || error);
      });
  }

  fireAllClients(remoteEventId, ...args) {
    if (!this.clientTree) return;
    const clientRemote = this.clientTree.proxies.get(String(remoteEventId));
    if (!clientRemote?.OnClientEvent?.Fire) return;
    const values = args.map((value) => cloneCrossStateValue(
      value,
      this.Mutable,
      this.clientTree
    ));
    void Promise.resolve(clientRemote.OnClientEvent.Fire(...values))
      .catch((error) => {
        this.onLog?.("error", error?.message || error);
      });
  }
}

function createRuntimeTree(
  Mutable,
  parts,
  scripts,
  extraInstances,
  onChange,
  playerRuntime = null,
  context = "server",
  bridge = null,
  onLog = null,
  onTreeChange = null,
  brickColorEntries = [],
  execution = null
) {
  const isServer = context === "server";
  const records = new Map();
  const nearestBrickColorNumber = (color) => {
    if (!Array.isArray(color) || brickColorEntries.length === 0) return null;
    let nearest = null;
    let distance = Infinity;
    brickColorEntries.forEach((entry) => {
      const nextDistance = entry.rgb.reduce(
        (total, channel, index) => total + (channel - color[index]) ** 2,
        0
      );
      if (nextDistance < distance) {
        distance = nextDistance;
        nearest = Number(entry.number);
      }
    });
    return nearest;
  };
  const isServerOnlyAncestor = (parentId) => {
    let currentId = parentId;
    while (currentId) {
      if (currentId === "server-storage" || currentId === "server-script-service") {
        return true;
      }
      const parentRecord = records.get(String(currentId));
      currentId = parentRecord?.parentId || null;
    }
    return false;
  };
  const colorForPart = (part) => {
    if (Array.isArray(part?.color) && part.color.length >= 3) {
      return part.color.slice(0, 3).map((value) =>
        Math.max(0, Math.min(255, Number(value) || 0))
      );
    }
    const brickColor = brickColorEntries.find((entry) =>
      Number(entry.number) === Number(part?.brickColor)
    );
    return brickColor?.rgb?.slice(0, 3) || [180, 180, 180];
  };

  const addRecord = (record) => {
    if (!record?.id) return;
    if (!isServer) {
      if (record.id === "server-storage" || record.id === "server-script-service") return;
      if (isServerOnlyAncestor(record.parentId)) return;
    }
    if (record.className === "Model") {
      record.primaryPartId = record.primaryPartId ? String(record.primaryPartId) : null;
      record.worldPivot = Array.isArray(record.worldPivot)
        ? record.worldPivot.map((value) => Number(value) || 0).slice(0, 3)
        : [0, 0, 0];
      record.scale = Number(record.scale) > 0 ? Number(record.scale) : 1;
    }
    records.set(String(record.id), record);
  };

  addRecord({ id: "workspace", className: "Workspace", name: "Workspace", parentId: null });
  (Array.isArray(extraInstances) ? extraInstances : []).forEach(addRecord);
  (Array.isArray(parts) ? parts : []).forEach((part, index) => addRecord({
    ...part,
    id: String(part.id || `part-${index}`),
    className: part.type || "Part",
    parentId: part.parentId || "workspace",
    color: colorForPart(part)
  }));
  (Array.isArray(scripts) ? scripts : []).forEach((script, index) => addRecord({
    ...script,
    id: String(script.id || `script-${index}`),
    className: script.scriptType || "Script",
    parentId: script.parentId || "workspace"
  }));
  const playerRuntimeIds = createPlayerRuntimeRecords(playerRuntime, records, addRecord);

  const proxies = new Map();
  const propertySignalsByInstance = new Map();
  let playerHumanoidProxy = null;

  const signalFor = (instanceId, signalName) => {
    const signals = propertySignalsByInstance.get(String(instanceId));
    if (!signals) return null;
    if (!signals.has(signalName)) {
      signals.set(signalName, createSignal(Mutable, execution));
    }
    return signals.get(signalName);
  };

  const fireDescendantSignal = (parentId, signalName, ...values) => {
    let currentId = parentId ? String(parentId) : null;
    while (currentId) {
      void signalFor(currentId, signalName)?.Fire(...values);
      currentId = records.get(currentId)?.parentId
        ? String(records.get(currentId).parentId)
        : null;
    }
  };

  const fireTouch = (instanceId, otherInstanceId, began) => {
    const signalName = began ? "Touched" : "TouchEnded";
    const signal = signalFor(instanceId, signalName);
    if (!signal) return;
    const other = proxies.get(String(otherInstanceId));
    // A touch event always carries the touching Instance. If the player
    // runtime has not finished bootstrapping yet, ignore the transient
    // overlap instead of invoking user code with nil and turning a valid
    // callback into a script error.
    if (!other) return;
    const otherRecord = records.get(String(otherInstanceId));
    if (
      otherRecord?.parentId &&
      !other.Parent &&
      proxies.get(String(otherRecord.parentId))
    ) {
      other[WATCHED_MUTABLE_SILENT_SET](
        "Parent",
        proxies.get(String(otherRecord.parentId))
      );
    }
    if (!other.Parent) return;
    void signal.Fire(other);
  };

  const killPlayerForMissingCore = () => {
    if (playerHumanoidProxy) {
      playerHumanoidProxy.Health = 0;
      return;
    }
    playerRuntime?.onChange?.({
      id: playerRuntimeIds?.humanoidId,
      className: "Humanoid",
      playerHumanoid: true,
      health: 0
    });
  };

  const childrenOf = (id) => [...records.values()]
    .filter((record) => (
      String(record.id) !== id &&
      !record.destroyed &&
      record.parentId != null &&
      String(record.parentId) === id
    ))
    .map((record) => proxies.get(String(record.id)))
    .filter(Boolean);

  const createProxy = (record) => {
    const rawPart = Array.isArray(record.position) ? record : null;
    const isBasePart = Boolean(rawPart) || [
      "Part",
      "SpawnLocation",
      "MeshPart",
      "UnionOperation",
      "WedgePart",
      "CornerWedgePart",
      "TrussPart",
      "Seat",
      "VehicleSeat"
    ].includes(record.className);
    const isModel = record.className === "Model";
    const isHumanoid = record.className === "Humanoid";
    const isRemoteEvent = record.className === "RemoteEvent";
    const isPointLight = record.className === "PointLight";
    const isSpotLight = record.className === "SpotLight";
    const isLight = isPointLight || isSpotLight;
    const propertySignals = new Map();
    propertySignalsByInstance.set(String(record.id), propertySignals);

    const getPropertySignal = (propertyName) => {
      return signalFor(record.id, propertyName);
    };

    let position;
    let size;
    let rotation;
    if (rawPart) {
      position = makeVector(
        Mutable,
        rawPart.position,
        () => {
          rawPart.position = readVector(position);
          onChange?.(rawPart);
          if (isServer) {
            bridge?.replicateProperty(record.id, "Position", rawPart.position);
          }
        }
      );
      size = makeVector(
        Mutable,
        rawPart.size,
        () => {
          rawPart.size = readVector(size);
          onChange?.(rawPart);
          if (isServer) {
            bridge?.replicateProperty(record.id, "Size", rawPart.size);
          }
        }
      );
    }
    if (rawPart) {
      rotation = makeVector(
        Mutable,
        readRotationEuler(rawPart.rotationEuler),
        () => {
          rawPart.rotationEuler = readVector(rotation);
          rawPart.rotation = rotationEulerToMatrix(rawPart.rotationEuler);
          onChange?.(rawPart);
          if (isServer) {
            bridge?.replicateProperty(record.id, "Rotation", rawPart.rotationEuler);
          }
        }
      );
    }
    let worldPivot;
    worldPivot = isModel
      ? makeVector(Mutable, record.worldPivot, () => {
          record.worldPivot = readVector(worldPivot);
          if (isServer) {
            onChange?.(record);
            bridge?.replicateProperty(record.id, "WorldPivot", record.worldPivot);
          }
        })
      : undefined;
    const primaryRecord = isModel && record.primaryPartId
      ? records.get(String(record.primaryPartId))
      : null;
    let primaryPosition;
    let primarySize;
    const primaryReference = primaryRecord
      ? createWatchedMutable(Mutable, {
          Name: String(primaryRecord.name || primaryRecord.className || "Part"),
          ClassName: String(primaryRecord.className || "Part"),
          Id: String(primaryRecord.id),
          Position: primaryPosition = makeVector(
            Mutable,
            primaryRecord.position,
            () => {
              if (!primaryPosition) return;
              primaryRecord.position = readVector(primaryPosition);
              if (isServer) {
                onChange?.(primaryRecord);
                bridge?.replicateProperty(primaryRecord.id, "Position", primaryRecord.position);
              }
            }
          ),
          Size: primarySize = makeVector(
            Mutable,
            primaryRecord.size,
            () => {
              if (!primarySize) return;
              primaryRecord.size = readVector(primarySize);
              if (isServer) {
                onChange?.(primaryRecord);
                bridge?.replicateProperty(primaryRecord.id, "Size", primaryRecord.size);
              }
            }
          ),
          Anchored: primaryRecord.anchored !== false,
          CanCollide: primaryRecord.canCollide !== false
        }, (key, value) => {
          if (key === "Anchored") {
            primaryRecord.anchored = Boolean(value);
            if (isServer) {
              onChange?.(primaryRecord);
              bridge?.replicateProperty(primaryRecord.id, "Anchored", primaryRecord.anchored);
            }
          } else if (key === "CanCollide") {
            primaryRecord.canCollide = Boolean(value);
            if (isServer) {
              onChange?.(primaryRecord);
              bridge?.replicateProperty(primaryRecord.id, "CanCollide", primaryRecord.canCollide);
            }
          } else if (key === "Name") {
            primaryRecord.name = String(value || primaryRecord.className || "Part");
            if (isServer) {
              onChange?.(primaryRecord);
              bridge?.replicateProperty(primaryRecord.id, "Name", primaryRecord.name);
            }
          }
        })
      : null;

    let proxy;
    const getDescendantParts = () => {
      const output = [];
      const visit = (parentId) => {
        [...records.values()]
          .filter((child) => String(child.parentId || "workspace") === String(parentId))
          .forEach((child) => {
            if (Array.isArray(child.position)) output.push(child);
            visit(child.id);
          });
      };
      visit(record.id);
      return output;
    };
    const readModelTarget = (value) => {
      if (value?.Position) return readVector(value.Position);
      if (value?.CFrame?.Position) return readVector(value.CFrame.Position);
      return readVector(value);
    };
    const writeVector = (target, values) => {
      if (!target?.set) return;
      target.set("X", values[0]);
      target.set("Y", values[1]);
      target.set("Z", values[2]);
    };
    const moveModel = (target) => {
      if (!isModel) return;
      const next = readModelTarget(target);
      const previous = readVector(worldPivot);
      const delta = next.map((value, index) => value - previous[index]);
      getDescendantParts().forEach((part) => {
        part.position = (part.position || [0, 0, 0]).map((value, index) => Number(value || 0) + delta[index]);
        if (isServer) {
          onChange?.(part);
          bridge?.replicateProperty(part.id, "Position", part.position);
        }
      });
      writeVector(worldPivot, next);
      record.worldPivot = next;
      if (isServer) {
        onChange?.(record);
        bridge?.replicateProperty(record.id, "WorldPivot", record.worldPivot);
      }
    };
    const scaleModel = (value) => {
      if (!isModel) return;
      const nextScale = Math.max(0.01, Number(value) || 1);
      const currentScale = Math.max(0.01, Number(record.scale) || 1);
      const ratio = nextScale / currentScale;
      const pivot = readVector(worldPivot);
      getDescendantParts().forEach((part) => {
        part.position = (part.position || [0, 0, 0]).map(
          (coordinate, index) => pivot[index] + (Number(coordinate || 0) - pivot[index]) * ratio
        );
        part.size = (part.size || [0, 0, 0]).map((coordinate) => Math.max(0.05, Number(coordinate || 0) * ratio));
        if (isServer) {
          onChange?.(part);
          bridge?.replicateProperty(part.id, "Position", part.position);
          bridge?.replicateProperty(part.id, "Size", part.size);
        }
      });
      record.scale = nextScale;
      if (isServer) {
        onChange?.(record);
        bridge?.replicateProperty(record.id, "Scale", record.scale);
      }
    };

    let colorProxy;
    const commitRawPartProperty = (key, value, replicationValue = value) => {
      if (!rawPart) return;
      onChange?.(rawPart);
      if (isServer) {
        bridge?.replicateProperty(rawPart.id, key, replicationValue);
      }
    };
    if (rawPart || isLight) {
      const color = readColor(rawPart ? rawPart.color : record.color);
      colorProxy = createWatchedMutable(Mutable, {
        R: color[0] / 255,
        G: color[1] / 255,
        B: color[2] / 255
      }, () => {
        const nextColor = readColor(colorProxy);
        if (rawPart) {
          rawPart.color = nextColor;
          commitRawPartProperty("Color", rawPart.color);
        } else {
          record.color = nextColor;
          if (isServer) {
            onChange?.(record);
            bridge?.replicateProperty(record.id, "Color", record.color);
          }
        }
      });
    }

    const properties = {
      Name: String(record.name || record.className || "Instance"),
      ClassName: String(record.className || "Instance"),
      Id: String(record.id),
      Parent: null,
      Source: record.source == null ? undefined : String(record.source),
      Transparency: rawPart ? Number(rawPart.transparency) || 0 : undefined,
      BrickColor: rawPart ? Number(rawPart.brickColor) || 0 : undefined,
      Material: rawPart ? normalizeMaterialValue(rawPart.material) : undefined,
      Color: colorProxy,
      Brightness: isLight ? Math.max(0, Number(record.brightness) || 1) : undefined,
      Range: isLight ? Math.max(0, Number(record.range) || 16) : undefined,
      Shadows: isLight ? Boolean(record.shadows) : undefined,
      Enabled: isLight ? record.enabled !== false : undefined,
      Angle: isSpotLight
        ? Math.max(0, Math.min(179, Number.isFinite(Number(record.angle)) ? Number(record.angle) : 90))
        : undefined,
      Face: isSpotLight ? String(record.face || "Front") : undefined,
      Anchored: rawPart ? rawPart.anchored !== false : undefined,
      CanCollide: rawPart ? rawPart.canCollide !== false : undefined,
      TopSurface: rawPart ? normalizeSurfaceValue(rawPart.surfaces?.top) : undefined,
      BottomSurface: rawPart ? normalizeSurfaceValue(rawPart.surfaces?.bottom) : undefined,
      LeftSurface: rawPart ? normalizeSurfaceValue(rawPart.surfaces?.left) : undefined,
      RightSurface: rawPart ? normalizeSurfaceValue(rawPart.surfaces?.right) : undefined,
      FrontSurface: rawPart ? normalizeSurfaceValue(rawPart.surfaces?.front) : undefined,
      BackSurface: rawPart ? normalizeSurfaceValue(rawPart.surfaces?.back) : undefined,
      Position: position,
      Size: size,
      Rotation: rotation,
      PrimaryPart: primaryReference,
      WorldPivot: worldPivot,
      Scale: isModel ? Number(record.scale) || 1 : undefined,
      Archivable: record.archivable !== false,
      UserId: record.userId == null ? undefined : String(record.userId),
      Character: record.characterId ? null : undefined,
      // RBXScriptSignal-compatible Instance events. Signals are available
      // on every Instance; class-specific signals below are added only where
      // the Roblox class normally exposes them.
      Changed: getPropertySignal("Changed"),
      AncestryChanged: getPropertySignal("AncestryChanged"),
      ChildAdded: getPropertySignal("ChildAdded"),
      ChildRemoved: getPropertySignal("ChildRemoved"),
      DescendantAdded: getPropertySignal("DescendantAdded"),
      DescendantRemoving: getPropertySignal("DescendantRemoving"),
      DescendantRemoved: getPropertySignal("DescendantRemoved"),
      Destroying: getPropertySignal("Destroying"),
      Touched: isBasePart ? getPropertySignal("Touched") : undefined,
      TouchEnded: isBasePart ? getPropertySignal("TouchEnded") : undefined,
      Health: isHumanoid ? Math.max(0, Number(record.health) || 0) : undefined,
      MaxHealth: isHumanoid ? Math.max(1, Number(record.maxHealth) || 100) : undefined,
      WalkSpeed: isHumanoid ? Math.max(0, Number(record.walkSpeed) || 16) : undefined,
      JumpPower: isHumanoid ? Math.max(0, Number(record.jumpPower) || 50) : undefined,
      JumpHeight: isHumanoid ? Math.max(0, Number(record.jumpHeight) || 7.2) : undefined,
      HipHeight: isHumanoid ? Number(record.hipHeight) || 2 : undefined,
      AutoRotate: isHumanoid ? record.autoRotate !== false : undefined,
      BreakJointsOnDeath: isHumanoid ? record.breakJointsOnDeath !== false : undefined,
      DisplayName: isHumanoid ? String(record.displayName || record.name || "Humanoid") : undefined,
      RigType: isHumanoid ? String(record.rigType || "R6") : undefined,
      UseJumpPower: isHumanoid ? record.useJumpPower !== false : undefined,
      PlatformStand: isHumanoid ? Boolean(record.platformStand) : undefined,
      Sit: isHumanoid ? Boolean(record.sit) : undefined,
      State: isHumanoid ? String(record.state || "Running") : undefined,
      FloorMaterial: isHumanoid ? String(record.floorMaterial || "Plastic") : undefined,
      MoveDirection: isHumanoid ? makeVector(Mutable, [0, 0, 0]) : undefined,
      Died: isHumanoid ? getPropertySignal("Died") : undefined,
      HealthChanged: isHumanoid ? getPropertySignal("Health") : undefined,
      StateChanged: isHumanoid ? getPropertySignal("StateChanged") : undefined,
      Running: isHumanoid ? getPropertySignal("Running") : undefined,
      Jumping: isHumanoid ? getPropertySignal("Jumping") : undefined,
      FreeFalling: isHumanoid ? getPropertySignal("FreeFalling") : undefined,
      Climbing: isHumanoid ? getPropertySignal("Climbing") : undefined,
      Seated: isHumanoid ? getPropertySignal("Seated") : undefined,
      MoveToFinished: isHumanoid ? getPropertySignal("MoveToFinished") : undefined,
      PlatformStanding: isHumanoid ? getPropertySignal("PlatformStanding") : undefined,
      CharacterAdded: record.className === "Player" ? getPropertySignal("CharacterAdded") : undefined,
      CharacterRemoving: record.className === "Player" ? getPropertySignal("CharacterRemoving") : undefined,
      Chatted: record.className === "Player" ? getPropertySignal("Chatted") : undefined,
      OnServerEvent: isRemoteEvent ? createSignal(Mutable, execution) : undefined,
      OnClientEvent: isRemoteEvent ? createSignal(Mutable, execution) : undefined,
      SetName: (...args) => {
        const name = String(lastArgument(args, record.className || "Instance"));
        proxy.Name = name;
      },
      SetTransparency: (...args) => {
        if (!rawPart) return;
        const value = Math.max(0, Math.min(1, Number(lastArgument(args, 0)) || 0));
        proxy.Transparency = value;
      },
      SetAnchored: (...args) => {
        if (!rawPart) return;
        proxy.Anchored = Boolean(lastArgument(args, true));
      },
      SetCanCollide: (...args) => {
        if (!rawPart) return;
        proxy.CanCollide = Boolean(lastArgument(args, true));
      },
      SetPosition: (...args) => {
        if (!rawPart) return;
        proxy.Position = lastArgument(args, {});
      },
      SetSize: (...args) => {
        if (!rawPart) return;
        proxy.Size = lastArgument(args, {});
      },
      SetRotation: (...args) => {
        if (!rawPart) return;
        proxy.Rotation = lastArgument(args, {});
      },
      TakeDamage: (...args) => {
        if (!isHumanoid) return;
        proxy.Health = Math.max(0, Number(proxy.Health) - Math.max(0, Number(lastArgument(args, 0)) || 0));
      },
      Heal: (...args) => {
        if (!isHumanoid) return;
        proxy.Health = Math.min(Number(proxy.MaxHealth) || 100, Number(proxy.Health) + Math.max(0, Number(lastArgument(args, 0)) || 0));
      },
      ChangeState: (...args) => {
        if (!isHumanoid) return;
        proxy.State = String(lastArgument(args, "Running"));
      },
      GetState: () => isHumanoid ? proxy.State : null,
      SetStateEnabled: () => {},
      GetPropertyChangedSignal: (...args) => getPropertySignal(String(lastArgument(args, ""))),
      FireServer: (...args) => {
        if (!isRemoteEvent) return;
        if (isServer) {
          onLog?.("warn", "FireServer can only be called from a LocalScript");
          return;
        }
        const values = args.length > 0 && args[0] === proxy ? args.slice(1) : args;
        bridge?.fireServer(record.id, ...values);
      },
      FireClient: (...args) => {
        if (!isRemoteEvent) return;
        if (!isServer) {
          onLog?.("warn", "FireClient can only be called from a Script");
          return;
        }
        const player = args.length > 0 && args[0] === proxy ? args[1] : args[0];
        const values = args.length > 0 && args[0] === proxy ? args.slice(2) : args.slice(1);
        bridge?.fireClient(record.id, player, ...values);
      },
      FireAllClients: (...args) => {
        if (!isRemoteEvent) return;
        if (!isServer) {
          onLog?.("warn", "FireAllClients can only be called from a Script");
          return;
        }
        const values = args.length > 0 && args[0] === proxy ? args.slice(1) : args;
        bridge?.fireAllClients(record.id, ...values);
      },
      MoveTo: (...args) => moveModel(lastArgument(args, {})),
      PivotTo: (...args) => moveModel(lastArgument(args, {})),
      SetPrimaryPartCFrame: (...args) => moveModel(lastArgument(args, {})),
      ScaleTo: (...args) => scaleModel(lastArgument(args, 1)),
      GetScale: () => Number(record.scale) || 1,
      GetExtentsSize: () => {
        const descendants = getDescendantParts();
        if (descendants.length === 0) return makeVector(Mutable, [0, 0, 0]);
        const minimum = [Infinity, Infinity, Infinity];
        const maximum = [-Infinity, -Infinity, -Infinity];
        descendants.forEach((part) => {
          for (let index = 0; index < 3; index += 1) {
            const half = Math.abs(Number(part.size?.[index]) || 0) * 0.5;
            const coordinate = Number(part.position?.[index]) || 0;
            minimum[index] = Math.min(minimum[index], coordinate - half);
            maximum[index] = Math.max(maximum[index], coordinate + half);
          }
        });
        return makeVector(Mutable, maximum.map((value, index) => value - minimum[index]));
      },
      GetBoundingBox: () => ({
        CFrame: worldPivot,
        Size: proxy.GetExtentsSize()
      }),
      FindFirstChild: (...args) => {
        const name = String(lastArgument(args, ""));
        return childrenOf(String(record.id)).find((child) => child.Name === name) || undefined;
      },
      FindFirstAncestor: (...args) => {
        const name = String(lastArgument(args, ""));
        let parent = record.parentId
          ? proxies.get(String(record.parentId))
          : null;
        while (parent) {
          if (parent.Name === name) return parent;
          parent = proxies.get(String(records.get(String(parent.Id))?.parentId || ""));
        }
        return undefined;
      },
      GetChildren: () => createLuauArray(Mutable, childrenOf(String(record.id))),
      GetChildrenCount: () => childrenOf(String(record.id)).length,
      GetDescendants: () => {
        const output = [];
        const visit = (parentId) => {
          const children = childrenOf(parentId);
          children.forEach((child) => {
            output.push(child);
            visit(String(child.Id));
          });
        };
        visit(String(record.id));
        return createLuauArray(Mutable, output);
      },
      GetDescendantsCount: () => {
        let count = 0;
        const visit = (parentId) => {
          childrenOf(parentId).forEach((child) => {
            count += 1;
            visit(String(child.Id));
          });
        };
        visit(String(record.id));
        return count;
      },
      WaitForChild: async (...args) => {
        const values = args[0] === proxy ? args.slice(1) : args;
        const name = String(values[0] ?? "");
        const existing = proxies.get(String(record.id))?.FindFirstChild(name);
        if (existing) return existing;

        const timeout = values.length > 1
          ? Math.max(0, Number(values[1]) || 0)
          : null;
        return new Promise((resolve) => {
          let settled = false;
          let timeoutId = null;
          let finish = () => {};
          const childAdded = getPropertySignal("ChildAdded");
          const connection = childAdded?.Connect((child) => {
            if (child?.Name === name) finish(child);
          });
          finish = (child) => {
            if (settled) return;
            settled = true;
            connection?.Disconnect?.();
            if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
            resolve(child || null);
          };
          if (timeout !== null && timeout > 0) {
            timeoutId = globalThis.setTimeout(() => finish(null), timeout * 1000);
          }
        });
      },
      IsA: (...args) => {
        const name = String(lastArgument(args, ""));
        return (
          name === "Instance" ||
          name === record.className ||
          (isLight && name === "Light")
        );
      },
      Destroy: (...args) => {
        const target = args[0] === proxy ? args[0] : proxy;
        const oldParentId = record.parentId;
        void signalFor(record.id, "Destroying")?.Fire();
        target.__destroyed = true;
        record.destroyed = true;
        void signalFor(oldParentId, "ChildRemoved")?.Fire(proxy);
        fireDescendantSignal(oldParentId, "DescendantRemoving", proxy);
        fireDescendantSignal(oldParentId, "DescendantRemoved", proxy);
        if (record.playerPartName && playerRuntimeIds?.corePartNames.has(record.playerPartName)) {
          killPlayerForMissingCore();
        }
        if (record.playerHumanoid) {
          proxy.Health = 0;
        }
        if (isServer) {
          onChange?.(record);
          bridge?.replicateDestroy(record.id);
        }
        onTreeChange?.();
        playerRuntime?.onChange?.(record);
      },
      Clone: () => proxy
    };

    const normalizeVectorProperty = (key, value) => {
      const target =
        key === "Position" ? position :
        key === "Size" ? size :
        key === "Rotation" ? rotation :
        null;
      if (!target || value === target) return value;

      const [x, y, z] = readVector(value);
      target[WATCHED_MUTABLE_SILENT_SET]("X", x);
      target[WATCHED_MUTABLE_SILENT_SET]("Y", y);
      target[WATCHED_MUTABLE_SILENT_SET]("Z", z);
      return target;
    };

    proxy = createWatchedMutable(
      Mutable,
      properties,
      (key, value) => {
      const oldParentId = key === "Parent" ? record.parentId : null;
      const oldState = key === "State" ? record.state : null;
      const oldCharacterId = key === "Character" ? record.characterId : null;
      if (key === "Name") {
        record.name = String(value || record.className || "Instance");
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, "Name", record.name);
        }
      } else if (key === "Parent") {
        const parentProxy = value?.__proxy || value;
        const matchingParent = [...proxies.entries()]
          .find(([, candidate]) => candidate === parentProxy)?.[0];
        record.parentId = matchingParent ||
          (value?.Id ? String(value.Id) : null);
        const oldParent = oldParentId ? proxies.get(String(oldParentId)) : null;
        const newParent = record.parentId ? proxies.get(String(record.parentId)) : null;
        if (oldParent?.delete && /^[A-Za-z_][A-Za-z0-9_]*$/.test(record.name)) {
          oldParent.delete(record.name);
        }
        if (newParent && /^[A-Za-z_][A-Za-z0-9_]*$/.test(record.name)) {
          newParent[record.name] = proxy;
        }
        if (
          record.playerPartName &&
          playerRuntimeIds?.corePartNames.has(record.playerPartName) &&
          record.parentId !== playerRuntimeIds.characterId
        ) {
          record.destroyed = true;
          killPlayerForMissingCore();
        }
        if (isServer) {
          onChange?.(record);
          if (record.runtimeCreated) {
            const wasClientVisible = record.replicated === true;
            const isClientVisible =
              record.parentId != null &&
              !bridge?.isServerOnly(record.parentId, records);
            if (!record.replicated && isClientVisible) {
              record.replicated = true;
              bridge?.replicateInstance(record);
            } else if (record.replicated && !isClientVisible && wasClientVisible) {
              record.replicated = false;
              bridge?.replicateDestroy(record.id);
            } else if (record.replicated && isClientVisible) {
              bridge?.replicateProperty(record.id, "Parent", record.parentId);
            }
          } else {
            bridge?.replicateProperty(record.id, "Parent", record.parentId);
          }
        }
        onTreeChange?.();
      } else if (isModel && key === "PrimaryPart") {
        record.primaryPartId = value?.Id ? String(value.Id) : null;
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, "PrimaryPart", record.primaryPartId);
        }
      } else if (isModel && key === "Scale") {
        scaleModel(value);
      } else if (isModel && key === "WorldPivot") {
        record.worldPivot = readVector(value);
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, "WorldPivot", record.worldPivot);
        }
      } else if (key === "Archivable") {
        record.archivable = Boolean(value);
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, "Archivable", record.archivable);
        }
      } else if (key === "Character" && record.className === "Player") {
        if (!proxy) return;
        record.characterId = value?.Id ? String(value.Id) : null;
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, "Character", record.characterId);
        }
      } else if (isLight && key === "Color") {
        record.color = readColor(value);
        if (colorProxy && value !== colorProxy) {
          colorProxy[WATCHED_MUTABLE_SILENT_SET]("R", record.color[0] / 255);
          colorProxy[WATCHED_MUTABLE_SILENT_SET]("G", record.color[1] / 255);
          colorProxy[WATCHED_MUTABLE_SILENT_SET]("B", record.color[2] / 255);
        }
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, "Color", record.color);
        }
      } else if (isLight && [
        "Brightness",
        "Range",
        "Shadows",
        "Enabled",
        "Angle",
        "Face"
      ].includes(key)) {
        if (key === "Brightness") record.brightness = Math.max(0, Number(value) || 0);
        else if (key === "Range") record.range = Math.max(0, Number(value) || 0);
        else if (key === "Shadows") record.shadows = Boolean(value);
        else if (key === "Enabled") record.enabled = Boolean(value);
        else if (key === "Angle") {
          const angle = Number(value);
          record.angle = Math.max(0, Math.min(179, Number.isFinite(angle) ? angle : 90));
        }
        else if (key === "Face") record.face = bridgeValueName(value, "Front");
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, key, record[key.toLowerCase()]);
        }
      } else if (isHumanoid && [
        "Health",
        "MaxHealth",
        "WalkSpeed",
        "JumpPower",
        "JumpHeight",
        "HipHeight",
        "AutoRotate",
        "BreakJointsOnDeath",
        "DisplayName",
        "RigType",
        "UseJumpPower",
        "PlatformStand",
        "Sit",
        "State"
      ].includes(key)) {
        if (!proxy) return;
        const maxHealth = Math.max(1, Number(proxy.MaxHealth) || 100);
        if (key === "MaxHealth") {
          record.maxHealth = maxHealth;
          if (Number(proxy.Health) > maxHealth) proxy.Health = maxHealth;
        } else if (key === "Health") {
          const nextHealth = Math.max(0, Math.min(maxHealth, Number(value) || 0));
          record.health = nextHealth;
          if (nextHealth <= 0) {
            getPropertySignal("Died").Fire();
          }
        } else if (key === "WalkSpeed") record.walkSpeed = Math.max(0, Number(value) || 0);
        else if (key === "JumpPower") record.jumpPower = Math.max(0, Number(value) || 0);
        else if (key === "JumpHeight") record.jumpHeight = Math.max(0, Number(value) || 0);
        else if (key === "HipHeight") record.hipHeight = Number(value) || 0;
        else if (key === "AutoRotate") record.autoRotate = Boolean(value);
        else if (key === "BreakJointsOnDeath") record.breakJointsOnDeath = Boolean(value);
        else if (key === "DisplayName") record.displayName = String(value || "");
        else if (key === "RigType") record.rigType = String(value || "R6");
        else if (key === "UseJumpPower") record.useJumpPower = Boolean(value);
        else if (key === "PlatformStand") record.platformStand = Boolean(value);
        else if (key === "Sit") record.sit = Boolean(value);
        else if (key === "State") record.state = String(value || "Running");
        playerRuntime?.onChange?.(record);
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, key, value);
        }
      } else if (rawPart && key === "Transparency") {
        rawPart.transparency = Math.max(0, Math.min(1, Number(value) || 0));
        commitRawPartProperty("Transparency", rawPart.transparency);
      } else if (rawPart && key === "BrickColor") {
        const brickColor = value && typeof value === "object"
          ? Number(value.Number ?? value.number ?? value.Value ?? value.value)
          : Number(value);
        if (Number.isFinite(brickColor)) rawPart.brickColor = brickColor;
        if (value?.Color || value?.color) {
          rawPart.color = readColor(value.Color || value.color);
          if (colorProxy) {
            const nextColor = readColor(value.Color || value.color);
            colorProxy[WATCHED_MUTABLE_SILENT_SET]("R", nextColor[0] / 255);
            colorProxy[WATCHED_MUTABLE_SILENT_SET]("G", nextColor[1] / 255);
            colorProxy[WATCHED_MUTABLE_SILENT_SET]("B", nextColor[2] / 255);
          }
        } else {
          const entry = brickColorEntries.find((candidate) =>
            Number(candidate.number) === Number(brickColor)
          );
          if (entry) {
            rawPart.color = entry.rgb.slice(0, 3);
            if (colorProxy) {
              colorProxy[WATCHED_MUTABLE_SILENT_SET]("R", rawPart.color[0] / 255);
              colorProxy[WATCHED_MUTABLE_SILENT_SET]("G", rawPart.color[1] / 255);
              colorProxy[WATCHED_MUTABLE_SILENT_SET]("B", rawPart.color[2] / 255);
            }
          }
        }
        commitRawPartProperty(
          "BrickColor",
          rawPart.brickColor,
          value?.Color || value?.color
            ? { Number: rawPart.brickColor, Color: rawPart.color }
            : rawPart.brickColor
        );
      } else if (rawPart && key === "Material") {
        rawPart.material = normalizeMaterialValue(value);
        commitRawPartProperty("Material", rawPart.material);
      } else if (rawPart && key === "Color") {
        rawPart.color = readColor(value);
        const nearestBrickColor = nearestBrickColorNumber(rawPart.color);
        if (nearestBrickColor !== null) {
          rawPart.brickColor = nearestBrickColor;
        }
        if (colorProxy && value !== colorProxy) {
          const nextColor = readColor(value);
          colorProxy[WATCHED_MUTABLE_SILENT_SET]("R", nextColor[0] / 255);
          colorProxy[WATCHED_MUTABLE_SILENT_SET]("G", nextColor[1] / 255);
          colorProxy[WATCHED_MUTABLE_SILENT_SET]("B", nextColor[2] / 255);
        }
        commitRawPartProperty("Color", rawPart.color);
        if (isServer && nearestBrickColor !== null) {
          bridge?.replicateProperty(record.id, "BrickColor", rawPart.brickColor);
        }
      } else if (rawPart && key === "Anchored") {
        rawPart.anchored = Boolean(value);
        commitRawPartProperty("Anchored", rawPart.anchored);
      } else if (rawPart && key === "CanCollide") {
        rawPart.canCollide = Boolean(value);
        commitRawPartProperty("CanCollide", rawPart.canCollide);
      } else if (rawPart && key === "Position") {
        rawPart.position = readVector(value);
        commitRawPartProperty("Position", rawPart.position);
      } else if (rawPart && key === "Size") {
        rawPart.size = readVector(value);
        commitRawPartProperty("Size", rawPart.size);
      } else if (rawPart && key === "Rotation") {
        rawPart.rotationEuler = readVector(value);
        rawPart.rotation = rotationEulerToMatrix(rawPart.rotationEuler);
        commitRawPartProperty("Rotation", rawPart.rotationEuler);
      } else if (rawPart && [
        "TopSurface",
        "BottomSurface",
        "LeftSurface",
        "RightSurface",
        "FrontSurface",
        "BackSurface"
      ].includes(key)) {
        const surfaceKey = `${key.slice(0, -7).toLowerCase()}`;
        rawPart.surfaces ||= {};
        rawPart.surfaces[surfaceKey] = normalizeSurfaceValue(value);
        commitRawPartProperty(key, rawPart.surfaces[surfaceKey]);
      } else if (key === "Source") {
        record.source = String(value ?? "");
        if (isServer) {
          onChange?.(record);
          bridge?.replicateProperty(record.id, "Source", record.source);
        }
      }
      if (isHumanoid && key === "State" && oldState !== record.state) {
        void signalFor(record.id, "StateChanged")?.Fire(oldState, record.state);
      }
      if (record.className === "Player" && key === "Character" && oldCharacterId !== record.characterId) {
        if (oldCharacterId) {
          void signalFor(record.id, "CharacterRemoving")?.Fire(
            proxies.get(String(oldCharacterId)) || null
          );
        }
        if (record.characterId) {
          void signalFor(record.id, "CharacterAdded")?.Fire(
            proxies.get(String(record.characterId)) || null
          );
        }
      }
      if (typeof key === "string") {
        void signalFor(record.id, key)?.Fire(value);
        void signalFor(record.id, "Changed")?.Fire(key);
        if (key === "Parent" && oldParentId !== record.parentId) {
          if (oldParentId) {
            void signalFor(oldParentId, "ChildRemoved")?.Fire(proxy);
            fireDescendantSignal(oldParentId, "DescendantRemoving", proxy);
            fireDescendantSignal(oldParentId, "DescendantRemoved", proxy);
          }
          if (record.parentId) {
            void signalFor(record.parentId, "ChildAdded")?.Fire(proxy);
            fireDescendantSignal(record.parentId, "DescendantAdded", proxy);
          }
          void signalFor(record.id, "AncestryChanged")?.Fire(
            proxy,
            proxies.get(String(record.parentId || "")) || null
          );
        }
        if (key === "Name") onTreeChange?.();
      }
      if (record.playerPartName && key === "Position") {
        playerRuntime?.onChange?.(record);
      }
      },
      normalizeVectorProperty
    );
    return proxy;
  };

  records.forEach((record) => proxies.set(String(record.id), createProxy(record)));
  playerHumanoidProxy = playerRuntimeIds
    ? proxies.get(String(playerRuntimeIds.humanoidId))
    : null;

  const makeParentView = (parentId) => {
    const normalizedParentId = String(parentId || "workspace");
    const parent = proxies.get(normalizedParentId);
    const parentRecord = records.get(normalizedParentId);
    const view = {
      Name: parentRecord?.name || "Workspace",
      ClassName: parentRecord?.className || "Workspace",
      Id: parentRecord?.id || "workspace"
    };
    if (Array.isArray(parentRecord?.position)) {
      view.Position = makeVector(Mutable, parentRecord.position, () => {
        if (parent) parent.Position = view.Position;
      });
      view.Size = makeVector(Mutable, parentRecord.size, () => {
        if (parent) parent.Size = view.Size;
      });
      // A Part can temporarily be represented by a parent view while the
      // instance tree is being assembled. Keep BasePart events available in
      // that short window so `script.Parent.Touched:Connect(...)` never
      // resolves to nil.
      view.Touched = signalFor(normalizedParentId, "Touched");
      view.TouchEnded = signalFor(normalizedParentId, "TouchEnded");
    }
    childrenOf(normalizedParentId)
      .filter((child) => child.ClassName !== "Script" && child.ClassName !== "LocalScript")
      .forEach((child) => {
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(child.Name)) view[child.Name] = child;
      });
    view.FindFirstChild = (...args) => {
      const name = String(lastArgument(args, ""));
      return view[name] || null;
    };
    view.GetChildren = () => createLuauArray(
      Mutable,
      childrenOf(normalizedParentId)
        .filter((child) => child.ClassName !== "Script" && child.ClassName !== "LocalScript")
    );
    view.GetChildrenCount = () => childrenOf(normalizedParentId)
      .filter((child) => child.ClassName !== "Script" && child.ClassName !== "LocalScript")
      .length;
    return view;
  };

  records.forEach((record) => {
    const proxy = proxies.get(String(record.id));
    if (!proxy) return;
    if (record.className !== "Workspace") {
      const parentId = record.parentId === null
        ? null
        : String(record.parentId || "workspace");
      const parent = parentId
        ? proxies.get(parentId) || makeParentView(parentId)
        : null;
      // Seed the relationship without routing it through the mutation
      // callback. The callback is for Luau assignments; using it during
      // bootstrap can replace a valid authored parent with Workspace while
      // the proxy tree is still being assembled.
      proxy[WATCHED_MUTABLE_SILENT_SET]("Parent", parent);
    }
    if (record.characterId) {
      proxy.Character = proxies.get(String(record.characterId)) || null;
    }
  });

  records.forEach((record) => {
    const parent = proxies.get(String(record.id));
    if (!parent) return;
    childrenOf(String(record.id)).forEach((child) => {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(child.Name)) parent[child.Name] = child;
    });
  });

  const workspace = proxies.get("workspace");
  records.forEach((record) => {
    if (String(record.parentId || "workspace") !== "workspace") return;
    const child = proxies.get(String(record.id));
    if (child?.ClassName === "Script" || child?.ClassName === "LocalScript") return;
    if (child && child !== workspace && /^[A-Za-z_][A-Za-z0-9_]*$/.test(child.Name)) {
      workspace[child.Name] = child;
    }
  });

  // Re-seed Parent after all instance properties and workspace children have
  // been installed. This ensures script.Parent points at the authored
  // instance proxy, not an early bootstrap fallback.
  records.forEach((record) => {
    const proxy = proxies.get(String(record.id));
    if (!proxy || record.className === "Workspace") return;
    const parentId = record.parentId === null
      ? null
      : String(record.parentId || "workspace");
      const parentRecord = parentId ? records.get(parentId) : null;
      const workspaceProxy = proxies.get("workspace");
      const parent = parentId
        ? (
          proxies.get(parentId) ||
          // Names are not unique in Roblox. Resolve authored parents by
          // their stable instance ID before falling back to a lightweight
          // parent view; looking up workspace[name] would attach every
          // duplicate-named child to whichever one was inserted last.
          (parentRecord?.parentId === "workspace" && workspaceProxy
            ? workspaceProxy.get(parentRecord.name)
            : null) ||
          makeParentView(parentId)
        )
        : null;
    proxy[WATCHED_MUTABLE_SILENT_SET]("Parent", parent);
  });

  const localPlayer = playerRuntimeIds
    ? proxies.get(String(playerRuntimeIds.playerId)) || null
    : null;

  const applyReplicatedProperty = (instanceId, key, value) => {
    const record = records.get(String(instanceId));
    const proxy = proxies.get(String(instanceId));
    if (!record || !proxy) return;

    if (key === "Transparency" && Array.isArray(record.position)) {
      record.transparency = Number(value) || 0;
      proxy.Transparency = record.transparency;
      onChange?.(record);
    } else if (key === "Anchored" && Array.isArray(record.position)) {
      record.anchored = Boolean(value);
      proxy.Anchored = record.anchored;
      onChange?.(record);
    } else if (key === "CanCollide" && Array.isArray(record.position)) {
      record.canCollide = Boolean(value);
      proxy.CanCollide = record.canCollide;
      onChange?.(record);
    } else if (key === "Position" && Array.isArray(record.position)) {
      record.position = readVector(value);
      if (proxy.Position?.set) {
        proxy.Position[WATCHED_MUTABLE_SILENT_SET]("X", record.position[0]);
        proxy.Position[WATCHED_MUTABLE_SILENT_SET]("Y", record.position[1]);
        proxy.Position[WATCHED_MUTABLE_SILENT_SET]("Z", record.position[2]);
      }
      onChange?.(record);
    } else if (key === "Size" && Array.isArray(record.position)) {
      record.size = readVector(value);
      if (proxy.Size?.set) {
        proxy.Size[WATCHED_MUTABLE_SILENT_SET]("X", record.size[0]);
        proxy.Size[WATCHED_MUTABLE_SILENT_SET]("Y", record.size[1]);
        proxy.Size[WATCHED_MUTABLE_SILENT_SET]("Z", record.size[2]);
      }
      onChange?.(record);
    } else if (key === "Rotation" && Array.isArray(record.position)) {
      record.rotationEuler = readVector(value);
      record.rotation = rotationEulerToMatrix(record.rotationEuler);
      if (proxy.Rotation?.set) {
        proxy.Rotation[WATCHED_MUTABLE_SILENT_SET]("X", record.rotationEuler[0]);
        proxy.Rotation[WATCHED_MUTABLE_SILENT_SET]("Y", record.rotationEuler[1]);
        proxy.Rotation[WATCHED_MUTABLE_SILENT_SET]("Z", record.rotationEuler[2]);
      }
      onChange?.(record);
    } else if (key === "Color" && Array.isArray(record.position)) {
      record.color = readColor(value);
      const nearestBrickColor = nearestBrickColorNumber(record.color);
      if (nearestBrickColor !== null) record.brickColor = nearestBrickColor;
      if (proxy.Color?.set) {
        proxy.Color[WATCHED_MUTABLE_SILENT_SET]("R", record.color[0] / 255);
        proxy.Color[WATCHED_MUTABLE_SILENT_SET]("G", record.color[1] / 255);
        proxy.Color[WATCHED_MUTABLE_SILENT_SET]("B", record.color[2] / 255);
      }
      if (nearestBrickColor !== null) proxy.BrickColor = record.brickColor;
      onChange?.(record);
    } else if (key === "BrickColor" && Array.isArray(record.position)) {
      record.brickColor = Number(
        value && typeof value === "object"
          ? value.Number ?? value.number ?? value.Value ?? value.value
          : value
      ) || 0;
      proxy.BrickColor = record.brickColor;
      if (value?.Color || value?.color) {
        record.color = readColor(value.Color || value.color);
        if (proxy.Color?.set) {
          proxy.Color[WATCHED_MUTABLE_SILENT_SET]("R", record.color[0] / 255);
          proxy.Color[WATCHED_MUTABLE_SILENT_SET]("G", record.color[1] / 255);
          proxy.Color[WATCHED_MUTABLE_SILENT_SET]("B", record.color[2] / 255);
        }
      }
      onChange?.(record);
    } else if (
      ["PointLight", "SpotLight"].includes(record.className) &&
      key === "Color"
    ) {
      record.color = readColor(value);
      if (proxy.Color?.set) {
        proxy.Color[WATCHED_MUTABLE_SILENT_SET]("R", record.color[0] / 255);
        proxy.Color[WATCHED_MUTABLE_SILENT_SET]("G", record.color[1] / 255);
        proxy.Color[WATCHED_MUTABLE_SILENT_SET]("B", record.color[2] / 255);
      }
      onChange?.(record);
    } else if (
      ["PointLight", "SpotLight"].includes(record.className) &&
      ["Brightness", "Range", "Shadows", "Enabled", "Angle", "Face"].includes(key)
    ) {
      const field = key[0].toLowerCase() + key.slice(1);
      record[field] = key === "Shadows" || key === "Enabled"
        ? Boolean(value)
        : key === "Face"
          ? String(value || "Front")
          : Number(value);
      proxy[key] = record[field];
      onChange?.(record);
    } else if (key === "Material" && Array.isArray(record.position)) {
      record.material = normalizeMaterialValue(value);
      proxy.Material = record.material;
      onChange?.(record);
    } else if (
      [
        "TopSurface",
        "BottomSurface",
        "LeftSurface",
        "RightSurface",
        "FrontSurface",
        "BackSurface"
      ].includes(key) &&
      Array.isArray(record.position)
    ) {
      const surfaceKey = key.slice(0, -7).toLowerCase();
      record.surfaces ||= {};
      record.surfaces[surfaceKey] = normalizeSurfaceValue(value);
      proxy[key] = record.surfaces[surfaceKey];
      onChange?.(record);
    } else if (key === "Name") {
      record.name = String(value || "");
      proxy.Name = record.name;
      onChange?.(record);
    } else if (key === "Parent") {
      record.parentId = value?.Id ? String(value.Id) : value ? String(value) : null;
      proxy.Parent = proxies.get(record.parentId) || null;
      onChange?.(record);
    } else if (key === "Health" && record.className === "Humanoid") {
      record.health = Number(value) || 0;
      proxy.Health = record.health;
      propertySignalsByInstance.get(String(instanceId))?.get("Health")?.Fire(record.health);
    } else if (key === "WalkSpeed" && record.className === "Humanoid") {
      record.walkSpeed = Number(value) || 16;
      proxy.WalkSpeed = record.walkSpeed;
      propertySignalsByInstance.get(String(instanceId))?.get("WalkSpeed")?.Fire(record.walkSpeed);
    }

    propertySignalsByInstance.get(String(instanceId))?.get(key)?.Fire(value);
  };

  const applyReplicatedDestroy = (instanceId) => {
    const record = records.get(String(instanceId));
    const proxy = proxies.get(String(instanceId));
    if (record) record.destroyed = true;
    if (proxy) proxy.__destroyed = true;
    onTreeChange?.();
    if (record) onChange?.(record);
    records.delete(String(instanceId));
    proxies.delete(String(instanceId));
    propertySignalsByInstance.delete(String(instanceId));
  };

  const applyReplicatedInstance = (instanceRecord) => {
    if (!instanceRecord?.id || records.has(String(instanceRecord.id))) return;
    records.set(String(instanceRecord.id), instanceRecord);
    const proxy = createProxy(instanceRecord);
    proxies.set(String(instanceRecord.id), proxy);
    proxy.Parent = instanceRecord.parentId != null
      ? proxies.get(String(instanceRecord.parentId)) || null
      : null;
    onTreeChange?.();
    onChange?.(instanceRecord);
  };

  let nextDynamicInstanceId = 1;
  const runtimePartPool = [];
  let runtimePartPoolIndex = 0;
  let runtimePartLimitWarned = false;
  const createRuntimeInstance = (className, parent = null) => {
    const normalizedClassName = String(className || "Folder");
    if (normalizedClassName === "Part" && runtimePartPool.length >= MAX_RUNTIME_CREATED_PARTS) {
      for (let attempts = 0; attempts < runtimePartPool.length; attempts += 1) {
        const poolIndex = runtimePartPoolIndex % runtimePartPool.length;
        runtimePartPoolIndex = (runtimePartPoolIndex + 1) % runtimePartPool.length;
        const reusableId = runtimePartPool[poolIndex];
        const reusableRecord = records.get(String(reusableId));
        const reusableProxy = proxies.get(String(reusableId));
        if (reusableRecord && reusableProxy && !reusableRecord.destroyed) {
          if (!runtimePartLimitWarned) {
            runtimePartLimitWarned = true;
            onLog?.(
              "warn",
              `Playtest limit: reusing the oldest ${MAX_RUNTIME_CREATED_PARTS} script-created Parts`
            );
          }
          return reusableProxy;
        }
      }
    }

    const id = `runtime-${context}-instance-${nextDynamicInstanceId++}`;
    const record = {
      id,
      className: normalizedClassName,
      name: normalizedClassName,
      parentId: null,
      archivable: true,
      runtimeCreated: true,
      replicated: false
    };
    if (["Part", "SpawnLocation"].includes(normalizedClassName)) {
      record.position = [0, 0, 0];
      record.size = [2, 1, 1];
      record.rotationEuler = [0, 0, 0];
      record.rotation = rotationEulerToMatrix(record.rotationEuler);
      record.color = [180, 180, 180];
      record.material = "Plastic";
      record.transparency = 0;
      record.anchored = false;
      record.canCollide = true;
      record.shape = 1;
      record.surfaces = {};
    }
    if (normalizedClassName === "Model") {
      record.primaryPartId = null;
      record.worldPivot = [0, 0, 0];
      record.scale = 1;
    }
    if (normalizedClassName === "Humanoid") {
      record.health = 100;
      record.maxHealth = 100;
      record.walkSpeed = 16;
      record.jumpPower = 50;
      record.jumpHeight = 7.2;
      record.hipHeight = 2;
      record.state = "Running";
    }
    if (["PointLight", "SpotLight"].includes(normalizedClassName)) {
      record.brightness = 1;
      record.color = [255, 255, 255];
      record.range = 16;
      record.shadows = false;
      record.enabled = true;
      if (normalizedClassName === "SpotLight") {
        record.angle = 90;
        record.face = "Front";
      }
    }

    addRecord(record);
    const instance = createProxy(record);
    proxies.set(String(record.id), instance);
    if (normalizedClassName === "Part") {
      runtimePartPool.push(record.id);
    }
    if (parent?.Id) {
      instance.Parent = proxies.get(String(parent.Id)) || null;
    }
    if (isServer && parent?.Id) {
      const isClientVisible =
        !bridge?.isServerOnly(record.parentId, records);
      if (isClientVisible) {
        record.replicated = true;
        bridge?.replicateInstance(record);
      }
    }
    onTreeChange?.();
    // Unparented runtime instances are configured by the script before they
    // are parented. Let the Parent assignment publish the final Part shape
    // to the World renderer instead of creating a default body first.
    if (parent?.Id) onChange?.(record);
    return instance;
  };

  return {
    records,
    proxies,
    workspace,
    localPlayer,
    fireTouch,
    createRuntimeInstance,
    serverPlayerProxy: proxies.get("runtime-local-player") || null,
    applyReplicatedProperty,
    applyReplicatedDestroy,
    applyReplicatedInstance
  };
}

function bridgeValueName(value, fallback = "") {
  if (typeof value === "string") return value;
  return String(value?.Name ?? value?.name ?? fallback);
}

function bridgeEntries(value) {
  if (value == null) return [];
  try {
    if (/^\[LuaReference ltable /.test(String(value))) {
      const keys = typeof value.keys === "function" ? value.keys() : [];
      return keys.map((key) => [key, value.get(key)]);
    }
  } catch {
    return [];
  }
  if (value instanceof Map) {
    return [...value.entries()].filter(([key]) => typeof key !== "symbol");
  }
  if (typeof value === "object") return Object.entries(value);
  return [];
}

function createTweenInfoApi(Mutable) {
  let api;
  api = createWatchedMutable(Mutable, {
    new: (...args) => {
      const values = args[0] === api ? args.slice(1) : args;
      const duration = Math.max(0, Number(values[0]) || 0);
      return createWatchedMutable(Mutable, {
        Time: duration,
        Duration: duration,
        EasingStyle: values[1] || "Quad",
        EasingDirection: values[2] || "Out",
        RepeatCount: Number.isFinite(Number(values[3])) ? Number(values[3]) : 0,
        Reverses: Boolean(values[4]),
        DelayTime: Math.max(0, Number(values[5]) || 0)
      });
    }
  });
  return api;
}

function easingValue(style, direction, progress) {
  const name = bridgeValueName(style, "Quad");
  const easingDirection = bridgeValueName(direction, "Out");
  const t = Math.max(0, Math.min(1, progress));
  const easeIn = (value) => {
    switch (name) {
      case "Linear": return value;
      case "Sine": return 1 - Math.cos(value * Math.PI * 0.5);
      case "Back": {
        const overshoot = 1.70158;
        return value * value * ((overshoot + 1) * value - overshoot);
      }
      case "Quad": return value * value;
      case "Cubic": return value * value * value;
      case "Quart": return value ** 4;
      case "Quint": return value ** 5;
      case "Exponential": return value === 0 ? 0 : 2 ** (10 * (value - 1));
      case "Circular": return 1 - Math.sqrt(Math.max(0, 1 - value * value));
      case "Elastic": {
        if (value === 0 || value === 1) return value;
        return -(2 ** (10 * (value - 1))) *
          Math.sin((value - 1.075) * (2 * Math.PI) / 0.3);
      }
      case "Bounce": {
        if (value < 1 / 2.75) return 7.5625 * value * value;
        if (value < 2 / 2.75) {
          const next = value - 1.5 / 2.75;
          return 7.5625 * next * next + 0.75;
        }
        if (value < 2.5 / 2.75) {
          const next = value - 2.25 / 2.75;
          return 7.5625 * next * next + 0.9375;
        }
        const next = value - 2.625 / 2.75;
        return 7.5625 * next * next + 0.984375;
      }
      default: return value * value;
    }
  };

  if (easingDirection === "In") return easeIn(t);
  if (easingDirection === "Out") return 1 - easeIn(1 - t);
  if (t < 0.5) return easeIn(t * 2) * 0.5;
  return 1 - easeIn((1 - t) * 2) * 0.5;
}

function createTweenService(Mutable, tree, execution, enumApi, onLog) {
  const activeTweens = new Set();
  const playbackStates = enumApi.PlaybackState;
  const getPlaybackState = (name) => playbackStates?.[name] || name;
  const numericProperties = new Set([
    "Transparency",
    "Health",
    "MaxHealth",
    "WalkSpeed",
    "JumpPower",
    "JumpHeight",
    "HipHeight"
  ]);
  const vectorProperties = new Set(["Position", "Size", "Rotation"]);
  const recordPropertyNames = {
    Transparency: "transparency",
    Health: "health",
    MaxHealth: "maxHealth",
    WalkSpeed: "walkSpeed",
    JumpPower: "jumpPower",
    JumpHeight: "jumpHeight",
    HipHeight: "hipHeight"
  };

  const resolveTarget = (instance) => {
    const id = instance?.Id ?? instance?.id;
    return id == null ? null : tree.proxies.get(String(id));
  };

  const readGoal = (key, value, record) => {
    const propertyName = String(key);
    if (propertyName === "CFrame") {
      return {
        propertyName: "Position",
        kind: "vector",
        from: readVector(record.position),
        to: readVector(value?.Position || value)
      };
    }
    if (vectorProperties.has(propertyName)) {
      const field = propertyName === "Position"
        ? record.position
        : propertyName === "Size"
          ? record.size
          : record.rotationEuler;
      return {
        propertyName,
        kind: "vector",
        from: readVector(field),
        to: readVector(value)
      };
    }
    if (propertyName === "Color") {
      return {
        propertyName,
        kind: "color",
        from: readColor(record.color),
        to: readColor(value)
      };
    }
    if (numericProperties.has(propertyName)) {
      const field = recordPropertyNames[propertyName];
      const from = Number(record[field]);
      const to = Number(value);
      if (!Number.isFinite(to)) return null;
      return {
        propertyName,
        kind: "number",
        from: Number.isFinite(from) ? from : 0,
        to
      };
    }
    return null;
  };

  const writeValue = (proxy, goal, progress) => {
    if (goal.kind === "number") {
      proxy[goal.propertyName] =
        goal.from + (goal.to - goal.from) * progress;
      return;
    }
    if (goal.kind === "vector") {
      const values = goal.from.map((value, index) =>
        value + (goal.to[index] - value) * progress
      );
      proxy[goal.propertyName] = makeVector(Mutable, values);
      return;
    }
    const color = goal.from.map((value, index) =>
      value + (goal.to[index] - value) * progress
    );
    proxy.Color = createWatchedMutable(Mutable, {
      R: color[0] / 255,
      G: color[1] / 255,
      B: color[2] / 255
    });
  };

  const create = (...args) => {
    const values = args[0] === service ? args.slice(1) : args;
    const [instance, info, goalTable] = values;
    const proxy = resolveTarget(instance);
    const record = proxy?.Id ? tree.records.get(String(proxy.Id)) : null;
    const goals = [];
    if (proxy && record) {
      bridgeEntries(goalTable).forEach(([key, value]) => {
        const goal = readGoal(key, value, record);
        if (goal) goals.push(goal);
        else onLog?.(
          "warn",
          `TweenService does not support property ${String(key)} on ${proxy.Name || "Instance"}`
        );
      });
    }

    let tween;
    const completed = createSignal(Mutable, execution);
    const duration = Math.max(0, Number(info?.Duration ?? info?.Time) || 0);
    const delayTime = Math.max(0, Number(info?.DelayTime) || 0);
    const repeatCount = Number.isFinite(Number(info?.RepeatCount))
      ? Number(info.RepeatCount)
      : 0;
    const reverses = Boolean(info?.Reverses);
    const easingStyle = info?.EasingStyle || "Quad";
    const easingDirection = info?.EasingDirection || "Out";
    let elapsed = 0;
    let paused = true;
    let finished = false;
    let playbackState = getPlaybackState("Begin");

    const setState = (name) => {
      playbackState = getPlaybackState(name);
      tween.PlaybackState = playbackState;
    };
    const finish = (name) => {
      if (finished) return;
      finished = true;
      paused = true;
      activeTweens.delete(tween);
      setState(name);
      void completed.Fire(playbackState);
    };
    const play = () => {
      if (finished) {
        elapsed = 0;
        finished = false;
      }
      paused = false;
      setState("Playing");
      activeTweens.add(tween);
    };
    const pause = () => {
      if (finished) return;
      paused = true;
      setState("Paused");
    };
    const cancel = () => {
      if (finished) return;
      finish("Cancelled");
    };

    tween = createWatchedMutable(Mutable, {
      PlaybackState: playbackState,
      Completed: completed,
      Play: play,
      Pause: pause,
      Cancel: cancel
    });

    tween.step = (deltaTime) => {
      if (paused || finished || !proxy || !record) return;
      elapsed += Math.max(0, Number(deltaTime) || 0);
      if (elapsed < delayTime) return;

      const localElapsed = elapsed - delayTime;
      if (duration <= 0) {
        goals.forEach((goal) => writeValue(proxy, goal, 1));
        finish("Completed");
        return;
      }
      const cycleDuration = Math.max(duration, 0.000001);
      const rawCycle = localElapsed / cycleDuration;
      const completedCycles = Math.floor(rawCycle);
      const atBoundary =
        completedCycles > 0 &&
        Math.abs(rawCycle - completedCycles) < 1e-8;
      const currentCycle = atBoundary ? completedCycles - 1 : completedCycles;
      const cycleProgress = atBoundary
        ? 1
        : Math.min(1, rawCycle - currentCycle);
      const isAtEnd = localElapsed >= duration;
      const directionProgress = reverses && currentCycle % 2 === 1
        ? 1 - cycleProgress
        : cycleProgress;
      const eased = easingValue(easingStyle, easingDirection, directionProgress);
      goals.forEach((goal) => writeValue(proxy, goal, eased));

      if (!isAtEnd) return;
      const hasMoreCycles = repeatCount < 0 || currentCycle < repeatCount;
      if (hasMoreCycles) {
        return;
      }
      goals.forEach((goal) => writeValue(
        proxy,
        goal,
        reverses && currentCycle % 2 === 1 ? 0 : 1
      ));
      finish("Completed");
    };

    return tween;
  };

  let service;
  service = createWatchedMutable(Mutable, { Create: create });
  const runtime = {
    service,
    step(deltaTime) {
      if (execution.cancelled) {
        activeTweens.forEach((tween) => tween.Cancel());
        return;
      }
      activeTweens.forEach((tween) => tween.step(deltaTime));
    }
  };
  return runtime;
}

function createGameApi(
  Mutable,
  tree,
  context = "server",
  onLog = null,
  {
    runService = null,
    services: additionalServices = {},
    signalExecution = null
  } = {}
) {
  const isServer = context === "server";
  const activeRunService = runService || createWatchedMutable(Mutable, {
    Heartbeat: createSignal(Mutable, signalExecution),
    RenderStepped: createSignal(Mutable, signalExecution),
    Stepped: createSignal(Mutable, signalExecution)
  });
  const players = createWatchedMutable(Mutable, {
    LocalPlayer: isServer ? null : tree.localPlayer
  });
  const service = (id, fallback = {}) =>
    tree.proxies.get(id) || createWatchedMutable(Mutable, fallback);
  const services = {
    Workspace: tree.workspace,
    Players: players,
    RunService: activeRunService,
    ReplicatedFirst: service("replicated-first"),
    ReplicatedStorage: service("replicated-storage"),
    ServerStorage: isServer ? service("server-storage") : undefined,
    ServerScriptService: isServer ? service("server-script-service") : undefined,
    StarterPlayer: service("starter-player"),
    StarterGui: createWatchedMutable(Mutable, {})
  };
  Object.assign(services, additionalServices);
  const game = {
    Workspace: tree.workspace,
    Players: services.Players,
    RunService: services.RunService,
    ReplicatedFirst: services.ReplicatedFirst,
    ReplicatedStorage: services.ReplicatedStorage,
    ServerStorage: services.ServerStorage,
    ServerScriptService: services.ServerScriptService,
    StarterPlayer: services.StarterPlayer,
    GetService: (...args) => {
      const name = String(lastArgument(args, ""));
      if (!isServer && (name === "ServerStorage" || name === "ServerScriptService")) {
        onLog?.("error", `${name} is not a valid Service or cannot be accessed from a LocalScript`);
        return null;
      }
      return services[name] || null;
    }
  };
  return { game, runService: activeRunService };
}

export async function runLuauSources(
  scripts,
  parts,
  {
    onLog,
    onChange,
    onTouchReady,
    onStepReady,
    instances = [],
    brickColors = [],
    playerRuntime = null,
    playtestGeneration = null,
    runtimeGeneration = null
  } = {}
) {
  const hasGeneration = Number.isInteger(playtestGeneration);
  const hasRuntimeGeneration = Number.isInteger(runtimeGeneration);
  const isRuntimeGenerationCurrent = () => (
    !hasRuntimeGeneration ||
    window.__publishedGameGeneration === runtimeGeneration
  );
  const isPlaytestGenerationCurrent = () => (
    !hasGeneration ||
    (
      window.__studioPlaytestActive === true &&
      window.__studioPlaytestGeneration === playtestGeneration
    )
  );
  if (
    !isPlaytestGenerationCurrent() ||
    !isRuntimeGenerationCurrent()
  ) {
    return [];
  }

  await (window.__luauTeardownPromise || Promise.resolve());
  const previousRun = window.__activeLuauRun;
  const previousStates = Array.isArray(window.__activeLuauStates)
    ? window.__activeLuauStates
    : [];
  previousRun?.cancel?.();
  const execution = createExecutionContext();
  execution.playtestGeneration = hasGeneration ? playtestGeneration : null;
  execution.runtimeGeneration = hasRuntimeGeneration ? runtimeGeneration : null;
  window.__activeLuauRun = execution;
  window.__activeLuauStates = [];
  // luau-web can still have a bridge transaction in flight after a script
  // callback returns. Keep the old states alive until the new generation has
  // been allocated, then tear them down after the bridge has gone idle.
  if (previousStates.length > 0) {
    window.__luauTeardownPromise = destroyLuauStatesAfter(
      previousStates,
      previousRun?.waitForCallbacks
    );
  }
  const { LuauState, Mutable } = await getRuntime();
  if (
    execution.cancelled ||
    !isPlaytestGenerationCurrent() ||
    !isRuntimeGenerationCurrent()
  ) {
    return [];
  }
  const brickColorEntries = await loadBrickColorEntries(brickColors);
  if (
    execution.cancelled ||
    !isPlaytestGenerationCurrent() ||
    !isRuntimeGenerationCurrent()
  ) {
    return [];
  }
  const output = [];
  const emitLog = (level, values, script = null) => {
    if (execution.cancelled || !isPlaytestGenerationCurrent() || !isRuntimeGenerationCurrent()) {
      return;
    }
    const entry = {
      level,
      text: values.map(formatValue).join("\t"),
      scriptName: String(script?.name || script?.scriptType || "Runtime"),
      timestamp: Date.now()
    };
    output.push(entry);
    onLog?.(entry);
  };
  const log = (level, ...values) => emitLog(level, values);
  const logForScript = (script, level, ...values) => emitLog(level, values, script);

  const bridge = new ReplicationBridge(Mutable);
  bridge.onLog = (level, text) => log(level, text);

  let serverTree = null;
  let clientTree = null;
  const publishRuntimeExplorer = () => {
    if (
      execution.cancelled ||
      !isPlaytestGenerationCurrent() ||
      !isRuntimeGenerationCurrent()
    ) {
      return;
    }
    if (!serverTree || !clientTree) return;
    const mergeRuntimeRecords = (liveRecords, seededRecords) => {
      const records = new Map(
        (Array.isArray(seededRecords) ? seededRecords : [])
          .filter((record) => record?.id)
          .map((record) => [String(record.id), record])
      );
      (Array.isArray(liveRecords) ? liveRecords : []).forEach((record) => {
        if (record?.id) records.set(String(record.id), record);
      });
      return [...records.values()];
    };
    const seededExplorer = window.__studioRuntimeExplorerSeed || {};
    window.__studioRuntimeExplorer = {
      server: mergeRuntimeRecords(
        [...serverTree.records.values()].map((record) => ({
          ...record,
          __runtime: true
        })),
        seededExplorer.server
      ),
      client: mergeRuntimeRecords(
        [...clientTree.records.values()].map((record) => ({
          ...record,
          __runtime: true
        })),
        seededExplorer.client
      )
    };
    window.dispatchEvent(new CustomEvent("luau:explorer-changed"));
  };

  serverTree = createRuntimeTree(
    Mutable,
    cloneRuntimeRecords(parts),
    scripts,
    cloneRuntimeRecords(instances),
    (...args) => {
      if (!execution.cancelled && isPlaytestGenerationCurrent() && isRuntimeGenerationCurrent()) {
        onChange?.(...args);
      }
    },
    playerRuntime,
    "server",
    bridge,
    log,
    publishRuntimeExplorer,
    brickColorEntries,
    execution
  );

  clientTree = createRuntimeTree(
    Mutable,
    cloneRuntimeRecords(parts),
    scripts,
    cloneRuntimeRecords(instances),
    (...args) => {
      if (!execution.cancelled && isPlaytestGenerationCurrent() && isRuntimeGenerationCurrent()) {
        onChange?.(...args);
      }
    },
    playerRuntime,
    "client",
    bridge,
    log,
    publishRuntimeExplorer,
    brickColorEntries,
    execution
  );

  bridge.serverTree = serverTree;
  bridge.clientTree = clientTree;
  publishRuntimeExplorer();
  onTouchReady?.((partId, otherInstanceId, began) => {
    if (execution.cancelled || !isPlaytestGenerationCurrent() || !isRuntimeGenerationCurrent()) return;
    serverTree.fireTouch(partId, otherInstanceId, began);
    clientTree.fireTouch(partId, otherInstanceId, began);
  });

  const { runService: serverRunService } = createGameApi(
    Mutable,
    serverTree,
    "server",
    log,
    { signalExecution: execution }
  );
  const { runService: clientRunService } = createGameApi(
    Mutable,
    clientTree,
    "client",
    log,
    { signalExecution: execution }
  );

  const createVector3Api = () => createWatchedMutable(Mutable, {
    new: (...args) => {
      const values = args.length === 4 ? args.slice(1) : args;
      return makeVector(Mutable, values);
    },
    zero: makeVector(Mutable, [0, 0, 0]),
    one: makeVector(Mutable, [1, 1, 1]),
    xAxis: makeVector(Mutable, [1, 0, 0]),
    yAxis: makeVector(Mutable, [0, 1, 0]),
    zAxis: makeVector(Mutable, [0, 0, 1])
  });

  const createCFrameApi = () => createWatchedMutable(Mutable, {
    new: (...args) => {
      const values = args.length === 4 ? args.slice(1) : args;
      const position = values.length === 1 && values[0]?.X
        ? makeVector(Mutable, readVector(values[0]))
        : makeVector(Mutable, values);
      return createWatchedMutable(Mutable, { Position: position });
    },
    identity: createWatchedMutable(Mutable, { Position: makeVector(Mutable, [0, 0, 0]) })
  });

  const createColor3Api = () => createWatchedMutable(Mutable, {
    fromRGB: (...args) => {
      const values = args.length === 4 ? args.slice(1) : args;
      return createWatchedMutable(Mutable, {
        R: (Number(values[0]) || 0) / 255,
        G: (Number(values[1]) || 0) / 255,
        B: (Number(values[2]) || 0) / 255
      });
    },
    new: (...args) => {
      const values = args.length === 4 ? args.slice(1) : args;
      return createWatchedMutable(Mutable, {
        R: Number(values[0]) || 0,
        G: Number(values[1]) || 0,
        B: Number(values[2]) || 0
      });
    }
  });

  const allScripts = Array.isArray(scripts) ? scripts : [];

  const isServerExecutionScript = (s) => {
    const type = s?.scriptType || s?.className || "Script";
    if (type !== "Script") return false;
    const parentId = s?.parentId || "workspace";
    // In Roblox, Server Scripts execute in Workspace and ServerScriptService
    if (["server-storage", "replicated-storage", "starter-player", "starter-player-scripts", "starter-character-scripts"].includes(parentId)) {
      return false;
    }
    return true;
  };

  const isClientExecutionScript = (s) => {
    const type = s?.scriptType || s?.className || "Script";
    if (type !== "LocalScript") return false;
    const parentId = s?.parentId || "workspace";
    // LocalScripts do not execute in ServerScriptService or ServerStorage
    if (["server-script-service", "server-storage"].includes(parentId)) {
      return false;
    }
    return true;
  };

  const serverScripts = allScripts.filter(isServerExecutionScript);
  const clientScripts = allScripts.filter(isClientExecutionScript);

  const activeStates = [];
  const tweenRuntimes = new Set();
  // Register the frame callback only after both RunService objects exist.
  // World normally stores this callback for later, but registering it here
  // also keeps the runtime safe for embedders that invoke their readiness
  // callback immediately.
  onStepReady?.((deltaTime) => {
    if (execution.cancelled || !isPlaytestGenerationCurrent() || !isRuntimeGenerationCurrent()) return;
    const elapsed = Math.max(0, Number(deltaTime) || 0);
    tweenRuntimes.forEach((runtime) => runtime.step(elapsed));
    void serverRunService.Heartbeat.Fire(elapsed);
    void serverRunService.Stepped.Fire(elapsed);
    void clientRunService.Heartbeat.Fire(elapsed);
    void clientRunService.Stepped.Fire(elapsed);
    void clientRunService.RenderStepped.Fire(elapsed);
  });
  if (execution.cancelled || !isPlaytestGenerationCurrent() || !isRuntimeGenerationCurrent()) {
    destroyLuauStates(activeStates);
    return output;
  }
  window.__activeLuauStates = activeStates;

  const createTaskApi = () => createWatchedMutable(Mutable, {
    wait: execution.wait,
    spawn: (...args) => {
      const callback = lastArgument(args);
      return execution.schedule(callback, 0);
    },
    delay: (...args) => {
      const values = [...args];
      const callback = values.pop();
      const seconds = values.pop() || 0;
      return execution.schedule(callback, seconds);
    }
  });

  const createSharedScriptState = async ({
    tree,
    context,
    runService,
    createInstance
  }) => {
    const enumApi = createEnumApi(Mutable);
    const tweenRuntime = createTweenService(Mutable, tree, execution, enumApi, log);
    tweenRuntimes.add(tweenRuntime);
    const { game } = createGameApi(
      Mutable,
      tree,
      context,
      log,
      {
        runService,
        services: { TweenService: tweenRuntime.service },
        signalExecution: execution
      }
    );
    const state = await createLuauStateWithRetry(LuauState, {
      workspace: tree.workspace,
      game,
      task: createTaskApi(),
      Vector3: createVector3Api(),
      CFrame: createCFrameApi(),
      Color3: createColor3Api(),
      BrickColor: createBrickColorApi(Mutable, brickColorEntries),
      Enum: enumApi,
      TweenInfo: createTweenInfoApi(Mutable),
      TweenService: tweenRuntime.service,
      Instance: (() => {
        let instanceApi;
        instanceApi = createWatchedMutable(Mutable, {
          new: (...args) => {
            const values = args[0] === instanceApi ? args.slice(1) : args;
            return createInstance(
              String(values[0] || "Folder"),
              values[1] || null
            );
          }
        });
        return instanceApi;
      })(),
      __printForScript: () => {},
      __warnForScript: () => {},
      wait: execution.wait,
      typeof: (value) => typeof value
    }, execution);
    return state;
  };

  const runScriptsInSharedState = async (scriptList, tree, context, runService) => {
    if (scriptList.length === 0) return;
    for (const script of scriptList) {
      if (execution.cancelled || !isPlaytestGenerationCurrent() || !isRuntimeGenerationCurrent()) {
        break;
      }
      if (!script?.source?.trim()) continue;
      const scriptProxy = tree.proxies.get(String(script.id));
      if (!scriptProxy) {
        logForScript(script, "error", "Script parent is not available in this runtime");
        continue;
      }

      // Luau states cannot safely execute multiple chunks concurrently on the
      // same WASM bridge. Give every Script its own state so yielding,
      // callbacks, globals, and LuaReference handles cannot collide with the
      // next script.
      let state;
      try {
        state = await createSharedScriptState({
          tree,
          context,
          runService,
          createInstance: (className, parent) =>
            tree.createRuntimeInstance(className, parent)
        });
        if (
          execution.cancelled ||
          !isPlaytestGenerationCurrent() ||
          !isRuntimeGenerationCurrent()
        ) {
          state?.destroy?.();
          break;
        }
        activeStates.push(state);

        const printForScript = (...values) =>
          logForScript(script, "print", ...values);
        const warnForScript = (...values) =>
          logForScript(script, "warn", ...values);
        const source = [
          "local script, print, warn = ...",
          normalizeBridgeMethods(script.source)
        ].join("\n");
        const chunk = state.loadstring(
          source,
          String(script.name || script.scriptType || "Script"),
          true
        );
        if (typeof chunk !== "function") throw new Error(String(chunk));
        void (async () => {
          try {
            await chunk(scriptProxy, printForScript, warnForScript);
          } catch (error) {
            if (error?.code === "LUAU_EXECUTION_CANCELLED") return;
            logForScript(script, "error", error?.message || error);
          }
        })();
      } catch (error) {
        logForScript(script, "error", error?.message || error);
      }
    }
  };

  // Keep one VM state per script. Scripts still share the same instance tree
  // and event bridge, but their Luau execution and LuaReference handles stay
  // isolated from one another.
  await runScriptsInSharedState(
    serverScripts,
    serverTree,
    "server",
    serverRunService
  );
  await runScriptsInSharedState(
    clientScripts,
    clientTree,
    "client",
    clientRunService
  );

  return output;
}
