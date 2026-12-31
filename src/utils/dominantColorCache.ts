import { resolveLocalSandboxUri } from '../services/artworkCache';
import { NativeAudioTools } from '../services/nativeV3';

export interface DominantColorResult {
  primary?: string;
  secondary?: string;
  background?: string;
  [key: string]: any;
}

const colorCache = new Map<string, DominantColorResult>();
const inflightRequests = new Map<string, Promise<DominantColorResult | null>>();

function normalizeColorSourceUri(artworkUrl?: string | null): string | null {
  if (!artworkUrl || typeof artworkUrl !== 'string') return null;
  const resolved = resolveLocalSandboxUri(artworkUrl) || artworkUrl;
  return resolved.trim() || null;
}

export function peekCachedDominantColors(artworkUrl?: string | null): DominantColorResult | undefined {
  const key = normalizeColorSourceUri(artworkUrl);
  if (!key) return undefined;
  return colorCache.get(key) || (artworkUrl ? colorCache.get(artworkUrl) : undefined);
}

export async function getCachedDominantColors(artworkUrl?: string | null): Promise<DominantColorResult | null> {
  const targetUri = normalizeColorSourceUri(artworkUrl);
  if (!targetUri || !NativeAudioTools?.extractDominantColors) {
    return null;
  }
  const existing = colorCache.get(targetUri);
  if (existing) {
    return existing;
  }
  const existingPromise = inflightRequests.get(targetUri);
  if (existingPromise) {
    return existingPromise;
  }
  const promise = Promise.resolve(NativeAudioTools.extractDominantColors(targetUri))
    .then((res: any) => {
      const hasValid =
        res &&
        typeof res === 'object' &&
        (typeof res.primary === 'string' || typeof res.secondary === 'string');
      if (!hasValid) return null;
      const normalized = res as DominantColorResult;
      if (colorCache.size > 250) {
        const firstKey = colorCache.keys().next().value;
        if (firstKey !== undefined) colorCache.delete(firstKey);
      }
      colorCache.set(targetUri, normalized);
      if (artworkUrl && artworkUrl !== targetUri) {
        colorCache.set(artworkUrl, normalized);
      }
      return normalized;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(targetUri);
    });
  inflightRequests.set(targetUri, promise);
  return promise;
}
