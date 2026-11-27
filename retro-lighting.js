/**
 * A small Three.js approximation of Roblox's Compatibility / 2016-era look.
 *
 * The original renderer was not physically based and did not use a filmic
 * highlight roll-off. The closest portable equivalent in this engine is:
 * - linear output instead of ACES filmic tone mapping
 * - a neutral ambient layer with a restrained sky/ground split
 * - neutral, broad sunlight with a blue fill for consistent coverage
 * - low-contrast fog that fades into the old blue sky
 * - slightly glossy, non-metallic plastic materials
 */
import * as THREE from "https://esm.sh/three@0.160.0";
import { EffectComposer } from "https://esm.sh/three@0.160.0/examples/jsm/postprocessing/EffectComposer.js?target=es2022";
import { RenderPass } from "https://esm.sh/three@0.160.0/examples/jsm/postprocessing/RenderPass.js?target=es2022";
import { GTAOPass } from "https://esm.sh/three@0.160.0/examples/jsm/postprocessing/GTAOPass.js?target=es2022";

export const RETRO_LIGHTING = Object.freeze({
  fogColor: 0x9bcfe0,
  fogNear: 72,
  fogFar: 360,
  fallbackSkyColor: 0x8fc4e1,
  backgroundIntensity: 1.12,
  ambientColor: 0xffffff,
  ambientIntensity: 1.24,
  skyColor: 0xffffff,
  groundColor: 0x777777,
  hemisphereIntensity: 0.9,
  sunColor: 0xfff8ed,
  sunIntensity: 1.9,
  sunPosition: [28, 42, 18],
  fillColor: 0xb4c9dc,
  fillIntensity: 0.5,
  fillPosition: [-24, 18, -26],
  // Keep GTAO limited to close contact shadows. Higher values can make the
  // whole map read as if it is under a dark filter, especially on broad
  // Compatibility-style scenes.
  ambientOcclusionRadius: 0.1,
  ambientOcclusionThickness: 0.2,
  ambientOcclusionIntensity: 0,
  blockRoughness: 0.58,
  blockMetalness: 0
});

export function configureRetroRenderer(renderer) {
  // ACES is excellent for the modern renderer, but its highlight roll-off is
  // the opposite of the saturated, direct look of old Compatibility lighting.
  renderer.toneMapping = THREE.LinearToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

export function configureRetroScene(scene, {
  fogNear = RETRO_LIGHTING.fogNear,
  fogFar = RETRO_LIGHTING.fogFar
} = {}) {
  scene.background = new THREE.Color(RETRO_LIGHTING.fallbackSkyColor);
  scene.backgroundIntensity = RETRO_LIGHTING.backgroundIntensity;
  scene.fog = new THREE.Fog(RETRO_LIGHTING.fogColor, fogNear, fogFar);
  scene.userData.retroLighting = true;
}

export function softenRetroSkybox(skybox) {
  if (!skybox?.image || typeof document === "undefined") return skybox;

  const softenedFaces = skybox.image.map((image) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (!context) return image;

    context.filter = "saturate(72%) brightness(112%)";
    context.drawImage(image, 0, 0);
    context.filter = "none";
    context.globalCompositeOperation = "screen";
    context.fillStyle = "rgba(255, 255, 255, 0.12)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = "source-over";
    return canvas;
  });

  skybox.image = softenedFaces;
  skybox.needsUpdate = true;
  return skybox;
}

export function createRetroComposer(renderer, scene, camera) {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const gtaoPass = new GTAOPass(
    scene,
    camera,
    Math.max(1, Math.round(size.x * renderer.getPixelRatio())),
    Math.max(1, Math.round(size.y * renderer.getPixelRatio())),
    undefined,
    {
      radius: RETRO_LIGHTING.ambientOcclusionRadius,
      thickness: RETRO_LIGHTING.ambientOcclusionThickness,
      distanceFallOff: 1.35,
      scale: 1.05,
      samples: 16
    }
  );

  // Keep the far background out of the AO calculation. Without a clip box,
  // the skybox's far-depth pixels can be mistaken for scene geometry and
  // receive an unwanted dark veil.
  gtaoPass.gtaoMaterial.defines.SCENE_CLIP_BOX = 1;
  gtaoPass.gtaoMaterial.uniforms.sceneBoxMin.value.set(-256, -32, -256);
  gtaoPass.gtaoMaterial.uniforms.sceneBoxMax.value.set(256, 160, 256);
  gtaoPass.gtaoMaterial.needsUpdate = true;
  gtaoPass.updatePdMaterial({ samples: 8, rings: 1 });

  // Keep AO local to actual contact areas and blend it gently so silhouettes
  // stay clean instead of picking up a screen-space outline.
  // GTAO is kept configured for compatibility with the quality controls, but
  // is disabled by default because its screen-space falloff can veil broad
  // maps even at low blend strengths.
  gtaoPass.enabled = false;
  gtaoPass.blendIntensity = RETRO_LIGHTING.ambientOcclusionIntensity;
  composer.addPass(renderPass);
  composer.addPass(gtaoPass);
  composer.retroGtaoPass = gtaoPass;

  return composer;
}

