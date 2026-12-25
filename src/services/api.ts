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

const AR_STOP_WORDS = new Set([
  'يا', 'من', 'في', 'على', 'الي', 'إلى', 'عن', 'مع', 'و', 'ولك', 'الي', 'اللي',
  'اغنيه', 'اغاني', 'كلمات', 'بالكلمات', 'فيديو', 'كليب', 'رسمي', 'جديد', 'حصري',
  'the', 'of', 'in', 'to', 'for', 'with', 'official', 'audio', 'video', 'lyrics', 'song', 'mp3',
]);

const FOREIGN_SCRIPT_RE = /[\u0900-\u0DFF\u0E00-\u0E7F\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;
const LONG_CONTENT_KW_RE = /(quran|surah|adhkar|azkar|mix|dj|set|podcast|lecture|قران|سوره|اذكار|تلاوه|حفله|ميكس|ساعه|محاضره|دعاء|نشيد)/i;

function tokenizeQuery(raw: string): string[] {
  return normalizeArabic(raw)
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !AR_STOP_WORDS.has(w));
}

function hasForeignScriptMismatch(query: string, title: string): boolean {
  if (FOREIGN_SCRIPT_RE.test(query)) return false;
  return FOREIGN_SCRIPT_RE.test(title);
}

/**
 * Scores a track strictly on title/artist relevance to the user's query and canonical iTunes/Deezer hints.
 * Returns -1 to hard-reject junk (script mismatches, uploader-only Archive hits, or zero-match spam).
 */
export function scoreTrackRelevance(track: Track, query: string, expansionHints: string[] = []): number {
  const normQ = normalizeArabic(query).toLowerCase().trim();
  const cleanTitle = cleanTrackTitle(track.title);
  if (hasForeignScriptMismatch(query, cleanTitle)) return -1;

  const titleN = normalizeArabic(cleanTitle).toLowerCase();
  const artistN = normalizeArabic(track.artist || '').toLowerCase();
  const combined = `${titleN} ${artistN}`.trim();

  const qTokens = tokenizeQuery(query);
  const hintTokens = Array.from(new Set(expansionHints.flatMap((h) => tokenizeQuery(h))));
  const allTokens = Array.from(new Set([...qTokens, ...hintTokens]));

  let score = 0;

  // Exact or near-exact title match
  if (normQ.length >= 2 && titleN === normQ) score += 160;
  else if (normQ.length >= 3 && titleN.includes(normQ)) score += 120;
  else if (normQ.length >= 3 && combined.includes(normQ)) score += 90;

  // Canonical English/Arabic expansion phrase matches (e.g. "Aloosh" / "Aalouch")
  for (const h of expansionHints) {
    const hn = normalizeArabic(h).toLowerCase().trim();
    if (hn.length < 3) continue;
    if (titleN === hn) score += 140;
    else if (titleN.includes(hn)) score += 95;
    else if (combined.includes(hn)) score += 70;
  }

  let matchedUserTokens = 0;
  for (const tok of qTokens) {
    if (titleN.includes(tok)) {
      score += 36;
      matchedUserTokens++;
    } else if (artistN.includes(tok)) {
      score += 26;
      matchedUserTokens++;
    }
  }

  let matchedHintTokens = 0;
  for (const tok of hintTokens) {
    if (qTokens.includes(tok)) continue;
    if (titleN.includes(tok)) {
      score += 30;
      matchedHintTokens++;
    } else if (artistN.includes(tok)) {
      score += 20;
      matchedHintTokens++;
    }
  }

  // Hard filter: reject Archive/Audius tracks with NO meaningful title/artist match
  if (track.source === 'archive' || track.source === 'audius') {
    if (score < 32) return -1;
    // Reject obvious uploader-only noise or multi-word Archive mismatches that only matched a generic word like "صباح" or "ليل"
    if (allTokens.length >= 3 && matchedUserTokens === 1 && matchedHintTokens === 0 && score < 60) {
      return -1;
    }
    // Reject non-song long dumps (12+ min lectures/adhkar/VOA) unless user asked for them
    if (track.duration > 720 && !LONG_CONTENT_KW_RE.test(normQ)) {
      return -1;
    }
    // Reject Voice of America / Quran recitations when searching pop music
    if (!LONG_CONTENT_KW_RE.test(normQ) && /(voa |voice of america|مصحف|سورة|تلاوة|قرآن|اذكار|أذكار|islamic|islamweb)/i.test(combined)) {
      return -1;
    }
  } else {
    // Deezer & iTunes already use strict catalog search; only drop obvious script mismatches
    if (score < 20 && matchedUserTokens === 0 && matchedHintTokens === 0) {
      // Keep official catalog top hits slightly boosted so queries typed by lyric line still show the right song!
      score = 22;
    }
  }

  // Small tie-breaker bonus for full-length tracks once relevance is already verified
  if (score >= 36) {
    if (track.source === 'local') score += 18;
    else if (track.source === 'audius') score += 12;
    else if (track.source === 'archive') score += 10;
  }

  return score;
}

/**
 * Filters out junk/irrelevant tracks and sorts strictly by relevance tier first,
 * preferring FULL tracks over 30s previews only among equally relevant matches.
 */
