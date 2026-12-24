import type { AssetsManifest } from '@buzz/shared';

export type AssetBucket = keyof AssetsManifest;

interface LoadedManifest {
  characters: Set<string>;
  host: Set<string>;
  sfx: Set<string>;
  sfxList: string[];
}

const EMPTY_MANIFEST: LoadedManifest = {
  characters: new Set<string>(),
  host: new Set<string>(),
  sfx: new Set<string>(),
  sfxList: [],
};

let cachedManifest: LoadedManifest | null = null;
let inflightPromise: Promise<LoadedManifest> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function isManifestLoaded(): boolean {
  return cachedManifest !== null;
}

export function hasAsset(bucket: AssetBucket, relativePath: string): boolean {
  if (!cachedManifest) {
    return false;
  }
  return cachedManifest[bucket].has(relativePath);
}

export function listAssets(bucket: AssetBucket): readonly string[] {
  if (!cachedManifest) {
    return [];
  }
  if (bucket === 'sfx') {
    return cachedManifest.sfxList;
  }
  return Array.from(cachedManifest[bucket]);
}

export function subscribeAssetsManifest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadAssetsManifest(): Promise<LoadedManifest> {
  if (cachedManifest) {
    return Promise.resolve(cachedManifest);
  }
  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = fetch('/api/assets-manifest')
    .then(async (res) => {
      if (!res.ok) {
        return EMPTY_MANIFEST;
      }
      const data = (await res.json()) as Partial<AssetsManifest>;
      const characters = new Set(Array.isArray(data.characters) ? data.characters : []);
      const host = new Set(Array.isArray(data.host) ? data.host : []);
      const sfxList = Array.isArray(data.sfx) ? [...data.sfx] : [];
      const sfx = new Set(sfxList);
      return { characters, host, sfx, sfxList };
    })
    .catch(() => EMPTY_MANIFEST)
    .then((loaded) => {
      cachedManifest = loaded;
      inflightPromise = null;
      notify();
      return loaded;
    });

  return inflightPromise;
}
