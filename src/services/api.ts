import type { Playlist, SearchFilter, Track } from '../types';
import { cleanTrackTitle } from '../types';

const AUDIUS = 'https://api.audius.co';
const APP_NAME = 'iDMusic';

async function fetchJSON(url: string, timeoutMs = 7000): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'iDMusic-OTA/2.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizeArabic(s: string): string {
  return (s || '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .trim();
}

function hasArabic(s: string): boolean {
  return /[\u0600-\u06FF]/.test(s);
}

function isBadArchiveTitle(title: string): boolean {
  const l = title.toLowerCase();
  return /^\d+$/.test(l.replace(/\.(mp3|m4a|flac)$/, '').trim());
}

function mapAudiusTrack(t: any): Track | null {
  if (!t || t.is_streamable === false || !t.id) return null;
  const art = t.artwork?.['1000x1000'] || t.artwork?.['480x480'] || t.artwork?.['150x150'];
  const canDl = t.is_downloadable === true;
  return {
    id: `audius-${t.id}`,
    title: t.title || 'Untitled',
    artist: t.user?.name || t.user?.handle || 'Audius Artist',
    album: t.mood || t.genre || 'Audius',
    duration: Number(t.duration || 0),
    genre: t.genre || 'Music',
    bpm: Number(t.bpm) || undefined,
    artworkURL: art,
    streamURL: `${AUDIUS}/v1/tracks/${t.id}/stream?app_name=${APP_NAME}`,
    downloadURL: canDl ? `${AUDIUS}/v1/tracks/${t.id}/download?app_name=${APP_NAME}` : undefined,
    isDownloadable: canDl,
    source: 'audius',
    notes: t.description || '',
  };
}

export async function fetchTrendingTracks(limit = 20): Promise<Track[]> {
  try {
    const json = await fetchJSON(`${AUDIUS}/v1/tracks/trending?limit=${limit}&app_name=${APP_NAME}`);
    return (json?.data || []).map(mapAudiusTrack).filter(Boolean) as Track[];
  } catch { return []; }
}

export async function fetchTrendingPlaylists(limit = 10): Promise<Playlist[]> {
  try {
    const json = await fetchJSON(`${AUDIUS}/v1/playlists/trending?limit=${limit}&app_name=${APP_NAME}`);
    return (json?.data || []).map((p: any) => ({
      id: `audius-pl-${p.id}`,
      name: p.playlist_name || 'Playlist',
      description: p.description || '',
      tracks: [],
      artworkURL: p.artwork?.['1000x1000'] || p.artwork?.['480x480'],
      isRemote: true,
    }));
  } catch { return []; }
}

export async function fetchAudiusPlaylistTracks(playlistID: string): Promise<Track[]> {
  const raw = playlistID.replace('audius-pl-', '');
  try {
    const json = await fetchJSON(`${AUDIUS}/v1/playlists/${raw}/tracks?app_name=${APP_NAME}`);
    return (json?.data || []).map(mapAudiusTrack).filter(Boolean) as Track[];
  } catch { return []; }
}

export async function searchAudius(query: string, limit = 16): Promise<Track[]> {
  try {
    const json = await fetchJSON(`${AUDIUS}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}&app_name=${APP_NAME}`);
    return (json?.data || []).map(mapAudiusTrack).filter(Boolean) as Track[];
  } catch { return []; }
}