export function rankAndFilterSearchResults(tracks: Track[], query: string, expansionHints: string[] = []): Track[] {
  const scored = tracks
    .map((t) => ({ track: t, score: scoreTrackRelevance(t, query, expansionHints) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score);
  return deduplicate(scored.map((x) => x.track));
}

function buildArchiveQueries(query: string, extraHints: string[] = []): string[] {
  const clean = query.replace(/["'()]/g, ' ').replace(/\s+/g, ' ').trim();
  const list: string[] = [];
  for (const h of extraHints) {
    const ch = h.replace(/["'()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (ch && !list.includes(ch)) list.push(ch);
  }
  if (clean && !list.includes(clean)) list.push(clean);
  return list.slice(0, 3);
}

/// Strict relevance-checked Internet Archive search so Arabic + artist queries never pull unrelated Quran/adhkar uploads!
export async function searchArchive(query: string, limit = 12, extraHints: string[] = []): Promise<Track[]> {
  const variants = buildArchiveQueries(query, extraHints);
  const albumMap = new Map<string, Playlist>();
  const qTokens = tokenizeQuery(query);
  const hintTokens = extraHints.flatMap((h) => tokenizeQuery(h));
  const checkTokens = Array.from(new Set([...qTokens, ...hintTokens]));

  await Promise.all(
    variants.map(async (v) => {
      const albums = await fetchArchiveAlbums(`mediatype:audio AND (${v})`, 5);
      for (const a of albums) {
        if (albumMap.has(a.id)) continue;
        // Pre-filter albums by title/description so uploader-ID matches (like aloosh_20151020) are skipped!
        const metaText = normalizeArabic(`${a.name} ${a.description}`).toLowerCase();
        if (hasForeignScriptMismatch(query, a.name)) continue;
        if (checkTokens.length > 0 && !checkTokens.some((t) => metaText.includes(t))) continue;
        if (!LONG_CONTENT_KW_RE.test(normalizeArabic(query)) && /(voa |voice of america|مصحف|سورة|تلاوة|قرآن|اذكار|أذكار|اسلام ويب)/i.test(metaText)) continue;
        albumMap.set(a.id, a);
      }
    }),
  );

  const uniqueAlbums = Array.from(albumMap.values()).slice(0, 5);
  const batches = await Promise.all(uniqueAlbums.map((a) => fetchArchiveAlbumTracks(a.id, 3)));
  const flat = batches.flat();
  return rankAndFilterSearchResults(flat, query, extraHints).slice(0, limit);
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

/// Smart multi-source fast search with automatic Arabic → canonical English expansion via iTunes & Deezer!
export async function searchFast(
  query: string,
  filter: SearchFilter,
): Promise<{ tracks: Track[]; expansionHints: string[] }> {
  const q = query.trim();
  if (!q) return { tracks: [], expansionHints: [] };
  if (filter === 'audius') return { tracks: rankAndFilterSearchResults(await searchAudius(q), q), expansionHints: [] };
  if (filter === 'deezer') return { tracks: rankAndFilterSearchResults(await searchDeezer(q), q), expansionHints: [] };
  if (filter === 'itunes') return { tracks: rankAndFilterSearchResults(await searchITunes(q), q), expansionHints: [] };
  if (filter === 'archive') return { tracks: await searchArchive(q, 16), expansionHints: [] };

  const [a, d, i] = await Promise.all([
    searchAudius(q, 12),
    searchDeezer(q, 14),
    searchITunes(q, 14),
  ]);

  const hints: string[] = [];
  const pushHint = (h: string) => {
    const ch = (h || '').trim();
    if (ch.length >= 3 && !hints.includes(ch)) hints.push(ch);
  };

  // Extract canonical titles + artists from BOTH iTunes and Deezer (catches Arabic lyrics like "طل الصباح ولك علوش" -> "Aloosh" / "Ali El Deek"!)
  if (i.length > 0) {
    pushHint(i[0].title);
    pushHint(`${i[0].artist} ${i[0].title}`);
  }
  if (d.length > 0) {
    pushHint(d[0].title);
    pushHint(`${d[0].artist} ${d[0].title}`);
  }

  let extraDeezer: Track[] = [];
  let extraAudius: Track[] = [];

  if (d.length < 3 || a.length < 2) {
    const retryQueries = hints.filter((h) => h.length >= 4 && normalizeArabic(h).toLowerCase() !== normalizeArabic(q).toLowerCase()).slice(0, 2);
    if (retryQueries.length > 0) {
      const batches = await Promise.all(
        retryQueries.map(async (rq) => {
          const [rd, ra] = await Promise.all([searchDeezer(rq, 6), searchAudius(rq, 6)]);
          return { rd, ra };
        }),
      );
      extraDeezer = batches.flatMap((b) => b.rd);
      extraAudius = batches.flatMap((b) => b.ra);
    }
  }

  return {
    tracks: rankAndFilterSearchResults([...a, ...extraAudius, ...d, ...extraDeezer, ...i], q, hints),
    expansionHints: hints,
  };
}
