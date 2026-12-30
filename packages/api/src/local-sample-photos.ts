// The sample products' photos (scripts/seed-local.ts), for local development
// only. They are files in scripts/sample-photos, so unlike uploaded photos they
// are still there when the API restarts.
import { readFileSync } from 'node:fs';

/** Each sample photo's file name (without .jpg) and the key products name it by, in the form of any photo's key. */
export const SAMPLE_PHOTO_KEYS = {
  'crescent-ring': sampleKey(1),
  'crescent-ring-top': sampleKey(2),
  'crescent-ring-dark': sampleKey(3),
  'starlight-necklace': sampleKey(4),
  'pearl-drop-earrings': sampleKey(5),
  'twist-bangle': sampleKey(6),
  'mini-hoop-earrings': sampleKey(7),
  'mini-hoop-earrings-dark': sampleKey(8),
  'signet-ring': sampleKey(9),
  'signet-ring-dark': sampleKey(10),
};

export type SamplePhoto = keyof typeof SAMPLE_PHOTO_KEYS;

/** The sample photos' files (JPEG), by key. */
export function samplePhotos(): Map<string, ArrayBuffer> {
  return new Map(
    Object.entries(SAMPLE_PHOTO_KEYS).map(([name, key]) => {
      const file = readFileSync(new URL(`../scripts/sample-photos/${name}.jpg`, import.meta.url));
      return [key, new Uint8Array(file).buffer];
    }),
  );
}

function sampleKey(number: number): string {
  return `images/products/00000000-0000-4000-8000-${String(number).padStart(12, '0')}.jpg`;
}
