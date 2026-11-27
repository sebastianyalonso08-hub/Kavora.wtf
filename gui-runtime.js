// KAVORA GUI support: StarterGui class definitions, property editing helpers
// and a DOM renderer used by the Studio viewport, playtests and published games.
// GUI properties live in a nested `gui` object on each studio instance so they
// never collide with part/model properties.

const svgIcon = (body) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">${body}</svg>`
  )}`;

const ICON_BODIES = {
  StarterGui: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="#fff" stroke="#2f6fb0"/><rect x="1.5" y="2.5" width="13" height="3" fill="#2f6fb0"/><path d="M8 7.2l1 2 2.2.3-1.6 1.5.4 2.2L8 12.2 6 13.2l.4-2.2L4.8 9.5 7 9.2z" fill="#f2b632"/>',
  ScreenGui: '<rect x="1.5" y="2.5" width="13" height="9" rx="1" fill="#e8f2fb" stroke="#2f6fb0"/><rect x="5" y="12.5" width="6" height="1.5" fill="#2f6fb0"/><rect x="4" y="5" width="5" height="3" fill="#2f6fb0"/>',
  Frame: '<rect x="2.5" y="3.5" width="11" height="9" fill="#fff" stroke="#2f6fb0"/>',
  ScrollingFrame: '<rect x="2.5" y="2.5" width="9" height="11" fill="#fff" stroke="#2f6fb0"/><rect x="12" y="3" width="2" height="6" fill="#2f6fb0"/>',
  TextLabel: '<rect x="1.5" y="3.5" width="13" height="9" fill="#fff" stroke="#2f6fb0"/><path d="M5 6h6M8 6v5" stroke="#1b2a35" stroke-width="1.6" fill="none"/>',
  TextButton: '<rect x="1.5" y="3.5" width="13" height="9" rx="2" fill="#dfe9f5" stroke="#2f6fb0"/><path d="M5 6h6M8 6v5" stroke="#1b2a35" stroke-width="1.6" fill="none"/>',
  TextBox: '<rect x="1.5" y="3.5" width="13" height="9" fill="#fff" stroke="#2f6fb0"/><path d="M4 6v4M6.5 7h5M6.5 9h3" stroke="#1b2a35" stroke-width="1.2" fill="none"/>',
  ImageLabel: '<rect x="1.5" y="2.5" width="13" height="11" fill="#fff" stroke="#2f6fb0"/><path d="M2 13l4-5 3 3 2-2 3 4z" fill="#3c9a4a"/><circle cx="11" cy="5.5" r="1.4" fill="#f2b632"/>',
  ImageButton: '<rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="#dfe9f5" stroke="#2f6fb0"/><path d="M2.5 13l3.5-4 3 2.5 2-2 3 3.5z" fill="#3c9a4a"/><circle cx="11" cy="5.5" r="1.4" fill="#f2b632"/>',
  UICorner: '<path d="M2 14V8a6 6 0 0 1 6-6h6" fill="none" stroke="#2f6fb0" stroke-width="2"/>',
  UIListLayout: '<rect x="2.5" y="2.5" width="11" height="3" fill="#fff" stroke="#2f6fb0"/><rect x="2.5" y="6.5" width="11" height="3" fill="#fff" stroke="#2f6fb0"/><rect x="2.5" y="10.5" width="11" height="3" fill="#fff" stroke="#2f6fb0"/>'
};

export const GUI_ICONS = Object.fromEntries(
  Object.entries(ICON_BODIES).map(([name, body]) => [name, svgIcon(body)])
);

export const FONT_STACKS = {
  SourceSans: '"Source Sans Pro", "Segoe UI", sans-serif',
  SourceSansBold: '"Source Sans Pro", "Segoe UI", sans-serif',
  SourceSansLight: '"Source Sans Pro", "Segoe UI", sans-serif',
  Arial: "Arial, Helvetica, sans-serif",
  ArialBold: "Arial, Helvetica, sans-serif",
  Legacy: "Arial, Helvetica, sans-serif",
  Gotham: '"Montserrat", "Segoe UI", Arial, sans-serif',
  GothamBold: '"Montserrat", "Segoe UI", Arial, sans-serif',
  Code: '"Courier New", Courier, monospace',
  Cartoon: '"Comic Sans MS", "Comic Neue", cursive',
  Antique: "Georgia, serif",
  Fantasy: "Impact, fantasy",
  Highway: '"Arial Narrow", Arial, sans-serif'
};
const BOLD_FONTS = new Set(["SourceSansBold", "ArialBold", "GothamBold"]);
const LIGHT_FONTS = new Set(["SourceSansLight"]);

const GUI_BASE = {
  position: [0, 0, 0, 0],
  size: [0, 100, 0, 100],
  anchorPoint: [0, 0],
  backgroundColor: [255, 255, 255],
  backgroundTransparency: 0,
  borderColor: [27, 42, 53],
  borderSizePixel: 1,
  visible: true,
  zIndex: 1,
  rotation: 0,
  clipsDescendants: false
};
const GUI_TEXT = {
  text: "",
  textColor: [27, 42, 53],
  textSize: 14,
  textTransparency: 0,
  font: "SourceSans",
  textXAlignment: "Center",
  textYAlignment: "Center",
  textWrapped: false
};
const GUI_IMAGE = {
  image: "",
  imageColor: [255, 255, 255],
  imageTransparency: 0,
  scaleType: "Stretch"
};

const GUI_DEFAULTS = {
  ScreenGui: { enabled: true, resetOnSpawn: true, displayOrder: 0, ignoreGuiInset: false },
  Frame: { ...GUI_BASE },
  ScrollingFrame: { ...GUI_BASE, canvasSize: [0, 0, 0, 500], scrollBarThickness: 12 },
  TextLabel: { ...GUI_BASE, ...GUI_TEXT, size: [0, 200, 0, 50], text: "Label" },
  TextButton: { ...GUI_BASE, ...GUI_TEXT, size: [0, 200, 0, 50], text: "Button", autoButtonColor: true },
  TextBox: {
    ...GUI_BASE, ...GUI_TEXT, size: [0, 200, 0, 50],
    placeholderText: "", clearTextOnFocus: true, textXAlignment: "Left"
  },
  ImageLabel: { ...GUI_BASE, ...GUI_IMAGE },
  ImageButton: { ...GUI_BASE, ...GUI_IMAGE, autoButtonColor: true },
  UICorner: { cornerRadius: [0, 8] },
  UIListLayout: { fillDirection: "Vertical", padding: [0, 0], horizontalAlignment: "Left", verticalAlignment: "Top" }
};

export const GUI_CLASS_NAMES = new Set(Object.keys(GUI_DEFAULTS));
export const GUI_OBJECT_CLASS_NAMES = new Set([
  "Frame", "ScrollingFrame", "TextLabel", "TextButton", "TextBox", "ImageLabel", "ImageButton"
]);
export const GUI_ROOT_ID = "starter-gui";

export const GUI_INSERTABLE_TYPES = [
  "ScreenGui", "Frame", "ScrollingFrame", "TextLabel", "TextButton", "TextBox",
  "ImageLabel", "ImageButton", "UICorner", "UIListLayout"
].map((className) => ({ className, label: className, icon: GUI_ICONS[className] }));

export function isGuiClassName(className) {
  return GUI_CLASS_NAMES.has(String(className));
}

export function defaultGui(className) {
  const defaults = GUI_DEFAULTS[className];
  return defaults ? cloneGui(defaults) : undefined;
}

export function cloneGui(gui) {
  if (!gui || typeof gui !== "object") return undefined;
  return Object.fromEntries(
    Object.entries(gui).map(([key, value]) => [key, Array.isArray(value) ? [...value] : value])
  );
}

// ---- property specs -------------------------------------------------------

const ALIGN_X = ["Left", "Center", "Right"];
const ALIGN_Y = ["Top", "Center", "Bottom"];
const SCALE_TYPES = ["Stretch", "Fit", "Crop", "Tile"];

const baseRows = [
  ["Position", "position", "udim2"],
  ["Size", "size", "udim2"],
  ["AnchorPoint", "anchorPoint", "vector2"],
  ["Rotation", "rotation", "number", { min: -3600, max: 3600, step: 1 }],
  ["BackgroundColor3", "backgroundColor", "color"],
  ["BackgroundTransparency", "backgroundTransparency", "number", { min: 0, max: 1, step: 0.05 }],
  ["BorderColor3", "borderColor", "color"],
  ["BorderSizePixel", "borderSizePixel", "number", { min: 0, max: 100, step: 1 }],
  ["ClipsDescendants", "clipsDescendants", "boolean"],
  ["Visible", "visible", "boolean"],
  ["ZIndex", "zIndex", "number", { min: -100, max: 1000, step: 1 }]
];
const textRows = [
  ["Text", "text", "text"],
  ["TextColor3", "textColor", "color"],
  ["TextSize", "textSize", "number", { min: 1, max: 200, step: 1 }],
  ["TextTransparency", "textTransparency", "number", { min: 0, max: 1, step: 0.05 }],
  ["Font", "font", "select", { options: Object.keys(FONT_STACKS) }],
  ["TextXAlignment", "textXAlignment", "select", { options: ALIGN_X }],
  ["TextYAlignment", "textYAlignment", "select", { options: ALIGN_Y }],
  ["TextWrapped", "textWrapped", "boolean"]
];
const imageRows = [
  ["Image", "image", "text"],
  ["ImageColor3", "imageColor", "color"],
  ["ImageTransparency", "imageTransparency", "number", { min: 0, max: 1, step: 0.05 }],
  ["ScaleType", "scaleType", "select", { options: SCALE_TYPES }]
];

const ROWS_BY_CLASS = {
  ScreenGui: [
    ["Enabled", "enabled", "boolean"],
    ["ResetOnSpawn", "resetOnSpawn", "boolean"],
    ["DisplayOrder", "displayOrder", "number", { min: -1000, max: 1000, step: 1 }],
    ["IgnoreGuiInset", "ignoreGuiInset", "boolean"]
  ],
  Frame: [...baseRows],
  ScrollingFrame: [
    ...baseRows,
    ["CanvasSize", "canvasSize", "udim2"],
    ["ScrollBarThickness", "scrollBarThickness", "number", { min: 0, max: 100, step: 1 }]
  ],
  TextLabel: [...baseRows, ...textRows],
  TextButton: [...baseRows, ...textRows, ["AutoButtonColor", "autoButtonColor", "boolean"]],
  TextBox: [
    ...baseRows, ...textRows,
    ["PlaceholderText", "placeholderText", "text"],
    ["ClearTextOnFocus", "clearTextOnFocus", "boolean"]
  ],
  ImageLabel: [...baseRows, ...imageRows],
  ImageButton: [...baseRows, ...imageRows, ["AutoButtonColor", "autoButtonColor", "boolean"]],
  UICorner: [["CornerRadius", "cornerRadius", "udim"]],
  UIListLayout: [
    ["FillDirection", "fillDirection", "select", { options: ["Vertical", "Horizontal"] }],
    ["Padding", "padding", "udim"],
    ["HorizontalAlignment", "horizontalAlignment", "select", { options: ["Left", "Center", "Right"] }],
    ["VerticalAlignment", "verticalAlignment", "select", { options: ["Top", "Center", "Bottom"] }]
  ]
};

export function getGuiPropertyRows(className) {
  return (ROWS_BY_CLASS[className] || []).map(([label, key, type, options = {}]) => ({
    label, key, type, ...options
  }));
}

const numbersIn = (value) =>
  String(value ?? "").match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)?.map(Number) || [];

export function parseGuiTuple(value, length) {
  const source = Array.isArray(value) ? value.map(Number) : numbersIn(value);
  if (source.length !== length || source.some((entry) => !Number.isFinite(entry))) return null;
  return source;
}

const trimNumber = (value) => String(Math.round(Number(value) * 10000) / 10000);
export function formatGuiTuple(type, value) {
  const list = Array.isArray(value) ? value : [];
  if (type === "udim2") {
    return `{${trimNumber(list[0] ?? 0)}, ${trimNumber(list[1] ?? 0)}}, {${trimNumber(list[2] ?? 0)}, ${trimNumber(list[3] ?? 0)}}`;
  }
  if (type === "udim") return `${trimNumber(list[0] ?? 0)}, ${trimNumber(list[1] ?? 0)}`;
  return `${trimNumber(list[0] ?? 0)}, ${trimNumber(list[1] ?? 0)}`;
}

// Validates and stores a property. Returns false when the value is rejected.
export function setGuiProperty(instance, key, value) {
  if (!instance || !isGuiClassName(instance.className)) return false;
  const spec = getGuiPropertyRows(instance.className).find((row) => row.key === key);
  if (!spec) return false;
  let next;
  if (spec.type === "number") {
    next = Number(value);
    if (!Number.isFinite(next)) return false;
    if (spec.min !== undefined) next = Math.max(spec.min, next);
    if (spec.max !== undefined) next = Math.min(spec.max, next);
  } else if (spec.type === "boolean") {
    next = Boolean(value);
  } else if (spec.type === "text") {
    next = String(value ?? "").slice(0, spec.key === "image" ? 500 : 2000);
  } else if (spec.type === "select") {
    next = String(value ?? "");
    if (!spec.options.includes(next)) return false;
  } else if (spec.type === "color") {
    next = parseGuiTuple(value, 3);
    if (!next) return false;
    next = next.map((channel) => Math.max(0, Math.min(255, Math.round(channel))));
  } else if (spec.type === "udim2") {
    next = parseGuiTuple(value, 4);
    if (!next) return false;
  } else if (spec.type === "vector2") {
    next = parseGuiTuple(value, 2);
    if (!next) return false;
  } else if (spec.type === "udim") {
    next = parseGuiTuple(value, 2);
    if (!next) return false;
  } else {
    return false;
  }
  instance.gui = { ...(instance.gui || defaultGui(instance.className)), [key]: next };
  return true;
}

// Rebuilds a clean gui object from untrusted saved data.
export function normalizeGui(className, saved) {
  const defaults = defaultGui(className);
  if (!defaults) return undefined;
  const result = cloneGui(defaults);
  if (!saved || typeof saved !== "object") return result;
  const probe = { className, gui: result };
  getGuiPropertyRows(className).forEach(({ key }) => {
    if (saved[key] === undefined) return;
    const before = probe.gui;
    if (!setGuiProperty(probe, key, saved[key])) probe.gui = before;
  });
  return probe.gui;
}

// ---- rendering ------------------------------------------------------------

const rgb = (color) => `rgb(${(color || [0, 0, 0]).slice(0, 3).map((c) => Math.round(Number(c) || 0)).join(", ")})`;
const px = (value) => `${Number(value) || 0}px`;
const calcSize = (scale, offset) => `calc(${(Number(scale) || 0) * 100}% + ${px(offset)})`;

function imageSourceIsSafe(source) {
  return /^(https?:\/\/|\/|data:image\/(png|jpeg|gif|webp);)/i.test(source);
}

function applyGuiBoxStyle(element, gui, className, childrenOf) {
  const style = element.style;
  style.position = "absolute";
  style.boxSizing = "border-box";
  style.left = calcSize(gui.position[0], gui.position[1]);
  style.top = calcSize(gui.position[2], gui.position[3]);
  style.width = calcSize(gui.size[0], gui.size[1]);
  style.height = calcSize(gui.size[2], gui.size[3]);
  const [ax, ay] = gui.anchorPoint;
  style.transformOrigin = `${ax * 100}% ${ay * 100}%`;
  style.transform = `translate(${-ax * 100}%, ${-ay * 100}%)${gui.rotation ? ` rotate(${gui.rotation}deg)` : ""}`;
  style.zIndex = String(Math.round(gui.zIndex));
  style.display = gui.visible ? "" : "none";
  const alpha = 1 - Math.max(0, Math.min(1, gui.backgroundTransparency));
  const [r, g, b] = gui.backgroundColor;
  style.backgroundColor = `rgba(${r}, ${g}, ${b}, ${alpha})`;
  if (gui.borderSizePixel > 0) {
    style.border = `${gui.borderSizePixel}px solid ${rgb(gui.borderColor)}`;
  } else {
    style.border = "0";
  }
  style.overflow = gui.clipsDescendants || className === "ScrollingFrame" ? "hidden" : "visible";

  const modifiers = childrenOf.filter((child) => !GUI_OBJECT_CLASS_NAMES.has(child.className));
  const corner = modifiers.find((child) => child.className === "UICorner");
  if (corner?.gui) {
    const [scale, offset] = corner.gui.cornerRadius;
    style.borderRadius = `calc(${(Number(scale) || 0) * 100}% + ${px(offset)})`;
  }
}

function applyTextStyle(content, gui) {
  const style = content.style;
  style.position = "absolute";
  style.inset = "0";
  style.display = "flex";
  style.boxSizing = "border-box";
  style.padding = "0 4px";
  style.color = rgb(gui.textColor);
  style.opacity = String(1 - Math.max(0, Math.min(1, gui.textTransparency)));
  style.fontFamily = FONT_STACKS[gui.font] || FONT_STACKS.SourceSans;
  style.fontSize = `${Math.max(1, Number(gui.textSize) || 14)}px`;
  style.fontWeight = BOLD_FONTS.has(gui.font) ? "700" : LIGHT_FONTS.has(gui.font) ? "300" : "400";
  style.lineHeight = "1.15";
  style.whiteSpace = gui.textWrapped ? "pre-wrap" : "pre";
  style.overflow = "hidden";
  style.wordBreak = gui.textWrapped ? "break-word" : "normal";
  style.justifyContent = { Left: "flex-start", Center: "center", Right: "flex-end" }[gui.textXAlignment] || "center";
  style.alignItems = { Top: "flex-start", Center: "center", Bottom: "flex-end" }[gui.textYAlignment] || "center";
  style.textAlign = gui.textXAlignment.toLowerCase();
  style.pointerEvents = "none";
}

function buildGuiObject(node, childrenByParent, options) {
  const { className, gui } = node;
  const children = childrenByParent.get(String(node.id)) || [];
  const element = document.createElement("div");
  element.className = `kv-gui kv-${className.toLowerCase()}`;
  element.dataset.guiId = String(node.id);
  element.dataset.guiName = String(node.name || className);
  applyGuiBoxStyle(element, gui, className, children);

  const isButton = className === "TextButton" || className === "ImageButton";
  const interactive = Boolean(options.interactive);
  element.style.pointerEvents = interactive && (isButton || className === "TextBox" || className === "ScrollingFrame")
    ? "auto"
    : "none";

  if (className === "ImageLabel" || className === "ImageButton") {
    if (gui.image && imageSourceIsSafe(gui.image)) {
      const image = document.createElement("img");
      image.alt = "";
      image.draggable = false;
      image.src = gui.image;
      Object.assign(image.style, {
        position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none",
        objectFit: { Stretch: "fill", Fit: "contain", Crop: "cover", Tile: "none" }[gui.scaleType] || "fill",
        opacity: String(1 - Math.max(0, Math.min(1, gui.imageTransparency)))
      });
      element.append(image);
    }
  }

  if (className === "TextLabel" || className === "TextButton") {
    const content = document.createElement("div");
    content.className = "kv-text";
    content.textContent = gui.text;
    applyTextStyle(content, gui);
    element.append(content);
  }

  if (className === "TextBox") {
    if (interactive) {
      const input = gui.textWrapped ? document.createElement("textarea") : document.createElement("input");
      if (!gui.textWrapped) input.type = "text";
      input.value = gui.text;
      input.placeholder = gui.placeholderText;
      input.className = "kv-textbox-input";
      applyTextStyle(input, gui);
      Object.assign(input.style, {
        pointerEvents: "auto", border: "0", outline: "none", background: "transparent",
        resize: "none", width: "100%", height: "100%", font: "inherit", margin: "0"
      });
      input.style.fontFamily = FONT_STACKS[gui.font] || FONT_STACKS.SourceSans;
      input.style.fontSize = `${Math.max(1, Number(gui.textSize) || 14)}px`;
      input.style.color = rgb(gui.textColor);
      if (gui.clearTextOnFocus) input.addEventListener("focus", () => { input.value = ""; });
      input.addEventListener("keydown", (event) => event.stopPropagation());
      input.addEventListener("keyup", (event) => event.stopPropagation());
      element.append(input);
    } else {
      const content = document.createElement("div");
      content.className = "kv-text";
      content.textContent = gui.text || gui.placeholderText;
      applyTextStyle(content, gui);
      if (!gui.text) content.style.opacity = "0.5";
      element.append(content);
    }
  }

  if (isButton && interactive) {
    element.style.cursor = "pointer";
    element.setAttribute("role", "button");
    if (gui.autoButtonColor) {
      element.addEventListener("pointerenter", () => { element.style.filter = "brightness(0.9)"; });
      element.addEventListener("pointerleave", () => { element.style.filter = ""; });
      element.addEventListener("pointerdown", () => { element.style.filter = "brightness(0.78)"; });
      element.addEventListener("pointerup", () => { element.style.filter = "brightness(0.9)"; });
    }
    element.addEventListener("click", () => {
      window.dispatchEvent(new CustomEvent("kavora:gui-click", {
        detail: { id: String(node.id), name: String(node.name || className), className }
      }));
    });
  }

  const layout = children.find((child) => child.className === "UIListLayout");
  const guiChildren = children.filter((child) => GUI_OBJECT_CLASS_NAMES.has(child.className));
  let host = element;
  if (className === "ScrollingFrame") {
    element.style.overflow = "auto";
    host = document.createElement("div");
    host.style.position = "relative";
    host.style.width = calcSize(gui.canvasSize[0], gui.canvasSize[1]);
    host.style.minHeight = calcSize(gui.canvasSize[2], gui.canvasSize[3]);
    host.style.height = host.style.minHeight;
    element.append(host);
  }
  if (layout?.gui) {
    const horizontal = layout.gui.fillDirection === "Horizontal";
    Object.assign(host.style, {
      display: "flex",
      flexDirection: horizontal ? "row" : "column",
      gap: calcSize(layout.gui.padding[0], layout.gui.padding[1]),
      alignItems: horizontal
        ? { Top: "flex-start", Center: "center", Bottom: "flex-end" }[layout.gui.verticalAlignment]
        : { Left: "flex-start", Center: "center", Right: "flex-end" }[layout.gui.horizontalAlignment],
      justifyContent: horizontal
        ? { Left: "flex-start", Center: "center", Right: "flex-end" }[layout.gui.horizontalAlignment]
        : { Top: "flex-start", Center: "center", Bottom: "flex-end" }[layout.gui.verticalAlignment]
    });
  }
  guiChildren.forEach((child) => {
    const childElement = buildGuiObject(child, childrenByParent, options);
    if (layout?.gui) {
      childElement.style.position = "relative";
      childElement.style.left = "auto";
      childElement.style.top = "auto";
      childElement.style.flex = "none";
      childElement.style.transform = child.gui.rotation ? `rotate(${child.gui.rotation}deg)` : "none";
    }
    host.append(childElement);
  });
  return element;
}

// Builds every enabled ScreenGui that lives under StarterGui.
export function buildGuiTree(instances, options = {}) {
  const list = (Array.isArray(instances) ? instances : []).filter(
    (instance) => instance && isGuiClassName(instance.className) && instance.gui
  );
  const childrenByParent = new Map();
  list.forEach((instance) => {
    const key = String(instance.parentId);
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key).push(instance);
  });
  const roots = (childrenByParent.get(GUI_ROOT_ID) || [])
    .filter((instance) => instance.className === "ScreenGui" && instance.gui.enabled !== false)
    .sort((left, right) => (left.gui.displayOrder || 0) - (right.gui.displayOrder || 0));
  const fragment = document.createDocumentFragment();
  roots.forEach((screen, index) => {
    const element = document.createElement("div");
    element.className = "kv-screen-gui";
    element.dataset.guiId = String(screen.id);
    Object.assign(element.style, {
      position: "absolute", inset: "0", overflow: "hidden", pointerEvents: "none",
      zIndex: String(10 + (Number(screen.gui.displayOrder) || 0) + index)
    });
    (childrenByParent.get(String(screen.id)) || [])
      .filter((child) => GUI_OBJECT_CLASS_NAMES.has(child.className))
      .forEach((child) => element.append(buildGuiObject(child, childrenByParent, options)));
    fragment.append(element);
  });
  return fragment;
}

// A layer is an absolutely positioned container that re-renders on demand.
export function createGuiLayer(host, { interactive = false, id = "kavora-gui-layer" } = {}) {
  if (!host) return null;
  const layer = document.createElement("div");
  layer.id = id;
  layer.className = "kavora-gui-layer";
  Object.assign(layer.style, {
    position: "absolute", inset: "0", overflow: "hidden", pointerEvents: "none", zIndex: "30"
  });
  host.append(layer);
  return {
    element: layer,
    render(instances) {
      layer.replaceChildren(buildGuiTree(instances, { interactive }));
    },
    setHidden(hidden) { layer.hidden = Boolean(hidden); layer.style.display = hidden ? "none" : ""; },
    destroy() { layer.remove(); }
  };
}

// Used by the game (playtests and published games).
export function mountGameGui(host, instances) {
  const hasGui = (Array.isArray(instances) ? instances : []).some(
    (instance) => instance && isGuiClassName(instance.className) && instance.gui
  );
  if (!host || !hasGui) return null;
  const layer = createGuiLayer(host, { interactive: true, id: "kavora-game-gui-layer" });
  layer?.render(instances);
  return layer;
}