export async function searchDeezer(query: string, limit = 14): Promise<Track[]> {
  try {
    const json = await fetchJSON(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}`);
    return (json?.data || []).filter((x: any) => x.preview).map((x: any) => ({
      id: `deezer-${x.id}`,
      title: x.title || 'Track',
      artist: x.artist?.name || 'Artist',
      album: x.album?.title || '',
      duration: 30,
      genre: 'Music',
      artworkURL: x.album?.cover_big || x.album?.cover_medium || x.album?.cover,
      streamURL: x.preview,
      isDownloadable: false,
      source: 'deezer' as const,
      notes: 'Official 30s Deezer Preview',
    }));
  } catch { return []; }
}

export async function searchITunes(query: string, limit = 14): Promise<Track[]> {
  try {
    const json = await fetchJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}`);
    return (json?.results || []).filter((x: any) => x.previewUrl).map((x: any) => ({
      id: `itunes-${x.trackId}`,
      title: x.trackName || 'Track',
      artist: x.artistName || 'Artist',
      album: x.collectionName || '',
      duration: 30,
      genre: x.primaryGenreName || 'Music',
      artworkURL: x.artworkUrl100 ? String(x.artworkUrl100).replace('100x100bb', '600x600bb') : undefined,
      streamURL: x.previewUrl,
      isDownloadable: false,
      source: 'itunes' as const,
      notes: 'Official 30s iTunes Preview',
    }));
  } catch { return []; }
}

function parseLength(raw: any): number {
  if (!raw) return 0;
  const s = String(raw);
  const n = Number(s);
  if (Number.isFinite(n)) return n;
  const p = s.split(':').map(Number);
  if (p.length === 2) return p[0] * 60 + p[1];
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  return 0;
}

export async function fetchArchiveAlbums(query = 'mediatype:audio AND (subject:music OR subject:instrumental OR subject:classical OR subject:ambient)', rows = 8): Promise<Playlist[]> {
  try {
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl[]=identifier&fl[]=title&fl[]=creator&sort[]=downloads+desc&rows=${rows}&output=json`;
    const json = await fetchJSON(url, 6500);
    return (json?.response?.docs || []).map((d: any) => ({
      id: `archive-alb-${d.identifier}`,
      name: cleanTrackTitle(Array.isArray(d.title) ? d.title.join(', ') : String(d.title || d.identifier)),
      description: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || 'Internet Archive'),
      tracks: [],
      isRemote: true,
    }));
  } catch { return []; }
}

export async function fetchArchiveAlbumTracks(identifier: string, maxTracks = 30): Promise<Track[]> {
  const rawID = identifier.replace('archive-alb-', '');
  try {
    const json = await fetchJSON(`https://archive.org/metadata/${rawID}`, 6500);
    const files: any[] = json?.files || [];
    const albumTitle = cleanTrackTitle(String(json?.metadata?.title || rawID));
    const albumArtist = Array.isArray(json?.metadata?.creator) ? json.metadata.creator.join(', ') : String(json?.metadata?.creator || 'Internet Archive');
    const realCover = files.find((f) => {
      const n = String(f.name || '').toLowerCase();
      return (n.endsWith('.jpg') || n.endsWith('.jpeg') || n.endsWith('.png')) && !n.includes('waveform') && !n.includes('spectrogram') && !n.includes('__ia_thumb') && !n.includes('_itemimage');
    });
    const coverURL = realCover ? `https://archive.org/download/${rawID}/${encodeURIComponent(realCover.name)}` : undefined;
    return files
      .filter((f) => {
        const n = String(f.name || '').toLowerCase();
        if (!(n.endsWith('.mp3') || n.endsWith('.m4a') || n.endsWith('.flac'))) return false;
        const dur = parseLength(f.length);
        if (dur > 0 && dur < 25) return false;
        const base = n.split('/').pop() || '';
        if (isBadArchiveTitle(base) && !f.title) return false;
        return true;
      })
      .slice(0, maxTracks)
      .map((f) => {
        const fileURL = `https://archive.org/download/${rawID}/${encodeURIComponent(f.name)}`;
        const rawT = f.title ? String(f.title) : String(f.name).split('/').pop() || 'Track';
        return {
          id: `archive-${rawID}-${f.name}`,
          title: cleanTrackTitle(rawT),
          artist: f.creator ? String(f.creator) : albumArtist,
          album: albumTitle,
          duration: parseLength(f.length),
          genre: f.genre ? String(f.genre) : 'Archive',
          artworkURL: coverURL,
          streamURL: fileURL,
          downloadURL: fileURL,
          isDownloadable: true,
          source: 'archive' as const,
          notes: `Internet Archive • ${albumTitle}`,
        };
      });
  } catch { return []; }
}

