import * as THREE from "https://esm.sh/three@0.160.0";
import { R6Rig } from "./r6-rig.js";
import {
  GUI_ICONS,
  GUI_INSERTABLE_TYPES,
  GUI_OBJECT_CLASS_NAMES,
  isGuiClassName,
  defaultGui,
  cloneGui,
  normalizeGui,
  getGuiPropertyRows,
  setGuiProperty,
  formatGuiTuple,
  createGuiLayer
} from "./gui-runtime.js";
import {
  configureRetroRenderer,
  configureRetroScene,
  createRetroColorFromRgb,
  getRetroColorRgb,
  createRetroLights,
  createRetroMaterial,
  createRetroComposer,
  setRetroColorFromRgb,
  softenRetroSkybox
} from "./retro-lighting.js";
import { EditorState } from "https://esm.sh/@codemirror/state@^6.0.0?target=es2022";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  keymap,
  MatchDecorator,
  ViewPlugin,
  lineNumbers
} from "https://esm.sh/@codemirror/view@^6.23.0?target=es2022";
import {
  defaultKeymap,
  indentWithTab
} from "https://esm.sh/@codemirror/commands@^6.0.0?target=es2022";
import {
  HighlightStyle,
  indentOnInput,
  StreamLanguage,
  syntaxHighlighting
} from "https://esm.sh/@codemirror/language@6.11.0";
import { lua } from "https://esm.sh/@codemirror/legacy-modes@6.5.0/mode/lua";
import { tags } from "https://esm.sh/@lezer/highlight@^1.0.0?target=es2022";
import {
  applyPartMaterial,
  loadPartMaterialTextures,
  normalizePartMaterial,
  PART_MATERIALS,
  syncPartMaterialColor,
  disposeNeonAura,
  updateNeonAura
} from "./part-materials.js";
import { parseUniversalPlace } from "./rbxl-place.js";
import { normalizeRotationEuler, normalizeRotationMatrix } from "./world.js";

const studioShell = document.querySelector("#studio-shell");
const viewport = document.querySelector("#studio-viewport");
const propertiesHeader = document.querySelector("#studio-properties-header");
const propertiesBody = document.querySelector("#studio-properties-body");
const studioPlayButton = document.querySelector("#studio-play-button");
const studioStopButton = document.querySelector("#studio-stop-button");
const studioViewModeButton = document.querySelector("#studio-view-mode-button");
const studioServerPlayerPanel = document.querySelector("#studio-server-player-panel");
const studioServerPlayerList = document.querySelector("#studio-server-player-list");
const studioInsertPartButton = document.querySelector("#studio-insert-part-button");
const studioInsertScriptButton = document.querySelector("#studio-insert-script-button");
const studioOutputButton = document.querySelector("#studio-output-button");
const studioOutputPanel = document.querySelector("#studio-output-panel");
const studioOutputLog = document.querySelector("#studio-output-log");
const studioPanelsButton = document.querySelector("#studio-panels-button");
const studioInspectorStack = document.querySelector(".studio-inspector-stack");
const studioFileMenuButton = document.querySelector("#studio-file-menu-button");
const studioFileMenu = document.querySelector("#studio-file-menu");
const studioHelpMenuButton = document.querySelector("#studio-help-menu-button");
const studioHelpMenu = document.querySelector("#studio-help-menu");
const studioDocumentationModal = document.querySelector("#studio-documentation-modal");
const studioDocumentationCloseButton = document.querySelector("#studio-documentation-close");
const studioDocumentationSearch = document.querySelector("#studio-documentation-search");
const studioDocumentationIndex = document.querySelector("#studio-documentation-index");
const studioDocumentationContent = document.querySelector("#studio-documentation-content");
const studioPublishChangesButton = document.querySelector("[data-file-action='publish-changes']");
const studioPublishModal = document.querySelector("#studio-publish-modal");
const studioPublishForm = document.querySelector("#studio-publish-form");
const studioPublishCloseButton = document.querySelector("#studio-publish-close");
const studioPublishCancelButton = document.querySelector("#studio-publish-cancel");
const studioPublishNameInput = document.querySelector("#studio-publish-name");
const studioPublishDescriptionInput = document.querySelector("#studio-publish-description");
const studioPublishThumbnailInput = document.querySelector("#studio-publish-thumbnail");
const studioPublishThumbnailPreview = document.querySelector("#studio-publish-thumbnail-preview");
const studioPublishStatus = document.querySelector("#studio-publish-status");
const studioPublishSubmitButton = document.querySelector("#studio-publish-submit");
const studioTabs = document.querySelector("#studio-tabs");
const studioScriptEditorSurface = document.querySelector("#studio-script-editor-surface");
const studioScriptHeader = document.querySelector("#studio-script-header");
const studioScriptEditorHost = document.querySelector("#studio-script-editor");
const studioToolButtons = [...document.querySelectorAll("[data-studio-tool]")];
const studioMoveStepInput = document.querySelector("#studio-move-step");
const studioRotateStepInput = document.querySelector("#studio-rotate-step");
const keys = new Set();
const movementKeys = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowLeft",
  "ArrowDown",
  "ArrowRight"
]);

let camera;
let renderer;
let composer;
let scene;
let yaw = 0;
let pitch = -0.32;
let isLooking = false;
let lastPointerX = 0;
let lastPointerY = 0;
let activePointerId = null;
const selectionHelpers = new Map();
let selectedInstances = new Set();
let primaryInstance = null;
let activeTool = "select";
let gizmoRoot = null;
let gizmoDrag = null;
let hoveredGizmoKey = null;
let heldGizmoKey = null;
let objectDrag = null;
let ignoreNextViewportClick = false;
let explorerContextMenu = null;
let brickColorMenu = null;
let brickColors = [];
let playtestGeneration = 0;
const undoStack = [];
const redoStack = [];
let applyingHistory = false;
const surfaceTextures = new Map();
let partMaterialTextures = { diffuse: new Map(), normal: new Map() };

const STUDIO_DOCUMENTATION_ENTRIES = [
  {
    category: "Instances",
    id: "instance-part",
    title: "Part",
    description: "A basic block in the 3D world. Parts have position, size, color, collision, and material properties.",
    details: ["Parts can be placed in Workspace or inside a Model.", "Use TweenService to animate a Part's Position, Size, Color, or Transparency."]
  },
  {
    category: "Instances",
    id: "instance-spawnlocation",
    title: "SpawnLocation",
    description: "A Part that can be used as a player spawn point.",
    details: ["It has the normal Part properties.", "The enabled spawn is selected when the player starts or respawns."]
  },
  {
    category: "Instances",
    id: "instance-model",
    title: "Model",
    description: "A container for grouping Parts and other Instances.",
    details: ["Use PrimaryPart when you want one Part to represent the model.", "MoveTo and PivotTo move the model and its descendants."]
  },
  {
    category: "Instances",
    id: "instance-folder",
    title: "Folder",
    description: "A simple container for organizing Instances.",
    details: ["Folders do not render and do not have physical properties.", "They are useful for keeping Workspace or ReplicatedStorage tidy."]
  },
  {
    category: "Instances",
    id: "instance-humanoid",
    title: "Humanoid",
    description: "Controls character health and movement settings.",
    details: ["Health and MaxHealth control life.", "WalkSpeed, JumpPower, and JumpHeight affect player movement."]
  },
  {
    category: "Instances",
    id: "instance-player",
    title: "Player",
    description: "Represents the local player during a playtest.",
    details: ["In a LocalScript, use Players.LocalPlayer.", "Character points to the player's character Model."]
  },
  {
    category: "Instances",
    id: "instance-remoteevent",
    title: "RemoteEvent",
    description: "Sends messages between a server Script and a LocalScript.",
    details: ["LocalScripts use FireServer and listen with OnClientEvent.", "Server Scripts listen with OnServerEvent and can use FireClient or FireAllClients."]
  },
  {
    category: "Instances",
    id: "instance-script",
    title: "Script",
    description: "A server-side Luau script.",
    details: ["Scripts run on the server when they are in Workspace or a server service.", "Server changes replicate to the client."]
  },
  {
    category: "Instances",
    id: "instance-localscript",
    title: "LocalScript",
    description: "A client-side Luau script.",
    details: ["LocalScripts can access Players.LocalPlayer.", "They run in the client view and can listen to RemoteEvents."]
  },
  {
    category: "Services",
    id: "service-workspace",
    title: "Workspace",
    description: "The main container for visible and physical world objects.",
    details: ["Parts in Workspace can render and collide.", "Use workspace.Part or workspace:FindFirstChild(\"Part\") to find objects."]
  },
  {
    category: "Services",
    id: "service-players",
    title: "Players",
    description: "Provides access to players in the playtest.",
    details: ["Players.LocalPlayer is available to LocalScripts.", "The local player's Character contains the character Model."]
  },
  {
    category: "Services",
    id: "service-replicatedstorage",
    title: "ReplicatedStorage",
    description: "A shared container visible to both server Scripts and LocalScripts.",
    details: ["Put shared RemoteEvents or folders here.", "It is a good place for objects both sides need to find."]
  },
  {
    category: "Services",
    id: "service-serverstorage",
    title: "ServerStorage",
    description: "A server-only container.",
    details: ["Only server Scripts can access it.", "Objects here are not shown to LocalScripts."]
  },
  {
    category: "Services",
    id: "service-serverscriptservice",
    title: "ServerScriptService",
    description: "A server-only container for Scripts.",
    details: ["Scripts here run on the server.", "LocalScripts do not run here."]
  },
  {
    category: "Services",
    id: "service-starterplayer",
    title: "StarterPlayer",
    description: "A container for player-related setup.",
    details: ["Use it to organize StarterPlayerScripts or character script objects."]
  },
  {
    category: "Services",
    id: "service-startergui",
    title: "StarterGui",
    description: "Holds the ScreenGuis that every player sees when the game starts.",
    details: [
      "Insert a ScreenGui into StarterGui, then add Frame, TextLabel, TextButton, TextBox, ImageLabel, ImageButton, ScrollingFrame, UICorner or UIListLayout inside it.",
      "Position and Size use UDim2 values written as {scale, offset}, {scale, offset}.",
      "The GUI is previewed in the viewport and shown during Play and in published games. Scripts cannot change GUI properties yet."
    ]
  },
  {
    category: "Services",
    id: "service-runservice",
    title: "RunService",
    description: "Provides events that run during the game loop.",
    details: ["Heartbeat and Stepped run every simulation frame.", "RenderStepped is available to LocalScripts for frame-based client work."]
  },
  {
    category: "Services",
    id: "service-tweenservice",
    title: "TweenService",
    description: "Animates supported properties smoothly over time.",
    details: ["Create a Tween with an Instance, TweenInfo, and goal table.", "Supported goals include Position, Size, Rotation, CFrame position, Color, Transparency, and common Humanoid numbers."],
    example: "local tween = TweenService:Create(part, TweenInfo.new(1), {Transparency = 1})\ntween:Play()"
  },
  {
    category: "Properties",
    id: "property-name",
    title: "Name",
    description: "The name used to find an Instance.",
    details: ["Names can be used with dot syntax when they contain only letters, numbers, or underscores.", "Example: workspace.Door."]
  },
  {
    category: "Properties",
    id: "property-classname",
    title: "ClassName",
    description: "The type of an Instance, such as Part, Model, or Humanoid.",
    details: ["Use IsA when you want to check a class in a script."]
  },
  {
    category: "Properties",
    id: "property-parent",
    title: "Parent",
    description: "The container that owns an Instance.",
    details: ["Set Parent to move an object into Workspace, a Model, or another container.", "An unparented runtime-created object is not visible until it is parented."]
  },
  {
    category: "Properties",
    id: "property-position",
    title: "Position",
    description: "The world position of a Part or the pivot position of a Model.",
    details: ["Position uses a Vector3.", "Example: part.Position = Vector3.new(0, 5, 0)."]
  },
  {
    category: "Properties",
    id: "property-size",
    title: "Size",
    description: "The width, height, and depth of a Part.",
    details: ["Size uses a Vector3 measured in studs.", "Example: part.Size = Vector3.new(4, 1, 4)."]
  },
  {
    category: "Properties",
    id: "property-rotation",
    title: "Rotation and CFrame",
    description: "Rotation changes a Part's orientation. CFrame goals currently use their Position for movement.",
    details: ["Rotation uses degrees in the Studio property panel.", "The scripting runtime supports Rotation and basic CFrame positioning."]
  },
  {
    category: "Properties",
    id: "property-color",
    title: "Color",
    description: "The RGB color of a Part.",
    details: ["Color uses Color3 in scripts.", "Setting Color also updates BrickColor to the nearest available BrickColor."]
  },
  {
    category: "Properties",
    id: "property-brickcolor",
    title: "BrickColor",
    description: "A named legacy color for a Part.",
    details: ["Use BrickColor.Red, BrickColor.Blue, or BrickColor.new(...).", "The Studio Color property keeps BrickColor synced to the nearest palette color."]
  },
  {
    category: "Properties",
    id: "property-transparency",
    title: "Transparency",
    description: "How see-through a Part is, from 0 to 1.",
    details: ["0 is fully visible.", "1 hides the Part."]
  },
  {
    category: "Properties",
    id: "property-material",
    title: "Material",
    description: "The surface material of a Part.",
    details: ["Examples include Plastic, Wood, Metal, Glass, Neon, and Concrete."]
  },
  {
    category: "Properties",
    id: "property-anchored",
    title: "Anchored",
    description: "Whether physics can move a Part.",
    details: ["Anchored Parts stay in place.", "Set Anchored to false when a Part should be affected by physics."]
  },
  {
    category: "Properties",
    id: "property-cancollide",
    title: "CanCollide",
    description: "Whether a Part blocks physical movement.",
    details: ["Set CanCollide to false for non-solid decoration."]
  },
  {
    category: "Properties",
    id: "property-humanoid-health",
    title: "Health and MaxHealth",
    description: "The current and maximum health of a Humanoid.",
    details: ["Health reaching 0 causes the Humanoid to die.", "MaxHealth limits the largest Health value."]
  },
  {
    category: "Properties",
    id: "property-humanoid-movement",
    title: "WalkSpeed, JumpPower, and JumpHeight",
    description: "The main movement settings for a Humanoid.",
    details: ["WalkSpeed changes horizontal movement speed.", "JumpPower and JumpHeight control jumping."]
  },
  {
    category: "Methods",
    id: "method-getservice",
    title: "game:GetService(name)",
    description: "Gets a service by name.",
    details: ["Use this for services such as Players, RunService, and TweenService."],
    example: "local Players = game:GetService(\"Players\")"
  },
  {
    category: "Methods",
    id: "method-findfirstchild",
    title: "FindFirstChild(name)",
    description: "Finds a direct child by name, or returns nil.",
    details: ["It does not wait for an object to appear."]
  },
  {
    category: "Methods",
    id: "method-getchildren",
    title: "GetChildren()",
    description: "Returns the direct children of an Instance.",
    details: ["Use ipairs to loop through the returned list."]
  },
  {
    category: "Methods",
    id: "method-getdescendants",
    title: "GetDescendants()",
    description: "Returns all nested children below an Instance.",
    details: ["This includes children inside Models and Folders."]
  },
  {
    category: "Methods",
    id: "method-waitforchild",
    title: "WaitForChild(name)",
    description: "Finds a child and yields until it is available.",
    details: ["Use it when a script may run before another object is ready."]
  },
  {
    category: "Methods",
    id: "method-isa",
    title: "IsA(className)",
    description: "Checks whether an Instance is a class or class-like type.",
    details: ["Example: if object:IsA(\"Part\") then ... end"]
  },
  {
    category: "Methods",
    id: "method-destroy",
    title: "Destroy()",
    description: "Removes an Instance from the runtime.",
    details: ["Destroyed objects no longer appear in their parent's children."]
  },
  {
    category: "Methods",
    id: "method-clone",
    title: "Clone()",
    description: "Returns a copy-style reference for supported Instances.",
    details: ["Set the clone's Parent after creating it when using runtime-created objects."]
  },
  {
    category: "Methods",
    id: "method-model-movement",
    title: "MoveTo(), PivotTo(), and ScaleTo()",
    description: "Moves or scales a Model and its descendants.",
    details: ["MoveTo and PivotTo change the model pivot.", "ScaleTo changes the model's size around its pivot."]
  },
  {
    category: "Methods",
    id: "method-getpropertysignal",
    title: "GetPropertyChangedSignal(property)",
    description: "Returns an event that fires when a property changes.",
    details: ["Connect a function to react to changes to one property."]
  },
  {
    category: "Methods",
    id: "method-humanoid",
    title: "TakeDamage(), Heal(), and ChangeState()",
    description: "Convenience methods for Humanoid scripts.",
    details: ["TakeDamage subtracts health.", "Heal adds health up to MaxHealth.", "ChangeState changes the stored Humanoid state."]
  },
  {
    category: "Methods",
    id: "method-tween-create",
    title: "TweenService:Create(instance, info, goals)",
    description: "Creates a Tween that changes the listed goal properties.",
    details: ["The goals table uses property names and target values.", "Call Play to start the tween."],
    example: "local info = TweenInfo.new(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)\nlocal tween = TweenService:Create(part, info, {Position = Vector3.new(0, 8, 0)})"
  },
  {
    category: "Methods",
    id: "method-tween-controls",
    title: "Tween:Play(), Pause(), and Cancel()",
    description: "Controls a Tween after it has been created.",
    details: ["Play starts or resumes it.", "Pause keeps its current progress.", "Cancel stops it and fires Completed with Cancelled."]
  },
  {
    category: "Events",
    id: "event-changed",
    title: "Changed",
    description: "Fires when an Instance property changes.",
    details: ["The event receives the changed property name."]
  },
  {
    category: "Events",
    id: "event-children",
    title: "ChildAdded and ChildRemoved",
    description: "Fire when a direct child is added or removed.",
    details: ["The event receives the child Instance."]
  },
  {
    category: "Events",
    id: "event-descendants",
    title: "DescendantAdded, DescendantRemoving, and DescendantRemoved",
    description: "Track nested objects being added or removed.",
    details: ["These events include objects deeper than direct children."]
  },
  {
    category: "Events",
    id: "event-touch",
    title: "Touched and TouchEnded",
    description: "Fire when the player touches or leaves a Part.",
    details: ["The event receives the other touching Instance."]
  },
  {
    category: "Events",
    id: "event-humanoid-health",
    title: "Died and HealthChanged",
    description: "Died fires when Health reaches 0. HealthChanged fires when Health changes.",
    details: ["Use these for respawn, damage, and health-bar logic."]
  },
  {
    category: "Events",
    id: "event-humanoid-state",
    title: "StateChanged, Running, Jumping, FreeFalling, Climbing, and Seated",
    description: "Humanoid movement and state events.",
    details: ["Connect to these when a script needs to react to player movement."]
  },
  {
    category: "Events",
    id: "event-character",
    title: "CharacterAdded, CharacterRemoving, and Chatted",
    description: "Player events for character lifecycle and chat.",
    details: ["CharacterAdded gives the new character.", "Chatted receives the player's chat text."]
  },
  {
    category: "Events",
    id: "event-remote",
    title: "OnServerEvent and OnClientEvent",
    description: "RemoteEvent signals for client/server communication.",
    details: ["OnServerEvent receives the player first, followed by sent arguments.", "OnClientEvent receives the arguments sent by the server."]
  },
  {
    category: "Events",
    id: "event-runservice",
    title: "Heartbeat, Stepped, and RenderStepped",
    description: "RunService frame events.",
    details: ["Heartbeat and Stepped run for server and client simulation.", "RenderStepped is available for client-side frame work."]
  },
  {
    category: "Events",
    id: "event-tween-completed",
    title: "Tween.Completed",
    description: "Fires when a Tween finishes or is cancelled.",
    details: ["The event receives a PlaybackState value.", "Use Completed:Wait() when a script should continue after the tween."]
  }
];

if (typeof window.__studioPlaytestActive !== "boolean") {
  window.__studioPlaytestActive = false;
}
if (!Number.isInteger(window.__studioPlaytestGeneration)) {
  window.__studioPlaytestGeneration = 0;
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const selectableObjects = new Set();
let nextStudioInstanceId = 1;
let nextStudioScriptId = 1;
let studioScripts = [];
let activeStudioScript = null;
let studioScriptEditorView = null;
let studioScriptOutputEntries = [];
let studioOutputVisible = false;
let studioPublishThumbnailObjectUrl = null;
let studioPublishedGame = null;
let studioPendingLoadToken = 0;
let activeStudioTabId = "baseplate";
let studioViewMode = "client";
let studioInstances = [];
let studioGuiLayer = null;
let playtestStudioBaseline = null;
let selectedExplorerNode = null;
let selectedStudioContainer = null;
let addChildMenu = null;
let hierarchyDragState = null;
let hierarchyDragGhost = null;
let serverPlayerPreviewGroup = null;
const serverPlayerMarkers = new Map();
let lastServerPlayerPanelUpdate = 0;
let lastServerPlayerPanelSignature = "";
const studioLightRenderers = new Map();
const GIZMO_AXIS_COLORS = [0xe74c3c, 0x2ecc71, 0x3498db];
const GIZMO_AXIS_NAMES = ["x", "y", "z"];
const MEDIUM_STONE_GREY = 0xa3a2a5;
const SURFACE_ENUM_VALUES = [
  "Smooth",
  "Glue",
  "Weld",
  "Studs",
  "Inlet",
  "Universal",
  "Hinge",
  "Motor",
  "SteppingMotor",
  "SmoothNoOutlines"
];
const MATERIAL_ENUM_VALUES = [...PART_MATERIALS];
const ROOT_EXPLORER_INSTANCES = [
  { id: "workspace", className: "Workspace", name: "Workspace", parentId: null, icon: "uploads/Workspace.png" },
  { id: "camera", className: "Camera", name: "Camera", parentId: "workspace", icon: "uploads/Camera.png" },
  { id: "lighting", className: "Lighting", name: "Lighting", parentId: "workspace", icon: "uploads/Lighting.png" },
  { id: "players", className: "Players", name: "Players", parentId: null, icon: "uploads/Players.png" },
  { id: "replicated-first", className: "ReplicatedFirst", name: "ReplicatedFirst", parentId: null, icon: "uploads/ReplicatedFirst.png" },
  { id: "replicated-storage", className: "ReplicatedStorage", name: "ReplicatedStorage", parentId: null, icon: "uploads/ReplicatedStorage.png" },
  { id: "server-storage", className: "ServerStorage", name: "ServerStorage", parentId: null, icon: "uploads/ServerStorage.png" },
  { id: "server-script-service", className: "ServerScriptService", name: "ServerScriptService", parentId: null, icon: "uploads/ServerScriptService.png" },
  { id: "starter-gui", className: "StarterGui", name: "StarterGui", parentId: null, icon: GUI_ICONS.StarterGui },
  { id: "starter-player", className: "StarterPlayer", name: "StarterPlayer", parentId: null, icon: "uploads/StarterPlayer.png" },
  { id: "starter-player-scripts", className: "StarterPlayerScripts", name: "StarterPlayerScripts", parentId: "starter-player", icon: "uploads/StarterPlayerScripts.png" },
  { id: "starter-character-scripts", className: "StarterCharacterScripts", name: "StarterCharacterScripts", parentId: "starter-player", icon: "uploads/StarterCharacterScripts.png" }
];
const USABLE_INSTANCE_TYPES = [
  { className: "Part", label: "Part", icon: "uploads/Part.png" },
  { className: "SpawnLocation", label: "SpawnLocation", icon: "uploads/SpawnLocation.png" },
  { className: "Model", label: "Model", icon: "uploads/Model.png" },
  { className: "Folder", label: "Folder", icon: "uploads/Folder.png" },
  { className: "Humanoid", label: "Humanoid", icon: "uploads/Humanoid.png" },
  { className: "RemoteEvent", label: "RemoteEvent", icon: "uploads/RemoteEvent.png" },
  { className: "PointLight", label: "PointLight", icon: "uploads/Lighting.png" },
  { className: "SpotLight", label: "SpotLight", icon: "uploads/Lighting.png" },
  { className: "Script", label: "Script", icon: "uploads/Script.png" },
  { className: "LocalScript", label: "LocalScript", icon: "uploads/LocalScript.png" }
];
const STUDIO_CLASS_ICONS = {
  Part: "uploads/Part.png",
  SpawnLocation: "uploads/SpawnLocation.png",
  Model: "uploads/Model.png",
  Folder: "uploads/Folder.png",
  Script: "uploads/Script.png",
  LocalScript: "uploads/LocalScript.png",
  Workspace: "uploads/Workspace.png",
  Camera: "uploads/Camera.png",
  Lighting: "uploads/Lighting.png",
  Players: "uploads/Players.png",
  ReplicatedFirst: "uploads/ReplicatedFirst.png",
  ReplicatedStorage: "uploads/ReplicatedStorage.png",
  ServerStorage: "uploads/ServerStorage.png",
  ServerScriptService: "uploads/ServerScriptService.png",
  StarterPlayer: "uploads/StarterPlayer.png",
  StarterPlayerScripts: "uploads/StarterPlayerScripts.png",
  StarterCharacterScripts: "uploads/StarterCharacterScripts.png",
  Humanoid: "uploads/Humanoid.png",
  RemoteEvent: "uploads/RemoteEvent.png",
  PointLight: "uploads/Lighting.png",
  SpotLight: "uploads/Lighting.png",
  Player: "uploads/Player__2_.png",
  StarterGui: GUI_ICONS.StarterGui,
  ...GUI_ICONS
};
const CORE_INSTANCE_IDS = new Set(
  ROOT_EXPLORER_INSTANCES.map((instance) => instance.id)
);
const DEFAULT_HUMANOID_PROPERTIES = {
  health: 100,
  maxHealth: 100,
  walkSpeed: 16,
  jumpPower: 50,
  jumpHeight: 7.2,
  hipHeight: 2,
  autoRotate: true,
  breakJointsOnDeath: true,
  displayName: "Humanoid",
  rigType: "R6",
  useJumpPower: true,
  platformStand: false,
  sit: false
};
const DEFAULT_LIGHT_PROPERTIES = {
  brightness: 1,
  color: [255, 255, 255],
  range: 16,
  shadows: false,
  enabled: true,
  angle: 90,
  face: "Front"
};
const LIGHT_CLASS_NAMES = new Set(["PointLight", "SpotLight"]);
const BASE_PART_CLASS_NAMES = new Set([
  "Part",
  "Baseplate",
  "SpawnLocation",
  "MeshPart",
  "UnionOperation",
  "WedgePart",
  "CornerWedgePart",
  "TrussPart",
  "Seat",
  "VehicleSeat"
]);
const luauHighlighting = HighlightStyle.define([
  { tag: tags.comment, color: "#015f35" },
  { tag: tags.string, color: "#6e0785" },
  { tag: tags.number, color: "#0c9b5a" },
  { tag: tags.bool, color: "#0c9b5a" },
  { tag: tags.atom, color: "#0c9b5a" },
  { tag: tags.keyword, color: "#001b7a" },
  { tag: tags.operator, color: "#976c00" },
  { tag: tags.bracket, color: "#976c00" },
  { tag: tags.punctuation, color: "#976c00" },
  { tag: tags.standard(tags.variableName), color: "#830f07" },
  { tag: tags.function(tags.variableName), color: "#002dd6" },
  { tag: tags.local(tags.variableName), color: "#001b7a" },
  { tag: tags.local(tags.propertyName), color: "#6a6f81" },
  { tag: tags.typeName, color: "#0c9b5a" },
  { tag: tags.invalid, color: "#df281f" }
]);
const luauPropertyHighlighting = ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorator = new MatchDecorator({
      regexp: /(?<=\.)[A-Za-z_][A-Za-z0-9_]*/g,
      decoration: Decoration.mark({ class: "cm-luau-property" })
    });
    this.decorations = this.decorator.createDeco(view);
  }

  update(update) {
    this.decorations = this.decorator.updateDeco(update, this.decorations);
  }
}, {
  decorations: (value) => value.decorations
});

