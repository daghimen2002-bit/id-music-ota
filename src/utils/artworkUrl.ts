/**
 * Upgrades low-resolution artwork/thumbnail URLs to original full-HD quality
 * across YouTube Music, YouTube thumbnails, Apple Music / iTunes, and Deezer.
 * Local file:// URIs and non-HTTP schemes are returned untouched.
 */
export function upgradeArtworkUrl(url?: string, targetSize: number = 1200): string | undefined {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith('file://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('ph://') ||
    trimmed.startsWith('assets-library://')
  ) {
    return trimmed;
  }

  let normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!/^https?:\/\//i.test(normalized)) return normalized;

  const size = Math.max(64, Math.round(targetSize || 1200));

  // 1. YouTube Music / Google user content (lh3.googleusercontent.com, yt3.ggpht.com, etc.)
  if (/googleusercontent\.com|ggpht\.com/i.test(normalized)) {
    const hasSizeParam = /=(?:w\d+-h\d+|s\d+)[^&?]*/i.test(normalized);
    if (hasSizeParam) {
      return normalized.replace(/=(?:w\d+-h\d+|s\d+)[^&?]*/i, `=w${size}-h${size}-l95-rj`);
    }
    return normalized;
  }

  // 2. YouTube Video Thumbnails (i.ytimg.com/vi/..., img.youtube.com/vi/...)
  if (/(?:i\d*\.ytimg\.com|img\.youtube\.com)\/vi\//i.test(normalized)) {
    const desired = size >= 480 ? 'maxresdefault.jpg' : 'sddefault.jpg';
    return normalized.replace(
      /\/(?:default|mqdefault|hqdefault|sddefault|maxresdefault)\.(?:jpg|webp)(\?.*)?$/i,
      `/${desired}`,
    );
  }

  // 3. Apple Music / iTunes (mzstatic.com)
  if (/mzstatic\.com/i.test(normalized)) {
    return normalized.replace(/\/\d+x\d+bb(?:-\d+)?\.(jpg|jpeg|png|webp)/i, `/${size}x${size}bb.$1`);
  }

  // 4. Deezer (dzcdn.net)
  if (/dzcdn\.net/i.test(normalized)) {
    return normalized.replace(/\/\d+x\d+-/i, '/1000x1000-');
  }

  return normalized;
}

/**
 * Returns an ordered, deduplicated list of artwork URLs to try,
 * starting with the highest-resolution variant and falling back cleanly.
 */
export function getArtworkFallbackChain(url?: string, targetSize: number = 1200): string[] {
  if (!url || typeof url !== 'string') return [];
  const trimmed = url.trim();
  if (!trimmed) return [];
  if (
    trimmed.startsWith('file://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('ph://') ||
    trimmed.startsWith('assets-library://')
  ) {
    return [trimmed];
  }

  const out: string[] = [];
  const push = (candidate?: string) => {
    if (candidate && !out.includes(candidate)) out.push(candidate);
  };

  const upgraded = upgradeArtworkUrl(trimmed, targetSize);
  push(upgraded);

  const ytMatch = (upgraded || trimmed).match(
    /^(https?:\/\/(?:i\d*\.ytimg\.com|img\.youtube\.com)\/vi\/[A-Za-z0-9_-]{11})\/(?:maxresdefault|sddefault|hqdefault|mqdefault|default)\.(?:jpg|webp)/i,
  );
  if (ytMatch?.[1]) {
    const base = ytMatch[1];
    push(`${base}/maxresdefault.jpg`);
    push(`${base}/sddefault.jpg`);
    push(`${base}/hqdefault.jpg`);
  }

  const normalizedOrig = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  push(normalizedOrig);
  return out;
}