export function configureRetroAmbientOcclusion(composer, quality) {
  const gtaoPass = composer?.retroGtaoPass;
  if (!gtaoPass) return;

  const profiles = {
    1: {
      enabled: false,
      samples: 4,
      denoiseSamples: 4,
      denoiseRings: 1,
      radius: 0.1,
      thickness: 0.2,
      intensity: 0
    },
    2: {
      enabled: false,
      samples: 8,
      denoiseSamples: 4,
      denoiseRings: 1,
      radius: 0.08,
      thickness: 0.16,
      intensity: 0.06
    },
    3: {
      enabled: false,
      samples: 12,
      denoiseSamples: 6,
      denoiseRings: 1,
      radius: 0.09,
      thickness: 0.18,
      intensity: 0.09
    },
    4: {
      enabled: false,
      samples: 16,
      denoiseSamples: 8,
      denoiseRings: 1,
      radius: RETRO_LIGHTING.ambientOcclusionRadius,
      thickness: RETRO_LIGHTING.ambientOcclusionThickness,
      intensity: RETRO_LIGHTING.ambientOcclusionIntensity
    },
    5: {
      enabled: false,
      samples: 16,
      denoiseSamples: 8,
      denoiseRings: 1,
      radius: RETRO_LIGHTING.ambientOcclusionRadius,
      thickness: RETRO_LIGHTING.ambientOcclusionThickness,
      intensity: RETRO_LIGHTING.ambientOcclusionIntensity
    }
  };
  const profile = profiles[THREE.MathUtils.clamp(Math.round(Number(quality) || 5), 1, 5)];

  gtaoPass.enabled = profile.enabled;
  gtaoPass.blendIntensity = profile.intensity;
  gtaoPass.updateGtaoMaterial({
    samples: profile.samples,
    radius: profile.radius,
    thickness: profile.thickness
  });
  gtaoPass.updatePdMaterial({
    samples: profile.denoiseSamples,
    rings: profile.denoiseRings
  });
}

export function createRetroLights(scene) {
  const ambient = new THREE.AmbientLight(
    RETRO_LIGHTING.ambientColor,
    RETRO_LIGHTING.ambientIntensity
  );
  ambient.name = "RetroAmbient";
  scene.add(ambient);

  const hemisphere = new THREE.HemisphereLight(
    RETRO_LIGHTING.skyColor,
    RETRO_LIGHTING.groundColor,
    RETRO_LIGHTING.hemisphereIntensity
  );
  hemisphere.name = "RetroOutdoorAmbient";
  scene.add(hemisphere);

  const keyLight = new THREE.DirectionalLight(
    RETRO_LIGHTING.sunColor,
    RETRO_LIGHTING.sunIntensity
  );
  keyLight.name = "RetroSun";
  keyLight.position.set(...RETRO_LIGHTING.sunPosition);
  keyLight.castShadow = true;
  // Compatibility shadows read as soft and slightly diffuse, rather than
  // the razor-edged shadows produced by a basic shadow map.
  keyLight.shadow.bias = -0.0006;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(
    RETRO_LIGHTING.fillColor,
    RETRO_LIGHTING.fillIntensity
  );
  fillLight.name = "RetroBlueFill";
  fillLight.position.set(...RETRO_LIGHTING.fillPosition);
  scene.add(fillLight);

  return { ambient, hemisphere, keyLight, fillLight };
}

export function createRetroMaterial(color, options = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: RETRO_LIGHTING.blockRoughness,
    metalness: RETRO_LIGHTING.blockMetalness,
    ...options
  });
}

export function createRetroColorFromRgb(rgb) {
  const values = Array.isArray(rgb) ? rgb : [180, 180, 180];
  return new THREE.Color().setRGB(
    THREE.MathUtils.clamp(Number(values[0]) || 0, 0, 255) / 255,
    THREE.MathUtils.clamp(Number(values[1]) || 0, 0, 255) / 255,
    THREE.MathUtils.clamp(Number(values[2]) || 0, 0, 255) / 255,
    THREE.SRGBColorSpace
  );
}

export function setRetroColorFromRgb(color, rgb) {
  if (!color) return color;
  color.copy(createRetroColorFromRgb(rgb));
  return color;
}

export function getRetroColorRgb(color) {
  if (!color) return [180, 180, 180];
  const hex = color.getHex(THREE.SRGBColorSpace);
  return [
    (hex >> 16) & 0xff,
    (hex >> 8) & 0xff,
    hex & 0xff
  ];
}