function getBrickColorByName(name) {
  return brickColors.find((entry) => entry.name === name) || null;
}

function getNearestBrickColor(color) {
  if (!color || brickColors.length === 0) return null;
  let nearest = null;
  let nearestDistance = Infinity;
  brickColors.forEach((entry) => {
    const red = entry.rgb[0] / 255;
    const green = entry.rgb[1] / 255;
    const blue = entry.rgb[2] / 255;
    const distance =
      (color.r - red) ** 2 +
      (color.g - green) ** 2 +
      (color.b - blue) ** 2;
    if (distance < nearestDistance) {
      nearest = entry;
      nearestDistance = distance;
    }
  });
  return nearest;
}

function getBrickColorForObject(object) {
  const properties = object?.userData?.studioProperties;
  return getBrickColorByName(properties?.brickColorName) ||
    brickColors.find((entry) => Number(entry.number) === Number(properties?.brickColorNumber)) ||
    getNearestBrickColor(object?.material?.color) ||
    null;
}

function getBrickColorSortKey(entry) {
  const red = entry.rgb[0] / 255;
  const green = entry.rgb[1] / 255;
  const blue = entry.rgb[2] / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const chroma = max - min;
  let hue = 0;
  if (chroma > 0) {
    if (max === red) hue = ((green - blue) / chroma) % 6;
    else if (max === green) hue = (blue - red) / chroma + 2;
    else hue = (red - green) / chroma + 4;
    hue = (hue * 60 + 360) % 360;
  }
  const saturation = max === 0 ? 0 : chroma / max;
  return {
    hue: chroma === 0 ? 360 : hue,
    saturation,
    value: max
  };
}

function getBrickColorLuminance(entry) {
  const [red, green, blue] = Array.isArray(entry?.rgb)
    ? entry.rgb
    : [0, 0, 0];
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function isShadingBrickColor(entry) {
  const name = String(entry?.name || "").toLowerCase();
  return /\b(?:white|grey|gray|black|silver|transparent|pearl|fossil|ghost|quill|oyster|cloudy|hurricane)\b/
    .test(name);
}

function getBrickColorQuadrant(entry) {
  if (isShadingBrickColor(entry)) return "other";
  const { hue } = getBrickColorSortKey(entry);
  if (hue >= 75 && hue < 180) return "green";
  if (hue >= 180 && hue < 270) return "blue";
  if (hue >= 330 || hue < 25) return "red";
  if (hue >= 25 && hue < 75) return "yellow";
  return "other";
}

function assignBrickColorsToSlots(slots, entries, targetColorForSlot) {
  const slotCount = slots.length;
  const entryCount = entries.length;
  if (slotCount === 0 || entryCount === 0) return [];

  // Hungarian matching keeps every palette entry unique while choosing the
  // closest real BrickColor for each position in the layout.
  const rowPotentials = Array(slotCount + 1).fill(0);
  const columnPotentials = Array(entryCount + 1).fill(0);
  const matchedRows = Array(entryCount + 1).fill(0);
  const previousColumns = Array(entryCount + 1).fill(0);
  const assignment = Array(slotCount).fill(null);

  for (let row = 1; row <= slotCount; row += 1) {
    matchedRows[0] = row;
    let currentColumn = 0;
    const minimumCosts = Array(entryCount + 1).fill(Infinity);
    const usedColumns = Array(entryCount + 1).fill(false);

    do {
      usedColumns[currentColumn] = true;
      const matchedRow = matchedRows[currentColumn];
      const target = targetColorForSlot(slots[matchedRow - 1]);
      let delta = Infinity;
      let nextColumn = 0;

      for (let column = 1; column <= entryCount; column += 1) {
        if (usedColumns[column]) continue;
        const entry = entries[column - 1];
        const colorDistance =
          (target[0] - entry.rgb[0]) ** 2 +
          (target[1] - entry.rgb[1]) ** 2 +
          (target[2] - entry.rgb[2]) ** 2;
        const targetLuminance =
          target[0] * 0.2126 +
          target[1] * 0.7152 +
          target[2] * 0.0722;
        const luminanceDistance =
          (targetLuminance - getBrickColorLuminance(entry)) ** 2;
        const reducedCost =
          colorDistance + luminanceDistance * 2.4 -
          rowPotentials[matchedRow] - columnPotentials[column];
        if (reducedCost < minimumCosts[column]) {
          minimumCosts[column] = reducedCost;
          previousColumns[column] = currentColumn;
        }
        if (minimumCosts[column] < delta) {
          delta = minimumCosts[column];
          nextColumn = column;
        }
      }

      for (let column = 0; column <= entryCount; column += 1) {
        if (usedColumns[column]) {
          rowPotentials[matchedRows[column]] += delta;
          columnPotentials[column] -= delta;
        } else {
          minimumCosts[column] -= delta;
        }
      }
      currentColumn = nextColumn;
    } while (matchedRows[currentColumn] !== 0);

    do {
      const previousColumn = previousColumns[currentColumn];
      matchedRows[currentColumn] = matchedRows[previousColumn];
      currentColumn = previousColumn;
    } while (currentColumn !== 0);
  }

  for (let column = 1; column <= entryCount; column += 1) {
    if (matchedRows[column] !== 0 && matchedRows[column] <= slotCount) {
      assignment[matchedRows[column] - 1] = entries[column - 1];
    }
  }
  return assignment;
}

function syncStudioSurface() {
  const isStudioRoute = (window.location.pathname.replace(/\/+$/, "") || "/") === "/studio";
  const isEmbeddedPlaytest =
    window.__studioPlaytestActive === true &&
    isStudioRoute;
  if (!isStudioRoute && studioViewMode !== "client") {
    setStudioViewMode("client");
  }
  studioShell?.toggleAttribute("hidden", !(isStudioRoute || isEmbeddedPlaytest));
  if (isStudioRoute || isEmbeddedPlaytest) resizeRenderer();
  if (isStudioRoute && window.__studioStarted) {
    if (window.__studioResetRequested) {
      window.__studioResetRequested = false;
      resetStudioToDefault();
    }
    void loadPendingPublishedGame();
  }
  syncPlaytestControls();
}

function syncPlaytestControls() {
  const isPlaytestActive =
    window.__studioPlaytestActive === true &&
    (window.location.pathname.replace(/\/+$/, "") || "/") === "/studio";
  if (studioPlayButton) studioPlayButton.disabled = isPlaytestActive;
  if (studioStopButton) studioStopButton.disabled = !isPlaytestActive;
  if (studioViewModeButton) studioViewModeButton.disabled = !isPlaytestActive;
}

function getStudioRuntimePlayers() {
  const runtime = window.app;
  if (!runtime) return [];

  const players = [];
  const controller = runtime.playerController;
  if (controller?.position) {
    const isDead = controller.isDead || controller.health <= 0;
    const isClimbing = Boolean(controller.isClimbing);
    const isGrounded = Boolean(controller.isGrounded);
    const isMoving = Boolean(controller.isMoving);
    const vy = controller.velocity?.y || 0;
    let state = "Idle";
    if (isDead) state = "Dead";
    else if (isClimbing) state = "Climbing";
    else if (!isGrounded) state = vy > 0 ? "Jumping" : "Freefall";
    else if (isMoving) state = "Running";

    players.push({
      id: "local-player",
      name: runtime.chatUsername || "LocalPlayer",
      local: true,
      position: controller.position,
      yaw: controller.yaw || 0,
      velocity: controller.velocity,
      health: Math.max(0, Math.round(controller.health)),
      maxHealth: Math.max(1, Math.round(controller.maxHealth || 100)),
      state,
      sourceRig: runtime.rig,
      bodyColors: runtime.bodyColors,
      faceId: runtime.faceId,
      accessoryId: runtime.accessoryId
    });
  }

  runtime.remotePlayers?.forEach((remote, id) => {
    const position = remote.rig?.group?.position || remote.targetPosition;
    if (!position) return;
    const rawState = String(remote.state || "idle");
    const normalizedState = rawState.charAt(0).toUpperCase() + rawState.slice(1);
    players.push({
      id: String(id),
      name: remote.nametag?.userData?.username || id,
      local: false,
      position,
      yaw: remote.targetYaw || 0,
      velocity: remote.velocity,
      health: Math.max(0, Math.round(remote.health ?? 100)),
      maxHealth: 100,
      state: normalizedState,
      sourceRig: remote.rig,
      bodyColors: remote.bodyColors,
      faceId: remote.faceId,
      accessoryId: remote.accessory
    });
  });
  return players;
}

function createServerPlayerAvatar(player) {
  const group = new THREE.Group();
  group.name = `ServerPlayer_${player.id}`;

  const rig = new R6Rig();
  const runtime = window.app;
  if (runtime?.playerAssets) {
    rig.setBrickColors(runtime.playerAssets.brickColors);
    if (player.bodyColors && typeof player.bodyColors === "object") {
      Object.entries(player.bodyColors).forEach(([part, colorName]) => {
        if (typeof colorName === "string") rig.bodyColors[part] = colorName;
      });
    }
    rig.applyCustomModel(
      runtime.playerAssets.geometries,
      runtime.playerAssets.texture,
      runtime.playerAssets.defaultFaceImage || runtime.playerAssets.faceImage
    );
  }
  group.add(rig.group);

  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 110;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const spriteMaterial = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false
  });
  const nametagSprite = new THREE.Sprite(spriteMaterial);
  nametagSprite.scale.set(3.2, 1.1, 1);
  nametagSprite.position.set(0, 6.2, 0);
  nametagSprite.renderOrder = 999;
  group.add(nametagSprite);

  return {
    group,
    rig,
    nametagSprite,
    canvas,
    texture,
    lastStateSig: ""
  };
}

function updateServerPlayerNametag(avatar, player) {
  const sig = `${player.name}:${player.state}:${player.health}:${player.maxHealth}:${player.local}`;
  if (avatar.lastStateSig === sig) return;
  avatar.lastStateSig = sig;

  const canvas = avatar.canvas;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(10, 24, 18, 0.85)";
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 10);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = player.local ? "#4aa8ff" : "#50dc88";
    ctx.stroke();
  } else {
    ctx.fillRect(8, 8, canvas.width - 16, canvas.height - 16);
  }

  ctx.font = 'bold 24px "Source Sans Pro", sans-serif';
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(player.local ? `${player.name} (You)` : player.name, canvas.width / 2, 42);

  ctx.font = 'bold 18px "Source Sans Pro", sans-serif';
  const stateColorMap = {
    Running: "#2ecc71",
    Idle: "#27ae60",
    Jumping: "#3498db",
    Freefall: "#e67e22",
    Falling: "#e67e22",
    Climbing: "#00bcd4",
    Dead: "#e74c3c"
  };
  const color = stateColorMap[player.state] || "#50dc88";
  ctx.fillStyle = color;
  ctx.fillText(`[${player.state}]  ${player.health}/${player.maxHealth} HP`, canvas.width / 2, 78);

  avatar.texture.needsUpdate = true;
}

function syncServerPlayerView(forcePanel = false) {
  const isServerView = studioViewMode === "server";
  if (serverPlayerPreviewGroup) {
    serverPlayerPreviewGroup.visible = isServerView;
  }
  if (!isServerView) return;

  const players = getStudioRuntimePlayers();
  const activeIds = new Set();
  players.forEach((player) => {
    activeIds.add(player.id);
    let avatar = serverPlayerMarkers.get(player.id);
    if (!avatar) {
      avatar = createServerPlayerAvatar(player);
      serverPlayerMarkers.set(player.id, avatar);
      serverPlayerPreviewGroup?.add(avatar.group);
    }
    avatar.group.position.copy(player.position);
    avatar.group.rotation.y = (player.yaw || 0) + Math.PI;

    if (player.sourceRig?.nodes) {
      const bones = ["HumanoidRootPart", "Torso", "Head", "Left Arm", "Right Arm", "Left Leg", "Right Leg"];
      bones.forEach((name) => {
        const src = player.sourceRig.nodes[name];
        const dst = avatar.rig.nodes[name];
        if (src && dst) {
          dst.position.copy(src.position);
          dst.quaternion.copy(src.quaternion);
        }
      });
    }

    updateServerPlayerNametag(avatar, player);
  });

  serverPlayerMarkers.forEach((avatar, id) => {
    if (activeIds.has(id)) return;
    avatar.group?.parent?.remove(avatar.group);
    avatar.texture?.dispose?.();
    avatar.nametagSprite?.material?.dispose?.();
    avatar.rig?.group?.traverse?.((object) => {
      object.geometry?.dispose?.();
      object.material?.dispose?.();
    });
    serverPlayerMarkers.delete(id);
  });

  const now = performance.now();
  const signature = players.map((player) => `${player.id}:${player.name}:${player.state}:${player.health}:${player.local}`).join("|");
  if (
    !forcePanel &&
    signature === lastServerPlayerPanelSignature &&
    now - lastServerPlayerPanelUpdate < 200
  ) return;
  lastServerPlayerPanelSignature = signature;
  lastServerPlayerPanelUpdate = now;
  if (!studioServerPlayerList) return;
  studioServerPlayerList.replaceChildren();
  if (players.length === 0) {
    const empty = document.createElement("div");
    empty.className = "studio-server-player-empty";
    empty.textContent = "Waiting for players";
    studioServerPlayerList.append(empty);
    return;
  }
  players.forEach((player) => {
    const card = document.createElement("div");
    card.className = `studio-server-player${player.local ? " studio-server-player--local" : ""}`;

    const header = document.createElement("div");
    header.className = "studio-server-player-header";

    const dot = document.createElement("span");
    dot.className = "studio-server-player-dot";

    const name = document.createElement("span");
    name.className = "studio-server-player-name";
    name.textContent = player.name;

    header.append(dot, name);

    if (player.local) {
      const badge = document.createElement("span");
      badge.className = "studio-server-player-badge";
      badge.textContent = "You";
      header.append(badge);
    }

    const statePill = document.createElement("span");
    statePill.className = `studio-server-player-state studio-server-player-state--${player.state.toLowerCase()}`;
    statePill.textContent = player.state;
    header.append(statePill);

    const meta = document.createElement("div");
    meta.className = "studio-server-player-meta";

    const healthWrap = document.createElement("div");
    healthWrap.className = "studio-server-player-health";
    healthWrap.textContent = `${player.health}/${player.maxHealth} HP`;

    const healthBar = document.createElement("div");
    healthBar.className = "studio-server-player-health-bar";
    const healthFill = document.createElement("div");
    const pct = Math.max(0, Math.min(100, (player.health / player.maxHealth) * 100));
    healthFill.className = `studio-server-player-health-fill${pct < 30 ? " studio-server-player-health-fill--low" : ""}`;
    healthFill.style.width = `${pct}%`;
    healthBar.append(healthFill);
    healthWrap.prepend(healthBar);

    const pos = document.createElement("span");
    pos.textContent = `(${player.position.x.toFixed(1)}, ${player.position.y.toFixed(1)}, ${player.position.z.toFixed(1)})`;

    meta.append(healthWrap, pos);

    card.append(header, meta);
    studioServerPlayerList.append(card);
  });
}

function setStudioViewMode(mode) {
  studioViewMode = mode === "server" ? "server" : "client";
  window.__studioViewMode = studioViewMode;
  const isServerView = studioViewMode === "server";
  const icon = studioViewModeButton?.querySelector("img");
  const label = studioViewModeButton?.querySelector("span");
  if (icon) {
    icon.src = isServerView
      ? icon.dataset.serverSrc
      : icon.dataset.clientSrc;
  }
  if (label) label.textContent = `View: ${isServerView ? "Server" : "Client"}`;
  studioViewModeButton?.setAttribute("aria-pressed", String(isServerView));
  studioViewModeButton?.setAttribute(
    "title",
    isServerView ? "Switch to client view" : "Switch to server view"
  );
  viewport?.classList.toggle("is-server-view", isServerView);
  studioServerPlayerPanel?.toggleAttribute("hidden", !isServerView);

  const gameShell = document.getElementById("game-shell");
  if (window.__studioPlaytestActive && gameShell) {
    gameShell.hidden = isServerView;
  }

  if (window.app?.playerController) {
    window.app.playerController.setInputEnabled(!isServerView);
  }
  if (window.app?.cameraController) {
    window.app.cameraController.setInputEnabled(!isServerView);
  }

  refreshExplorerTree();
  syncServerPlayerView(true);
}

function startPlaytest() {
  if (window.__studioPlaytestActive) return;
  syncActiveStudioScriptSource();
  setStudioOutput([]);
  playtestStudioBaseline = captureStudioState();
  selectedInstances.clear();
  primaryInstance = null;
  selectedStudioContainer = null;
  selectedExplorerNode = null;
  closeExplorerContextMenu();
  closeAddChildMenu();
  closeBrickColorMenu();
  refreshSelectionState();
  const generation = ++playtestGeneration;
  window.__studioPlaytestGeneration = generation;
  activeStudioTabId = "baseplate";
  activeStudioScript = null;
  syncStudioTabState();
  window.__studioPlaytestActive = true;
  refreshStudioGuiLayer();
  window.__studioRuntimeExplorer = null;
  window.dispatchEvent(new CustomEvent("luau:explorer-changed"));
  window.__studioPlaceParts = getStudioPlaceParts();
  window.__studioRuntimeParts = getStudioPlaceParts({ includeNonWorkspace: true });
  window.__studioScripts = studioScripts.map((script) => ({
    ...script,
    source: String(script.source || "")
  }));
  window.__studioInstances = [
    ...ROOT_EXPLORER_INSTANCES,
    ...studioInstances
  ].map((instance) => ({ ...instance }));
  seedStudioRuntimeExplorer();
  void updatePlaytestLoadingDetails();
  mountGameInStudio();
  syncPlaytestControls();
  window.app?.deactivate?.();
  window.app = null;
  // A previous game route can leave a runtime alive briefly while its
  // WASM states are being torn down. Cancel and detach it before creating
  // the next playtest so old Heartbeat/Touched connections cannot suppress
  // or compete with the new scripts.
  const staleLuauRun = window.__activeLuauRun;
  staleLuauRun?.cancel?.();
  window.__activeLuauRun = null;
  const staleLuauStates = Array.isArray(window.__activeLuauStates)
    ? window.__activeLuauStates
    : [];
  window.__activeLuauStates = [];
  if (staleLuauStates.length > 0) {
    window.__luauTeardownPromise = (
      staleLuauRun?.waitForCallbacks?.(1000) || Promise.resolve()
    ).then(() => new Promise((resolve) => {
      globalThis.setTimeout(() => {
        staleLuauStates.forEach((state) => {
          try { state?.destroy?.(); } catch {}
        });
        resolve();
      }, 100);
    }));
  }
  void import("./app.js").then((mod) => {
    if (
      generation !== playtestGeneration ||
      !window.__studioPlaytestActive ||
      (window.location.pathname.replace(/\/+$/, "") || "/") !== "/studio"
    ) return;
    mod.syncGameRoute?.();
    setStudioViewMode(studioViewMode);
  }).catch((error) => {
    if (generation !== playtestGeneration || !window.__studioPlaytestActive) return;
    console.error("Could not start the Studio playtest:", error);
    stopPlaytest();
  });
}

function defaultScriptSource() {
  return `-- This is real Luau.
print("Luau is running!")

local part = workspace.Baseplate
if part then
  part.Transparency = 0.25
end`;
}

function escapeScriptHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function getLuaIndentDelta(line) {
  const code = String(line || "").replace(/--.*$/, "");
  let delta = 0;

  if (/\bfunction\b/.test(code)) delta += 1;
  if (/\bif\b[\s\S]*\bthen\b/.test(code)) delta += 1;
  if (/\bfor\b[\s\S]*\bdo\b/.test(code)) delta += 1;
  if (/\bwhile\b[\s\S]*\bdo\b/.test(code)) delta += 1;
  if (/\brepeat\b/.test(code)) delta += 1;
  if (
    /\bdo\b/.test(code) &&
    !/\b(?:for|while)\b[\s\S]*\bdo\b/.test(code)
  ) {
    delta += 1;
  }
  delta -= (code.match(/\bend\b/g) || []).length;
  delta -= (code.match(/\buntil\b/g) || []).length;
  return delta;
}

function getLuaIndentForNewline(state, position) {
  const currentLine = state.doc.lineAt(position);
  let depth = 0;
  for (let lineNumber = 1; lineNumber <= currentLine.number; lineNumber += 1) {
    const line = state.doc.line(lineNumber);
    const text = lineNumber === currentLine.number
      ? line.text.slice(0, Math.max(0, position - line.from))
      : line.text;
    depth = Math.max(0, depth + getLuaIndentDelta(text));
  }
  return depth * 2;
}

const luaEnterIndentKeymap = {
  key: "Enter",
  run: (view) => {
    const selection = view.state.selection.main;
    if (!selection.empty) return false;
    const indent = getLuaIndentForNewline(view.state, selection.head);
    const insertion = `\n${" ".repeat(indent)}`;
    view.dispatch({
      changes: {
        from: selection.head,
        to: selection.head,
        insert: insertion
      },
      selection: {
        anchor: selection.head + insertion.length
      },
      scrollIntoView: true
    });
    return true;
  }
};

function createStudioScriptEditor() {
  if (!studioScriptEditorHost || studioScriptEditorView) return;

  const luauLanguage = StreamLanguage.define(lua);
  studioScriptEditorView = new EditorView({
    state: EditorState.create({
      extensions: [
        luauLanguage.extension,
        syntaxHighlighting(luauHighlighting, { fallback: true }),
        luauPropertyHighlighting,
        indentOnInput(),
        keymap.of([luaEnterIndentKeymap, ...defaultKeymap, indentWithTab]),
        drawSelection(),
        highlightActiveLine(),
        lineNumbers(),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || activeStudioTabId === "baseplate") return;
          const script = studioScripts.find(
            (entry) => entry.id === activeStudioTabId
          );
          if (script) script.source = update.state.doc.toString();
        })
      ]
    }),
    parent: studioScriptEditorHost
  });
}

function setStudioScriptEditorSource(source = "") {
  if (!studioScriptEditorView) return;
  const nextSource = String(source);
  const currentSource = studioScriptEditorView.state.doc.toString();
  if (currentSource === nextSource) return;
  studioScriptEditorView.dispatch({
    changes: {
      from: 0,
      to: currentSource.length,
      insert: nextSource
    }
  });
}

function syncActiveStudioScriptSource() {
  if (
    !studioScriptEditorView ||
    activeStudioTabId === "baseplate"
  ) {
    return;
  }

  const script = studioScripts.find((entry) => entry.id === activeStudioTabId);
  if (!script) return;

  // CodeMirror normally keeps this in sync through its update listener. Read
  // the document one more time at the play boundary so a just-finished edit
  // can never be omitted from the next runtime snapshot.
  const source = studioScriptEditorView.state.doc.toString();
  if (script.source !== source) script.source = source;
  activeStudioScript = script;
}

function setStudioOutput(entries = []) {
  studioScriptOutputEntries = Array.isArray(entries) ? [...entries] : [];
  if (!studioOutputLog) return;
  if (studioScriptOutputEntries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "studio-output-empty";
    empty.textContent = "No output.";
    studioOutputLog.replaceChildren(empty);
    return;
  }

  studioOutputLog.replaceChildren(
    ...studioScriptOutputEntries.map((entry) => {
      const level = String(entry?.level || "info").toLowerCase();
      const severity = level === "error"
        ? "error"
        : level === "warn" || level === "warning"
          ? "warn"
          : "print";
      const line = document.createElement("div");
      line.className = `studio-output-entry studio-output-entry--${severity}`;

      const scriptName = document.createElement("span");
      scriptName.className = "studio-output-entry-meta";
      scriptName.textContent = String(entry?.scriptName || "Runtime");
      scriptName.title = scriptName.textContent;

      const time = document.createElement("span");
      time.className = "studio-output-entry-time";
      const timestamp = Number(entry?.timestamp);
      time.textContent = Number.isFinite(timestamp)
        ? new Date(timestamp).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
          })
        : "--:--:--";

      const levelLabel = document.createElement("span");
      levelLabel.className = "studio-output-entry-level";
      levelLabel.textContent = `[${entry?.level || "info"}]`;

      const text = document.createElement("span");
      text.className = "studio-output-entry-text";
      text.textContent = String(entry?.text ?? "");
      line.append(scriptName, time, levelLabel, text);
      return line;
    })
  );
}

function setStudioOutputVisible(visible) {
  studioOutputVisible = Boolean(visible);
  studioOutputPanel?.toggleAttribute("hidden", !studioOutputVisible);
  studioOutputButton?.setAttribute("aria-pressed", String(studioOutputVisible));
  if (studioOutputVisible && studioScriptOutputEntries.length === 0) {
    setStudioOutput([]);
  }
  requestAnimationFrame(() => resizeRenderer());
}

