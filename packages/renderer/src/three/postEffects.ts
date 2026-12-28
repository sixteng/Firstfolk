import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import {
  abs,
  dot,
  emissive,
  float,
  length,
  mix,
  mrt,
  output,
  pass,
  screenUV,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

/** Colour mood by season (a dry summer and a hard winter have their own): a tint over the picture, and how strong its colours are. */
const SEASON_GRADE: Record<string, { tint: [number, number, number]; saturation: number }> = {
  spring: { tint: [1.0, 1.02, 0.98], saturation: 1.08 },
  summer: { tint: [1.03, 1.0, 0.94], saturation: 1.06 },
  autumn: { tint: [1.04, 0.99, 0.93], saturation: 1.02 },
  winter: { tint: [0.98, 1.01, 1.07], saturation: 0.95 },
  'dry-summer': { tint: [1.05, 1.0, 0.91], saturation: 1.02 },
  'hard-winter': { tint: [0.92, 0.99, 1.1], saturation: 0.82 },
};

/**
 * Effects over the finished picture: a glow round fires and lit windows, a soft
 * blur at the top and bottom of a close view, the season's colours, and corners
 * a touch darker. Only made and paid for once it is switched on.
 */
export class PostEffects {
  private readonly pipeline: THREE.RenderPipeline;
  private readonly glow = uniform(0);
  private readonly blur = uniform(0);
  private readonly tint = uniform(new THREE.Vector3(1, 1, 1));
  private readonly saturation = uniform(1);
  private readonly corners = uniform(1);

  private readonly season = new THREE.Vector3();

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const scenePass = pass(scene, camera);
    // What gives off light goes into a picture of its own, so sunlit roofs and snow never glow.
    scenePass.setMRT(mrt({ output, emissive: vec4(emissive, 1) }));
    const picture = scenePass.getTextureNode('output');
    const lights = scenePass.getTextureNode('emissive');
    const halo = bloom(lights, 1, 0.55, 0.12);
    const soft = gaussianBlur(picture, null, 2, { resolutionScale: 0.5 });
    const off = smoothstep(0.3, 0.55, abs(screenUV.y.sub(0.52)));
    const colour = mix(picture.rgb, soft.rgb, off.mul(this.blur)).add(halo.rgb.mul(this.glow));
    const grey = vec3(dot(colour, vec3(0.2126, 0.7152, 0.0722)));
    const graded = mix(grey, colour, this.saturation).mul(this.tint);
    const corner = smoothstep(0.45, 0.85, length(screenUV.sub(0.5)))
      .mul(0.22)
      .mul(this.corners);
    this.pipeline = new THREE.RenderPipeline(renderer, vec4(graded.mul(float(1).sub(corner)), 1));
  }

  /** `strength` 0..1 fades the colours and corners out. `overcast` 0..1 greys the picture a little; `zoom` sets the blur, which only a close view has. */
  render(season: string, night: number, overcast: number, zoom: number, strength: number): void {
    const g = SEASON_GRADE[season] ?? SEASON_GRADE['summer']!;
    this.tint.value.set(1, 1, 1).lerp(this.season.set(...g.tint), strength);
    this.corners.value = strength;
    this.saturation.value = 1 + (g.saturation * (1 - 0.18 * overcast) - 1) * strength;
    this.glow.value = 0.4 + 2.2 * night;
    this.blur.value = Math.min(1, Math.max(0, (zoom - 2.5) / 2));
    this.pipeline.render();
  }

  dispose(): void {
    this.pipeline.dispose();
  }
}