function buildArchiveQueries(query: string, extraHints: string[] = []): string[] {
  const clean = query.replace(/["'()]/g, ' ').replace(/\s+/g, ' ').trim();
  const list: string[] = [];
  if (clean) list.push(clean);
  // If user typed 3+ words (e.g. "مكتوبة ليك اليسا"), also try first 2 words ("مكتوبة ليك")!
  const words = clean.split(' ').filter((w) => w.length >= 2);
  if (words.length >= 3) {
    list.push(words.slice(0, 2).join(' '));
    list.push(words.slice(-2).join(' '));
  }
  for (const h of extraHints) {
    const ch = h.replace(/["'()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (ch && !list.includes(ch)) list.push(ch);
  }
  return list.slice(0, 3);
}

/// Unquoted multi-variant Internet Archive search so Arabic + artist queries find full-length downloadable tracks!
export async function searchArchive(query: string, limit = 12, extraHints: string[] = []): Promise<Track[]> {
  const variants = buildArchiveQueries(query, extraHints);
  const albumMap = new Map<string, Playlist>();

  await Promise.all(
    variants.map(async (v) => {
      const albums = await fetchArchiveAlbums(`mediatype:audio AND (${v})`, 4);
      for (const a of albums) {
        if (!albumMap.has(a.id)) albumMap.set(a.id, a);
      }
    }),
  );

  const uniqueAlbums = Array.from(albumMap.values()).slice(0, 6);
  const batches = await Promise.all(uniqueAlbums.map((a) => fetchArchiveAlbumTracks(a.id, 3)));
  const flat = batches.flat();
  const seen = new Set<string>();
  return flat
    .filter((t) => {
      const key = cleanTrackTitle(t.title).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

function deduplicate(list: Track[]): Track[] {
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = `${normalizeArabic(cleanTrackTitle(t.title)).toLowerCase()}|${normalizeArabic(t.artist).toLowerCase()}|${t.source}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/// Smart multi-source fast search with automatic Arabic → canonical English expansion via iTunes!
export async function searchFast(
  query: string,
  filter: SearchFilter,
): Promise<{ tracks: Track[]; expansionHints: string[] }> {
  const q = query.trim();
  if (!q) return { tracks: [], expansionHints: [] };
  if (filter === 'audius') return { tracks: await searchAudius(q), expansionHints: [] };
  if (filter === 'deezer') return { tracks: await searchDeezer(q), expansionHints: [] };
  if (filter === 'itunes') return { tracks: await searchITunes(q), expansionHints: [] };
  if (filter === 'archive') return { tracks: await searchArchive(q, 16), expansionHints: [] };

  const [a, d, i] = await Promise.all([
    searchAudius(q, 12),
    searchDeezer(q, 12),
    searchITunes(q, 12),
  ]);

  const hints: string[] = [];
  // Extract canonical English title + artist from iTunes/Deezer when user searched in Arabic!
  if (hasArabic(q) && i.length > 0) {
    const top = i[0];
    const combo = `${top.artist} ${top.title}`.trim();
    if (!hasArabic(combo) && combo.length >= 4) hints.push(combo);
  }
  const words = q.split(/\s+/).filter((w) => w.length >= 2);
  let extraDeezer: Track[] = [];
  let extraAudius: Track[] = [];

  if (d.length < 3 || a.length < 2) {
    const retryQueries: string[] = [...hints];
    if (words.length >= 3) retryQueries.push(words.slice(0, 2).join(' '));
    const uniqueRetries = Array.from(new Set(retryQueries)).slice(0, 2);
    if (uniqueRetries.length > 0) {
      const batches = await Promise.all(
        uniqueRetries.map(async (rq) => {
          const [rd, ra] = await Promise.all([searchDeezer(rq, 6), searchAudius(rq, 6)]);
          return { rd, ra };
        }),
      );
      extraDeezer = batches.flatMap((b) => b.rd);
      extraAudius = batches.flatMap((b) => b.ra);
    }
  }

  return {
    tracks: deduplicate([...a, ...extraAudius, ...d, ...extraDeezer, ...i]),
    expansionHints: hints,
  };
}