function syncStudioTabState() {
  document.querySelectorAll(".studio-document-tab").forEach((tab) => {
    const isActive = tab.dataset.studioTab === activeStudioTabId;
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  });
  const editing = activeStudioTabId !== "baseplate";
  studioScriptEditorSurface?.toggleAttribute("hidden", !editing);
  if (editing) {
    activeStudioScript = studioScripts.find((script) => script.id === activeStudioTabId) || null;
    if (studioScriptHeader) {
      studioScriptHeader.textContent = activeStudioScript
        ? `${activeStudioScript.name} - ${activeStudioScript.scriptType}`
        : "Script";
    }
    setStudioScriptEditorSource(activeStudioScript?.source || "");
  } else {
    studioScriptEditorView?.contentDOM.blur();
    viewport?.focus({ preventScroll: true });
  }
}

function closeStudioTab(scriptId) {
  if (scriptId === "baseplate") return;
  document.querySelector(`.studio-document-tab[data-studio-tab="${CSS.escape(scriptId)}"]`)?.remove();
  if (activeStudioTabId === scriptId) {
    activeStudioTabId = "baseplate";
    activeStudioScript = null;
    syncStudioTabState();
  }
}

function openStudioScriptTab(script) {
  if (!script) return;
  activeStudioScript = script;
  activeStudioTabId = script.id;
  let tab = document.querySelector(
    `.studio-document-tab[data-studio-tab="${CSS.escape(script.id)}"]`
  );
  if (!tab) {
    tab = document.createElement("div");
    tab.className = "studio-document-tab";
    tab.dataset.studioTab = script.id;
    tab.setAttribute("role", "tab");
    tab.tabIndex = 0;
    tab.innerHTML = `<span></span><button class="studio-tab-close" type="button" aria-label="Close script tab">&times;</button>`;
    tab.addEventListener("click", (event) => {
      if (event.target.closest(".studio-tab-close")) return;
      activeStudioTabId = script.id;
      activeStudioScript = script;
      syncStudioTabState();
    });
    tab.querySelector(".studio-tab-close")?.addEventListener("click", (event) => {
      event.stopPropagation();
      closeStudioTab(script.id);
    });
    studioTabs?.append(tab);
  }
  tab.querySelector("span").textContent = script.name;
  syncStudioTabState();
  tab.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  studioScriptEditorView?.focus();
}

function selectStudioScript(script) {
  activeStudioScript = script || null;
  selectedStudioContainer = script || null;
  selectedExplorerNode = script?.id || null;
  selectedInstances.clear();
  primaryInstance = null;
  refreshSelectionState();
}

function clearSelectedStudioScript() {
  activeStudioScript = null;
  if (activeStudioTabId !== "baseplate") {
    activeStudioTabId = "baseplate";
    syncStudioTabState();
  }
}

function createStudioScript(source = defaultScriptSource(), scriptType = "Script", parentId = "workspace") {
  const script = {
    id: `studio-script-${nextStudioScriptId++}`,
    name: getNextContainerName(scriptType),
    scriptType,
    parentId,
    source
  };
  studioScripts.push(script);
  refreshExplorerTree();
  selectStudioScript(script);
  return script;
}

function normalizeScript(record) {
  if (!record || typeof record !== "object") return null;
  const id = String(record.id || `studio-script-${nextStudioScriptId++}`);
  const numericId = Number(id.match(/studio-script-(\d+)/)?.[1] || 0);
  nextStudioScriptId = Math.max(nextStudioScriptId, numericId + 1);
  return {
    id,
    name: String(record.name || record.scriptType || "Script").trim().slice(0, 64) || "Script",
    scriptType: record.scriptType === "LocalScript" ? "LocalScript" : "Script",
    parentId: String(record.parentId || "workspace"),
    source: String(record.source || "")
  };
}

async function updatePlaytestLoadingDetails() {
  const titleElement = document.querySelector(".loading-credit-title");
  const authorElement = document.querySelector(".loading-credit-author");
  if (!titleElement || !authorElement) return;

  titleElement.textContent = "Baseplate";
  authorElement.textContent = "Guest";
  try {
    const user = await window.kavora?.getUser?.();
    if (!window.__studioPlaytestActive) return;
    titleElement.textContent = "Baseplate";
    authorElement.textContent = user?.username?.trim() || "Guest";
  } catch {
    // Keep the safe local fallback labels.
  }
}

function getStudioParentId(value) {
  if (!value) return null;
  if (value.userData?.studioProperties) {
    return value.userData.studioProperties.parentId ?? null;
  }
  return value.parentId ?? null;
}

function isStudioObjectInWorkspace(object) {
  let parentId = object?.userData?.studioProperties?.parentId ?? null;
  const visited = new Set();
  while (parentId !== null && !visited.has(String(parentId))) {
    const normalizedParentId = String(parentId);
    if (normalizedParentId === "workspace") return true;
    visited.add(normalizedParentId);
    const parent = getExplorerInstanceById(normalizedParentId);
    if (!parent) return false;
    parentId = getStudioParentId(parent);
  }
  return false;
}

function getStudioPlaceParts({ includeNonWorkspace = false } = {}) {
  const surfaceValues = {
    Smooth: 0,
    Glue: 1,
    Weld: 2,
    Studs: 3,
    Inlet: 4,
    Universal: 5,
    Hinge: 6,
    Motor: 7,
    SteppingMotor: 8,
    SmoothNoOutlines: 10
  };
  const surfaceValue = (surface) => surfaceValues[surface] ?? 0;
  const rotationMatrix = (rotation) => {
    const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(
      THREE.MathUtils.degToRad(rotation.x),
      THREE.MathUtils.degToRad(rotation.y),
      THREE.MathUtils.degToRad(rotation.z)
    ));
    const elements = matrix.elements;
    return [
      elements[0], elements[4], elements[8],
      elements[1], elements[5], elements[9],
      elements[2], elements[6], elements[10]
    ];
  };

  return [...selectableObjects]
    .filter((object) => (
      object.userData.studioObjectType === "Baseplate" ||
      object.userData.studioObjectType === "SpawnLocation" ||
      object.userData.studioObjectType === "Part"
    ))
    .filter((object) => includeNonWorkspace || isStudioObjectInWorkspace(object))
    .map((object) => {
      const name = object.userData.instanceName;
      const properties = object.userData.studioProperties;
      const color = getRetroColorRgb(object.material.color);
      return {
        id: object.userData.studioId,
        name: properties.name || name,
        position: [properties.position.x, properties.position.y, properties.position.z],
        size: [properties.size.x, properties.size.y, properties.size.z],
        rotationEuler: [properties.rotation.x, properties.rotation.y, properties.rotation.z],
        rotation: rotationMatrix(properties.rotation),
        color,
        material: normalizePartMaterial(properties.material),
        transparency: properties.transparency,
        brickColor: properties.brickColorNumber || 0,
        brickColorName: properties.brickColorName || "Medium stone grey",
        brickColorNumber: properties.brickColorNumber || 0,
        anchored: properties.anchored ?? true,
        canCollide: properties.canCollide ?? true,
        parentId: properties.parentId || "workspace",
        shape: 1,
        topSurface: properties.topSurface || "Smooth",
        bottomSurface: properties.bottomSurface || "Smooth",
        leftSurface: properties.leftSurface || "Smooth",
        rightSurface: properties.rightSurface || "Smooth",
        frontSurface: properties.frontSurface || "Smooth",
        backSurface: properties.backSurface || "Smooth",
        surfaces: {
          top: surfaceValue(properties.topSurface),
          bottom: surfaceValue(properties.bottomSurface),
          left: surfaceValue(properties.leftSurface),
          right: surfaceValue(properties.rightSurface),
          front: surfaceValue(properties.frontSurface),
          back: surfaceValue(properties.backSurface)
        },
        isSpawnLocation: object.userData.studioObjectType === "SpawnLocation",
        enabled: object.userData.studioObjectType === "SpawnLocation"
      };
    });
}

function seedStudioRuntimeExplorer() {
  const instances = Array.isArray(window.__studioInstances)
    ? window.__studioInstances
    : [];
  const parts = Array.isArray(window.__studioRuntimeParts)
    ? window.__studioRuntimeParts
    : [];
  const instanceById = new Map(instances.map((instance) => [
    String(instance.id),
    instance
  ]));
  const isClientVisible = (value) => {
    let parentId = value?.parentId || "workspace";
    const visited = new Set();
    while (parentId && !visited.has(String(parentId))) {
      const normalizedParentId = String(parentId);
      if (
        normalizedParentId === "server-storage" ||
        normalizedParentId === "server-script-service"
      ) {
        return false;
      }
      visited.add(normalizedParentId);
      parentId = instanceById.get(normalizedParentId)?.parentId || null;
    }
    return true;
  };
  const normalize = (value) => ({
    ...value,
    __runtime: true,
    className: value.className || value.type || "Part",
    parentId: value.parentId === null
      ? null
      : (value.parentId || "workspace")
  });
  const runtimeInstances = instances.map(normalize);
  const runtimeParts = parts.map(normalize);
  window.__studioRuntimeExplorerSeed = {
    server: [...runtimeInstances, ...runtimeParts],
    client: [
      ...runtimeInstances,
      ...runtimeParts.filter(isClientVisible)
    ]
  };
  window.__studioRuntimeExplorer = window.__studioRuntimeExplorerSeed;
}

function stopPlaytest() {
  const hadPlaytestResources =
    window.__studioPlaytestActive ||
    window.__activeLuauRun ||
    (Array.isArray(window.__activeLuauStates) && window.__activeLuauStates.length > 0);
  if (!hadPlaytestResources) return;
  playtestGeneration += 1;
  window.__studioPlaytestGeneration = playtestGeneration;
  window.__studioPlaytestActive = false;
  refreshStudioGuiLayer();
  const activeLuauRun = window.__activeLuauRun;
  activeLuauRun?.cancel?.();
  window.__activeLuauRun = null;
  window.__studioRuntimeExplorer = null;
  window.__studioRuntimeExplorerSeed = null;
  window.dispatchEvent(new CustomEvent("luau:explorer-changed"));
  const states = Array.isArray(window.__activeLuauStates)
    ? window.__activeLuauStates
    : [];
  window.__activeLuauStates = [];
  if (states.length > 0) {
    window.__luauTeardownPromise = (
      activeLuauRun?.waitForCallbacks?.(1000) || Promise.resolve()
    ).then(() => new Promise((resolve) => {
      globalThis.setTimeout(() => {
        states.forEach((state) => {
          try { state?.destroy?.(); } catch {}
        });
        resolve();
      }, 100);
    }));
  }
  setStudioViewMode("client");
  const app = window.app;
  window.app = null;
  app?.deactivate?.();
  restoreGameFromStudio();
  window.__studioPlaceParts = null;
  window.__studioRuntimeParts = null;
  window.__studioScripts = null;
  window.__studioInstances = null;
  const baseline = playtestStudioBaseline;
  playtestStudioBaseline = null;
  if (baseline) {
    // Runtime records are intentionally separate from authored Studio
    // objects. Restore the baseline defensively as well, so an editor path
    // can never leak a server-view mutation into the actual place.
    restoreStudioState(baseline);
  }
  syncPlaytestControls();
}

function mountGameInStudio() {
  const gameShell = document.getElementById("game-shell");
  if (!gameShell || !viewport) return;
  viewport.append(gameShell);
  gameShell.removeAttribute("hidden");
  setStudioViewMode(studioViewMode);
}

function restoreGameFromStudio() {
  const gameShell = document.getElementById("game-shell");
  if (!gameShell || gameShell.parentElement === document.body) return;
  document.body.append(gameShell);
  gameShell.setAttribute("hidden", "");
}

function bindPlaytestControls() {
  studioPlayButton?.addEventListener("click", startPlaytest);
  studioStopButton?.addEventListener("click", stopPlaytest);
}

