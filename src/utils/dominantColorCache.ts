import { NativeAudioTools } from '../services/nativeV3';

export interface DominantColorResult {
  primary?: string;
  secondary?: string;
  background?: string;
  [key: string]: any;
}

const colorCache = new Map<string, DominantColorResult | null>();
const inflightRequests = new Map<string, Promise<DominantColorResult | null>>();

export function peekCachedDominantColors(artworkUrl?: string | null): DominantColorResult | null | undefined {
  if (!artworkUrl) return undefined;
  return colorCache.get(artworkUrl);
}

export async function getCachedDominantColors(artworkUrl?: string | null): Promise<DominantColorResult | null> {
  if (!artworkUrl || !NativeAudioTools?.extractDominantColors) {
    return null;
  }
  if (colorCache.has(artworkUrl)) {
    return colorCache.get(artworkUrl) ?? null;
  }
  const existingPromise = inflightRequests.get(artworkUrl);
  if (existingPromise) {
    return existingPromise;
  }
  const promise = Promise.resolve(NativeAudioTools.extractDominantColors(artworkUrl))
    .then((res: any) => {
      const normalized = res && typeof res === 'object' ? (res as DominantColorResult) : null;
      if (colorCache.size > 250) {
        const firstKey = colorCache.keys().next().value;
        if (firstKey !== undefined) colorCache.delete(firstKey);
      }
      colorCache.set(artworkUrl, normalized);
      return normalized;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(artworkUrl);
    });
  inflightRequests.set(artworkUrl, promise);
  return promise;
}
