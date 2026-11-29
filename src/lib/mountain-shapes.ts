import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Silueta } from './cims';

/** Els dibuixos de `scripts/20-muntanya.ts`. */
export interface MountainShapes {
  resorts: Record<string, Silueta & { alt: number }>;
  skyline: { lon: [number, number]; far: number[]; near: number[] };
}

let cache: MountainShapes | null = null;

export function mountainShapes(): MountainShapes {
  cache ??= JSON.parse(readFileSync(join(process.cwd(), 'data', 'build', 'muntanya-siluetes.json'), 'utf8')) as MountainShapes;
  return cache;
}