function resizeRenderer() {
  if (!renderer || !camera || !viewport) return;
  const width = Math.max(viewport.clientWidth, 1);
  const height = Math.max(viewport.clientHeight, 1);
  renderer.setSize(width, height, false);
  composer?.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function applyCameraRotation() {
  if (!camera) return;
  camera.rotation.order = "YXZ";
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
}

function registerSelectable(name, object, size, propertyOverrides = {}) {
  object.userData.instanceName = name;
  if (propertyOverrides.studioId || object.userData.studioId) {
    object.userData.studioId = propertyOverrides.studioId || object.userData.studioId;
  } else {
    let studioId;
    do {
      studioId = `studio-instance-${nextStudioInstanceId++}`;
    } while (
      [...selectableObjects].some(
        (entry) => String(entry.userData.studioId) === studioId
      ) ||
      studioInstances.some((entry) => String(entry.id) === studioId)
    );
    object.userData.studioId = studioId;
  }
  object.userData.studioObjectType =
    object.userData.studioObjectType ||
    (name.startsWith("Part") ? "Part" : name);
  object.userData.studioBaseSize = new THREE.Vector3(...size);
  object.userData.studioProperties = {
    name,
    position: object.position.clone(),
    size: object.userData.studioBaseSize.clone(),
    rotation: new THREE.Vector3(
      THREE.MathUtils.radToDeg(object.rotation.x),
      THREE.MathUtils.radToDeg(object.rotation.y),
      THREE.MathUtils.radToDeg(object.rotation.z)
    ),
    brickColorName: getNearestBrickColor(object.material.color)?.name || "Medium stone grey",
    brickColorNumber: getNearestBrickColor(object.material.color)?.number || 194,
    material: "Plastic",
    anchored: true,
    canCollide: true,
    transparency: 0,
    topSurface: "Smooth",
    bottomSurface: "Smooth",
    leftSurface: "Smooth",
    rightSurface: "Smooth",
    frontSurface: "Smooth",
    backSurface: "Smooth",
    parentId: "workspace",
    archivable: true,
    ...propertyOverrides
  };
  selectableObjects.add(object);
}

function appendExplorerItem(object) {
  refreshExplorerTree();
}

function renameExplorerItem(object, nextName) {
  refreshExplorerTree();
}

function getExplorerInstanceById(id) {
  if (!id) return null;
  const runtimeValues = getRuntimeExplorerValues();
  const runtimeMatch = runtimeValues?.find((instance) => instance.id === id);
  if (runtimeMatch) return runtimeMatch;
  return ROOT_EXPLORER_INSTANCES.find((instance) => instance.id === id) ||
    studioInstances.find((instance) => instance.id === id) ||
    [...selectableObjects].find((object) => object.userData.studioId === id) ||
    studioScripts.find((script) => script.id === id) ||
    null;
}

function getExplorerInstanceInfo(value) {
  if (!value) return null;
  if (value.__runtime) {
    const className = value.scriptType || value.className;
    return {
      id: value.id,
      className,
      name: value.name,
      parentId: value.parentId === null ? null : (value.parentId || "workspace"),
      icon: STUDIO_CLASS_ICONS[className] || value.icon || "uploads/Part.png",
      runtime: true
    };
  }
  if (value.userData?.studioId) {
    const properties = value.userData.studioProperties;
    return {
      id: value.userData.studioId,
      className: value.userData.studioObjectType,
      name: properties?.name || value.userData.instanceName,
      parentId: properties?.parentId === null
        ? null
        : (properties?.parentId || "workspace"),
      icon: STUDIO_CLASS_ICONS[value.userData.studioObjectType] || "uploads/Part.png",
      object: value
    };
  }
  const className = value.scriptType || value.className;
  return {
    id: value.id,
    className,
    name: value.name,
    parentId: value.parentId === null ? null : (value.parentId || "workspace"),
    icon: STUDIO_CLASS_ICONS[className] || value.icon || "uploads/Part.png",
    script: value.scriptType ? value : null,
    node: value.className ? value : null
  };
}

function getExplorerValueId(value) {
  return value?.userData?.studioId || value?.id || null;
}

function getExplorerValueClassName(value) {
  return value?.userData?.studioObjectType || value?.className || value?.scriptType || "Instance";
}

function getExplorerValueParentId(value) {
  return value?.userData?.studioProperties?.parentId ||
    value?.parentId ||
    "workspace";
}

function isCoreExplorerValue(value) {
  const id = getExplorerValueId(value);
  return CORE_INSTANCE_IDS.has(String(id));
}

function clearHierarchyDragVisuals() {
  document.querySelectorAll(".studio-tree-item.is-dragging, .studio-tree-item.is-drop-target")
    .forEach((row) => row.classList.remove("is-dragging", "is-drop-target"));
  hierarchyDragGhost?.remove();
  hierarchyDragGhost = null;
}

function getHierarchyDragValue(row) {
  return row?._studioObject || row?._studioNode || row?._studioScript || null;
}

function isHierarchyDescendant(sourceId, possibleDescendantId) {
  let currentId = String(possibleDescendantId || "");
  const visited = new Set();
  while (currentId && !visited.has(currentId)) {
    if (currentId === String(sourceId)) return true;
    visited.add(currentId);
    const current = getExplorerInstanceById(currentId);
    currentId = String(getExplorerValueParentId(current) || "");
    if (currentId === "workspace") return false;
  }
  return false;
}

function canDropExplorerValue(source, target) {
  if (!source || !target) return false;
  const sourceId = getExplorerValueId(source);
  const targetId = getExplorerValueId(target);
  if (!sourceId || !targetId || sourceId === targetId) return false;
  if (isCoreExplorerValue(source)) return false;
  if (isHierarchyDescendant(sourceId, targetId)) return false;
  return String(getExplorerValueParentId(source)) !== String(targetId);
}

function setExplorerValueParent(value, parentId) {
  if (value?.userData?.studioProperties) {
    value.userData.studioProperties.parentId = parentId;
  } else if (value) {
    value.parentId = parentId;
  }
}

function reparentExplorerValue(source, target) {
  if (window.__studioPlaytestActive) return false;
  if (!canDropExplorerValue(source, target)) return false;
  const parentId = String(getExplorerValueId(target));
  runWithHistory(() => {
    setExplorerValueParent(source, parentId);
    selectedExplorerNode = getExplorerValueId(source);
    refreshExplorerTree();
    updateExplorerSelection();
  });
  return true;
}

function createHierarchyDragGhost(value) {
  const info = getExplorerInstanceInfo(value);
  if (!info) return null;
  const ghost = document.createElement("div");
  ghost.className = "studio-hierarchy-drag-ghost";
  ghost.innerHTML = `
    <img src="${info.icon}" alt="">
    <span>${escapeScriptHtml(info.name)}</span>
  `;
  document.body.append(ghost);
  hierarchyDragGhost = ghost;
  return ghost;
}

function handleExplorerDragStart(event, row, value) {
  if (
    !value ||
    isCoreExplorerValue(value) ||
    event.target?.closest?.(".studio-tree-add")
  ) {
    event.preventDefault();
    return;
  }
  hierarchyDragState = {
    source: value,
    sourceId: String(getExplorerValueId(value)),
    row
  };
  row.classList.add("is-dragging");
  const ghost = createHierarchyDragGhost(value);
  if (ghost && event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", hierarchyDragState.sourceId);
    event.dataTransfer.setDragImage(ghost, 14, 14);
  }
}

function handleExplorerDragOver(event, row) {
  const target = getHierarchyDragValue(row);
  const source = hierarchyDragState?.source;
  if (!canDropExplorerValue(source, target)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  document.querySelectorAll(".studio-tree-item.is-drop-target")
    .forEach((item) => item.classList.remove("is-drop-target"));
  row.classList.add("is-drop-target");
}

function handleExplorerDrop(event, row) {
  const source = hierarchyDragState?.source;
  const target = getHierarchyDragValue(row);
  if (!canDropExplorerValue(source, target)) return;
  event.preventDefault();
  reparentExplorerValue(source, target);
  clearHierarchyDragVisuals();
  hierarchyDragState = null;
}

function handleExplorerDragEnd() {
  clearHierarchyDragVisuals();
  hierarchyDragState = null;
}

function handleExplorerDrag(event) {
  if (!hierarchyDragGhost || !Number.isFinite(event.clientX)) return;
  hierarchyDragGhost.style.left = `${event.clientX + 12}px`;
  hierarchyDragGhost.style.top = `${event.clientY + 12}px`;
}

function closeAddChildMenu() {
  addChildMenu?.remove();
  addChildMenu = null;
}

function createExplorerRow(value, depth) {
  const info = getExplorerInstanceInfo(value);
  if (!info) return null;

  const row = document.createElement("div");
  row.className = "studio-tree-item";
  row.dataset.instanceId = info.id;
  row.dataset.parentId = info.parentId || "";
  row.dataset.depth = String(depth);
  row.setAttribute("role", "treeitem");
  row.tabIndex = 0;
  row._studioObject = info.object || null;
  row._studioNode = info.node || null;
  row._studioScript = info.script || null;
  row.classList.toggle("is-runtime", Boolean(info.runtime));
  const dragValue = getHierarchyDragValue(row);
  row.draggable = Boolean(!info.runtime && dragValue && !isCoreExplorerValue(dragValue));
  row.classList.toggle("is-core", Boolean(dragValue && isCoreExplorerValue(dragValue)));
  row.innerHTML = `
    <img src="${info.icon}" alt="">
    <span>${escapeScriptHtml(info.name)}</span>
    <button class="studio-tree-add" type="button" aria-label="Add child to ${escapeScriptHtml(info.name)}">+</button>
  `;

  const select = (event) => {
    if (event?.target?.closest(".studio-tree-add")) return;
    selectedExplorerNode = info.id;
    if (info.object) {
      selectInstance(info.object, {
        additive: event?.ctrlKey || event?.metaKey,
        range: event?.shiftKey
      });
    } else if (info.script) {
      selectStudioScript(info.script);
    } else if (info.node) {
      selectStudioContainer(info.node);
    } else {
      clearSelectedStudioScript();
      selectedStudioContainer = null;
      selectedInstances.clear();
      primaryInstance = null;
      refreshSelectionState();
    }
  };
  row.addEventListener("click", select);
  row.addEventListener("dragstart", (event) => {
    handleExplorerDragStart(event, row, dragValue);
  });
  row.addEventListener("drag", handleExplorerDrag);
  row.addEventListener("dragover", (event) => {
    handleExplorerDragOver(event, row);
  });
  row.addEventListener("dragleave", (event) => {
    if (!row.contains(event.relatedTarget)) {
      row.classList.remove("is-drop-target");
    }
  });
  row.addEventListener("drop", (event) => {
    handleExplorerDrop(event, row);
  });
  row.addEventListener("dragend", handleExplorerDragEnd);
  row.addEventListener("dblclick", () => {
    if (info.script) openStudioScriptTab(info.script);
  });
  row.addEventListener("keydown", (event) => {
    if (event.code !== "Enter" && event.code !== "Space") return;
    event.preventDefault();
    select(event);
  });
  row.addEventListener("contextmenu", (event) => {
    if (info.script) {
      event.preventDefault();
      selectStudioScript(info.script);
      showScriptContextMenu(event, info.script);
      return;
    }
    if (!info.object && !info.node) return;
    event.preventDefault();
    if (info.object) {
      if (!selectedInstances.has(info.object)) selectInstance(info.object);
      showExplorerContextMenu(event, info.object);
    } else {
      selectStudioContainer(info.node);
      showExplorerContextMenu(event, info.node);
    }
  });
  row.querySelector(".studio-tree-add")?.addEventListener("click", (event) => {
    event.stopPropagation();
    openAddChildMenu(event.currentTarget, info.id);
  });
  if (info.runtime) {
    row.querySelector(".studio-tree-add")?.remove();
  }
  return row;
}

function getRuntimeExplorerValues() {
  if (!window.__studioPlaytestActive) return null;
  const mode = studioViewMode === "server" ? "server" : "client";
  const values = window.__studioRuntimeExplorer?.[mode];
  return Array.isArray(values) ? values : null;
}

function getExplorerChildren(parentId) {
  const runtimeValues = getRuntimeExplorerValues();
  const values = runtimeValues || [
    ...ROOT_EXPLORER_INSTANCES,
    ...studioInstances,
    ...[...selectableObjects],
    ...studioScripts
  ];
  return values.filter((value) => {
    const info = getExplorerInstanceInfo(value);
    return (info?.parentId || null) === parentId;
  });
}

function selectStudioContainer(container) {
  if (!container || !container.className) return;
  clearSelectedStudioScript();
  selectedStudioContainer = container;
  selectedExplorerNode = container.id;
  selectedInstances.clear();
  primaryInstance = null;
  refreshSelectionState();
}

function appendExplorerBranch(tree, value, depth) {
  const row = createExplorerRow(value, depth);
  if (!row) return;
  tree.append(row);
  getExplorerChildren(getExplorerInstanceInfo(value).id)
    .forEach((child) => appendExplorerBranch(tree, child, depth + 1));
}

function isStudioLightClass(className) {
  return LIGHT_CLASS_NAMES.has(String(className || ""));
}

function getStudioBasePartObject(id) {
  const object = [...selectableObjects].find((candidate) =>
    String(candidate.userData?.studioId || "") === String(id)
  );
  return object && BASE_PART_CLASS_NAMES.has(
    String(object.userData?.studioObjectType || "")
  )
    ? object
    : null;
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

function disposeStudioLightRenderer(id) {
  const entry = studioLightRenderers.get(String(id));
  if (!entry) return;
  const hasOtherLight = [...studioLightRenderers.entries()].some(
    ([otherId, other]) =>
      otherId !== String(id) &&
      other.parentObject === entry.parentObject
  );
  if (!hasOtherLight) entry.parentObject.castShadow = entry.parentCastShadow;
  entry.anchor?.parent?.remove(entry.anchor);
  entry.light?.dispose?.();
  studioLightRenderers.delete(String(id));
}

function syncStudioLightRenderer(instance) {
  if (!instance || !isStudioLightClass(instance.className)) return;
  const id = String(instance.id);
  const parent = getStudioBasePartObject(instance.parentId);
  if (!parent) {
    disposeStudioLightRenderer(id);
    return;
  }

  let entry = studioLightRenderers.get(id);
  if (!entry || entry.className !== instance.className) {
    disposeStudioLightRenderer(id);
    const lightColor = createRetroColorFromRgb(instance.color || DEFAULT_LIGHT_PROPERTIES.color);
    const light = instance.className === "SpotLight"
      ? new THREE.SpotLight(
          lightColor,
          Number(instance.brightness) || DEFAULT_LIGHT_PROPERTIES.brightness,
          Number(instance.range) || DEFAULT_LIGHT_PROPERTIES.range,
          THREE.MathUtils.degToRad(
            Number.isFinite(Number(instance.angle))
              ? Number(instance.angle)
              : DEFAULT_LIGHT_PROPERTIES.angle
          ),
          0.15,
          2
        )
      : new THREE.PointLight(
          lightColor,
          Number(instance.brightness) || DEFAULT_LIGHT_PROPERTIES.brightness,
          Number(instance.range) || DEFAULT_LIGHT_PROPERTIES.range,
          2
        );
    const anchor = new THREE.Object3D();
    const target = instance.className === "SpotLight"
      ? new THREE.Object3D()
      : null;
    anchor.add(light);
    if (target) {
      anchor.add(target);
      light.target = target;
    }
    scene.add(anchor);
    const parentCastShadow = parent.castShadow;
    parent.castShadow = false;
    entry = {
      className: instance.className,
      parentObject: parent,
      parentCastShadow,
      anchor,
      light,
      target
    };
    studioLightRenderers.set(id, entry);
  } else if (entry.parentObject !== parent) {
    disposeStudioLightRenderer(id);
    return syncStudioLightRenderer(instance);
  }

  parent.updateMatrixWorld(true);
  const direction = instance.className === "SpotLight"
    ? getLightFaceVector(instance.face)
    : new THREE.Vector3(0, 1, 0);
  const localOffset = direction.clone().multiplyScalar(0.5);
  const lightOffset = new THREE.Vector3(
    Math.sign(direction.x) * 0.025,
    Math.sign(direction.y) * 0.025,
    Math.sign(direction.z) * 0.025
  );
  localOffset.add(lightOffset);
  entry.anchor.position.copy(parent.localToWorld(localOffset));
  entry.anchor.quaternion.copy(parent.getWorldQuaternion(new THREE.Quaternion()));
  entry.anchor.scale.setScalar(1);
  entry.light.color.copy(
    createRetroColorFromRgb(instance.color || DEFAULT_LIGHT_PROPERTIES.color)
  );
  entry.light.intensity = Math.max(0, Number(instance.brightness) || 0);
  entry.light.distance = Math.max(0, Number(instance.range) || 0);
  entry.light.castShadow = Boolean(instance.shadows);
  entry.light.visible = instance.enabled !== false;
  if (entry.className === "SpotLight") {
    entry.light.angle = THREE.MathUtils.degToRad(
      THREE.MathUtils.clamp(
        Number.isFinite(Number(instance.angle))
          ? Number(instance.angle)
          : DEFAULT_LIGHT_PROPERTIES.angle,
        0,
        179
      )
    );
    entry.target?.position.copy(getLightFaceVector(instance.face));
  }
  entry.anchor.updateMatrixWorld(true);
  entry.target?.updateMatrixWorld(true);
  entry.light.updateMatrixWorld(true);
}

function syncStudioLights() {
  const liveIds = new Set();
  studioInstances.forEach((instance) => {
    if (!isStudioLightClass(instance.className)) return;
    liveIds.add(String(instance.id));
    syncStudioLightRenderer(instance);
  });
  [...studioLightRenderers.keys()]
    .filter((id) => !liveIds.has(id))
    .forEach((id) => disposeStudioLightRenderer(id));
}

function refreshExplorerTree() {
  const tree = document.querySelector(".studio-explorer-tree");
  if (!tree) return;
  closeAddChildMenu();
  tree.replaceChildren();
  const runtimeValues = getRuntimeExplorerValues();
  (runtimeValues || ROOT_EXPLORER_INSTANCES)
    .filter((instance) => instance.parentId === null)
    .forEach((root) => appendExplorerBranch(tree, root, 0));
  updateExplorerSelection();
  if (!runtimeValues) syncStudioLights();
  refreshStudioGuiLayer();
}

function refreshStudioGuiLayer() {
  if (!viewport) return;
  if (!studioGuiLayer) {
    studioGuiLayer = createGuiLayer(viewport, { interactive: false, id: "studio-gui-layer" });
    if (!studioGuiLayer) return;
  }
  // During a playtest the game owns an interactive GUI layer instead.
  const playtesting = Boolean(window.__studioPlaytestActive);
  studioGuiLayer.setHidden(playtesting);
  if (!playtesting) studioGuiLayer.render(studioInstances);
}

function openAddChildMenu(anchor, parentId) {
  if (window.__studioPlaytestActive) return;
  closeAddChildMenu();
  const menu = document.createElement("div");
  menu.className = "studio-add-menu";
  menu.setAttribute("role", "menu");
  const parentClassName = String(getExplorerInstanceById(parentId)?.className || "");
  const isGuiParent = parentId === "starter-gui" || isGuiClassName(parentClassName);
  const menuTypes = !isGuiParent
    ? USABLE_INSTANCE_TYPES
    : [
        ...GUI_INSERTABLE_TYPES.filter((type) => {
          if (parentId === "starter-gui") return type.className === "ScreenGui";
          if (parentClassName === "ScreenGui") return GUI_OBJECT_CLASS_NAMES.has(type.className);
          if (GUI_OBJECT_CLASS_NAMES.has(parentClassName)) {
            return GUI_OBJECT_CLASS_NAMES.has(type.className) || type.className.startsWith("UI");
          }
          return false;
        }),
        ...USABLE_INSTANCE_TYPES.filter((type) => (
          type.className === "LocalScript" || type.className === "Folder"
        ))
      ];
  menuTypes.forEach((type) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.innerHTML = `<img src="${type.icon}" alt=""><span>${type.label}</span>`;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      addStudioChild(type.className, parentId);
      closeAddChildMenu();
    });
    menu.append(button);
  });
  const rect = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(rect.right + 4, window.innerWidth - 170))}px`;
  menu.style.top = `${Math.max(4, Math.min(rect.top, window.innerHeight - 220))}px`;
  document.body.append(menu);
  addChildMenu = menu;
}

function getNextPartName() {
  const names = new Set([
    ...[...selectableObjects].map((object) => object.userData.instanceName),
    ...studioInstances.map((instance) => instance.name),
    ...studioScripts.map((script) => script.name)
  ]);
  let index = 1;
  while (names.has(index === 1 ? "Part" : `Part${index}`)) index += 1;
  return index === 1 ? "Part" : `Part${index}`;
}

function insertStudioPart(parentId = "workspace", className = "Part") {
  if (typeof parentId !== "string" || !parentId) parentId = "workspace";
  if (!camera || !scene || !isStudioVisible() || window.__studioPlaytestActive) return;

  runWithHistory(() => {
    const size = className === "SpawnLocation"
      ? new THREE.Vector3(6, 1, 6)
      : new THREE.Vector3(4, 1, 2);
    const halfSize = size.x * 0.5;
    const ray = new THREE.Vector2(0, 0);
    raycaster.setFromCamera(ray, camera);

    const surfaces = [...selectableObjects];
    const hit = raycaster.intersectObjects(surfaces, false)[0] || null;
    const position = new THREE.Vector3();

    if (hit) {
      const normal = hit.face
        ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
        : raycaster.ray.direction.clone().negate();
      if (normal.dot(raycaster.ray.direction) > 0) normal.negate();
      position.copy(hit.point).addScaledVector(normal, halfSize + 0.02);
    } else {
      position.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 8);
    }
    snapVectorToMoveStep(position);

    const part = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      createRetroMaterial(MEDIUM_STONE_GREY)
    );
    part.name = className === "SpawnLocation"
      ? getNextContainerName("SpawnLocation")
      : getNextPartName();
    part.position.copy(position);
    part.scale.copy(size);
    part.castShadow = true;
    part.receiveShadow = true;
    part.userData.studioObjectType = className;
    scene.add(part);
    registerSelectable(part.name, part, [1, 1, 1], {
      brickColorName: "Medium stone grey",
      brickColorNumber: 194,
      parentId
    });
    updateObjectProperty(part, "size", size);
    appendExplorerItem(part);
    selectInstance(part);
  });
}

function getNextContainerName(className) {
  const names = new Set([
    ...studioInstances.map((instance) => instance.name),
    ...studioScripts.map((script) => script.name),
    ...[...selectableObjects].map((object) => object.userData.instanceName)
  ]);
  let index = 1;
  while (names.has(index === 1 ? className : `${className}${index}`)) index += 1;
  return index === 1 ? className : `${className}${index}`;
}

function addStudioChild(className, parentId) {
  if (window.__studioPlaytestActive) return;
  if (className === "Part" || className === "SpawnLocation") {
    insertStudioPart(parentId, className);
    return;
  }
  if (className === "Script" || className === "LocalScript") {
    runWithHistory(() => createStudioScript(
      className === "LocalScript"
        ? '-- LocalScript\\nprint("LocalScript running")'
        : defaultScriptSource(),
      className,
      parentId
    ));
    return;
  }
  runWithHistory(() => {
    const lightProperties = LIGHT_CLASS_NAMES.has(className)
      ? {
          ...DEFAULT_LIGHT_PROPERTIES,
          ...(className === "PointLight" ? { angle: undefined, face: undefined } : {})
        }
      : {};
    studioInstances.push({
      id: `studio-instance-${nextStudioInstanceId++}`,
      className,
      name: getNextContainerName(className),
      parentId: parentId || "workspace",
      icon: STUDIO_CLASS_ICONS[className] || "uploads/Part.png",
      primaryPartId: className === "Model" ? null : undefined,
      worldPivot: className === "Model" ? [0, 0, 0] : undefined,
      scale: className === "Model" ? 1 : undefined,
      archivable: true,
      ...(className === "Humanoid" ? { ...DEFAULT_HUMANOID_PROPERTIES } : {}),
      ...(isGuiClassName(className) ? { gui: defaultGui(className) } : {}),
      ...lightProperties
    });
    refreshExplorerTree();
  });
}

function cloneStudioScript(source) {
  if (!source || window.__studioPlaytestActive) return;

  runWithHistory(() => {
    const clone = {
      id: `studio-script-${nextStudioScriptId++}`,
      name: getNextContainerName(source.scriptType),
      scriptType: source.scriptType,
      parentId: source.parentId || "workspace",
      source: source.source
    };
    studioScripts.push(clone);
    refreshExplorerTree();
    selectStudioScript(clone);
  });
}

function deleteStudioScript(script) {
  if (!script || window.__studioPlaytestActive) return;

  runWithHistory(() => {
    const wasActive = activeStudioScript?.id === script.id ||
      activeStudioTabId === script.id;
    studioScripts = studioScripts.filter((entry) => entry.id !== script.id);
    closeStudioTab(script.id);
    if (wasActive) {
      activeStudioScript = null;
      activeStudioTabId = "baseplate";
      syncStudioTabState();
    }
    if (selectedExplorerNode === script.id) selectedExplorerNode = null;
    refreshExplorerTree();
    updateExplorerSelection();
  });
}

function getStudioContainerDescendantIds(containerId) {
  const ids = new Set([String(containerId)]);
  let changed = true;
  while (changed) {
    changed = false;
    studioInstances.forEach((instance) => {
      if (ids.has(String(instance.parentId)) && !ids.has(String(instance.id))) {
        ids.add(String(instance.id));
        changed = true;
      }
    });
    studioScripts.forEach((script) => {
      if (ids.has(String(script.parentId)) && !ids.has(String(script.id))) {
        ids.add(String(script.id));
        changed = true;
      }
    });
  }
  return ids;
}

function deleteStudioContainer(container) {
  if (
    !container ||
    window.__studioPlaytestActive ||
    ROOT_EXPLORER_INSTANCES.some((entry) => entry.id === container.id)
  ) return;

  runWithHistory(() => {
    const ids = getStudioContainerDescendantIds(container.id);
    [...selectableObjects]
      .filter((object) => ids.has(String(object.userData.studioProperties?.parentId)))
      .forEach((object) => {
        disposeSurfaceOverlays(object);
        selectableObjects.delete(object);
        scene.remove(object);
        object.geometry?.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.filter(Boolean).forEach((material) => {
          material.map?.dispose();
          material.dispose();
        });
      });
    studioInstances = studioInstances.filter((instance) => !ids.has(String(instance.id)));
    studioScripts = studioScripts.filter((script) => !ids.has(String(script.id)));
    if (ids.has(String(activeStudioTabId))) {
      closeStudioTab(activeStudioTabId);
      activeStudioTabId = "baseplate";
      activeStudioScript = null;
      syncStudioTabState();
    }
    selectedStudioContainer = null;
    selectedExplorerNode = null;
    selectedInstances.clear();
    primaryInstance = null;
    refreshExplorerTree();
    refreshSelectionState();
  });
}

function cloneStudioContainer(source) {
  if (!source || window.__studioPlaytestActive) return;

  runWithHistory(() => {
    const ids = getStudioContainerDescendantIds(source.id);
    const idMap = new Map();
    const cloneId = (prefix) => `${prefix}-${nextStudioInstanceId++}`;
    const depthOf = (instance) => {
      let depth = 0;
      let parentId = instance.parentId;
      while (ids.has(String(parentId))) {
        depth += 1;
        parentId = studioInstances.find((entry) => String(entry.id) === String(parentId))?.parentId;
      }
      return depth;
    };
    const clonedContainers = studioInstances
      .filter((instance) => ids.has(String(instance.id)))
      .sort((left, right) => depthOf(left) - depthOf(right))
      .map((instance) => {
        const id = cloneId("studio-instance");
        idMap.set(String(instance.id), id);
        return {
          ...instance,
          id,
          name: getNextContainerName(instance.className),
          parentId: idMap.get(String(instance.parentId)) || instance.parentId || "workspace",
          primaryPartId: instance.primaryPartId || null,
          worldPivot: Array.isArray(instance.worldPivot) ? [...instance.worldPivot] : [0, 0, 0],
          scale: Number(instance.scale) > 0 ? Number(instance.scale) : 1,
          icon: STUDIO_CLASS_ICONS[instance.className] || instance.icon || "uploads/Part.png",
          ...(isGuiClassName(instance.className) ? { gui: cloneGui(instance.gui) } : {})
        };
      });
    const clonedScripts = studioScripts
      .filter((script) => ids.has(String(script.id)))
      .map((script) => ({
        ...script,
        id: `studio-script-${nextStudioScriptId++}`,
        name: getNextContainerName(script.scriptType),
        parentId: idMap.get(String(script.parentId)) || source.parentId || "workspace"
      }));
    studioInstances.push(...clonedContainers);
    studioScripts.push(...clonedScripts);
    const clone = clonedContainers.find((instance) => instance.className === source.className) || clonedContainers[0];
    selectedStudioContainer = clone || null;
    selectedExplorerNode = clone?.id || null;
    refreshExplorerTree();
    refreshSelectionState();
  });
}

function cloneStudioObject(source) {
  if (
    window.__studioPlaytestActive ||
    !source?.userData?.studioProperties ||
    !scene
  ) return;

  runWithHistory(() => {
    // Preserve multi-selection cloning when the chosen part belongs to the
    // active selection.
    const sources = selectedInstances.has(source)
      ? [...selectedInstances]
      : [source];
    const clones = sources.map((sourceObject) => {
      const sourceProperties = sourceObject.userData.studioProperties;
      const clone = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        createRetroMaterial(sourceObject.material.color)
      );

      clone.name = sourceProperties.name || sourceObject.userData.instanceName;
      clone.position.copy(sourceProperties.position);
      clone.rotation.copy(sourceObject.rotation);
      clone.scale.set(
        sourceProperties.size.x,
        sourceProperties.size.y,
        sourceProperties.size.z
      );
      clone.castShadow = true;
      clone.receiveShadow = true;
      clone.userData.studioObjectType = sourceObject.userData.studioObjectType;
      scene.add(clone);

      registerSelectable(clone.name, clone, [1, 1, 1], {
        name: clone.name,
        parentId: sourceProperties.parentId || "workspace",
        position: clone.position.clone(),
        size: sourceProperties.size.clone(),
        rotation: sourceProperties.rotation.clone(),
        brickColorName: sourceProperties.brickColorName,
        brickColorNumber: sourceProperties.brickColorNumber,
        material: normalizePartMaterial(sourceProperties.material),
        anchored: sourceProperties.anchored,
        canCollide: sourceProperties.canCollide,
        transparency: sourceProperties.transparency,
        topSurface: sourceProperties.topSurface,
        bottomSurface: sourceProperties.bottomSurface,
        leftSurface: sourceProperties.leftSurface,
        rightSurface: sourceProperties.rightSurface,
        frontSurface: sourceProperties.frontSurface,
        backSurface: sourceProperties.backSurface
      });
      updateObjectProperty(clone, "material", sourceProperties.material);
      updateObjectProperty(clone, "size", sourceProperties.size.clone());
      // Duplicate authored child scripts with the Part. Without this, a
      // duplicated KillBrick looks identical in Studio but has no Script in
      // playtest, so only the original brick responds to Touched.
      const sourceId = String(sourceObject.userData.studioId || "");
      const cloneId = String(clone.userData.studioId || "");
      studioScripts
        .filter((script) => String(script.parentId || "") === sourceId)
        .forEach((script) => {
          studioScripts.push({
            ...script,
            id: `studio-script-${nextStudioScriptId++}`,
            name: getNextContainerName(script.scriptType),
            parentId: cloneId,
            source: String(script.source || "")
          });
        });
      appendExplorerItem(clone);
      return clone;
    });

    selectedInstances = new Set(clones);
    primaryInstance = clones.at(-1) || null;
    refreshSelectionState();
  });
}

function closeExplorerContextMenu() {
  explorerContextMenu?.remove();
  explorerContextMenu = null;
}

function closeBrickColorMenu() {
  brickColorMenu?.remove();
  brickColorMenu = null;
}

function applyBrickColor(entry) {
  if (!entry || window.__studioPlaytestActive) return;
  const targets = selectedInstances.size > 0
    ? [...selectedInstances]
    : (primaryInstance ? [primaryInstance] : []);
  if (targets.length === 0) return;

  runWithHistory(() => {
    targets.forEach((object) => {
      const properties = object.userData.studioProperties;
      properties.brickColorName = entry.name;
      properties.brickColorNumber = Number(entry.number);
      setRetroColorFromRgb(object.material.color, entry.rgb);
      syncPartMaterialColor(object.material);
      updateNeonAura(
        object,
        properties.material,
        properties.transparency
      );
      updateSurfaceOverlays(object);
    });
  });
  closeBrickColorMenu();
  refreshSelectionState();
}

function openBrickColorMenu(object, anchor) {
  closeBrickColorMenu();
  if (!object || brickColors.length === 0 || window.__studioPlaytestActive) return;

  const menu = document.createElement("div");
  menu.className = "studio-brickcolor-menu";
  menu.setAttribute("role", "menu");
  const outlineWidth = 1;
  const hexWidth = 21 + outlineWidth * 2;
  const hexHeight = 26 + outlineWidth * 2;
  // Pointy-top hexagons use a full-width horizontal step and a 3/4-height
  // vertical step. Every other axial row is shifted by half a hex width.
  const horizontalStep = hexWidth;
  const verticalStep = hexHeight * 0.75;
  const menuPadding = 8;
  const sortedColors = brickColors.slice().sort((left, right) => {
    const a = getBrickColorSortKey(left);
    const b = getBrickColorSortKey(right);
    return a.hue - b.hue ||
      b.saturation - a.saturation ||
      a.value - b.value ||
      left.name.localeCompare(right.name);
  });

  const shadingRowNumbers = [
    26,   // Black
    199,  // Dark stone grey
    194,  // Medium stone grey
    1002, // Mid gray
    325,  // Quill grey
    348,  // Lily white
    1003, // Really black
    302,  // Smoky grey
    311,  // Fossil
    320,  // Ghost grey
    335,  // Pearl
    1001  // Institutional white
  ];
  const shadingColors = shadingRowNumbers
    .map((number) => sortedColors.find((entry) => Number(entry.number) === number))
    .filter(Boolean);
  const shadingGap = 12;
  const shadingStep = horizontalStep;
  const honeycombRadius = 8;
  const axialSlots = [];
  for (let q = -honeycombRadius; q <= honeycombRadius; q += 1) {
    for (let r = -honeycombRadius; r <= honeycombRadius; r += 1) {
      const s = -q - r;
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) > honeycombRadius) {
        continue;
      }
      axialSlots.push({
        q,
        r,
        x: (q + r * 0.5) * horizontalStep,
        y: r * verticalStep
      });
    }
  }
  axialSlots.sort((left, right) => (
    left.x ** 2 + left.y ** 2
  ) - (
    right.x ** 2 + right.y ** 2
  ));
  const honeycombSlots = axialSlots.slice(0, sortedColors.length);
  const minX = Math.min(...honeycombSlots.map((slot) => slot.x));
  const maxX = Math.max(...honeycombSlots.map((slot) => slot.x));
  const minY = Math.min(...honeycombSlots.map((slot) => slot.y));
  const maxY = Math.max(...honeycombSlots.map((slot) => slot.y));
  const mainWidth = menuPadding * 2 + maxX - minX + hexWidth;
  const mainHeight = menuPadding * 2 + maxY - minY + hexHeight;
  const shadingWidth = menuPadding * 2 +
    Math.max(0, shadingColors.length - 1) * shadingStep + hexWidth;
  const mainOffsetX = Math.max(0, (shadingWidth - mainWidth) * 0.5);
  const colorGroups = {
    green: [],
    blue: [],
    red: [],
    yellow: [],
    other: []
  };
  sortedColors.forEach((entry) => {
    colorGroups[getBrickColorQuadrant(entry)].push(entry);
  });
  const fallbackQuadrantColors = {
    green: [75, 151, 75],
    blue: [67, 84, 147],
    yellow: [245, 205, 48],
    red: [196, 40, 28]
  };
  const quadrantColors = ["green", "blue", "yellow", "red"].map((quadrant) => {
    const entries = colorGroups[quadrant];
    const representative = entries
      .slice()
      .sort((left, right) => {
        const leftKey = getBrickColorSortKey(left);
        const rightKey = getBrickColorSortKey(right);
        return (
          rightKey.saturation * (0.65 + rightKey.value * 0.35) -
          leftKey.saturation * (0.65 + leftKey.value * 0.35)
        ) || getBrickColorLuminance(right) - getBrickColorLuminance(left);
      })[0];
    return representative?.rgb || fallbackQuadrantColors[quadrant];
  });
  const mixFieldWidth = maxX - minX + hexWidth;
  const mixFieldHeight = maxY - minY + hexHeight;
  const quadrantPositions = [
    [mixFieldWidth * 0.2, mixFieldHeight * 0.24],
    [mixFieldWidth * 0.8, mixFieldHeight * 0.24],
    [mixFieldWidth * 0.2, mixFieldHeight * 0.76],
    [mixFieldWidth * 0.8, mixFieldHeight * 0.76]
  ];
  const quadrantAnchors = quadrantColors.map((rgb, index) => ({
    x: quadrantPositions[index][0],
    y: quadrantPositions[index][1],
    rgb
  }));
  const centerX = mixFieldWidth * 0.5;
  const centerY = mixFieldHeight * 0.5;
  const maximumCenterDistance = Math.hypot(centerX, centerY);
  const targetColorForSlot = (slot) => {
    const positionX = slot.x - minX + hexWidth * 0.5;
    const positionY = slot.y - minY + hexHeight * 0.5;
    let red = 0;
    let green = 0;
    let blue = 0;
    let totalWeight = 0;
    quadrantAnchors.forEach((anchor) => {
      const distance = Math.hypot(
        positionX - anchor.x,
        positionY - anchor.y
      );
      const normalizedDistance = distance / Math.max(mixFieldWidth, mixFieldHeight);
      const weight = 1 / Math.pow(normalizedDistance + 0.12, 2);
      red += anchor.rgb[0] * weight;
      green += anchor.rgb[1] * weight;
      blue += anchor.rgb[2] * weight;
      totalWeight += weight;
    });
    const centerDistance = Math.min(
      1,
      Math.hypot(positionX - centerX, positionY - centerY) /
        maximumCenterDistance
    );
    // Lift the middle toward lighter real BrickColors without changing the
    // hue blend. This makes every quadrant transition brighten toward center.
    const centerLightness = (1 - centerDistance) * 0.3;
    return [
      red / totalWeight * (1 - centerLightness) + 255 * centerLightness,
      green / totalWeight * (1 - centerLightness) + 255 * centerLightness,
      blue / totalWeight * (1 - centerLightness) + 255 * centerLightness
    ];
  };
  const slotAssignments = new Map();
  const matchedEntries = assignBrickColorsToSlots(
    honeycombSlots,
    sortedColors,
    targetColorForSlot
  );
  honeycombSlots.forEach((slot, index) => {
    if (matchedEntries[index]) slotAssignments.set(slot, matchedEntries[index]);
  });

  const addSwatch = (entry, left, top) => {
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = "studio-brickcolor-swatch-option";
    swatch.setAttribute("role", "menuitem");
    swatch.setAttribute("aria-label", entry.name);
    swatch.title = entry.name;
    swatch.style.backgroundColor = `rgb(${entry.rgb.join(", ")})`;
    swatch.style.left = `${left}px`;
    swatch.style.top = `${top}px`;
    swatch.addEventListener("click", (event) => {
      event.stopPropagation();
      applyBrickColor(entry);
    });
    menu.append(swatch);
  };

  honeycombSlots.forEach((slot) => {
    // Axial coordinates keep every flat-top hexagon on the same six-neighbor
    // lattice, avoiding the intersections caused by row-only offsets.
    addSwatch(
      slotAssignments.get(slot),
      menuPadding + mainOffsetX + slot.x - minX,
      menuPadding + slot.y - minY
    );
  });

  const shadingTop = mainHeight - menuPadding + shadingGap;
  const shadingOffsetX = menuPadding +
    Math.max(0, (mainWidth - shadingWidth) * 0.5);
  shadingColors.forEach((entry, index) => {
    addSwatch(
      entry,
      shadingOffsetX + index * shadingStep,
      shadingTop
    );
  });

  menu.style.width = `${Math.max(mainWidth, shadingWidth)}px`;
  menu.style.height = `${Math.min(
    500,
    shadingTop + hexHeight + menuPadding
  )}px`;
  const rect = anchor.getBoundingClientRect();
  menu.addEventListener("click", (event) => event.stopPropagation());
  document.body.append(menu);
  const menuWidth = menu.getBoundingClientRect().width;
  const menuHeight = menu.getBoundingClientRect().height;
  menu.style.left = `${Math.max(
    4,
    Math.min(rect.left, window.innerWidth - menuWidth - 4)
  )}px`;
  menu.style.top = `${Math.max(
    4,
    Math.min(rect.bottom + 4, window.innerHeight - menuHeight - 4)
  )}px`;
  brickColorMenu = menu;
}

function showExplorerContextMenu(event, object) {
  if (window.__studioPlaytestActive) return;
  closeExplorerContextMenu();

  const menu = document.createElement("div");
  menu.className = "studio-context-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = `
    <button type="button" role="menuitem" data-context-action="clone">Clone</button>
    <button type="button" role="menuitem" data-context-action="delete">Delete</button>
  `;
  menu.addEventListener("click", (menuEvent) => {
    const action = menuEvent.target.closest("[data-context-action]")?.dataset.contextAction;
    if (!action) return;
    menuEvent.stopPropagation();
    if (action === "clone") {
      if (object?.userData?.studioProperties) cloneStudioObject(object);
      else cloneStudioContainer(object);
    }
    if (action === "delete") {
      if (object?.userData?.studioProperties) deleteSelectedInstances();
      else deleteStudioContainer(object);
    }
    closeExplorerContextMenu();
  });

  menu.style.left = `${Math.max(4, Math.min(event.clientX, window.innerWidth - 150))}px`;
  menu.style.top = `${Math.max(4, Math.min(event.clientY, window.innerHeight - 76))}px`;
  document.body.append(menu);
  explorerContextMenu = menu;
}

function showScriptContextMenu(event, script) {
  if (window.__studioPlaytestActive) return;
  closeExplorerContextMenu();

  const menu = document.createElement("div");
  menu.className = "studio-context-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = `
    <button type="button" role="menuitem" data-context-action="clone">Clone</button>
    <button type="button" role="menuitem" data-context-action="delete">Delete</button>
  `;
  menu.addEventListener("click", (menuEvent) => {
    const action = menuEvent.target.closest("[data-context-action]")?.dataset.contextAction;
    if (!action) return;
    menuEvent.stopPropagation();
    if (action === "clone") cloneStudioScript(script);
    if (action === "delete") deleteStudioScript(script);
    closeExplorerContextMenu();
  });

  menu.style.left = `${Math.max(4, Math.min(event.clientX, window.innerWidth - 150))}px`;
  menu.style.top = `${Math.max(4, Math.min(event.clientY, window.innerHeight - 76))}px`;
  document.body.append(menu);
  explorerContextMenu = menu;
}

function updateScriptExplorerSelection() {
  document.querySelectorAll(".studio-tree-item[data-instance-id]").forEach((row) => {
    if (!row._studioScript) return;
    row.classList.toggle("is-selected", row._studioScript === activeStudioScript);
  });
}

function updateExplorerSelection() {
  document.querySelectorAll(".studio-tree-item[data-instance-id]").forEach((row) => {
    row.classList.toggle(
      "is-selected",
      selectedInstances.has(row._studioObject) ||
      (row._studioNode && row._studioNode === selectedStudioContainer) ||
      row.dataset.instanceId === selectedExplorerNode
    );
    row.setAttribute("aria-selected", String(
      selectedInstances.has(row._studioObject) ||
      (row._studioNode && row._studioNode === selectedStudioContainer) ||
      row.dataset.instanceId === selectedExplorerNode
    ));
  });
  updateScriptExplorerSelection();
}

function clearSelectionHelper() {
  selectionHelpers.forEach((helper) => {
    scene.remove(helper);
    helper.geometry.dispose();
    helper.material.dispose();
  });
  selectionHelpers.clear();
}

function updateSelectionHelpers() {
  clearSelectionHelper();
  selectedInstances.forEach((object) => {
    if ((object.userData.studioProperties?.transparency ?? 0) >= 1) return;
    const helper = new THREE.BoxHelper(object, 0x9cddff);
    helper.renderOrder = 1000;
    helper.material.depthTest = true;
    helper.material.transparent = true;
    helper.material.opacity = 0.95;
    scene.add(helper);
    helper.update();
    selectionHelpers.set(object, helper);
  });
}

function getSelectionBounds() {
  const bounds = new THREE.Box3();
  selectedInstances.forEach((object) => bounds.expandByObject(object));
  return bounds;
}

function captureStudioState() {
  const objects = [...selectableObjects];
  return {
    objects: objects.map((object) => {
      const properties = object.userData.studioProperties;
      return {
        id: object.userData.studioId,
        name: properties.name || object.userData.instanceName,
        type: object.userData.studioObjectType,
        parentId: properties.parentId || "workspace",
        position: properties.position.toArray(),
        size: properties.size.toArray(),
        rotation: properties.rotation.toArray(),
        color: object.material.color.getHex(),
        material: normalizePartMaterial(properties.material),
        brickColorName: properties.brickColorName,
        brickColorNumber: properties.brickColorNumber,
        anchored: properties.anchored,
        canCollide: properties.canCollide,
        archivable: properties.archivable !== false,
        transparency: properties.transparency,
        topSurface: properties.topSurface,
        bottomSurface: properties.bottomSurface,
        leftSurface: properties.leftSurface,
        rightSurface: properties.rightSurface,
        frontSurface: properties.frontSurface,
        backSurface: properties.backSurface
      };
    }),
    selectedIndexes: objects
      .map((object, index) => selectedInstances.has(object) ? index : -1)
      .filter((index) => index >= 0),
    primaryIndex: objects.indexOf(primaryInstance),
    instances: studioInstances.map((instance) => ({
      id: instance.id,
      className: instance.className,
      name: instance.name,
      parentId: instance.parentId,
      icon: instance.icon,
      primaryPartId: instance.primaryPartId || null,
      worldPivot: Array.isArray(instance.worldPivot) ? [...instance.worldPivot] : [0, 0, 0],
      scale: Number(instance.scale) > 0 ? Number(instance.scale) : 1,
      archivable: instance.archivable !== false,
      health: instance.health,
      maxHealth: instance.maxHealth,
      walkSpeed: instance.walkSpeed,
      jumpPower: instance.jumpPower,
      jumpHeight: instance.jumpHeight,
      hipHeight: instance.hipHeight,
      autoRotate: instance.autoRotate,
      breakJointsOnDeath: instance.breakJointsOnDeath,
      displayName: instance.displayName,
      rigType: instance.rigType,
      useJumpPower: instance.useJumpPower,
      platformStand: instance.platformStand,
      sit: instance.sit,
      brightness: instance.brightness,
      color: Array.isArray(instance.color) ? [...instance.color] : undefined,
      range: instance.range,
      shadows: instance.shadows,
      enabled: instance.enabled,
      angle: instance.angle,
      face: instance.face,
      ...(isGuiClassName(instance.className) ? { gui: cloneGui(instance.gui) } : {})
    })),
    scripts: studioScripts.map((script) => ({
      id: script.id,
      name: script.name,
      scriptType: script.scriptType,
      parentId: script.parentId,
      source: script.source
    }))
  };
}

function commitHistory(before) {
  if (applyingHistory || !before) return;
  const after = captureStudioState();
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  undoStack.push({ before, after });
  redoStack.length = 0;
}

function runWithHistory(callback) {
  if (applyingHistory) return callback();
  const before = captureStudioState();
  const result = callback();
  commitHistory(before);
  return result;
}

function disposeStudioObject(object) {
  disposeNeonAura(object);
  disposeSurfaceOverlays(object);
  scene.remove(object);
  object.geometry?.dispose();
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  materials.filter(Boolean).forEach((material) => {
    material.map?.dispose();
    material.dispose();
  });
}

function createStudioObjectFromRecord(record) {
  const position = Array.isArray(record.position) && record.position.length === 3
    ? record.position.map(Number)
    : [0, 0, 0];
  const size = Array.isArray(record.size) && record.size.length === 3
    ? record.size.map((v) => Math.max(0.05, Number(v) || 1))
    : [4, 1.2, 2];
  const rotationEuler = normalizeRotationEuler(record.rotationEuler || record.rotation, [0, 0, 0]);
  const transparency = THREE.MathUtils.clamp(Number(record.transparency) || 0, 0, 1);
  const color = Array.isArray(record.color) && record.color.length === 3
    ? createRetroColorFromRgb(record.color)
    : (Number.isFinite(Number(record.color))
        ? new THREE.Color(Number(record.color))
        : createRetroColorFromRgb([180, 180, 180]));

  const object = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    createRetroMaterial(color, {
      transparent: transparency > 0,
      opacity: 1 - transparency,
      depthWrite: transparency < 0.35
    })
  );
  object.visible = transparency < 1;
  object.position.fromArray(position);
  object.rotation.set(
    THREE.MathUtils.degToRad(rotationEuler[0]),
    THREE.MathUtils.degToRad(rotationEuler[1]),
    THREE.MathUtils.degToRad(rotationEuler[2])
  );
  object.scale.fromArray(size);
  object.castShadow = true;
  object.receiveShadow = true;
  object.userData.studioObjectType = record.type || "Part";
  scene.add(object);

  const normalizedMaterial = normalizePartMaterial(record.material);
  registerSelectable(object.name = record.name || "Part", object, [1, 1, 1], {
    studioId: record.id || `studio-part-${nextStudioId++}`,
    name: record.name || "Part",
    parentId: record.parentId || "workspace",
    position: new THREE.Vector3().fromArray(position),
    size: new THREE.Vector3().fromArray(size),
    rotation: new THREE.Vector3().fromArray(rotationEuler),
    brickColorName: record.brickColorName || "Medium stone grey",
    brickColorNumber: Number(record.brickColorNumber || record.brickColor) || 194,
    material: normalizedMaterial,
    anchored: record.anchored !== false,
    canCollide: record.canCollide !== false,
    archivable: record.archivable !== false,
    transparency: transparency,
    topSurface: record.topSurface || "Smooth",
    bottomSurface: record.bottomSurface || "Smooth",
    leftSurface: record.leftSurface || "Smooth",
    rightSurface: record.rightSurface || "Smooth",
    frontSurface: record.frontSurface || "Smooth",
    backSurface: record.backSurface || "Smooth"
  });
  applyPartMaterial(
    object.material,
    normalizedMaterial,
    partMaterialTextures,
    size
  );
  updateNeonAura(
    object,
    normalizedMaterial,
    transparency
  );
  updateSurfaceOverlays(object);
  appendExplorerItem(object);
  return object;
}

function restoreStudioState(snapshot) {
  if (!snapshot) return;
  applyingHistory = true;
  closeExplorerContextMenu();
  closeStudioFileMenu();
  closeBrickColorMenu();
  gizmoDrag = null;
  disposeGizmo();
  clearSelectionHelper();
  [...selectableObjects].forEach(disposeStudioObject);
  selectableObjects.clear();
  document.querySelectorAll(".studio-tree-item[data-instance-id]").forEach((row) => row.remove());
  document.querySelectorAll(".studio-tree-item[data-script-id]").forEach((row) => row.remove());

  const objects = snapshot.objects.map(createStudioObjectFromRecord);
  studioInstances = (snapshot.instances || []).map((instance) => ({
    id: String(instance.id || `studio-instance-${nextStudioInstanceId++}`),
    className: String(instance.className || "Folder"),
    name: String(instance.name || instance.className || "Folder"),
    parentId: String(instance.parentId || "workspace"),
    icon: STUDIO_CLASS_ICONS[instance.className] || String(instance.icon || "uploads/Part.png"),
    primaryPartId: instance.className === "Model" ? (instance.primaryPartId ? String(instance.primaryPartId) : null) : null,
    worldPivot: instance.className === "Model" && Array.isArray(instance.worldPivot)
      ? instance.worldPivot.map((value) => Number(value) || 0).slice(0, 3)
      : [0, 0, 0],
    scale: instance.className === "Model" && Number(instance.scale) > 0 ? Number(instance.scale) : 1,
    archivable: instance.archivable !== false,
    ...(LIGHT_CLASS_NAMES.has(String(instance.className))
      ? {
          ...DEFAULT_LIGHT_PROPERTIES,
          brightness: Math.max(0, Number(instance.brightness) || DEFAULT_LIGHT_PROPERTIES.brightness),
          color: Array.isArray(instance.color) && instance.color.length >= 3
            ? instance.color.slice(0, 3).map((value) => Math.max(0, Math.min(255, Number(value) || 0)))
            : [...DEFAULT_LIGHT_PROPERTIES.color],
          range: Math.max(0, Number(instance.range) || DEFAULT_LIGHT_PROPERTIES.range),
          shadows: Boolean(instance.shadows),
          enabled: instance.enabled !== false,
          ...(instance.className === "SpotLight"
            ? {
                angle: THREE.MathUtils.clamp(
                  Number.isFinite(Number(instance.angle))
                    ? Number(instance.angle)
                    : DEFAULT_LIGHT_PROPERTIES.angle,
                  0,
                  179
                ),
                face: String(instance.face || DEFAULT_LIGHT_PROPERTIES.face)
              }
            : {})
        }
      : {}),
    ...(instance.className === "Humanoid"
      ? {
          ...DEFAULT_HUMANOID_PROPERTIES,
          health: Number(instance.health) || DEFAULT_HUMANOID_PROPERTIES.health,
          maxHealth: Number(instance.maxHealth) || DEFAULT_HUMANOID_PROPERTIES.maxHealth,
          walkSpeed: Number(instance.walkSpeed) || DEFAULT_HUMANOID_PROPERTIES.walkSpeed,
          jumpPower: Number(instance.jumpPower) || DEFAULT_HUMANOID_PROPERTIES.jumpPower,
          jumpHeight: Number(instance.jumpHeight) || DEFAULT_HUMANOID_PROPERTIES.jumpHeight,
          hipHeight: Number(instance.hipHeight) || DEFAULT_HUMANOID_PROPERTIES.hipHeight,
          autoRotate: instance.autoRotate !== false,
          breakJointsOnDeath: instance.breakJointsOnDeath !== false,
          displayName: String(instance.displayName || DEFAULT_HUMANOID_PROPERTIES.displayName),
          rigType: String(instance.rigType || DEFAULT_HUMANOID_PROPERTIES.rigType),
          useJumpPower: instance.useJumpPower !== false,
          platformStand: Boolean(instance.platformStand),
          sit: Boolean(instance.sit)
        }
      : {}),
    ...(isGuiClassName(String(instance.className))
      ? { gui: normalizeGui(String(instance.className), instance.gui) }
      : {})
  }));
  studioInstances.forEach((instance) => {
    const numericId = Number(instance.id.match(/studio-instance-(\d+)/)?.[1] || 0);
    nextStudioInstanceId = Math.max(nextStudioInstanceId, numericId + 1);
  });
  studioScripts = (snapshot.scripts || []).map(normalizeScript).filter(Boolean);
  activeStudioScript = null;
  selectedStudioContainer = null;
  selectedExplorerNode = null;
  activeStudioTabId = "baseplate";
  document.querySelectorAll(".studio-document-tab:not([data-studio-tab=\"baseplate\"])")
    .forEach((tab) => tab.remove());
  syncStudioTabState();
  setStudioScriptEditorSource("");
  selectedInstances = new Set(
    snapshot.selectedIndexes
      .map((index) => objects[index])
      .filter(Boolean)
  );
  primaryInstance = snapshot.primaryIndex >= 0
    ? objects[snapshot.primaryIndex] || null
    : [...selectedInstances].at(-1) || null;
  applyingHistory = false;
  refreshExplorerTree();
  refreshSelectionState();
}

function setStudioPublishedGame(game) {
  studioPublishedGame = game && game.id ? { ...game } : null;
  const baseplateTab = studioTabs?.querySelector("[data-studio-tab='baseplate']");
  const baseplateTabLabel = baseplateTab?.querySelector("span");
  if (baseplateTabLabel) {
    baseplateTabLabel.textContent = studioPublishedGame?.name || "Baseplate";
  }
  if (!studioPublishChangesButton) return;
  const isPublishedPlace = Boolean(studioPublishedGame);
  studioPublishChangesButton.disabled = !isPublishedPlace;
  studioPublishChangesButton.title = isPublishedPlace
    ? `Publish updates to ${studioPublishedGame.name || "this game"}`
    : "Load one of your published KAVORA games to enable this";
  studioPublishChangesButton.textContent =
    studioPublishChangesButton.dataset.defaultLabel || "Publish Changes";
}

function resetStudioToDefault() {
  setStudioPublishedGame(null);
  restoreStudioState({
    objects: [
      {
        id: "studio-default-baseplate",
        name: "Baseplate",
        type: "Baseplate",
        parentId: "workspace",
        position: [0, 0, 0],
        size: [256, 1, 256],
        rotation: [0, 0, 0],
        color: 0xa3a2a5,
        material: "Plastic",
        brickColorName: "Medium stone grey",
        brickColorNumber: 194,
        anchored: true,
        canCollide: true,
        archivable: true,
        transparency: 0,
        topSurface: "Studs",
        bottomSurface: "Inlet",
        leftSurface: "Smooth",
        rightSurface: "Smooth",
        frontSurface: "Smooth",
        backSurface: "Smooth"
      },
      {
        id: "studio-default-spawn",
        name: "SpawnLocation",
        type: "SpawnLocation",
        parentId: "workspace",
        position: [-4, 1, 0],
        size: [6, 1, 6],
        rotation: [0, 0, 0],
        color: 0xa3a2a5,
        material: "Plastic",
        brickColorName: "Medium stone grey",
        brickColorNumber: 194,
        anchored: true,
        canCollide: true,
        archivable: true,
        transparency: 0,
        topSurface: "Smooth",
        bottomSurface: "Smooth",
        leftSurface: "Smooth",
        rightSurface: "Smooth",
        frontSurface: "Smooth",
        backSurface: "Smooth"
      }
    ],
    selectedIndexes: [],
    primaryIndex: -1,
    instances: [],
    scripts: []
  });
  resetHistory();
}

async function loadPendingPublishedGame() {
  const pendingGame = window.__studioPendingGame;
  if (!pendingGame?.id || !window.__studioStarted) return;
  window.__studioPendingGame = null;
  const loadToken = ++studioPendingLoadToken;
  resetStudioToDefault();

  try {
    const response = await fetch(`/api/games/${encodeURIComponent(pendingGame.id)}/archive`, {
      cache: "no-store"
    });
    if (!response.ok) throw new Error(`Could not load ${pendingGame.name || "the game"}.`);
    const archive = await response.json();
    if (
      archive?.format !== "classicblox-place" ||
      ![1, 2, 3].includes(Number(archive.version)) ||
      !Array.isArray(archive.parts) ||
      !Array.isArray(archive.instances) ||
      !Array.isArray(archive.scripts)
    ) {
      throw new Error("That published place is not a valid KAVORA project.");
    }
    if (
      loadToken !== studioPendingLoadToken ||
      (window.location.pathname.replace(/\/+$/, "") || "/") !== "/studio"
    ) return;

    const editorState = archive.editorState;
    const snapshot = editorState &&
      Array.isArray(editorState.objects) &&
      Array.isArray(editorState.instances) &&
      Array.isArray(editorState.scripts)
      ? editorState
      : {
          objects: archive.parts,
          instances: archive.instances,
          scripts: archive.scripts,
          selectedIndexes: [],
          primaryIndex: -1
        };
    restoreStudioState({
      ...snapshot,
      selectedIndexes: Array.isArray(snapshot.selectedIndexes)
        ? snapshot.selectedIndexes
        : [],
      primaryIndex: Number.isInteger(snapshot.primaryIndex)
        ? snapshot.primaryIndex
        : -1
    });
    resetHistory();
    setStudioPublishedGame(pendingGame);
  } catch (error) {
    console.error("Could not load the published Studio place:", error);
    window.alert(error.message || "Could not load that published place.");
  }
}

function resetHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
}

function undoStudioChange() {
  const entry = undoStack.pop();
  if (!entry) return;
  redoStack.push(entry);
  restoreStudioState(entry.before);
}

function redoStudioChange() {
  const entry = redoStack.pop();
  if (!entry) return;
  undoStack.push(entry);
  restoreStudioState(entry.after);
}

function closeStudioFileMenu() {
  if (!studioFileMenu) return;
  studioFileMenu.hidden = true;
  studioFileMenuButton?.setAttribute("aria-expanded", "false");
}

function toggleStudioFileMenu() {
  if (!studioFileMenu) return;
  const isOpen = !studioFileMenu.hidden;
  studioFileMenu.hidden = isOpen;
  studioFileMenuButton?.setAttribute("aria-expanded", String(!isOpen));
}

function closeStudioHelpMenu() {
  if (!studioHelpMenu) return;
  studioHelpMenu.hidden = true;
  studioHelpMenuButton?.setAttribute("aria-expanded", "false");
}

function toggleStudioHelpMenu() {
  if (!studioHelpMenu) return;
  closeStudioFileMenu();
  const isOpen = !studioHelpMenu.hidden;
  studioHelpMenu.hidden = isOpen;
  studioHelpMenuButton?.setAttribute("aria-expanded", String(!isOpen));
}

function renderStudioDocumentation(query = "") {
  if (!studioDocumentationIndex || !studioDocumentationContent) return;
  const normalizedQuery = String(query).trim().toLowerCase();
  const matches = STUDIO_DOCUMENTATION_ENTRIES.filter((entry) => {
    if (!normalizedQuery) return true;
    return [
      entry.category,
      entry.title,
      entry.description,
      ...(entry.details || []),
      entry.example || ""
    ].join(" ").toLowerCase().includes(normalizedQuery);
  });

  studioDocumentationIndex.replaceChildren();
  if (matches.length === 0) {
    const emptyIndex = document.createElement("div");
    emptyIndex.className = "studio-documentation-empty";
    emptyIndex.textContent = "No matching topics.";
    studioDocumentationIndex.append(emptyIndex);
  } else {
    const groups = new Map();
    matches.forEach((entry) => {
      if (!groups.has(entry.category)) groups.set(entry.category, []);
      groups.get(entry.category).push(entry);
    });
    groups.forEach((entries, category) => {
      const groupLabel = document.createElement("div");
      groupLabel.className = "studio-documentation-index-group";
      groupLabel.textContent = category;
      studioDocumentationIndex.append(groupLabel);
      entries.forEach((entry) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "studio-documentation-index-button";
        button.dataset.documentationId = entry.id;
        const title = document.createElement("span");
        title.textContent = entry.title;
        button.append(title);
        studioDocumentationIndex.append(button);
      });
    });
  }

  studioDocumentationContent.replaceChildren();
  const intro = document.createElement("section");
  intro.className = "studio-documentation-intro";
  intro.innerHTML = `
    <h3>About KAVORA scripting</h3>
    <p>
      KAVORA uses <strong>Luau</strong>, the scripting language used by Roblox.
      Many scripts work the same way they would in Roblox, with a few runtime and
      feature exceptions.
    </p>
    <p>
      This reference describes the APIs available in this project. For a broader
      explanation, see Roblox's
      <a href="https://create.roblox.com/docs" target="_blank" rel="noreferrer">official documentation</a>.
    </p>
    <p class="studio-documentation-note">
      If a Roblox API is not listed here, it may not be implemented yet. Start with
      the APIs below when writing a KAVORA script.
    </p>
  `;
  studioDocumentationContent.append(intro);

  if (matches.length === 0) {
    const emptyContent = document.createElement("p");
    emptyContent.className = "studio-documentation-empty";
    emptyContent.textContent = "Try searching for an instance, service, property, method, or event.";
    studioDocumentationContent.append(emptyContent);
    return;
  }

  matches.forEach((entry) => {
    const section = document.createElement("section");
    section.className = "studio-documentation-section";
    section.id = `studio-doc-${entry.id}`;
    const kind = document.createElement("div");
    kind.className = "studio-documentation-kind";
    kind.textContent = entry.category;
    const heading = document.createElement("h3");
    const codeTitle = document.createElement("code");
    codeTitle.textContent = entry.title;
    heading.append(codeTitle);
    const description = document.createElement("p");
    description.textContent = entry.description;
    section.append(kind, heading, description);
    if (entry.details?.length) {
      const list = document.createElement("ul");
      entry.details.forEach((detail) => {
        const item = document.createElement("li");
        item.textContent = detail;
        list.append(item);
      });
      section.append(list);
    }
    if (entry.example) {
      const example = document.createElement("code");
      example.className = "studio-documentation-code";
      example.textContent = entry.example;
      section.append(example);
    }
    studioDocumentationContent.append(section);
  });
}

function closeStudioDocumentation() {
  if (!studioDocumentationModal) return;
  studioDocumentationModal.hidden = true;
}

function openStudioDocumentation() {
  if (!studioDocumentationModal) return;
  closeStudioFileMenu();
  closeStudioHelpMenu();
  studioDocumentationModal.hidden = false;
  if (studioDocumentationSearch) studioDocumentationSearch.value = "";
  renderStudioDocumentation();
  requestAnimationFrame(() => studioDocumentationSearch?.focus());
}

function createKAVORAFile() {
  const state = captureStudioState();
  const archive = {
    format: "classicblox-place",
    version: 3,
    parts: state.objects,
    instances: state.instances,
    scripts: state.scripts
  };
  const payload = new TextEncoder().encode(JSON.stringify(archive));
  const output = new Uint8Array(10 + payload.length);
  output.set([0x4c, 0x42, 0x58, 0x4c], 0);
  const view = new DataView(output.buffer);
  view.setUint16(4, 1, true);
  view.setUint32(6, payload.length, true);
  output.set(payload, 10);

  const blob = new Blob([output], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "KAVORAPlace.lbxl";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function normalizeImportedPart(record) {
  if (!record || typeof record !== "object") return null;
  const vector = (value, length, fallback) => (
    Array.isArray(value) && value.length === length &&
    value.every((component) => Number.isFinite(Number(component)))
      ? value.map(Number)
      : fallback
  );
  const size = vector(record.size, 3, [4, 1.2, 2]).map((value) => Math.max(0.1, value));
  const position = vector(record.position, 3, [0, size[1] * 0.5, 0]);
  const rotationEuler = normalizeRotationEuler(record.rotationEuler || record.rotation, [0, 0, 0]);
  const color = Array.isArray(record.color) && record.color.length === 3
    ? record.color.map(Number)
    : (Number.isFinite(Number(record.color))
        ? Number(record.color)
        : MEDIUM_STONE_GREY);
  return {
    id: String(record.id || `studio-part-${nextStudioId++}`),
    name: String(record.name || "Part").trim() || "Part",
    type: record.type === "Baseplate" || record.type === "SpawnLocation"
      ? record.type
      : "Part",
    parentId: String(record.parentId || "workspace"),
    position,
    size,
    rotation: rotationEuler,
    rotationEuler,
    color,
    material: normalizePartMaterial(record.material),
    brickColorName: String(record.brickColorName || "Medium stone grey"),
    brickColorNumber: Number(record.brickColorNumber || record.brickColor) || 194,
    anchored: record.anchored !== false,
    canCollide: record.canCollide !== false,
    transparency: THREE.MathUtils.clamp(Number(record.transparency) || 0, 0, 1),
    topSurface: String(record.topSurface || "Smooth"),
    bottomSurface: String(record.bottomSurface || "Smooth"),
    leftSurface: String(record.leftSurface || "Smooth"),
    rightSurface: String(record.rightSurface || "Smooth"),
    frontSurface: String(record.frontSurface || "Smooth"),
    backSurface: String(record.backSurface || "Smooth")
  };
}

async function importPlaceFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const archive = parseUniversalPlace(bytes);
  if (!archive || !Array.isArray(archive.parts)) {
    throw new Error("Could not parse this place or model file.");
  }

  const parts = archive.parts.map(normalizeImportedPart).filter(Boolean);
  if (parts.length === 0) throw new Error("The file contains no valid parts.");
  runWithHistory(() => restoreStudioState({
    objects: parts,
    instances: Array.isArray(archive.instances) ? archive.instances : [],
    scripts: Array.isArray(archive.scripts) ? archive.scripts : [],
    selectedIndexes: [],
    primaryIndex: -1
  }));
  setStudioPublishedGame(null);
}

function openKAVORAImportPicker() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".lbxl,.rbxl,.rbxlx,.rbxmx,.xml,.json,application/octet-stream";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await importPlaceFile(file);
    } catch (error) {
      console.error("Could not import the place:", error);
      window.alert(error.message || "Could not import that place file.");
    }
  }, { once: true });
  input.click();
}

function setStudioPublishStatus(message, tone = "") {
  if (!studioPublishStatus) return;
  studioPublishStatus.textContent = message;
  studioPublishStatus.dataset.tone = tone;
}

function createStudioArchive() {
  syncActiveStudioScriptSource();
  const state = captureStudioState();
  return {
    format: "classicblox-place",
    version: 3,
    // The editor snapshot preserves every authored object, while the
    // runtime-ready part projection carries the rotation matrices and
    // surface metadata that World expects when a published game boots.
    parts: getStudioPlaceParts({ includeNonWorkspace: false }),
    instances: state.instances,
    scripts: state.scripts,
    editorState: state
  };
}

function closeStudioPublishModal() {
  if (!studioPublishModal) return;
  studioPublishModal.hidden = true;
  studioPublishForm?.reset();
  setStudioPublishStatus("");
  if (studioPublishThumbnailObjectUrl) {
    URL.revokeObjectURL(studioPublishThumbnailObjectUrl);
    studioPublishThumbnailObjectUrl = null;
  }
  if (studioPublishThumbnailPreview) {
    studioPublishThumbnailPreview.hidden = true;
    studioPublishThumbnailPreview.removeAttribute("src");
  }
}

function openStudioPublishModal() {
  if (!studioPublishModal) return;
  closeStudioFileMenu();
  studioPublishModal.hidden = false;
  setStudioPublishStatus("");
  studioPublishNameInput?.focus();
}

async function publishStudioGame(event) {
  event.preventDefault();
  if (
    !studioPublishForm ||
    studioPublishSubmitButton?.disabled
  ) return;

  const name = studioPublishNameInput?.value.trim() || "";
  const description = studioPublishDescriptionInput?.value.trim() || "";
  const thumbnail = studioPublishThumbnailInput?.files?.[0] || null;
  if (!name) {
    setStudioPublishStatus("Enter a game name.", "error");
    studioPublishNameInput?.focus();
    return;
  }
  if (!thumbnail) {
    setStudioPublishStatus("Choose a thumbnail image.", "error");
    studioPublishThumbnailInput?.focus();
    return;
  }
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(thumbnail.type)) {
    setStudioPublishStatus("Use a PNG, JPG, WEBP, or GIF thumbnail.", "error");
    return;
  }
  if (thumbnail.size > 5 * 1024 * 1024) {
    setStudioPublishStatus("The thumbnail must be 5 MB or smaller.", "error");
    return;
  }

  const archive = createStudioArchive();

  if (studioPublishSubmitButton) studioPublishSubmitButton.disabled = true;
  setStudioPublishStatus("Uploading thumbnail…", "busy");
  try {
    const thumbnailResponse = await fetch("/api/games/thumbnail", {
      method: "POST",
      headers: { "content-type": thumbnail.type },
      body: thumbnail
    });
    const thumbnailData = await thumbnailResponse.json().catch(() => ({}));
    if (!thumbnailResponse.ok || !thumbnailData.thumbnailUrl) {
      throw new Error(thumbnailData.error || "Could not upload the thumbnail.");
    }

    setStudioPublishStatus("Publishing project…", "busy");
    const publishResponse = await fetch("/api/games", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name,
        description,
        thumbnailUrl: thumbnailData.thumbnailUrl,
        archive
      })
    });
    const publishData = await publishResponse.json().catch(() => ({}));
    if (!publishResponse.ok || !publishData.game) {
      throw new Error(publishData.error || "Could not publish the game.");
    }

    setStudioPublishStatus("Published! Opening Games…", "success");
    window.setTimeout(() => {
      closeStudioPublishModal();
      window.__worldHqNavigate?.("/games");
    }, 450);
  } catch (error) {
    console.error("Could not publish Studio game:", error);
    setStudioPublishStatus(error.message || "Could not publish the game.", "error");
  } finally {
    if (studioPublishSubmitButton) studioPublishSubmitButton.disabled = false;
  }
}

async function publishStudioChanges() {
  if (!studioPublishedGame?.id || studioPublishChangesButton?.disabled) return;
  const originalLabel = studioPublishChangesButton.dataset.defaultLabel || "Publish Changes";
  const archive = createStudioArchive();
  studioPublishChangesButton.disabled = true;
  studioPublishChangesButton.textContent = "Publishing…";

  try {
    const response = await fetch(`/api/games/${encodeURIComponent(studioPublishedGame.id)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ archive })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.game) {
      throw new Error(data.error || "Could not publish game changes.");
    }
    studioPublishedGame = { ...studioPublishedGame, ...data.game };
    studioPublishChangesButton.textContent = "Published";
    window.setTimeout(() => {
      if (studioPublishedGame?.id === data.game.id) {
        studioPublishChangesButton.textContent = originalLabel;
        studioPublishChangesButton.disabled = false;
      }
    }, 900);
  } catch (error) {
    console.error("Could not publish Studio changes:", error);
    studioPublishChangesButton.textContent = originalLabel;
    studioPublishChangesButton.disabled = false;
    window.alert(error.message || "Could not publish game changes.");
  }
}

