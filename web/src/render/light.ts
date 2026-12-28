import * as THREE from 'three';
import { SUN, shared } from './shared.ts';

// the moods you can look at a course in. each one is a place for the sun plus the colors that go with it
export const MOODS = [
  { id: 'clear', name: 'Clear evening' },
  { id: 'painted', name: 'Painted sunset' },
  { id: 'golden', name: 'Golden hour' },
  { id: 'afternoon', name: 'Afternoon' },
  { id: 'dawn', name: 'Misty dawn' },
] as const;
export type Mood = (typeof MOODS)[number]['id'];
export const isMood = (v: unknown): v is Mood => MOODS.some((m) => m.id === v);

type Rgb = [number, number, number];
type Light = {
  // how high the sun is and which way, degrees, clockwise from north
  up: number; way: number;
  sun: Rgb; sky: Rgb; bounce: Rgb;
  haze: number;
  // the mist that lies in the low spots: how thick, and how many metres until it's mostly gone
  mist: number; deep: number;
  // the sky's own knobs: how blue, how much dust, how much of it is cloud, and how bright it ends up
  air: number; dust: number; cloud: number; gain: number;
  // sun rays, how strong the colors are, and the tint of the dark and the bright parts
  rays: number; vivid: number; darks: Rgb; brights: Rgb;
  // what the sky gets multiplied by near the horizon under the sun, and straight up
  low: Rgb; high: Rgb;
};

// low and warm, so the grass matches the sky in the picture
const GOLDEN: Light = {
    up: 17, way: 250, sun: [5.6, 3.55, 1.95], sky: [0.44, 0.50, 0.70], bounce: [0.23, 0.19, 0.10], haze: 0.00022, mist: 0.0011, deep: 9,
    air: 2.6, dust: 0.0042, cloud: 0.36, gain: 0.24, rays: 0.60, vivid: 1.05, darks: [0.93, 0.98, 1.09], brights: [1.05, 1.0, 0.93],
    low: [2.35, 0.86, 0.24], high: [0.52, 0.82, 1.35],
};
const LIGHTS: Record<Mood, Light> = {
  // the plain one: what a camera would see on a clear day, nothing pushed
  clear: {
    up: 24, way: 246, sun: [5.0, 4.05, 2.95], sky: [0.36, 0.46, 0.66], bounce: [0.15, 0.15, 0.10], haze: 0.00012, mist: 0, deep: 9,
    air: 1.7, dust: 0.0030, cloud: 0.30, gain: 0.34, rays: 0.3, vivid: 0.90, darks: [0.96, 1.0, 1.06], brights: [1.03, 1.0, 0.96],
    low: [1.35, 0.98, 0.76], high: [0.78, 0.92, 1.12],
  },
  golden: GOLDEN,
  painted: { ...GOLDEN, up: 15, sun: [5.7, 3.35, 1.8], sky: [0.54, 0.46, 0.64], cloud: 0.2 },
  afternoon: {
    up: 33, way: 232, sun: [3.6, 3.0, 2.2], sky: [0.46, 0.56, 0.72], bounce: [0.20, 0.22, 0.12], haze: 0.00015, mist: 0, deep: 9,
    air: 1.35, dust: 0.0035, cloud: 0.34, gain: 0.42, rays: 0.3, vivid: 0.96, darks: [0.98, 1.0, 1.03], brights: [1.01, 1.0, 0.98],
    low: [1.0, 1.0, 1.0], high: [0.88, 0.97, 1.08],
  },
  dawn: {
    up: 14, way: 95, sun: [5.6, 3.3, 2.1], sky: [0.50, 0.52, 0.70], bounce: [0.22, 0.19, 0.15], haze: 0.00022, mist: 0.0034, deep: 6,
    air: 2.2, dust: 0.0050, cloud: 0.32, gain: 0.29, rays: 0.7, vivid: 1.0, darks: [0.96, 0.97, 1.08], brights: [1.05, 0.99, 0.96],
    low: [1.95, 0.80, 0.52], high: [0.62, 0.82, 1.28],
  },
};

// what the sky and the finishing pass read
export const mood = { ...LIGHTS.golden };

// moves the sun and sets every color. the sky, the trees and the baked shadows have to be made again after this
export function setLight(id: Mood) {
  const l = LIGHTS[id];
  Object.assign(mood, l);
  const el = l.up * (Math.PI / 180), az = l.way * (Math.PI / 180);
  SUN.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  shared.sunColor.value.setRGB(...l.sun);
  shared.skyColor.value.setRGB(...l.sky);
  shared.bounceColor.value.setRGB(...l.bounce);
  shared.hazeAmount.value = l.haze;
  shared.lowMist.value.set(shared.lowMist.value.x, l.deep, l.mist);
}

// the lamp for the modeled things, matched to the same sun
export function lampFor(lamp: THREE.DirectionalLight) {
  const c = shared.sunColor.value, top = Math.max(c.r, c.g, c.b);
  lamp.color.setRGB(c.r / top, c.g / top, c.b / top);
  lamp.intensity = Math.min(top, 4.2) * Math.PI * 0.42;
  lamp.position.copy(SUN);
}