function bindStudioFileMenu() {
  studioFileMenuButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleStudioFileMenu();
  });
  studioFileMenu?.addEventListener("click", (event) => {
    const action = event.target.closest("[data-file-action]")?.dataset.fileAction;
    if (!action) return;
    event.stopPropagation();
    closeStudioFileMenu();
    if (action === "save") createKAVORAFile();
    if (action === "import") openKAVORAImportPicker();
    if (action === "publish") openStudioPublishModal();
    if (action === "publish-changes") void publishStudioChanges();
    if (action === "exit") {
      if (window.__studioPlaytestActive) stopPlaytest();
      window.__worldHqNavigate?.("/develop");
    }
  });
  document.addEventListener("click", (event) => {
    if (
      studioFileMenu &&
      !studioFileMenu.hidden &&
      !studioFileMenu.contains(event.target) &&
      event.target !== studioFileMenuButton
    ) {
      closeStudioFileMenu();
    }
  });
}

function bindStudioHelpMenu() {
  studioHelpMenuButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleStudioHelpMenu();
  });
  studioHelpMenu?.addEventListener("click", (event) => {
    const action = event.target.closest("[data-help-action]")?.dataset.helpAction;
    if (!action) return;
    event.stopPropagation();
    if (action === "documentation") openStudioDocumentation();
  });
  studioDocumentationCloseButton?.addEventListener("click", closeStudioDocumentation);
  studioDocumentationModal?.addEventListener("click", (event) => {
    if (event.target === studioDocumentationModal) closeStudioDocumentation();
  });
  studioDocumentationSearch?.addEventListener("input", (event) => {
    renderStudioDocumentation(event.currentTarget.value);
  });
  studioDocumentationIndex?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-documentation-id]");
    if (!button) return;
    const target = document.getElementById(
      `studio-doc-${CSS.escape(button.dataset.documentationId)}`
    );
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.addEventListener("click", (event) => {
    if (
      studioHelpMenu &&
      !studioHelpMenu.hidden &&
      !studioHelpMenu.contains(event.target) &&
      event.target !== studioHelpMenuButton
    ) {
      closeStudioHelpMenu();
    }
  });
}

studioPublishForm?.addEventListener("submit", publishStudioGame);
studioPublishCloseButton?.addEventListener("click", closeStudioPublishModal);
studioPublishCancelButton?.addEventListener("click", closeStudioPublishModal);
studioPublishThumbnailInput?.addEventListener("change", () => {
  const file = studioPublishThumbnailInput.files?.[0];
  if (!file || !studioPublishThumbnailPreview) return;
  if (studioPublishThumbnailObjectUrl) URL.revokeObjectURL(studioPublishThumbnailObjectUrl);
  studioPublishThumbnailObjectUrl = URL.createObjectURL(file);
  studioPublishThumbnailPreview.src = studioPublishThumbnailObjectUrl;
  studioPublishThumbnailPreview.hidden = false;
  setStudioPublishStatus("");
});
studioPublishModal?.addEventListener("click", (event) => {
  if (event.target === studioPublishModal) closeStudioPublishModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && studioPublishModal && !studioPublishModal.hidden) {
    closeStudioPublishModal();
  }
});

function bindStudioTabs() {
  const baseplateTab = studioTabs?.querySelector("[data-studio-tab=\"baseplate\"]");
  baseplateTab?.addEventListener("click", () => {
    activeStudioTabId = "baseplate";
    activeStudioScript = null;
    syncStudioTabState();
  });
}

studioInsertScriptButton?.addEventListener("click", () => {
  createStudioScript();
});

studioOutputButton?.addEventListener("click", () => {
  setStudioOutputVisible(!studioOutputVisible);
});
setStudioOutputVisible(false);

const setStudioPanelsOpen = (open) => {
  studioInspectorStack?.classList.toggle("is-open", open);
  studioPanelsButton?.setAttribute("aria-expanded", String(open));
};
studioPanelsButton?.addEventListener("click", () => {
  setStudioPanelsOpen(studioPanelsButton?.getAttribute("aria-expanded") !== "true");
});

window.addEventListener("luau:output", (event) => {
  if (!event.detail) return;
  setStudioOutput([...studioScriptOutputEntries, event.detail]);
});

async function loadStudioBrickColors() {
  try {
    const response = await fetch("brickcolors.json");
    if (!response.ok) throw new Error(`BrickColor palette request failed (${response.status}).`);
    brickColors = await response.json();
    if (!Array.isArray(brickColors)) throw new Error("BrickColor palette is invalid.");
    if (primaryInstance) updatePropertiesPanel(primaryInstance);
  } catch (error) {
    console.error("Could not load Studio BrickColors:", error);
  }
}

function disposeGizmo() {
  if (!gizmoRoot) return;
  scene.remove(gizmoRoot);
  gizmoRoot.traverse((child) => {
    child.geometry?.dispose();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.filter(Boolean).forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
  });
  gizmoRoot = null;
}

function createGizmoMaterial(color) {
  const material = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    opacity: 0.96
  });
  material.userData.gizmoBaseColor = new THREE.Color(color);
  return material;
}

function getObjectAxis(object, axisIndex) {
  const axis = new THREE.Vector3();
  axis.setComponent(axisIndex, 1);
  return axis.applyQuaternion(object.quaternion).normalize();
}

function getGizmoMetrics(object) {
  const sizeMultiplier = 1.1;
  return {
    sphereRadius: 0.24 * sizeMultiplier,
    arrowLength: 1.2 * sizeMultiplier,
    arrowRadius: 0.07 * sizeMultiplier,
    coneRadius: 0.28 * sizeMultiplier,
    coneHeight: 0.5 * sizeMultiplier,
    ringRadius: 2.05 * sizeMultiplier
  };
}

function markGizmoPart(mesh, kind, axisIndex, direction = 1) {
  mesh.userData.isStudioGizmo = true;
  mesh.userData.gizmoKind = kind;
  mesh.userData.gizmoAxisIndex = axisIndex;
  mesh.userData.gizmoDirection = direction;
  mesh.userData.gizmoKey = `${kind}:${axisIndex}:${direction}`;
  mesh.renderOrder = 1000;
  return mesh;
}

function updateGizmoVisualState() {
  if (!gizmoRoot) return;
  gizmoRoot.traverse((child) => {
    if (!child.userData?.isStudioGizmo || !child.material?.userData?.gizmoBaseColor) return;
    const color = child.material.userData.gizmoBaseColor.clone();
    if (child.userData.gizmoKey === heldGizmoKey) {
      color.multiplyScalar(0.55);
    } else if (child.userData.gizmoKey === hoveredGizmoKey) {
      color.lerp(new THREE.Color(0xffffff), 0.3);
    }
    child.material.color.copy(color);
  });
}

function updateGizmoHover(event) {
  if (!gizmoRoot || activeTool === "select" || gizmoDrag || objectDrag) return;
  const hit = intersectStudioGizmo(event);
  hoveredGizmoKey = hit?.object?.userData?.gizmoKey || null;
  updateGizmoVisualState();
}

function createScaleGizmo(object, group) {
  const size = object.userData.studioProperties.size;
  const { sphereRadius } = getGizmoMetrics(object);

  GIZMO_AXIS_NAMES.forEach((axisName, axisIndex) => {
    [-1, 1].forEach((direction) => {
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(sphereRadius, 16, 12),
        createGizmoMaterial(GIZMO_AXIS_COLORS[axisIndex])
      );
      sphere.position[axisName] = direction * (size.getComponent(axisIndex) / 2 + sphereRadius);
      group.add(markGizmoPart(sphere, "scale", axisIndex, direction));
    });
  });
}

function createMoveGizmo(object, group) {
  const size = object.userData.studioProperties.size;
  const { arrowLength, arrowRadius, coneRadius, coneHeight } = getGizmoMetrics(object);
  const localUp = new THREE.Vector3(0, 1, 0);

  GIZMO_AXIS_NAMES.forEach((axisName, axisIndex) => {
    [-1, 1].forEach((direction) => {
      const localAxis = new THREE.Vector3();
      localAxis.setComponent(axisIndex, direction);
      const color = GIZMO_AXIS_COLORS[axisIndex];
      const start = size.getComponent(axisIndex) / 2;
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(arrowRadius, arrowRadius, arrowLength, 10),
        createGizmoMaterial(color)
      );
      body.position[axisName] = direction * (start + arrowLength / 2);
      body.quaternion.setFromUnitVectors(localUp, localAxis);
      group.add(markGizmoPart(body, "move", axisIndex, direction));

      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(coneRadius, coneHeight, 12),
        createGizmoMaterial(color)
      );
      tip.position[axisName] = direction * (start + arrowLength + coneHeight / 2);
      tip.quaternion.setFromUnitVectors(localUp, localAxis);
      group.add(markGizmoPart(tip, "move", axisIndex, direction));
    });
  });
}

function createRotateGizmo(object, group) {
  const { ringRadius } = getGizmoMetrics(object);
  const ringThickness = THREE.MathUtils.clamp(ringRadius * 0.035, 0.045, 0.12);

  GIZMO_AXIS_NAMES.forEach((axisName, axisIndex) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(ringRadius, ringThickness, 10, 64),
      createGizmoMaterial(GIZMO_AXIS_COLORS[axisIndex])
    );
    if (axisName === "x") ring.rotation.y = Math.PI / 2;
    if (axisName === "y") ring.rotation.x = Math.PI / 2;
    group.add(markGizmoPart(ring, "rotate", axisIndex));
  });
}

function getGizmoSelectionTransform() {
  const object = primaryInstance;
  if (selectedInstances.size === 1 && object) {
    return {
      center: object.position.clone(),
      size: object.userData.studioProperties.size.clone(),
      orientation: object.quaternion.clone()
    };
  }
  const bounds = getSelectionBounds();
  return {
    center: bounds.getCenter(new THREE.Vector3()),
    size: bounds.getSize(new THREE.Vector3()),
    orientation: new THREE.Quaternion()
  };
}

function refreshToolGizmo() {
  hoveredGizmoKey = null;
  disposeGizmo();
  if (
    !scene ||
    activeStudioScript ||
    activeTool === "select" ||
    selectedInstances.size === 0
  ) return;

  const object = primaryInstance;
  if (!object) return;
  const transform = getGizmoSelectionTransform();
  const gizmoObject = {
    position: transform.center,
    quaternion: transform.orientation,
    userData: { studioProperties: { size: transform.size } }
  };

  gizmoRoot = new THREE.Group();
  gizmoRoot.name = "StudioGizmo";
  gizmoRoot.position.copy(gizmoObject.position);
  gizmoRoot.quaternion.copy(gizmoObject.quaternion);
  gizmoRoot.renderOrder = 1000;

  if (activeTool === "scale") createScaleGizmo(gizmoObject, gizmoRoot);
  if (activeTool === "move") createMoveGizmo(gizmoObject, gizmoRoot);
  if (activeTool === "rotate") createRotateGizmo(gizmoObject, gizmoRoot);

  scene.add(gizmoRoot);
  gizmoRoot.updateMatrixWorld(true);
  updateGizmoVisualState();
}

function setActiveTool(toolName) {
  if (!["select", "scale", "move", "rotate"].includes(toolName)) return;
  activeTool = toolName;
  hoveredGizmoKey = null;
  heldGizmoKey = null;
  studioToolButtons.forEach((button) => {
    const isActive = button.dataset.studioTool === activeTool;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  refreshToolGizmo();
}

function getPointerFromEvent(event) {
  if (!renderer || !viewport) return false;
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return false;
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  return true;
}

function intersectStudioGizmo(event) {
  if (!gizmoRoot || !getPointerFromEvent(event)) return null;
  gizmoRoot.updateMatrixWorld(true);
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObjects(gizmoRoot.children, true)[0] || null;
}

function createAxisDragPlane(axis, origin) {
  const viewDirection = new THREE.Vector3();
  camera.getWorldDirection(viewDirection);
  let normal = viewDirection.clone().addScaledVector(axis, -viewDirection.dot(axis));

  if (normal.lengthSq() < 0.0001) {
    normal.copy(camera.up).addScaledVector(axis, -camera.up.dot(axis));
  }
  if (normal.lengthSq() < 0.0001) {
    normal = new THREE.Vector3(1, 0, 0).cross(axis);
  }
  if (normal.lengthSq() < 0.0001) {
    normal = new THREE.Vector3(0, 1, 0).cross(axis);
  }
  return new THREE.Plane().setFromNormalAndCoplanarPoint(normal.normalize(), origin);
}

function intersectPointerPlane(event, plane) {
  if (!getPointerFromEvent(event)) return null;
  raycaster.setFromCamera(pointer, camera);
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}

function getProjectedObjectCenter(object) {
  const rect = renderer.domElement.getBoundingClientRect();
  const projected = object.position.clone().project(camera);
  return {
    x: rect.left + (projected.x + 1) * rect.width / 2,
    y: rect.top + (1 - projected.y) * rect.height / 2
  };
}

function getPointerAngle(event, object) {
  const center = getProjectedObjectCenter(object);
  return Math.atan2(event.clientY - center.y, event.clientX - center.x);
}

function normalizeAngle(angle) {
  let normalized = angle;
  while (normalized > Math.PI) normalized -= Math.PI * 2;
  while (normalized < -Math.PI) normalized += Math.PI * 2;
  return normalized;
}

function getToolStep(input, fallback) {
  const value = Number(input?.value);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function snapNumberToMoveStep(value, step = getToolStep(studioMoveStepInput, 1)) {
  return Math.round(value / step) * step;
}

function snapVectorToMoveStep(vector, step = getToolStep(studioMoveStepInput, 1)) {
  vector.set(
    snapNumberToMoveStep(vector.x, step),
    snapNumberToMoveStep(vector.y, step),
    snapNumberToMoveStep(vector.z, step)
  );
  return vector;
}

function intersectStudioObject(event) {
  if (!getPointerFromEvent(event)) return null;
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObjects([...selectableObjects], false)[0] || null;
}

function beginObjectDrag(event) {
  if (
    event.button !== 0 ||
    activeTool !== "move" ||
    activeStudioScript ||
    window.__studioPlaytestActive
  ) return false;

  const hit = intersectStudioObject(event);
  if (!hit?.object) return false;

  if (!selectedInstances.has(hit.object)) {
    selectInstance(hit.object);
  }

  const viewDirection = new THREE.Vector3();
  camera.getWorldDirection(viewDirection);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
    viewDirection,
    hit.object.position
  );
  const startPoint = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  if (!startPoint) return false;

  objectDrag = {
    pointerId: event.pointerId,
    plane,
    startPoint,
    items: [...selectedInstances].map((object) => ({
      object,
      position: object.position.clone()
    })),
    historyBefore: captureStudioState()
  };
  viewport.setPointerCapture?.(event.pointerId);
  ignoreNextViewportClick = true;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

function updateObjectDrag(event) {
  if (!objectDrag || event.pointerId !== objectDrag.pointerId) return;
  const point = intersectPointerPlane(event, objectDrag.plane);
  if (!point) return;
  const delta = point.clone().sub(objectDrag.startPoint);
  snapVectorToMoveStep(delta);
  objectDrag.items.forEach(({ object, position }) => {
    updateObjectProperty(object, "position", position.clone().add(delta));
  });
  refreshToolGizmo();
  syncPropertiesPanelValues(primaryInstance);
}

function endObjectDrag(event) {
  if (!objectDrag || (event && event.pointerId !== objectDrag.pointerId)) return;
  if (event && viewport.hasPointerCapture?.(event.pointerId)) {
    viewport.releasePointerCapture(event.pointerId);
  }
  const historyBefore = objectDrag.historyBefore;
  objectDrag = null;
  viewport.classList.remove("is-object-dragging");
  commitHistory(historyBefore);
  updatePropertiesPanel(primaryInstance);
  refreshToolGizmo();
}

function beginGizmoDrag(event) {
  if (
    event.button !== 0 ||
    activeTool === "select" ||
    selectedInstances.size === 0 ||
    window.__studioPlaytestActive
  ) return false;
  const hit = intersectStudioGizmo(event);
  const hitObject = hit?.object;
  const axisIndex = hitObject?.userData?.gizmoAxisIndex;
  const kind = hitObject?.userData?.gizmoKind;
  const direction = hitObject?.userData?.gizmoDirection || 1;
  if (!Number.isInteger(axisIndex) || !kind) return false;

  const gizmoOrientation = gizmoRoot.quaternion.clone();
  const axisWorld = new THREE.Vector3()
    .setComponent(axisIndex, 1)
    .applyQuaternion(gizmoOrientation)
    .normalize();
  const selectionTransform = getGizmoSelectionTransform();
  const selectionCenter = selectionTransform.center;
  const selectionSize = selectionTransform.size;
  gizmoDrag = {
    pointerId: event.pointerId,
    kind,
    axisIndex,
    direction,
    axisWorld,
    selectionCenter,
    selectionSize,
    items: [...selectedInstances].map((object) => ({
      object,
      position: object.position.clone(),
      size: object.userData.studioProperties.size.clone(),
      quaternion: object.quaternion.clone()
    })),
    historyBefore: captureStudioState(),
    totalRotation: 0,
    previousAngle: getPointerAngle(event, gizmoRoot)
  };
  heldGizmoKey = hitObject.userData.gizmoKey;
  hoveredGizmoKey = heldGizmoKey;
  updateGizmoVisualState();

  if (kind === "scale" || kind === "move") {
    const plane = createAxisDragPlane(axisWorld, selectionCenter);
    if (!intersectPointerPlane(event, plane)) {
      gizmoDrag = null;
      return false;
    }
    gizmoDrag.plane = plane;
    if (kind === "scale") {
      const handleCenter = new THREE.Vector3();
      hitObject.getWorldPosition(handleCenter);
      gizmoDrag.startAxisPosition = handleCenter.dot(axisWorld);
    } else {
      const startPoint = intersectPointerPlane(event, plane);
      gizmoDrag.startAxisPosition = startPoint?.dot(axisWorld) ?? selectionCenter.dot(axisWorld);
    }
  }

  viewport.setPointerCapture?.(event.pointerId);
  ignoreNextViewportClick = true;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

function updateGizmoDrag(event) {
  if (!gizmoDrag || event.pointerId !== gizmoDrag.pointerId) return;
  const {
    kind,
    axisIndex,
    direction,
    axisWorld,
    selectionCenter,
    selectionSize,
    items
  } = gizmoDrag;

  if (kind === "scale" || kind === "move") {
    const point = intersectPointerPlane(event, gizmoDrag.plane);
    if (!point) return;
    const delta = point.dot(axisWorld) - gizmoDrag.startAxisPosition;
    const moveStep = getToolStep(studioMoveStepInput, 1);
    const steppedDelta = Math.round(delta / moveStep) * moveStep;

    if (kind === "scale") {
      const startDimension = Math.max(0.0001, selectionSize.getComponent(axisIndex));
      const nextDimension = Math.max(0.1, startDimension + steppedDelta * direction);
      const scaleFactor = nextDimension / startDimension;
      const fixedAnchor = selectionCenter.clone().addScaledVector(
        axisWorld,
        -startDimension * 0.5 * direction
      );
      items.forEach(({ object, position, size }) => {
        const offsetFromAnchor = position.clone().sub(fixedAnchor);
        const nextPosition = position.clone().addScaledVector(
          axisWorld,
          offsetFromAnchor.dot(axisWorld) * (scaleFactor - 1)
        );
        const nextSize = size.clone();
        nextSize.setComponent(axisIndex, Math.max(0.1, size.getComponent(axisIndex) * scaleFactor));
        updateObjectProperty(object, "size", nextSize);
        updateObjectProperty(object, "position", nextPosition);
      });
      refreshToolGizmo();
    } else {
      items.forEach(({ object, position }) => {
        updateObjectProperty(
          object,
          "position",
          position.clone().addScaledVector(axisWorld, steppedDelta)
        );
      });
      refreshToolGizmo();
    }

    syncPropertiesPanelValues(primaryInstance);
    return;
  }

  const currentAngle = getPointerAngle(event, gizmoRoot);
  gizmoDrag.totalRotation -= normalizeAngle(currentAngle - gizmoDrag.previousAngle);
  gizmoDrag.previousAngle = currentAngle;
  const rotateStep = THREE.MathUtils.degToRad(getToolStep(studioRotateStepInput, 15));
  const steppedRotation = Math.round(gizmoDrag.totalRotation / rotateStep) * rotateStep;
  const rotationDelta = new THREE.Quaternion()
    .setFromAxisAngle(axisWorld, steppedRotation)
  items.forEach(({ object, position, quaternion }) => {
    const nextPosition = position.clone()
      .sub(selectionCenter)
      .applyQuaternion(rotationDelta)
      .add(selectionCenter);
    const nextQuaternion = rotationDelta.clone().multiply(quaternion);
    const nextRotation = new THREE.Euler().setFromQuaternion(nextQuaternion, "XYZ");
    updateObjectProperty(object, "position", nextPosition);
    updateObjectProperty(
      object,
      "rotation",
      new THREE.Vector3(
        THREE.MathUtils.radToDeg(nextRotation.x),
        THREE.MathUtils.radToDeg(nextRotation.y),
        THREE.MathUtils.radToDeg(nextRotation.z)
      )
    );
  });
  refreshToolGizmo();
  syncPropertiesPanelValues(primaryInstance);
}

function endGizmoDrag(event) {
  if (!gizmoDrag || (event && event.pointerId !== gizmoDrag.pointerId)) return;
  if (event && viewport.hasPointerCapture?.(event.pointerId)) {
    viewport.releasePointerCapture(event.pointerId);
  }
  const historyBefore = gizmoDrag.historyBefore;
  gizmoDrag = null;
  heldGizmoKey = null;
  viewport.classList.remove("is-gizmo-dragging");
  commitHistory(historyBefore);
  updatePropertiesPanel(primaryInstance);
  refreshToolGizmo();
  updateGizmoVisualState();
}

function formatNumber(value) {
  const rounded = Math.round(Number(value) * 1000000) / 1000000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function formatVector3(value) {
  return `(${formatNumber(value.x)}, ${formatNumber(value.y)}, ${formatNumber(value.z)})`;
}

function parseVector3(value) {
  let normalized = String(value).trim();
  normalized = normalized.replace(/^vector3(?:\.new)?\s*/i, "");
  const hasOpeningWrapper = /^[([{]/.test(normalized);
  const hasClosingWrapper = /[)\]}]$/.test(normalized);
  if (hasOpeningWrapper !== hasClosingWrapper) return null;
  if (hasOpeningWrapper) {
    normalized = normalized.replace(/^[([{]\s*/, "");
    normalized = normalized.replace(/\s*[)\]}]$/, "");
  }
  if (!normalized || /[()[\]{}]/.test(normalized)) return null;

  const components = normalized.split(/[,;\s]+/).filter(Boolean);
  if (components.length !== 3) return null;
  const numbers = components.map(Number);
  if (numbers.some((number) => !Number.isFinite(number))) return null;
  return new THREE.Vector3(...numbers);
}

function formatRgb(rgb) {
  return `(${rgb.map((value) => Math.round(Number(value) || 0)).join(", ")})`;
}

function parseRgb(value) {
  let normalized = String(value).trim();
  normalized = normalized.replace(/^rgb\s*/i, "");
  const hasOpeningWrapper = /^[([{]/.test(normalized);
  const hasClosingWrapper = /[)\]}]$/.test(normalized);
  if (hasOpeningWrapper !== hasClosingWrapper) return null;
  if (hasOpeningWrapper) {
    normalized = normalized.replace(/^[([{]\s*/, "");
    normalized = normalized.replace(/\s*[)\]}]$/, "");
  }
  const components = normalized.split(/[,;\s]+/).filter(Boolean);
  if (components.length !== 3) return null;
  const numbers = components.map(Number);
  if (numbers.some((number) => !Number.isFinite(number) || number < 0 || number > 255)) {
    return null;
  }
  return numbers.map((number) => Math.round(number));
}

function getStudioColorRgb(object) {
  return getRetroColorRgb(object?.material?.color);
}

function getSharedStudioColor(object) {
  const objects = selectedInstances.size > 0
    ? [...selectedInstances]
    : (object ? [object] : []);
  if (objects.length === 0) return { value: [180, 180, 180], mixed: false };
  const value = getStudioColorRgb(objects[0]);
  const mixed = objects.some((entry) => {
    const next = getStudioColorRgb(entry);
    return next.some((channel, index) => channel !== value[index]);
  });
  return { value, mixed };
}

function updateObjectProperty(object, propertyName, value) {
  if (window.__studioPlaytestActive) return false;
  const properties = object.userData.studioProperties;
  if (!properties) return;

  if (propertyName === "name") {
    const nextName = String(value ?? "").trim().slice(0, 64);
    if (!nextName) {
      return false;
    }
    object.userData.instanceName = nextName;
    object.name = nextName;
    properties.name = nextName;
    renameExplorerItem(object, nextName);
    updateExplorerSelection();
    if (propertiesHeader && primaryInstance === object) {
      propertiesHeader.textContent = `${nextName} - Properties`;
    }
  } else if (propertyName === "position") {
    properties.position.copy(value);
    object.position.copy(value);
  } else if (propertyName === "size") {
    properties.size.copy(value);
    const baseSize = object.userData.studioBaseSize;
    object.scale.set(value.x / baseSize.x, value.y / baseSize.y, value.z / baseSize.z);
    applyPartMaterial(
      object.material,
      properties.material,
      partMaterialTextures,
      properties.size.toArray()
    );
  } else if (propertyName === "color") {
    const rgb = value.map((channel) =>
      THREE.MathUtils.clamp(Math.round(Number(channel) || 0), 0, 255)
    );
    setRetroColorFromRgb(object.material.color, rgb);
    syncPartMaterialColor(object.material);
    const nearest = getNearestBrickColor(object.material.color);
    if (nearest) {
      properties.brickColorName = nearest.name;
      properties.brickColorNumber = Number(nearest.number);
    }
    updateNeonAura(
      object,
      properties.material,
      properties.transparency
    );
    updateSurfaceOverlays(object);
  } else if (propertyName === "rotation") {
    properties.rotation.copy(value);
    object.rotation.set(
      THREE.MathUtils.degToRad(value.x),
      THREE.MathUtils.degToRad(value.y),
      THREE.MathUtils.degToRad(value.z)
    );
  } else if (propertyName === "transparency") {
    properties.transparency = value;
    object.visible = value < 1;
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    materials.filter(Boolean).forEach((material) => {
      material.transparent = value > 0;
      material.opacity = 1 - value;
      material.depthWrite = value < 0.35;
      material.needsUpdate = true;
    });
  } else if (propertyName === "material") {
    properties.material = normalizePartMaterial(value);
    applyPartMaterial(
      object.material,
      properties.material,
      partMaterialTextures,
      properties.size.toArray()
    );
  } else if (propertyName === "anchored" || propertyName === "canCollide") {
    properties[propertyName] = Boolean(value);
  } else if (propertyName === "archivable") {
    properties.archivable = Boolean(value);
  } else if (propertyName.endsWith("Surface")) {
    properties[propertyName] = value;
  }

  updateNeonAura(object, properties.material, properties.transparency);
  updateSurfaceOverlays(object);
  const selectionHelper = selectionHelpers.get(object);
  if (selectionHelper) {
    selectionHelper.visible = properties.transparency < 1;
    selectionHelper.update();
  }
  syncStudioLights();
  return true;
}

function configureSurfaceUVs(geometry, dimensions) {
  const uv = geometry.getAttribute("uv");
  if (!uv) return;
  const [width, height, depth] = dimensions;
  const repeats = [
    [depth / 4, height / 4],
    [depth / 4, height / 4],
    [width / 4, depth / 4],
    [width / 4, depth / 4],
    [width / 4, height / 4],
    [width / 4, height / 4]
  ];

  repeats.forEach(([repeatX, repeatY], faceIndex) => {
    const start = faceIndex * 4;
    for (let index = 0; index < 4; index += 1) {
      const vertex = start + index;
      uv.setXY(vertex, uv.getX(vertex) * repeatX, uv.getY(vertex) * repeatY);
    }
  });
  uv.needsUpdate = true;
}

function disposeSurfaceOverlays(object) {
  const overlays = object.userData.studioSurfaceOverlays || [];
  overlays.forEach((overlay) => {
    scene.remove(overlay);
    overlay.geometry.dispose();
    const materials = Array.isArray(overlay.material) ? overlay.material : [overlay.material];
    materials.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
  });
  object.userData.studioSurfaceOverlays = [];
}

function updateSurfaceOverlays(object) {
  if (!scene || !object) return;
  disposeSurfaceOverlays(object);

  const properties = object.userData.studioProperties;
  const surfaceProperties = [
    "rightSurface",
    "leftSurface",
    "topSurface",
    "bottomSurface",
    "frontSurface",
    "backSurface"
  ];
  const overlays = [];

  surfaceTextures.forEach((sourceTexture, surfaceType) => {
    const texturedFaces = new Set(
      surfaceProperties
        .map((property, index) => properties[property] === surfaceType ? index : -1)
        .filter((index) => index >= 0)
    );
    if (!texturedFaces.size) return;

    const geometry = object.geometry.clone();
    const originalGroups = geometry.groups.slice();
    geometry.clearGroups();
    originalGroups.forEach((group, faceIndex) => {
      if (texturedFaces.has(faceIndex)) geometry.addGroup(group.start, group.count, 0);
    });
    configureSurfaceUVs(geometry, [
      properties.size.x,
      properties.size.y,
      properties.size.z
    ]);

    const texture = sourceTexture.clone();
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    const overlayMaterial = new THREE.MeshBasicMaterial({
      map: texture,
      color: object.material.color,
      transparent: true,
      alphaTest: 0.01,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.FrontSide,
      opacity: 1 - properties.transparency
    });
    const overlay = new THREE.Mesh(geometry, [overlayMaterial]);
    overlay.name = `${object.userData.instanceName}_${surfaceType}Overlay`;
    overlay.position.copy(object.position);
    overlay.quaternion.copy(object.quaternion);
    overlay.scale.copy(object.scale);
    // Surface overlays are visual detail only. The physical part underneath
    // owns the shadow, so texture alpha can never cut holes into its shadow.
    overlay.castShadow = false;
    overlay.receiveShadow = false;
    overlay.visible = properties.transparency < 1;
    overlay.renderOrder = 2;
    scene.add(overlay);
    overlays.push(overlay);
  });

  object.userData.studioSurfaceOverlays = overlays;
}

function commitPropertyInput(input, object, propertyName, type) {
  if (window.__studioPlaytestActive) return;
  const targets = selectedInstances.size > 1
    ? [...selectedInstances]
    : (object ? [object] : []);
  const applyValue = (value) => runWithHistory(() => {
    targets.forEach((target) => {
      updateObjectProperty(target, propertyName, value);
    });
  });

  if (type === "text") {
    const value = String(input.value || "").trim();
    if (!value) {
      input.value = object.userData.studioProperties[propertyName] || object.userData.instanceName;
      input.classList.add("is-invalid");
      input.setAttribute("aria-invalid", "true");
      return;
    }
    applyValue(value);
    input.value = object.userData.studioProperties[propertyName];
    input.classList.remove("is-invalid");
    input.removeAttribute("aria-invalid");
    return;
  }

  if (type === "boolean") {
    applyValue(input.checked);
    return;
  }

  if (type === "enum") {
    if (!input.value) return;
    applyValue(input.value);
    return;
  }

  if (type === "vector3") {
    const value = parseVector3(input.value);
    if (!value) {
      input.classList.add("is-invalid");
      input.setAttribute("aria-invalid", "true");
      return;
    }
    input.classList.remove("is-invalid");
    input.removeAttribute("aria-invalid");
    input.value = formatVector3(value);
    applyValue(value);
    return;
  }

  const value = Number(input.value);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    input.classList.add("is-invalid");
    input.setAttribute("aria-invalid", "true");
    return;
  }
  input.classList.remove("is-invalid");
  input.removeAttribute("aria-invalid");
  input.value = formatNumber(value);
  applyValue(value);
}

function getSharedPropertyValue(propertyName) {
  const objects = [...selectedInstances];
  if (objects.length === 0) return { value: undefined, mixed: false };
  const first = objects[0].userData.studioProperties[propertyName];
  const mixed = objects.some((object) => {
    const value = object.userData.studioProperties[propertyName];
    if (first?.isVector3) return !value.equals(first);
    return value !== first;
  });
  return { value: first, mixed };
}

function syncPropertiesPanelValues(object) {
  const properties = object?.userData.studioProperties;
  if (!properties || !propertiesBody) return;

  const rows = propertiesBody.querySelectorAll(".studio-property-row[data-property-name]");
  if (rows.length === 0) {
    updatePropertiesPanel(object);
    return;
  }

  rows.forEach((row) => {
    const key = row.dataset.propertyName;
    const type = row.dataset.propertyType;
    if (!key || type === "color") return;
    const input = type === "enum"
      ? row.querySelector("select")
      : type === "boolean"
        ? row.querySelector('input[type="checkbox"]')
        : row.querySelector(".studio-property-input");
    if (!input) return;
    const shared = getSharedPropertyValue(key);
    const value = shared.value;
    if (value === undefined) return;
    if (document.activeElement === input) return;

    if (type === "boolean") {
      input.indeterminate = shared.mixed;
      if (!shared.mixed) input.checked = Boolean(value);
    } else if (shared.mixed) {
      input.value = "";
      input.placeholder = "Multiple values";
    } else if (type === "vector3") {
      input.value = formatVector3(value);
    } else if (type === "enum") {
      input.value = value;
    } else if (type === "text") {
      input.value = String(value ?? "");
    } else {
      input.value = formatNumber(value);
    }
  });
}

function getContainerPartOptions(containerId) {
  const options = [];
  [...selectableObjects].forEach((object) => {
    const objectId = String(object.userData.studioId || "");
    let parentId = object.userData.studioProperties?.parentId || "workspace";
    let isDescendant = false;
    while (parentId && parentId !== "workspace") {
      if (String(parentId) === String(containerId)) {
        isDescendant = true;
        break;
      }
      const parent = studioInstances.find((instance) => String(instance.id) === String(parentId));
      parentId = parent?.parentId || "workspace";
    }
    if (isDescendant) {
      options.push({
        id: objectId,
        name: object.userData.instanceName,
        className: object.userData.studioObjectType
      });
    }
  });
  return options.sort((left, right) => left.name.localeCompare(right.name));
}

function getStudioDescendantObjects(containerId) {
  return [...selectableObjects].filter((object) => {
    let parentId = object.userData.studioProperties?.parentId || "workspace";
    while (parentId && parentId !== "workspace") {
      if (String(parentId) === String(containerId)) return true;
      parentId = studioInstances.find((instance) => String(instance.id) === String(parentId))?.parentId;
    }
    return false;
  });
}

function moveStudioModelContents(container, nextPivot) {
  const previousPivot = new THREE.Vector3(...(container.worldPivot || [0, 0, 0]));
  const delta = nextPivot.clone().sub(previousPivot);
  getStudioDescendantObjects(container.id).forEach((object) => {
    updateObjectProperty(object, "position", object.position.clone().add(delta));
  });
}

function scaleStudioModelContents(container, nextScale) {
  const currentScale = Math.max(0.01, Number(container.scale) || 1);
  const ratio = nextScale / currentScale;
  const pivot = new THREE.Vector3(...(container.worldPivot || [0, 0, 0]));
  getStudioDescendantObjects(container.id).forEach((object) => {
    const nextPosition = pivot.clone().add(
      object.position.clone().sub(pivot).multiplyScalar(ratio)
    );
    const nextSize = object.userData.studioProperties.size.clone().multiplyScalar(ratio);
    updateObjectProperty(object, "position", nextPosition);
    updateObjectProperty(object, "size", nextSize);
  });
}

function updateStudioContainerProperty(container, propertyName, value) {
  if (window.__studioPlaytestActive) return false;
  if (!container) return false;
  const className = container.className || container.scriptType || "Instance";
  const normalizedClassName = String(className).toLowerCase();
  const isLightContainer = LIGHT_CLASS_NAMES.has(className) ||
    normalizedClassName === "light";
  const isSpotLightContainer = normalizedClassName === "spotlight" ||
    (
      normalizedClassName === "light" &&
      (container.angle !== undefined || container.face !== undefined)
    );
  if (propertyName === "name") {
    const nextName = String(value ?? "").trim().slice(0, 64);
    if (!nextName) return false;
    container.name = nextName;
  } else if (isGuiClassName(className) && setGuiProperty(container, propertyName, value)) {
    // Stored by setGuiProperty; the Studio viewport preview refreshes below.
  } else if (propertyName === "primaryPartId" && (container.className || container.scriptType) === "Model") {
    const valid = value && getContainerPartOptions(container.id).some((option) => option.id === String(value));
    container.primaryPartId = valid ? String(value) : null;
  } else if (propertyName === "worldPivot" && (container.className || container.scriptType) === "Model") {
    const vector = value instanceof THREE.Vector3 ? value : parseVector3(value);
    if (!vector) return false;
    moveStudioModelContents(container, vector);
    container.worldPivot = vector.toArray();
  } else if (propertyName === "scale" && (container.className || container.scriptType) === "Model") {
    const nextScale = Number(value);
    if (!Number.isFinite(nextScale) || nextScale <= 0) return false;
    const clampedScale = Math.max(0.01, Math.min(100, nextScale));
    scaleStudioModelContents(container, clampedScale);
    container.scale = clampedScale;
  } else if (
    isLightContainer ||
    propertyName === "angle" ||
    propertyName === "face"
  ) {
    if (propertyName === "brightness" || propertyName === "range") {
      const nextValue = Number(value);
      if (!Number.isFinite(nextValue) || nextValue < 0) return false;
      container[propertyName] = nextValue;
    } else if (propertyName === "color") {
      if (!Array.isArray(value) || value.length < 3) return false;
      container.color = value.slice(0, 3).map((channel) =>
        Math.max(0, Math.min(255, Number(channel) || 0))
      );
    } else if (propertyName === "shadows" || propertyName === "enabled") {
      container[propertyName] = Boolean(value);
    } else if (propertyName === "angle") {
      const nextAngle = Number(value);
      if (!Number.isFinite(nextAngle) || nextAngle < 0 || nextAngle > 179) return false;
      container.angle = nextAngle;
    } else if (propertyName === "face") {
      const nextFace = typeof value === "object"
        ? String(value?.Name ?? value?.name ?? value?.Value ?? value?.value ?? "")
        : String(value ?? "");
      if (!["Front", "Back", "Left", "Right", "Top", "Bottom"].includes(nextFace)) {
        return false;
      }
      container.face = nextFace;
    } else {
      return false;
    }
  } else if (
    className === "Humanoid" &&
    [
      "health",
      "maxHealth",
      "walkSpeed",
      "jumpPower",
      "jumpHeight",
      "hipHeight"
    ].includes(propertyName)
  ) {
    const nextValue = Number(value);
    if (!Number.isFinite(nextValue) || nextValue < 0) return false;
    container[propertyName] = nextValue;
    if (propertyName === "maxHealth") {
      container.maxHealth = Math.max(1, nextValue);
      container.health = Math.min(Number(container.health) || 0, container.maxHealth);
    }
  } else if (
    className === "Humanoid" &&
    [
      "autoRotate",
      "breakJointsOnDeath",
      "useJumpPower",
      "platformStand",
      "sit"
    ].includes(propertyName)
  ) {
    container[propertyName] = Boolean(value);
  } else if (className === "Humanoid" && ["displayName", "rigType"].includes(propertyName)) {
    const nextValue = String(value ?? "").trim();
    if (!nextValue) return false;
    container[propertyName] = nextValue;
  } else if (propertyName === "archivable") {
    container.archivable = Boolean(value);
  } else {
    return false;
  }
  if (propertyName === "name") refreshExplorerTree();
  if (isLightContainer) syncStudioLightRenderer(container);
  if (isGuiClassName(className)) refreshStudioGuiLayer();
  return true;
}

function updateStudioContainerPropertiesPanel(container) {
  if (!propertiesHeader || !propertiesBody || !container) return;
  const className = container.className || container.scriptType || "Instance";
  const normalizedClassName = String(className).toLowerCase();
  const isLightContainer = LIGHT_CLASS_NAMES.has(className) ||
    normalizedClassName === "light";
  const isSpotLightContainer = normalizedClassName === "spotlight" ||
    (
      normalizedClassName === "light" &&
      (container.angle !== undefined || container.face !== undefined)
    );
  const containerName = container.name || className;
  const displayedClassName = isLightContainer ? "Light" : className;
  propertiesHeader.textContent = `${containerName} - Properties`;
  propertiesBody.replaceChildren();

  const addRow = (label, propertyName, type, value, configure = null) => {
    const row = document.createElement("div");
    row.className = "studio-property-row";
    const labelElement = document.createElement("span");
    labelElement.className = "studio-property-label";
    labelElement.textContent = label;
    let input;
    let colorPicker = null;
    let colorRgbInput = null;
    let colorSwatch = null;
    if (type === "select") {
      input = document.createElement("select");
      input.className = "studio-property-input studio-property-select";
      configure?.(input);
      input.value = value || "";
    } else if (type === "boolean") {
      input = document.createElement("input");
      input.type = "checkbox";
      input.className = "studio-property-input studio-property-checkbox";
      input.checked = Boolean(value);
    } else if (type === "color") {
      input = document.createElement("div");
      input.className = "studio-color-control";
      const rgb = Array.isArray(value) ? value : DEFAULT_LIGHT_PROPERTIES.color;
      const normalizedRgb = rgb.map((channel) =>
        Math.max(0, Math.min(255, Math.round(Number(channel) || 0)))
      );
      colorSwatch = document.createElement("button");
      colorSwatch.type = "button";
      colorSwatch.className = "studio-color-swatch";
      colorSwatch.style.backgroundColor = `rgb(${normalizedRgb.join(", ")})`;
      colorSwatch.setAttribute("aria-label", `Choose Color for ${containerName}`);
      colorPicker = document.createElement("input");
      colorPicker.type = "color";
      colorPicker.className = "studio-color-picker";
      colorPicker.value = `#${normalizedRgb.map((channel) =>
        channel.toString(16).padStart(2, "0")
      ).join("")}`;
      colorPicker.setAttribute("aria-label", `Choose Color for ${containerName}`);
      colorRgbInput = document.createElement("input");
      colorRgbInput.type = "text";
      colorRgbInput.className = "studio-property-input studio-color-rgb";
      colorRgbInput.value = formatRgb(normalizedRgb);
      colorRgbInput.placeholder = "(R, G, B)";
      colorRgbInput.setAttribute("aria-label", `RGB Color for ${containerName}`);
      input.append(colorSwatch, colorPicker, colorRgbInput);
    } else {
      input = document.createElement("input");
      input.className = "studio-property-input";
      input.type = type === "number" ? "number" : "text";
      if (type === "number") {
        input.step = "0.01";
        input.min = propertyName === "angle" ? "0" : "0.01";
        input.max = "10000";
        if (isGuiClassName(className)) input.removeAttribute("min");
        configure?.(input);
      }
      input.value = type === "vector3"
        ? formatVector3(new THREE.Vector3(...(value || [0, 0, 0])))
        : String(value ?? "");
    }
    input.setAttribute("aria-label", `${label} for ${containerName}`);
    const commit = (valueOverride = undefined) => {
      let nextValue = valueOverride === undefined ? input.value : valueOverride;
      if (type === "boolean") nextValue = input.checked;
      if (type === "number") nextValue = Number(input.value);
      if (type === "vector3") nextValue = parseVector3(input.value);
      if (type === "color") {
        if (valueOverride === undefined) {
          const hex = colorPicker?.value || "";
          nextValue = /^#[0-9a-f]{6}$/i.test(hex)
            ? [
                parseInt(hex.slice(1, 3), 16),
                parseInt(hex.slice(3, 5), 16),
                parseInt(hex.slice(5, 7), 16)
              ]
            : null;
        }
      }
      const before = captureStudioState();
      if (!updateStudioContainerProperty(container, propertyName, nextValue)) {
        input.classList.add("is-invalid");
        return;
      }
      input.classList.remove("is-invalid");
      commitHistory(before);
      updateStudioContainerPropertiesPanel(container);
      updateExplorerSelection();
    };
    if (type === "color") {
      colorSwatch.addEventListener("click", (event) => {
        event.stopPropagation();
        colorPicker.click();
      });
      colorPicker.addEventListener("change", () => {
        const hex = colorPicker.value.slice(1);
        commit([
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16)
        ]);
      });
      colorRgbInput.addEventListener("change", () => {
        commit(parseRgb(colorRgbInput.value));
      });
      colorRgbInput.addEventListener("blur", () => {
        if (document.activeElement === colorRgbInput) return;
        const parsed = parseRgb(colorRgbInput.value);
        if (parsed) commit(parsed);
      });
    }
    if (type !== "color") {
      // Never pass the DOM event as the value: commit() reads the input itself.
      input.addEventListener("change", () => commit());
      if (type !== "select" && type !== "number") {
        input.addEventListener("blur", () => commit());
      }
    }
    row.append(labelElement, input);
    propertiesBody.append(row);
  };

  addRow("Name", "name", "text", containerName);
  const classRow = document.createElement("div");
  classRow.className = "studio-property-row";
  classRow.innerHTML = `
    <span class="studio-property-label">ClassName</span>
    <span class="studio-property-readonly">${escapeScriptHtml(displayedClassName)}</span>
  `;
  propertiesBody.append(classRow);
  addRow("Archivable", "archivable", "boolean", container.archivable !== false);

  if (isGuiClassName(className)) {
    const gui = container.gui || defaultGui(className);
    getGuiPropertyRows(className).forEach((row) => {
      const value = gui[row.key];
      if (row.type === "udim2" || row.type === "vector2" || row.type === "udim") {
        addRow(row.label, row.key, "text", formatGuiTuple(row.type, value));
      } else if (row.type === "number") {
        addRow(row.label, row.key, "number", value, (input) => {
          if (row.min !== undefined) input.min = String(row.min);
          if (row.max !== undefined) input.max = String(row.max);
          if (row.step !== undefined) input.step = String(row.step);
        });
      } else if (row.type === "select") {
        addRow(row.label, row.key, "select", value, (input) => {
          row.options.forEach((optionValue) => {
            const option = document.createElement("option");
            option.value = optionValue;
            option.textContent = optionValue;
            input.append(option);
          });
        });
      } else {
        addRow(row.label, row.key, row.type, value);
      }
    });
    return;
  }

  if (isLightContainer) {
    addRow("Brightness", "brightness", "number", container.brightness ?? DEFAULT_LIGHT_PROPERTIES.brightness);
    addRow("Color", "color", "color", container.color || DEFAULT_LIGHT_PROPERTIES.color);
    addRow("Range", "range", "number", container.range ?? DEFAULT_LIGHT_PROPERTIES.range);
    addRow("Shadows", "shadows", "boolean", Boolean(container.shadows));
    addRow("Enabled", "enabled", "boolean", container.enabled !== false);
    if (isSpotLightContainer) {
      addRow("Angle", "angle", "number", container.angle ?? DEFAULT_LIGHT_PROPERTIES.angle);
      addRow("Face", "face", "select", container.face || DEFAULT_LIGHT_PROPERTIES.face, (input) => {
        ["Front", "Back", "Left", "Right", "Top", "Bottom"].forEach((face) => {
          const option = document.createElement("option");
          option.value = face;
          option.textContent = face;
          input.append(option);
        });
      });
    }
    return;
  }

  if (className === "Humanoid") {
    addRow("Health", "health", "number", container.health ?? DEFAULT_HUMANOID_PROPERTIES.health);
    addRow("MaxHealth", "maxHealth", "number", container.maxHealth ?? DEFAULT_HUMANOID_PROPERTIES.maxHealth);
    addRow("WalkSpeed", "walkSpeed", "number", container.walkSpeed ?? DEFAULT_HUMANOID_PROPERTIES.walkSpeed);
    addRow("JumpPower", "jumpPower", "number", container.jumpPower ?? DEFAULT_HUMANOID_PROPERTIES.jumpPower);
    addRow("JumpHeight", "jumpHeight", "number", container.jumpHeight ?? DEFAULT_HUMANOID_PROPERTIES.jumpHeight);
    addRow("HipHeight", "hipHeight", "number", container.hipHeight ?? DEFAULT_HUMANOID_PROPERTIES.hipHeight);
    addRow("AutoRotate", "autoRotate", "boolean", container.autoRotate !== false);
    addRow("BreakJointsOnDeath", "breakJointsOnDeath", "boolean", container.breakJointsOnDeath !== false);
    addRow("DisplayName", "displayName", "text", container.displayName || containerName);
    addRow("RigType", "rigType", "text", container.rigType || "R6");
    addRow("UseJumpPower", "useJumpPower", "boolean", container.useJumpPower !== false);
    addRow("PlatformStand", "platformStand", "boolean", Boolean(container.platformStand));
    addRow("Sit", "sit", "boolean", Boolean(container.sit));
    return;
  }

  if (className !== "Model") return;

  addRow("PrimaryPart", "primaryPartId", "select", container.primaryPartId, (input) => {
    const none = document.createElement("option");
    none.value = "";
    none.textContent = "(None)";
    input.append(none);
    getContainerPartOptions(container.id).forEach((optionValue) => {
      const option = document.createElement("option");
      option.value = optionValue.id;
      option.textContent = `${optionValue.name} (${optionValue.className})`;
      input.append(option);
    });
  });
  addRow("WorldPivot", "worldPivot", "vector3", container.worldPivot || [0, 0, 0]);
  addRow("Scale", "scale", "number", container.scale || 1);
}

function updatePropertiesPanel(object, container = selectedStudioContainer) {
  if (!propertiesHeader || !propertiesBody) return;
  if (!object && container) {
    updateStudioContainerPropertiesPanel(container);
    return;
  }
  const name = object?.userData?.instanceName || "";
  propertiesHeader.textContent = selectedInstances.size > 1
    ? `${selectedInstances.size} Instances - Properties`
    : name
      ? `${name} - Properties`
      : "Properties";
  propertiesBody.replaceChildren();

  const properties = object?.userData.studioProperties;
  if (!properties) return;

  const classRow = document.createElement("div");
  classRow.className = "studio-property-row";
  classRow.innerHTML = `
    <span class="studio-property-label">ClassName</span>
    <span class="studio-property-readonly">${escapeScriptHtml(object.userData.studioObjectType || "Instance")}</span>
  `;
  propertiesBody.append(classRow);

  [
    ["Name", "name", "text"],
    ["Archivable", "archivable", "boolean"],
    ["BrickColor", "brickColor", "brickcolor"],
    ["Color", "color", "color"],
    ["Position", "position", "vector3"],
    ["Size", "size", "vector3"],
    ["Rotation", "rotation", "vector3"],
    ["Anchored", "anchored", "boolean"],
    ["CanCollide", "canCollide", "boolean"],
    ["Transparency", "transparency", "number"],
    ["Material", "material", "enum"],
    ["TopSurface", "topSurface", "enum"],
    ["BottomSurface", "bottomSurface", "enum"],
    ["LeftSurface", "leftSurface", "enum"],
    ["RightSurface", "rightSurface", "enum"],
    ["FrontSurface", "frontSurface", "enum"],
    ["BackSurface", "backSurface", "enum"]
  ].forEach(([label, propertyName, type]) => {
    const row = document.createElement("div");
    row.className = "studio-property-row";
    row.dataset.propertyName = propertyName;
    row.dataset.propertyType = type;

    const labelElement = document.createElement("span");
    labelElement.className = "studio-property-label";
    labelElement.textContent = label;

    let input;
    if (type === "enum") {
      input = document.createElement("select");
      input.className = "studio-property-input studio-property-select";
      const shared = getSharedPropertyValue(propertyName);
      if (shared.mixed) {
        const mixedOption = document.createElement("option");
        mixedOption.value = "";
        mixedOption.textContent = "Multiple values";
        input.append(mixedOption);
      }
      const enumValues = propertyName === "material"
        ? MATERIAL_ENUM_VALUES
        : SURFACE_ENUM_VALUES;
      enumValues.forEach((enumValue) => {
        const option = document.createElement("option");
        option.value = enumValue;
        option.textContent = enumValue;
        input.append(option);
      });
      input.value = shared.mixed ? "" : properties[propertyName];
    } else if (type === "brickcolor") {
      input = document.createElement("div");
      input.className = "studio-brickcolor-control";
      const swatch = document.createElement("button");
      const brickColor = getBrickColorForObject(object);
      const rgb = brickColor?.rgb || [
        properties.brickColorNumber === 1 ? 242 : 163,
        properties.brickColorNumber === 1 ? 243 : 162,
        properties.brickColorNumber === 1 ? 243 : 165
      ];
      swatch.type = "button";
      swatch.className = "studio-brickcolor-swatch";
      swatch.style.backgroundColor = `rgb(${rgb.join(", ")})`;
      swatch.setAttribute("aria-label", "Choose BrickColor");
      swatch.addEventListener("click", (event) => {
        event.stopPropagation();
        openBrickColorMenu(object, swatch);
      });
      const colorName = document.createElement("span");
      colorName.className = "studio-brickcolor-name";
      colorName.textContent = selectedInstances.size > 1 &&
        getSharedPropertyValue("brickColorName").mixed
        ? "Multiple values"
        : properties.brickColorName;
      input.append(swatch, colorName);
    } else if (type === "color") {
      input = document.createElement("div");
      input.className = "studio-color-control";
      const sharedColor = getSharedStudioColor(object);
      const rgb = sharedColor.value;
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = "studio-color-swatch";
      swatch.style.backgroundColor = `rgb(${rgb.join(", ")})`;
      swatch.setAttribute("aria-label", "Choose Color");
      const picker = document.createElement("input");
      picker.type = "color";
      picker.className = "studio-color-picker";
      picker.value = `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
      picker.setAttribute("aria-label", `Choose Color for ${name}`);
      const rgbInput = document.createElement("input");
      rgbInput.type = "text";
      rgbInput.className = "studio-property-input studio-color-rgb";
      rgbInput.value = sharedColor.mixed ? "" : formatRgb(rgb);
      rgbInput.placeholder = sharedColor.mixed ? "Multiple values" : "(R, G, B)";
      rgbInput.setAttribute("aria-label", `RGB Color for ${name}`);

      const applyColor = (nextRgb, historyBefore = null) => {
        if (!nextRgb) {
          rgbInput.classList.add("is-invalid");
          return;
        }
        const targets = selectedInstances.size > 0
          ? [...selectedInstances]
          : [object];
        targets.forEach((target) => updateObjectProperty(target, "color", nextRgb));
        if (historyBefore) commitHistory(historyBefore);
        refreshSelectionState();
      };
      swatch.addEventListener("click", (event) => {
        event.stopPropagation();
        picker.click();
      });
      picker.addEventListener("change", () => {
        const hex = picker.value.slice(1);
        const nextRgb = [
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16)
        ];
        applyColor(nextRgb, captureStudioState());
      });
      rgbInput.addEventListener("change", () => {
        const before = captureStudioState();
        applyColor(parseRgb(rgbInput.value), before);
      });
      rgbInput.addEventListener("blur", () => {
        if (document.activeElement === rgbInput) return;
        const parsed = parseRgb(rgbInput.value);
        if (parsed) applyColor(parsed, captureStudioState());
      });
      input.append(swatch, picker, rgbInput);
    } else if (type === "boolean") {
      input = document.createElement("input");
      input.type = "checkbox";
      input.className = "studio-property-input studio-property-checkbox";
      input.checked = Boolean(properties[propertyName]);
      input.indeterminate = getSharedPropertyValue(propertyName).mixed;
    } else {
      input = document.createElement("input");
      input.className = "studio-property-input";
      input.type = type === "number" ? "number" : "text";
      if (type === "number") {
        input.step = "0.01";
        input.min = "0";
        input.max = "1";
      }
      const shared = getSharedPropertyValue(propertyName);
      input.value = shared.mixed
        ? ""
        : type === "vector3"
          ? formatVector3(properties[propertyName])
          : type === "text"
            ? String(properties[propertyName] ?? "")
            : formatNumber(properties[propertyName]);
      if (shared.mixed) input.placeholder = "Multiple values";
    }

    if (type !== "color") {
      input.setAttribute("aria-label", `${label} for ${name}`);
      const commit = () => commitPropertyInput(input, object, propertyName, type);
      input.addEventListener("change", commit);
      input.addEventListener("blur", commit);
    }

    row.append(labelElement, input);
    propertiesBody.append(row);
  });
}

function refreshSelectionState() {
  closeBrickColorMenu();
  updateExplorerSelection();
  updateSelectionHelpers();
  updatePropertiesPanel(primaryInstance, selectedStudioContainer);
  refreshToolGizmo();
}

function clearSelection() {
  selectedInstances.clear();
  primaryInstance = null;
  selectedStudioContainer = null;
  selectedExplorerNode = null;
  refreshSelectionState();
}

function selectRange(fromObject, toObject) {
  const rows = [...document.querySelectorAll(".studio-tree-item[data-instance-id]")]
    .map((row) => row._studioObject)
    .filter(Boolean);
  const fromIndex = rows.indexOf(fromObject);
  const toIndex = rows.indexOf(toObject);
  if (fromIndex < 0 || toIndex < 0) {
    selectedInstances = new Set([toObject]);
    primaryInstance = toObject;
    return;
  }
  const start = Math.min(fromIndex, toIndex);
  const end = Math.max(fromIndex, toIndex);
  selectedInstances = new Set(rows.slice(start, end + 1));
  primaryInstance = toObject;
}

function selectInstance(instance, { additive = false, range = false } = {}) {
  if (!instance) {
    clearSelection();
    return;
  }

  clearSelectedStudioScript();
  selectedStudioContainer = null;
  if (range && primaryInstance) {
    selectRange(primaryInstance, instance);
  } else if (additive) {
    if (selectedInstances.has(instance)) {
      selectedInstances.delete(instance);
      if (primaryInstance === instance) {
        primaryInstance = [...selectedInstances].at(-1) || null;
      }
    } else {
      selectedInstances.add(instance);
      primaryInstance = instance;
    }
  } else {
    selectedInstances = new Set([instance]);
    primaryInstance = instance;
  }
  selectedExplorerNode = instance.userData?.studioId || null;
  refreshSelectionState();
}

function deleteSelectedInstances() {
  if (window.__studioPlaytestActive || selectedInstances.size === 0) return;

  runWithHistory(() => {
    [...selectedInstances].forEach((object) => {
      disposeNeonAura(object);
      disposeSurfaceOverlays(object);
      selectableObjects.delete(object);
      scene.remove(object);
      object.geometry?.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.filter(Boolean).forEach((material) => {
        material.map?.dispose();
        material.dispose();
      });
    });

    gizmoDrag = null;
    selectedInstances.clear();
    primaryInstance = null;
    selectedExplorerNode = null;
    refreshExplorerTree();
    refreshSelectionState();
  });
}

function selectFromViewport(event) {
  if (
    !renderer ||
    !viewport ||
    isLooking ||
    window.__studioPlaytestActive
  ) return;
  if (ignoreNextViewportClick) {
    ignoreNextViewportClick = false;
    return;
  }
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const hit = raycaster.intersectObjects([...selectableObjects], false)[0];
  selectInstance(hit?.object || null, {
    additive: event.ctrlKey || event.metaKey,
    range: event.shiftKey
  });
}

function bindExplorerSelection() {
  refreshExplorerTree();
  document.addEventListener("click", (event) => {
    if (explorerContextMenu && !explorerContextMenu.contains(event.target)) {
      closeExplorerContextMenu();
    }
    if (brickColorMenu && !brickColorMenu.contains(event.target)) {
      closeBrickColorMenu();
    }
    if (addChildMenu && !addChildMenu.contains(event.target)) {
      closeAddChildMenu();
    }
  });
}

function bindToolControls() {
  studioToolButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setActiveTool(button.dataset.studioTool);
    });
  });
  setActiveTool("select");
}

function createStudioScene() {
  scene = new THREE.Scene();
  configureRetroScene(scene);
  serverPlayerPreviewGroup = new THREE.Group();
  serverPlayerPreviewGroup.name = "ServerPlayerPreviews";
  serverPlayerPreviewGroup.visible = studioViewMode === "server";
  scene.add(serverPlayerPreviewGroup);

  camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(10, 7, 12);
  yaw = Math.atan2(camera.position.x, camera.position.z);
  applyCameraRotation();

  const { keyLight } = createRetroLights(scene);
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.1;
  keyLight.shadow.camera.far = 240;
  keyLight.shadow.camera.left = -120;
  keyLight.shadow.camera.right = 120;
  keyLight.shadow.camera.top = 120;
  keyLight.shadow.camera.bottom = -120;
  keyLight.shadow.camera.updateProjectionMatrix();

  const baseplate = new THREE.Mesh(
    new THREE.BoxGeometry(256, 1, 256),
    createRetroMaterial(0xa3a2a5)
  );
  baseplate.position.y = 0;
  baseplate.receiveShadow = true;
  scene.add(baseplate);
  registerSelectable("Baseplate", baseplate, [256, 1, 256], {
    brickColorName: "Medium stone grey",
    brickColorNumber: 194,
    material: "Plastic",
    topSurface: "Studs",
    bottomSurface: "Inlet"
  });

  const spawnLocation = new THREE.Mesh(
    new THREE.BoxGeometry(6, 1, 6),
    createRetroMaterial(0xa3a2a5)
  );
  spawnLocation.position.set(-4, 1, 0);
  spawnLocation.castShadow = true;
  spawnLocation.receiveShadow = true;
  scene.add(spawnLocation);
  registerSelectable("SpawnLocation", spawnLocation, [6, 1, 6], {
    brickColorName: "Medium stone grey",
    brickColorNumber: 194,
    material: "Plastic"
  });

  void loadPartMaterialTextures()
    .then((textures) => {
      partMaterialTextures = textures;
      selectableObjects.forEach((object) => {
        const properties = object.userData.studioProperties;
        applyPartMaterial(
          object.material,
          properties?.material,
          partMaterialTextures,
          properties?.size?.toArray?.() || [1, 1, 1]
        );
        updateNeonAura(object, properties?.material, properties?.transparency);
        updateSurfaceOverlays(object);
      });
    })
    .catch((error) => {
      console.warn("Could not load Studio part materials:", error);
    });

  const surfaceTexturePaths = {
    Studs: "uploads/6927295847.png",
    Weld: "uploads/95865038110339.png",
    Inlet: "uploads/84915900178762.png",
    Universal: "uploads/2026_09_05_0rm_Kleki.png"
  };
  const textureLoader = new THREE.TextureLoader();
  Object.entries(surfaceTexturePaths).forEach(([surfaceType, path]) => {
    textureLoader.load(
      path,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        surfaceTextures.set(surfaceType, texture);
        selectableObjects.forEach((object) => updateSurfaceOverlays(object));
      },
      undefined,
      (error) => {
        console.error(`Could not load Studio ${surfaceType} texture:`, error);
      }
    );
  });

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
      skybox.colorSpace = THREE.SRGBColorSpace;
      softenRetroSkybox(skybox);
      scene.background = skybox;
    },
    undefined,
    (error) => {
      console.error("Could not load Studio skybox:", error);
    }
  );
}

function updateMovement(delta) {
  if (
    !camera ||
    !isStudioVisible() ||
    (window.__studioPlaytestActive && studioViewMode !== "server")
  ) return;

  const forwardInput =
    Number(keys.has("KeyW") || keys.has("ArrowUp")) -
    Number(keys.has("KeyS") || keys.has("ArrowDown"));
  const strafeInput =
    Number(keys.has("KeyD") || keys.has("ArrowRight")) -
    Number(keys.has("KeyA") || keys.has("ArrowLeft"));

  if (!forwardInput && !strafeInput) return;

  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
  const direction = new THREE.Vector3()
    .addScaledVector(forward, forwardInput)
    .addScaledVector(right, strafeInput);
  if (direction.lengthSq() > 1) direction.normalize();
  camera.position.addScaledVector(direction, delta * 8);
}

function zoomStudioCamera(event) {
  if (
    !camera ||
    !isStudioVisible() ||
    (window.__studioPlaytestActive && studioViewMode !== "server")
  ) return;
  event.preventDefault();
  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);
  const distance = THREE.MathUtils.clamp(-event.deltaY * 0.04, -8, 8);
  camera.position.addScaledVector(direction, distance);
}

function isStudioVisible() {
  return studioShell && !studioShell.hasAttribute("hidden");
}

function handleKeyDown(event) {
  if (
    studioScriptEditorHost &&
    event.target instanceof Node &&
    studioScriptEditorHost.contains(event.target)
  ) {
    return;
  }
  if (
    event.code === "Escape" &&
    studioDocumentationModal &&
    !studioDocumentationModal.hidden
  ) {
    event.preventDefault();
    closeStudioDocumentation();
    return;
  }
  if (
    event.code === "Escape" &&
    (
      explorerContextMenu ||
      brickColorMenu ||
      !studioFileMenu?.hidden ||
      !studioHelpMenu?.hidden
    )
  ) {
    closeExplorerContextMenu();
    closeStudioFileMenu();
    closeBrickColorMenu();
    closeStudioHelpMenu();
    return;
  }
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLSelectElement
  ) return;
  if (
    isStudioVisible() &&
    !window.__studioPlaytestActive &&
    event.shiftKey &&
    event.code === "KeyZ"
  ) {
    event.preventDefault();
    undoStudioChange();
    return;
  }
  if (
    isStudioVisible() &&
    !window.__studioPlaytestActive &&
    event.shiftKey &&
    event.code === "KeyY"
  ) {
    event.preventDefault();
    redoStudioChange();
    return;
  }
  if (
    isStudioVisible() &&
    !window.__studioPlaytestActive &&
    event.code === "Delete" &&
    (selectedInstances.size > 0 || selectedExplorerNode)
  ) {
    event.preventDefault();
    if (selectedInstances.size > 0) {
      deleteSelectedInstances();
    } else {
      const script = studioScripts.find((entry) => entry.id === selectedExplorerNode);
      if (script) deleteStudioScript(script);
      else if (selectedStudioContainer) deleteStudioContainer(selectedStudioContainer);
    }
    return;
  }
  if (
    !isStudioVisible() ||
    (window.__studioPlaytestActive && studioViewMode !== "server") ||
    !movementKeys.has(event.code)
  ) return;
  keys.add(event.code);
  event.preventDefault();
  viewport?.focus();
}

function handleKeyUp(event) {
  keys.delete(event.code);
}

function stopLooking() {
  isLooking = false;
  viewport?.classList.remove("is-looking");
  if (activePointerId !== null && viewport?.hasPointerCapture?.(activePointerId)) {
    viewport.releasePointerCapture(activePointerId);
  }
  activePointerId = null;
  if (document.pointerLockElement === viewport) document.exitPointerLock();
}

function bindControls() {
  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", () => keys.clear());

  viewport?.addEventListener("contextmenu", (event) => event.preventDefault());
  viewport?.addEventListener("click", selectFromViewport);
  viewport?.addEventListener("wheel", zoomStudioCamera, { passive: false });
  viewport?.addEventListener("pointerdown", (event) => {
    if (window.__studioPlaytestActive && studioViewMode !== "server") return;
    if (beginGizmoDrag(event)) {
      viewport.classList.add("is-gizmo-dragging");
      return;
    }
    if (beginObjectDrag(event)) {
      viewport.classList.add("is-object-dragging");
      return;
    }
    if (event.button !== 2) return;
    isLooking = true;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    viewport.classList.add("is-looking");
    viewport.focus();
    viewport.setPointerCapture?.(event.pointerId);
    viewport.requestPointerLock?.();
    event.preventDefault();
  });
  viewport?.addEventListener("pointermove", (event) => {
    if (gizmoDrag) {
      updateGizmoDrag(event);
      return;
    }
    if (objectDrag) {
      updateObjectDrag(event);
      return;
    }
    if (!isLooking) {
      updateGizmoHover(event);
      return;
    }
    const deltaX = event.movementX || event.clientX - lastPointerX;
    const deltaY = event.movementY || event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    yaw -= deltaX * 0.0025;
    pitch = THREE.MathUtils.clamp(pitch - deltaY * 0.0025, -1.35, 1.35);
    applyCameraRotation();
  });
  viewport?.addEventListener("pointerup", (event) => {
    if (gizmoDrag) {
      endGizmoDrag(event);
      return;
    }
    if (objectDrag) {
      endObjectDrag(event);
      return;
    }
    if (event.button === 2) stopLooking();
  });
  viewport?.addEventListener("pointercancel", (event) => {
    if (gizmoDrag) endGizmoDrag(event);
    if (objectDrag) {
      endObjectDrag(event);
      ignoreNextViewportClick = false;
    }
    stopLooking();
  });
  viewport?.addEventListener("pointerleave", () => {
    if (!gizmoDrag && !objectDrag) {
      hoveredGizmoKey = null;
      updateGizmoVisualState();
    }
  });
  ["pointerdown", "pointermove", "pointerup", "click", "dblclick", "wheel"].forEach((eventName) => {
    studioScriptEditorSurface?.addEventListener(eventName, (event) => {
      event.stopPropagation();
    });
  });
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement !== viewport && isLooking) stopLooking();
  });
}

studioInsertPartButton?.addEventListener("click", () => insertStudioPart());
studioViewModeButton?.addEventListener("click", () => {
  if (!window.__studioPlaytestActive) return;
  setStudioViewMode(studioViewMode === "server" ? "client" : "server");
});

function startStudio() {
  if (!viewport || window.__studioStarted) return;
  window.__studioStarted = true;

  createStudioScriptEditor();
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  configureRetroRenderer(renderer);
  viewport.append(renderer.domElement);
  createStudioScene();
  composer = createRetroComposer(renderer, scene, camera);
  bindControls();
  bindExplorerSelection();
  bindToolControls();
  bindStudioFileMenu();
  bindStudioHelpMenu();
  bindStudioTabs();
  
  const handleFileDrop = async (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    const name = file.name.toLowerCase();
    if (name.endsWith(".rbxl") || name.endsWith(".rbxlx") || name.endsWith(".rbxmx") || name.endsWith(".xml") || name.endsWith(".lbxl") || name.endsWith(".json")) {
      event.preventDefault();
      event.stopPropagation();
      try {
        await importPlaceFile(file);
      } catch (error) {
        console.error("Could not drop and import place file:", error);
        window.alert(error.message || "Could not import that place file.");
      }
    }
  };
  viewport?.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  });
  viewport?.addEventListener("drop", handleFileDrop);
  studioShell?.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  });
  studioShell?.addEventListener("drop", handleFileDrop);

  resetHistory();
  void loadStudioBrickColors();
  if (window.__studioResetRequested) {
    window.__studioResetRequested = false;
    resetStudioToDefault();
  }
  void loadPendingPublishedGame();

  const resizeObserver = new ResizeObserver(resizeRenderer);
  resizeObserver.observe(viewport);
  resizeRenderer();

  let previousTime = performance.now();
  const render = (time) => {
    const delta = Math.min((time - previousTime) / 1000, 0.05);
    previousTime = time;
    updateMovement(delta);
    syncServerPlayerView();
    composer?.render();
    requestAnimationFrame(render);
  };
  requestAnimationFrame(render);
}

window.addEventListener("popstate", () => {
  syncStudioSurface();
  if ((window.location.pathname.replace(/\/+$/, "") || "/") === "/studio") startStudio();
});
window.addEventListener("luau:explorer-changed", () => {
  refreshExplorerTree();
});
window.__studioRestoreGameShell = restoreGameFromStudio;
window.__studioSyncPlaytestControls = syncPlaytestControls;
window.__studioStopPlaytest = stopPlaytest;
bindPlaytestControls();
syncStudioSurface();
if ((window.location.pathname.replace(/\/+$/, "") || "/") === "/studio") startStudio();
