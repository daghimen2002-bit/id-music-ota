import { AppState } from 'react-native';
import type { Track } from '../types';
import { fetchGeminiModels, loadGeminiApiKey } from './geminiLyrics';
import { cleanLyricsText } from './lyrics';
import { FastKV, NativeAudioTools, NativeFileSystem } from './nativeV3';

const CHUNK_LEN_SEC = 120; // 2 minutes (120s) for lightweight on-device payloads (4-7s/chunk)
const CHUNK_OVERLAP_SEC = 3;
const CHUNK_STEP_SEC = CHUNK_LEN_SEC - CHUNK_OVERLAP_SEC; // 117s
const MAX_CONCURRENCY = 2;
const REQUEST_TIMEOUT_MS = 120000; // Generous 120s timeout per on-device Gemini request
const YT_SINGLE_SHOT_THRESHOLD_SEC = 360; // <= 6 min: single full YouTube URL request
const YT_CHUNK_LEN_SEC = 300; // > 6 min: 5-minute (300s) videoMetadata windows
const YT_MAX_CONCURRENCY = 3;
const YT_REQUEST_TIMEOUT_MS = 180000; // Generous 180s AbortController timeout per YouTube Gemini request
const MAX_NETWORK_RETRIES = 1;
const PRIMARY_SYNC_MODEL = 'gemini-2.5-flash';
const FALLBACK_SYNC_MODEL = 'gemini-2.0-flash';

function extractYtIdFromString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const prefixed = /^(?:offline|ytm?|youtube)[:_-]([a-zA-Z0-9_-]{11})(?:$|[._-])/.exec(trimmed);
  if (prefixed) return prefixed[1];
  const bracketed = /\[([a-zA-Z0-9_-]{11})\]/.exec(trimmed);
  if (bracketed) return bracketed[1];
  const urlMatch =
    /[?&]v=([a-zA-Z0-9_-]{11})/.exec(trimmed) ||
    /youtu\.be\/([a-zA-Z0-9_-]{11})/.exec(trimmed) ||
    /youtube\.com\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/.exec(trimmed) ||
    /ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//.exec(trimmed);
  return urlMatch ? urlMatch[1] : null;
}

export function extractTrackYouTubeId(track: Track): string | null {
  if (!track) return null;

  const anyTrack = track as any;
  const directFields = [
    track.youtubeVideoId,
    anyTrack.youtubeId,
    anyTrack.videoId,
    anyTrack.ytId,
    anyTrack.mediaId,
    anyTrack.sourceUrl,
    anyTrack.originalUrl,
  ];
  for (const field of directFields) {
    const id = extractYtIdFromString(field);
    if (id) return id;
  }

  if (typeof track.id === 'string') {
    const trimmedId = track.id.trim();
    const idPrefix = /^(?:offline|ytm?|youtube)[:_-]([a-zA-Z0-9_-]{11})(?:$|[._-])/.exec(trimmedId);
    if (idPrefix) return idPrefix[1];
    if (track.source === 'youtube' && /^[a-zA-Z0-9_-]{11}$/.test(trimmedId)) {
      return trimmedId;
    }
  }

  const urlAndPathFields = [
    track.externalURL,
    track.streamURL,
    track.downloadURL,
    track.artworkURL,
    track.remoteArtworkURL,
    track.localFileName,
    track.localPath,
    track.notes,
  ];
  for (const val of urlAndPathFields) {
    const id = extractYtIdFromString(val);
    if (id) return id;
  }

  return null;
}

function normYtMatchStr(raw?: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveTrackYouTubeId(track: Track): string | null {
  const direct = extractTrackYouTubeId(track);
  if (direct) return direct;

  // Recover YouTube ID from persisted app library / history / lyrics metadata if the offline copy missed it
  try {
    const stateRaw = FastKV.getString('idmusic_state_v2');
    const sdRaw = FastKV.getString('idmusic_sd_fast_v1');
    const metaRaw = FastKV.getString('idmusic_custom_lyrics_meta_v1');
    const lrcRaw = FastKV.getString('idmusic_lrc_cache_v6');

    const candidateTracks: Track[] = [];
    if (stateRaw) {
      const st = JSON.parse(stateRaw);
      if (Array.isArray(st?.offlineTracks)) candidateTracks.push(...st.offlineTracks);
      if (Array.isArray(st?.favorites)) candidateTracks.push(...st.favorites);
      if (Array.isArray(st?.recentlyPlayed)) candidateTracks.push(...st.recentlyPlayed);
      if (Array.isArray(st?.syncedLibraryTracks)) candidateTracks.push(...st.syncedLibraryTracks);
      if (Array.isArray(st?.playlists)) {
        for (const pl of st.playlists) {
          if (Array.isArray(pl?.tracks)) candidateTracks.push(...pl.tracks);
        }
      }
    }
    if (sdRaw) {
      const sd = JSON.parse(sdRaw);
      if (Array.isArray(sd?.tracks)) candidateTracks.push(...sd.tracks);
    }

    const normTitle = normYtMatchStr(track.title);
    const trackDur = Number(track.duration || 0);

    for (const c of candidateTracks) {
      if (!c) continue;
      const cYt = extractTrackYouTubeId(c);
      if (!cYt) continue;
      if (c.id && track.id && c.id === track.id) return cYt;
      if (c.localFileName && track.localFileName && c.localFileName === track.localFileName) return cYt;
      if (normTitle && c.title && normYtMatchStr(c.title) === normTitle) {
        const cDur = Number(c.duration || 0);
        if (trackDur <= 20 || cDur <= 20 || Math.abs(trackDur - cDur) <= 15) {
          return cYt;
        }
      }
    }

    for (const raw of [metaRaw, lrcRaw]) {
      if (!raw) continue;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') continue;
      for (const k of Object.keys(obj)) {
        const entry = obj[k];
        if (!entry || entry.deleted) continue;
        const eYt = extractYtIdFromString(entry.youtubeVideoId);
        if (!eYt) continue;
        if (track.id && k === track.id) return eYt;
        const et = normYtMatchStr(entry.title || entry.titleNorm);
        if (normTitle && et && et === normTitle) return eYt;
      }
    }
  } catch {}

  return null;
}

function waitUntilAppActive(isCancelled?: () => boolean): Promise<boolean> {
  if (isCancelled?.()) return Promise.resolve(false);
  if (AppState.currentState !== 'background') return Promise.resolve(true);

  return new Promise((resolve) => {
    let settled = false;
    let sub: { remove?: () => void } | null = null;
    let cancelCheckTimer: ReturnType<typeof setInterval> | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      try { sub?.remove?.(); } catch {}
      if (cancelCheckTimer) clearInterval(cancelCheckTimer);
      resolve(ok);
    };

    sub = AppState.addEventListener('change', (nextState) => {
      if (isCancelled?.()) {
        finish(false);
        return;
      }
      if (nextState !== 'background') {
        finish(true);
      }
    });

    if (isCancelled) {
      cancelCheckTimer = setInterval(() => {
        if (isCancelled()) finish(false);
      }, 400);
    }

    // Re-check synchronously in case state flipped between check and listener attach
    if (AppState.currentState !== 'background') {
      finish(true);
    }
  });
}

export interface ChunkMatchInput {
  lineIndex: number;
  startSec: number;
}

export interface ChunkAlignmentResult {
  clipStartSec: number;
  clipDurationSec: number;
  matches: ChunkMatchInput[];
}

export interface MergedSyncResult {
  lrc: string;
  matchedEvents: number;
  uniqueLinesMatched: number;
  totalLines: number;
  repeatedEvents: number;
}

export interface AutoSyncLyricsResponse {
  ok: boolean;
  lrc?: string;
  matchedEvents?: number;
  uniqueLinesMatched?: number;
  totalLines?: number;
  repeatedEvents?: number;
  modelUsed?: string;
  errorCode?: 'no_key' | 'no_local_file' | 'quota' | 'low_coverage' | 'cancelled' | 'api_error';
  error?: string;
}

function formatLRCTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSec = Math.floor(rem);
  const cs = Math.min(99, Math.round((rem - wholeSec) * 100));
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function extractPlainLyricLines(raw: string): string[] {
  const tagRe = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordTagRe = /<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>/g;
  return cleanLyricsText(raw || '')
    .split(/\r?\n/)
    .map((line) => line.replace(tagRe, '').replace(wordTagRe, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Pure merge, overlap-seam deduplication, and repeat-preservation engine.
 * - Preserves genuine repeated choruses/verses (> 3.0s apart for same lineIndex).
 * - Deduplicates only overlap-seam duplicates (<= 3.0s apart for same lineIndex),
 *   keeping the match further from its chunk boundary.
 */
export function mergeAndFormatSyncedChunks(params: {
  lines: string[];
  chunkResults: ChunkAlignmentResult[];
}): MergedSyncResult {
  const { lines, chunkResults } = params;
  interface GlobalMatch {
    lineIndex: number;
    globalSec: number;
    distFromBoundary: number;
  }

  const all: GlobalMatch[] = [];
  for (const chunk of chunkResults) {
    const dur = Math.max(1, chunk.clipDurationSec);
    for (const m of chunk.matches) {
      const idx = Math.round(Number(m?.lineIndex));
      const localSec = Number(m?.startSec);
      if (
        !Number.isFinite(idx) ||
        idx < 0 ||
        idx >= lines.length ||
        !Number.isFinite(localSec) ||
        localSec < 0 ||
        localSec > dur + 0.5
      ) {
        continue;
      }
      const clampedLocal = Math.max(0, Math.min(dur, localSec));
      const globalSec = Number((chunk.clipStartSec + clampedLocal).toFixed(2));
      const distFromBoundary = Math.min(clampedLocal, Math.max(0, dur - clampedLocal));
      all.push({ lineIndex: idx, globalSec, distFromBoundary });
    }
  }

  all.sort((a, b) => a.globalSec - b.globalSec || a.lineIndex - b.lineIndex);

  const deduped: GlobalMatch[] = [];
  for (const item of all) {
    // Check if an existing entry for the exact same lineIndex is within <= 3.0s (overlap seam or immediate spam)
    let merged = false;
    for (let i = deduped.length - 1; i >= 0; i--) {
      const prev = deduped[i];
      if (item.globalSec - prev.globalSec > 3.0) break;
      if (prev.lineIndex === item.lineIndex) {
        if (item.distFromBoundary > prev.distFromBoundary) {
          deduped[i] = item;
        }
        merged = true;
        break;
      }
    }
    if (!merged) {
      deduped.push(item);
    }
  }

  deduped.sort((a, b) => a.globalSec - b.globalSec || a.lineIndex - b.lineIndex);

  const uniqueSet = new Set<number>();
  for (const item of deduped) {
    uniqueSet.add(item.lineIndex);
  }

  const lrcLines = deduped.map(
    (item) => `[${formatLRCTimestamp(item.globalSec)}] ${lines[item.lineIndex]}`,
  );

  return {
    lrc: lrcLines.join('\n'),
    matchedEvents: deduped.length,
    uniqueLinesMatched: uniqueSet.size,
    totalLines: lines.length,
    repeatedEvents: Math.max(0, deduped.length - uniqueSet.size),
  };
}

function buildChunkAlignmentPrompt(lines: string[], clipDurationSec: number, segmentLabel?: string): string {
  const numbered = lines.map((l, idx) => `${idx}: ${l}`).join('\n');
  const clipHeader = segmentLabel
    ? `Listen carefully to the SUNG VOCALS / SPOKEN WORDS in ${segmentLabel} (clip duration: 0.0s to ${clipDurationSec.toFixed(1)}s).`
    : `Listen carefully to the SUNG VOCALS in this audio clip (duration: 0.0s to ${clipDurationSec.toFixed(1)}s).`;

  return [
    clipHeader,
    'Below are the numbered lyric lines (0-indexed):',
    '',
    numbered,
    '',
    'Instructions:',
    '- Return ONLY JSON matching { "matches": [{ "lineIndex": number, "startSec": number }] }.',
    `- startSec MUST be the exact acoustic onset of the FIRST word of the line, in decimal seconds with at least 0.01s (10ms) precision (e.g. 12.43, up to ${clipDurationSec.toFixed(1)}), relative to 0.0 at the START of THIS clip. Never return absolute video time.`,
    '- Use each line text verbatim as given (keep every word and Arabic diacritic/tashkeel); never merge, drop, rewrite or invent lines.',
    '- Timestamps must be chronological: each startSec must be later than the previous sung line unless it is a genuine repeat.',
    '- Cover the ENTIRE clip from start to end without stopping early.',
    '- Handle repeats explicitly: if a line, verse, or chorus is sung in THIS clip — even if that lineIndex was already sung earlier — include it again with its new startSec.',
    '- Omit any lineIndex that is NOT heard in this clip.',
    '- Do NOT guess or distribute lines evenly over silence or instrumentals.',
    '- Handle Arabic, Turkish, English, and Franco/transliterated vocals matching the provided lyrics.',
  ].join('\n');
}

function parseAlignmentJson(rawText: string): ChunkMatchInput[] {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return [];
  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed?.matches)) return parsed.matches;
    if (Array.isArray(parsed)) return parsed;
  } catch {
    const objMatch = /\{[\s\S]*\}/.exec(cleaned);
    if (objMatch) {
      try {
        const parsed2 = JSON.parse(objMatch[0]);
        if (Array.isArray(parsed2?.matches)) return parsed2.matches;
      } catch {}
    }
  }
  return [];
}

function isYouTubeRejectedMessage(status: number, message: string): boolean {
  const lower = (message || '').toLowerCase();
  const isAuthOrQuota =
    status === 429 ||
    /api[_ ]key|api_key_invalid|exceeded your current quota|quota|billing|rate[- ]?limit|resource_exhausted/i.test(lower);
  if (isAuthOrQuota) return false;
  if (status === 400 || status === 403 || status === 404 || status === 422 || status === 500) {
    return /youtube|file_?uri|file_?data|video|private|unlisted|unavailable|restricted|blocked|cannot access|unable to access|could not access|not accessible|invalid url|permission denied/i.test(
      lower,
    );
  }
  return false;
}

interface YouTubeChunk {
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  isFullVideo: boolean;
}

function normalizeYouTubeMatches(rawMatches: ChunkMatchInput[], chunk: YouTubeChunk): ChunkMatchInput[] {
  if (chunk.isFullVideo || chunk.startSec <= 0) {
    return rawMatches;
  }
  const hasAboveDur = rawMatches.some((m) => {
    const s = Number(m?.startSec);
    return Number.isFinite(s) && s > chunk.durationSec + 2 && s <= chunk.endSec + 2;
  });
  const hasBelowStart = rawMatches.some((m) => {
    const s = Number(m?.startSec);
    return Number.isFinite(s) && s >= 0 && s < chunk.startSec - 2;
  });
  if (!hasAboveDur || hasBelowStart) {
    return rawMatches;
  }
  // Gemini returned absolute video seconds for this window; convert to clip-relative seconds
  return rawMatches.map((m) => ({
    lineIndex: Number(m?.lineIndex),
    startSec: Number(m?.startSec) - chunk.startSec,
  }));
}

async function alignYouTubeSegmentWithGemini(params: {
  apiKey: string;
  model: string;
  youtubeUrl: string;
  chunk: YouTubeChunk;
  lines: string[];
  isCancelled?: () => boolean;
}): Promise<{
  ok: boolean;
  matches: ChunkMatchInput[];
  isQuota?: boolean;
  isModelNotFound?: boolean;
  isYouTubeRejected?: boolean;
  isAuthError?: boolean;
  isCancelled?: boolean;
  error?: string;
}> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  const segmentLabel = params.chunk.isFullVideo
    ? 'this YouTube video'
    : `ONLY the YouTube video segment from ${params.chunk.startSec}s to ${params.chunk.endSec}s`;
  const prompt = buildChunkAlignmentPrompt(params.lines, params.chunk.durationSec, segmentLabel);
  const supportsThinkingConfig = /^gemini-2\.5-/i.test(params.model);

  const mediaPart: any = params.chunk.isFullVideo
    ? { fileData: { fileUri: params.youtubeUrl } }
    : {
        fileData: { fileUri: params.youtubeUrl },
        videoMetadata: {
          startOffset: `${Math.max(0, Math.floor(params.chunk.startSec))}s`,
          endOffset: `${Math.max(1, Math.ceil(params.chunk.endSec))}s`,
        },
      };

  const makeBody = (useThinking: boolean) => ({
    contents: [
      {
        parts: [mediaPart, { text: prompt }],
      },
    ],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      ...(useThinking && supportsThinkingConfig
        ? { thinkingConfig: { thinkingBudget: 0 } }
        : {}),
    },
  });

  const runAttempt = async (useThinking: boolean) => {
    if (params.isCancelled?.()) {
      const cancelErr: any = new Error('Cancelled');
      cancelErr.isCancelled = true;
      throw cancelErr;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelPoll: ReturnType<typeof setInterval> | null = null;

    const guardPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        try { controller?.abort(); } catch {}
        const err: any = new Error('timeout (180s)');
        err.name = 'TimeoutError';
        err.isTimeout = true;
        reject(err);
      }, YT_REQUEST_TIMEOUT_MS);

      if (params.isCancelled) {
        cancelPoll = setInterval(() => {
          if (params.isCancelled?.()) {
            try { controller?.abort(); } catch {}
            const err: any = new Error('Cancelled');
            err.name = 'AbortError';
            err.isCancelled = true;
            reject(err);
          }
        }, 250);
      }
    });

    const fetchPromise = (async () => {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeBody(useThinking)),
        ...(controller ? { signal: controller.signal } : {}),
      });
      const data: any = await res.json().catch(() => ({}));
      return { res, data };
    })();

    try {
      return await Promise.race([fetchPromise, guardPromise]);
    } finally {
      if (timer) clearTimeout(timer);
      if (cancelPoll) clearInterval(cancelPoll);
    }
  };

  let useThinking = supportsThinkingConfig;

  // Background audio continuity: never block/pause with waitUntilAppActive here
  for (let netAttempt = 0; netAttempt <= MAX_NETWORK_RETRIES; netAttempt++) {
    if (params.isCancelled?.()) {
      return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
    }

    try {
      let { res, data } = await runAttempt(useThinking);

      if (res.status === 400 && useThinking) {
        const msg = String(data?.error?.message || '');
        if (/thinkingConfig|thinking_config|thinkingBudget|thinking_budget/i.test(msg)) {
          useThinking = false;
          const retry = await runAttempt(useThinking);
          res = retry.res;
          data = retry.data;
        }
      }

      if (res.status >= 500 && res.status < 600) {
        await new Promise((r) => setTimeout(r, 800));
        const retry = await runAttempt(useThinking);
        res = retry.res;
        data = retry.data;
      }

      if (!res.ok) {
        const rawErr = String(data?.error?.message || '').trim();
        const msg = rawErr ? `HTTP ${res.status}: ${rawErr}` : `HTTP ${res.status}`;
        const isQuota =
          res.status === 429 ||
          /exceeded your current quota|quota|billing|rate[- ]?limit|RESOURCE_EXHAUSTED/i.test(msg);
        const isAuthError =
          !isQuota &&
          (res.status === 401 || /api[_ ]key|api_key_invalid/i.test(msg));
        const isYouTubeRejected =
          !isQuota &&
          !isAuthError &&
          isYouTubeRejectedMessage(res.status, rawErr || msg);
        const isModelNotFound =
          !isQuota &&
          !isAuthError &&
          !isYouTubeRejected &&
          (res.status === 404 ||
            /deprecated|no longer available|not found for API version|not supported for generateContent/i.test(msg));
        return {
          ok: false,
          matches: [],
          isQuota,
          isAuthError,
          isYouTubeRejected,
          isModelNotFound,
          error: msg,
        };
      }

      const parts: any[] = Array.isArray(data?.candidates?.[0]?.content?.parts)
        ? data.candidates[0].content.parts
        : [];
      const rawText = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n');
      const parsedMatches = normalizeYouTubeMatches(parseAlignmentJson(rawText), params.chunk);
      return { ok: true, matches: parsedMatches };
    } catch (err: any) {
      if (err?.isCancelled || params.isCancelled?.()) {
        return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
      }
      if (err?.isTimeout) {
        return { ok: false, matches: [], error: 'timeout (45s)' };
      }

      const errMsg = String(err?.message || err || 'Network request failed');
      const isNetworkErr =
        err?.name === 'AbortError' ||
        err instanceof TypeError ||
        /network|timeout|aborted|connection|socket|offline|failed to fetch/i.test(errMsg);

      if (isNetworkErr && netAttempt < MAX_NETWORK_RETRIES) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }

      return { ok: false, matches: [], error: errMsg };
    }
  }

  return { ok: false, matches: [], error: 'Network request failed' };
}

async function alignSingleClipWithGemini(params: {
  apiKey: string;
  model: string;
  clipBase64: string;
  clipDurationSec: number;
  lines: string[];
  isCancelled?: () => boolean;
}): Promise<{ ok: boolean; matches: ChunkMatchInput[]; isQuota?: boolean; isModelNotFound?: boolean; isCancelled?: boolean; error?: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  const prompt = buildChunkAlignmentPrompt(params.lines, params.clipDurationSec);
  const supportsThinkingConfig = /^gemini-2\.5-/i.test(params.model);

  const makeBody = (useSchema: boolean, useThinking: boolean) => ({
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: 'audio/mp4',
              data: params.clipBase64,
            },
          },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      ...(useThinking && supportsThinkingConfig
        ? { thinkingConfig: { thinkingBudget: 0 } }
        : {}),
      ...(useSchema
        ? {
            responseSchema: {
              type: 'OBJECT',
              properties: {
                matches: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      lineIndex: { type: 'INTEGER' },
                      startSec: { type: 'NUMBER' },
                    },
                    required: ['lineIndex', 'startSec'],
                  },
                },
              },
              required: ['matches'],
            },
          }
        : {}),
    },
  });

  const runAttempt = async (useSchema: boolean, useThinking: boolean) => {
    if (params.isCancelled?.()) {
      const cancelErr: any = new Error('Cancelled');
      cancelErr.isCancelled = true;
      throw cancelErr;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelPoll: ReturnType<typeof setInterval> | null = null;

    const guardPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        try { controller?.abort(); } catch {}
        const err: any = new Error('timeout (120s)');
        err.name = 'TimeoutError';
        err.isTimeout = true;
        reject(err);
      }, REQUEST_TIMEOUT_MS);

      if (params.isCancelled) {
        cancelPoll = setInterval(() => {
          if (params.isCancelled?.()) {
            try { controller?.abort(); } catch {}
            const err: any = new Error('Cancelled');
            err.name = 'AbortError';
            err.isCancelled = true;
            reject(err);
          }
        }, 250);
      }
    });

    const fetchPromise = (async () => {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeBody(useSchema, useThinking)),
        ...(controller ? { signal: controller.signal } : {}),
      });
      const data: any = await res.json().catch(() => ({}));
      return { res, data };
    })();

    try {
      return await Promise.race([fetchPromise, guardPromise]);
    } finally {
      if (timer) clearTimeout(timer);
      if (cancelPoll) clearInterval(cancelPoll);
    }
  };

  let useSchema = true;
  let useThinking = supportsThinkingConfig;

  for (let netAttempt = 0; netAttempt <= MAX_NETWORK_RETRIES; netAttempt++) {
    if (params.isCancelled?.()) {
      return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
    }
    if (AppState.currentState === 'background') {
      const resumed = await waitUntilAppActive(params.isCancelled);
      if (!resumed) {
        return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
      }
      await new Promise((r) => setTimeout(r, 400));
    }

    try {
      let { res, data } = await runAttempt(useSchema, useThinking);

      // Strip unsupported optional generationConfig fields if model rejects them
      for (let compatTry = 0; compatTry < 2 && res.status === 400; compatTry++) {
        const msg = String(data?.error?.message || '');
        if (useThinking && /thinkingConfig|thinking_config|thinkingBudget|thinking_budget/i.test(msg)) {
          useThinking = false;
          const retry = await runAttempt(useSchema, useThinking);
          res = retry.res;
          data = retry.data;
          continue;
        }
        if (useSchema && /responseSchema|schema|response_schema/i.test(msg)) {
          useSchema = false;
          const retry = await runAttempt(useSchema, useThinking);
          res = retry.res;
          data = retry.data;
          continue;
        }
        break;
      }

      // Brief single retry ONLY for transient 5xx
      if (res.status >= 500 && res.status < 600) {
        await new Promise((r) => setTimeout(r, 900));
        const retry = await runAttempt(useSchema, useThinking);
        res = retry.res;
        data = retry.data;
      }

      if (!res.ok) {
        const rawErr = String(data?.error?.message || '').trim();
        const msg = rawErr ? `HTTP ${res.status}: ${rawErr}` : `HTTP ${res.status}`;
        const isQuota =
          res.status === 429 ||
          /exceeded your current quota|quota|billing|rate[- ]?limit|RESOURCE_EXHAUSTED/i.test(msg);
        const isModelNotFound =
          !isQuota &&
          (res.status === 404 || /deprecated|no longer available|not found for API version|not supported for generateContent/i.test(msg));
        return { ok: false, matches: [], isQuota, isModelNotFound, error: msg };
      }

      const parts: any[] = Array.isArray(data?.candidates?.[0]?.content?.parts)
        ? data.candidates[0].content.parts
        : [];
      const rawText = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n');
      return { ok: true, matches: parseAlignmentJson(rawText) };
    } catch (err: any) {
      if (err?.isCancelled || params.isCancelled?.()) {
        return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
      }

      if (err?.isTimeout) {
        // Do not loop repeatedly on a 30s timeout; surface immediately unless app was backgrounded
        if (AppState.currentState === 'background') {
          const resumed = await waitUntilAppActive(params.isCancelled);
          if (!resumed) {
            return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
          }
          continue;
        }
        return { ok: false, matches: [], error: 'timeout (30s)' };
      }

      const errMsg = String(err?.message || err || 'Network request failed');
      const isNetworkErr =
        err?.name === 'AbortError' ||
        err instanceof TypeError ||
        /network|timeout|aborted|connection|socket|offline|failed to fetch/i.test(errMsg);

      if (isNetworkErr && netAttempt < MAX_NETWORK_RETRIES) {
        const resumed = await waitUntilAppActive(params.isCancelled);
        if (!resumed) {
          return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
        }
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }

      // If iOS is still backgrounded when retries hit, wait for foreground and allow one final try
      if (AppState.currentState === 'background') {
        const resumed = await waitUntilAppActive(params.isCancelled);
        if (!resumed) {
          return { ok: false, matches: [], isCancelled: true, error: 'Cancelled' };
        }
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }

      return { ok: false, matches: [], error: errMsg };
    }
  }

  return { ok: false, matches: [], error: 'Network request failed' };
}

function orderChunksAroundPosition<T extends { index: number; startSec: number; durationSec: number }>(
  chunks: T[],
  currentPositionSec?: number,
): T[] {
  if (chunks.length <= 1) return chunks;
  const pos = Number(currentPositionSec);
  const containingIdx =
    Number.isFinite(pos) && pos >= 0
      ? chunks.findIndex((c) => pos >= c.startSec && pos < c.startSec + c.durationSec)
      : 0;
  const pivotIdx =
    containingIdx >= 0
      ? containingIdx
      : Number.isFinite(pos) && pos >= chunks[chunks.length - 1].startSec
        ? chunks.length - 1
        : 0;
  return [...chunks].sort((a, b) => {
    const da = Math.abs(a.index - pivotIdx);
    const db = Math.abs(b.index - pivotIdx);
    if (da !== db) return da - db;
    return b.index - a.index;
  });
}

function createModelFallbackResolver(apiKey: string, initialModel: string) {
  let modelUsed = initialModel;
  let didFallbackTo20 = modelUsed.toLowerCase() === FALLBACK_SYNC_MODEL.toLowerCase();
  let discoveredFallbackModel: string | null = null;
  let discoverPromise: Promise<string> | null = null;

  const getNextFallbackModel = async (failedModel: string): Promise<string | null> => {
    if (failedModel.toLowerCase() !== FALLBACK_SYNC_MODEL.toLowerCase()) {
      if (!didFallbackTo20 || modelUsed.toLowerCase() === FALLBACK_SYNC_MODEL.toLowerCase()) {
        didFallbackTo20 = true;
        modelUsed = FALLBACK_SYNC_MODEL;
        return FALLBACK_SYNC_MODEL;
      }
    }
    if (discoveredFallbackModel !== null) {
      return discoveredFallbackModel && discoveredFallbackModel !== failedModel ? discoveredFallbackModel : null;
    }
    if (!discoverPromise) {
      discoverPromise = (async () => {
        const listRes = await fetchGeminiModels(apiKey);
        if (!listRes.ok) return '';
        const candidates = [listRes.recommendedModel, ...listRes.models]
          .map((m) => (m || '').trim().replace(/^models\//i, ''))
          .filter(Boolean);
        const picked =
          candidates.find(
            (m) =>
              m.toLowerCase() !== PRIMARY_SYNC_MODEL.toLowerCase() &&
              m.toLowerCase() !== FALLBACK_SYNC_MODEL.toLowerCase(),
          ) || candidates[0] || '';
        return picked;
      })();
    }
    const next = await discoverPromise;
    discoveredFallbackModel = next;
    if (next && next !== failedModel) {
      modelUsed = next;
      return next;
    }
    return null;
  };

  return {
    getModelUsed: () => modelUsed,
    getNextFallbackModel,
  };
}

async function autoSyncYouTubeWithGemini(opts: {
  youtubeId: string;
  totalDur: number;
  lines: string[];
  apiKey: string;
  initialModel: string;
  currentPositionSec?: number;
  onProgress?: (done: number, total: number, mode?: 'youtube' | 'local') => void;
  onPartialResult?: (partial: MergedSyncResult) => void;
  isCancelled?: () => boolean;
}): Promise<AutoSyncLyricsResponse> {
  const { youtubeId, totalDur, lines, apiKey } = opts;
  const youtubeUrl = `https://www.youtube.com/watch?v=${youtubeId}`;
  const modelResolver = createModelFallbackResolver(apiKey, opts.initialModel);

  const chunks: YouTubeChunk[] = [];
  if (!Number.isFinite(totalDur) || totalDur <= 0 || totalDur <= YT_SINGLE_SHOT_THRESHOLD_SEC) {
    chunks.push({
      index: 0,
      startSec: 0,
      endSec: totalDur > 0 ? Math.ceil(totalDur) : 0,
      durationSec: totalDur > 0 ? totalDur : 1800,
      isFullVideo: true,
    });
  } else {
    const ceilTotal = Math.ceil(totalDur);
    for (let start = 0; start < ceilTotal; start += YT_CHUNK_LEN_SEC) {
      const remaining = ceilTotal - start;
      // Merge tiny <5s tail into previous chunk
      if (chunks.length > 0 && remaining < 5) {
        chunks[chunks.length - 1].endSec = ceilTotal;
        chunks[chunks.length - 1].durationSec = ceilTotal - chunks[chunks.length - 1].startSec;
        break;
      }
      const end = Math.min(ceilTotal, start + YT_CHUNK_LEN_SEC);
      chunks.push({
        index: chunks.length,
        startSec: start,
        endSec: end,
        durationSec: Math.max(1, end - start),
        isFullVideo: false,
      });
    }
  }

  const orderedChunks = orderChunksAroundPosition(chunks, opts.currentPositionSec);
  const chunkResults: ChunkAlignmentResult[] = [];
  let nextDispatchIdx = 0;
  let completedCount = 0;
  let fatalError: AutoSyncLyricsResponse | null = null;

  const shouldStop = () => Boolean(opts.isCancelled?.() || fatalError);

  opts.onProgress?.(0, orderedChunks.length, 'youtube');

  const workerCount = Math.min(YT_MAX_CONCURRENCY, orderedChunks.length);
  const runWorker = async () => {
    while (!shouldStop()) {
      const dispatchPos = nextDispatchIdx++;
      if (dispatchPos >= orderedChunks.length) return;
      const c = orderedChunks[dispatchPos];

      let activeModel = modelResolver.getModelUsed();
      let aligned = await alignYouTubeSegmentWithGemini({
        apiKey,
        model: activeModel,
        youtubeUrl,
        chunk: c,
        lines,
        isCancelled: shouldStop,
      });

      // Only retry with fallback model when the current model ID itself is unavailable/not found
      for (
        let fbTry = 0;
        fbTry < 2 &&
        !aligned.ok &&
        aligned.isModelNotFound &&
        !aligned.isQuota &&
        !aligned.isAuthError &&
        !aligned.isYouTubeRejected &&
        !shouldStop();
        fbTry++
      ) {
        const nextModel = await modelResolver.getNextFallbackModel(activeModel);
        if (!nextModel) break;
        activeModel = nextModel;
        aligned = await alignYouTubeSegmentWithGemini({
          apiKey,
          model: activeModel,
          youtubeUrl,
          chunk: c,
          lines,
          isCancelled: shouldStop,
        });
      }

      if (aligned.isCancelled || shouldStop()) {
        return;
      }

      if (!aligned.ok) {
        fatalError = {
          ok: false,
          modelUsed: activeModel,
          errorCode: aligned.isQuota ? 'quota' : 'api_error',
          error: aligned.error || 'Gemini YouTube alignment failed',
        };
        return;
      }

      const maxMatchSec = aligned.matches.reduce(
        (acc, m) => Math.max(acc, Number(m?.startSec) || 0),
        0,
      );
      const effectiveDur =
        c.isFullVideo && totalDur <= 0
          ? Math.max(c.durationSec, maxMatchSec + 1)
          : c.durationSec;

      chunkResults.push({
        clipStartSec: c.startSec,
        clipDurationSec: effectiveDur,
        matches: aligned.matches,
      });

      completedCount += 1;
      opts.onProgress?.(completedCount, orderedChunks.length, 'youtube');

      if (aligned.matches.length > 0 && opts.onPartialResult) {
        const partialMerged = mergeAndFormatSyncedChunks({ lines, chunkResults });
        if (partialMerged.matchedEvents > 0) {
          opts.onPartialResult(partialMerged);
        }
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  if (opts.isCancelled?.()) {
    return { ok: false, errorCode: 'cancelled', error: 'Cancelled' };
  }
  if (fatalError) {
    return fatalError;
  }

  const merged = mergeAndFormatSyncedChunks({ lines, chunkResults });
  const coverage = lines.length > 0 ? merged.uniqueLinesMatched / lines.length : 0;
  if (coverage < 0.20 && merged.matchedEvents < 3) {
    return {
      ok: false,
      modelUsed: modelResolver.getModelUsed(),
      matchedEvents: merged.matchedEvents,
      uniqueLinesMatched: merged.uniqueLinesMatched,
      totalLines: merged.totalLines,
      repeatedEvents: merged.repeatedEvents,
      errorCode: 'low_coverage',
      error: 'Could not match enough vocal lines from YouTube video',
    };
  }

  return {
    ok: true,
    lrc: merged.lrc,
    matchedEvents: merged.matchedEvents,
    uniqueLinesMatched: merged.uniqueLinesMatched,
    totalLines: merged.totalLines,
    repeatedEvents: merged.repeatedEvents,
    modelUsed: modelResolver.getModelUsed(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// Local (on-device audio) word-level sync: Binary Upload via Gemini Files API
// ─────────────────────────────────────────────────────────────────────────────
const LOCAL_FILES_TIMEOUT_MS = 300000;
const LOCAL_MIN_COVERAGE = 0.6;
const LOCAL_MAX_OUTPUT_TOKENS = 32768;

interface LineWordStarts {
  lineIndex: number;
  starts: number[];
}

function tokenizeLyricLine(text: string): string[] {
  return (text || '').split(/\s+/).filter(Boolean);
}

function inferAudioMimeType(filePath: string): string {
  const lower = (filePath || '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg') || lower.endsWith('.oga')) return 'audio/ogg';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.aac')) return 'audio/aac';
  return 'audio/mp4';
}

function buildCompactWordStartPrompt(lines: string[], totalDur: number): string {
  const numbered = lines
    .map((l, idx) => `${idx} [${tokenizeLyricLine(l).length}w]: ${l}`)
    .join('\n');
  return [
    `Listen carefully to the SUNG VOCALS / SPOKEN WORDS in this audio track (duration: 0.0s to ${totalDur.toFixed(2)}s).`,
    'Below are the numbered lyric lines (0-based indices 0..' + Math.max(0, lines.length - 1) + ') with their exact word count in brackets:',
    '',
    numbered,
    '',
    'Instructions:',
    '- Return ONLY JSON matching: { "lines": [ { "i": 0, "t": [12.34, 12.80] } ] }.',
    '- "i" is the 0-based lineIndex; "t" is an array of word start timestamps (in decimal seconds, at least 0.01s precision) for every word of that line in reading order.',
    '- Do NOT include word end times, and do NOT repeat lyric text.',
    '- REPEATS ARE CRITICAL: written lyrics often list a chorus/verse/hook only ONCE. Whenever the singer sings a line or section AGAIN later in the song, you MUST emit another entry with the SAME "i" and the NEW timestamps "t" where it is sung again.',
    `- Times must be between 0 and ${totalDur.toFixed(2)}, strictly chronological across the full song.`,
    '- Omit any lineIndex that is NOT heard in the audio. Do NOT guess or spread lines over silence/instrumentals.',
    '- Handle Arabic (with diacritics/tashkeel), Turkish, English and Franco/transliterated vocals.',
  ].join('\n');
}

function parseTimestampValue(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const mmss = /^(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(trimmed);
    if (mmss) {
      const sec = Number(mmss[1]) * 60 + Number(mmss[2]);
      return Number.isFinite(sec) && sec >= 0 ? sec : null;
    }
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }
  if (Array.isArray(val)) return parseTimestampValue(val[0]);
  if (val && typeof val === 'object') {
    const obj = val as any;
    return parseTimestampValue(obj.start ?? obj.time ?? obj.t ?? obj.startSec);
  }
  return null;
}

function parseCompactWordStartsJson(rawText: string): Array<{ i: number; t: any }> {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return [];

  const extract = (parsed: any): Array<{ i: number; t: any }> | null => {
    const target = parsed?.lines !== undefined ? parsed.lines : parsed;
    if (!target) return null;
    if (Array.isArray(target)) {
      if (target.length > 0 && Array.isArray(target[0])) {
        return target.map((arr, idx) => ({ i: idx, t: arr }));
      }
      return target.map((item: any, idx: number) => ({
        i: item?.i !== undefined ? Number(item.i) : item?.lineIndex !== undefined ? Number(item.lineIndex) : idx,
        t: item?.t ?? item?.w ?? item?.starts ?? item,
      }));
    }
    if (typeof target === 'object') {
      return Object.entries(target).map(([k, v]) => ({ i: Number(k), t: v }));
    }
    return null;
  };

  try {
    const res = extract(JSON.parse(cleaned));
    if (res) return res;
  } catch {
    const objMatch = /\{[\s\S]*\}/.exec(cleaned);
    if (objMatch) {
      try {
        const res = extract(JSON.parse(objMatch[0]));
        if (res) return res;
      } catch {}
    }
  }
  return [];
}

function normalizeWordStartTimes(rawStarts: any, tokens: string[], dur: number): number[] | null {
  const valid: number[] = [];
  for (const item of Array.isArray(rawStarts) ? rawStarts : []) {
    const t = parseTimestampValue(item);
    if (t !== null) valid.push(t);
  }
  if (valid.length === 0 || tokens.length === 0) return null;

  let starts: number[];
  if (valid.length === tokens.length) {
    starts = valid;
  } else {
    const first = valid[0];
    const last = Math.max(valid[valid.length - 1], first + 0.25 * Math.max(1, tokens.length - 1));
    const totalChars = tokens.reduce((a, t) => a + Math.max(1, t.length), 0);
    let acc = 0;
    starts = tokens.map((t) => {
      const s = first + ((last - first) * acc) / totalChars;
      acc += Math.max(1, t.length);
      return s;
    });
  }

  if (starts[0] > dur + 0.5) return null;
  let prev = -0.01;
  return starts.map((s) => {
    const clamped = Math.max(prev + 0.01, Math.min(dur, Math.max(0, s)));
    prev = clamped;
    return Number(clamped.toFixed(2));
  });
}

async function uploadLocalAudioToGeminiFiles(params: {
  apiKey: string;
  fileUri: string;
  mimeType: string;
  isCancelled?: () => boolean;
}): Promise<{
  ok: boolean;
  fileUri?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  isQuota?: boolean;
  isCancelled?: boolean;
  error?: string;
}> {
  const uploadUrl = `https://generativelanguage.googleapis.com/upload/v1beta/files?uploadType=media&key=${encodeURIComponent(params.apiKey)}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelPoll: ReturnType<typeof setInterval> | null = null;

  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try { controller?.abort(); } catch {}
      const err: any = new Error('Upload timeout (300s)');
      err.isTimeout = true;
      reject(err);
    }, LOCAL_FILES_TIMEOUT_MS);
    if (params.isCancelled) {
      cancelPoll = setInterval(() => {
        if (params.isCancelled?.()) {
          try { controller?.abort(); } catch {}
          const err: any = new Error('Cancelled');
          err.isCancelled = true;
          reject(err);
        }
      }, 250);
    }
  });

  const req = (async () => {
    const localRes = await fetch(params.fileUri);
    const blob = await localRes.blob();
    if (!blob || blob.size <= 10000) {
      throw new Error(`Local audio blob too small (${blob?.size ?? 0} bytes)`);
    }
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        'Content-Type': params.mimeType,
      },
      body: blob,
      ...(controller ? { signal: controller.signal } : {}),
    });
    const data: any = await res.json().catch(() => ({}));
    return { res, data };
  })();

  try {
    const { res, data } = await Promise.race([req, guard]);
    if (!res.ok) {
      const rawErr = String(data?.error?.message || '').trim();
      const msg = rawErr ? `HTTP ${res.status}: ${rawErr}` : `HTTP ${res.status}`;
      const isQuota = res.status === 429 || /quota|rate[- ]?limit|RESOURCE_EXHAUSTED/i.test(msg);
      return { ok: false, isQuota, error: msg };
    }
    const fileObj = data?.file || data;
    const uploadedUri = String(fileObj?.uri || '');
    const uploadedName = String(fileObj?.name || '');
    const uploadedMime = String(fileObj?.mimeType || params.mimeType);
    const sizeBytes = Number(fileObj?.sizeBytes || 0);
    if (!uploadedUri) {
      return { ok: false, error: 'Gemini Files API did not return a fileUri' };
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 10000) {
      return {
        ok: false,
        fileName: uploadedName,
        sizeBytes,
        mimeType: uploadedMime,
        error: `Uploaded audio too small (${sizeBytes} bytes, mime=${uploadedMime})`,
      };
    }

    // Poll until state === "ACTIVE"
    let state = String(fileObj?.state || 'ACTIVE').toUpperCase();
    for (let poll = 0; poll < 15 && state === 'PROCESSING'; poll++) {
      if (params.isCancelled?.()) return { ok: false, isCancelled: true, error: 'Cancelled' };
      await new Promise((r) => setTimeout(r, 1000));
      if (!uploadedName) break;
      const checkRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/${uploadedName}?key=${encodeURIComponent(params.apiKey)}`,
      ).catch(() => null);
      if (checkRes?.ok) {
        const checkData: any = await checkRes.json().catch(() => ({}));
        state = String(checkData?.state || checkData?.file?.state || 'ACTIVE').toUpperCase();
        if (state === 'FAILED') {
          return { ok: false, fileName: uploadedName, error: 'Gemini file processing failed' };
        }
      }
    }

    return { ok: true, fileUri: uploadedUri, fileName: uploadedName, mimeType: uploadedMime, sizeBytes };
  } catch (err: any) {
    if (err?.isCancelled || params.isCancelled?.()) {
      return { ok: false, isCancelled: true, error: 'Cancelled' };
    }
    return { ok: false, error: String(err?.message || err || 'File upload failed') };
  } finally {
    if (timer) clearTimeout(timer);
    if (cancelPoll) clearInterval(cancelPoll);
  }
}

async function alignFileUriWithGemini(params: {
  apiKey: string;
  model: string;
  fileUri: string;
  mimeType: string;
  totalDur: number;
  lines: string[];
  isCancelled?: () => boolean;
}): Promise<{
  ok: boolean;
  events: LineWordStarts[];
  rawSnippet?: string;
  isQuota?: boolean;
  isModelNotFound?: boolean;
  isCancelled?: boolean;
  error?: string;
}> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  const prompt = buildCompactWordStartPrompt(params.lines, params.totalDur);
  const supportsThinkingConfig = /^gemini-2\.5-/i.test(params.model);

  const makeBody = (useThinking: boolean) => ({
    contents: [
      {
        role: 'user',
        parts: [
          { fileData: { mimeType: params.mimeType, fileUri: params.fileUri } },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      maxOutputTokens: LOCAL_MAX_OUTPUT_TOKENS,
      responseSchema: {
        type: 'OBJECT',
        properties: {
          lines: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                i: { type: 'INTEGER' },
                t: { type: 'ARRAY', items: { type: 'NUMBER' } },
              },
              required: ['i', 't'],
            },
          },
        },
        required: ['lines'],
      },
      ...(useThinking && supportsThinkingConfig ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  });

  const runAttempt = async (useThinking: boolean) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelPoll: ReturnType<typeof setInterval> | null = null;
    const guard = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        try { controller?.abort(); } catch {}
        const err: any = new Error('timeout (300s)');
        err.isTimeout = true;
        reject(err);
      }, LOCAL_FILES_TIMEOUT_MS);
      if (params.isCancelled) {
        cancelPoll = setInterval(() => {
          if (params.isCancelled?.()) {
            try { controller?.abort(); } catch {}
            const err: any = new Error('Cancelled');
            err.isCancelled = true;
            reject(err);
          }
        }, 250);
      }
    });
    const req = (async () => {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeBody(useThinking)),
        ...(controller ? { signal: controller.signal } : {}),
      });
      const data: any = await res.json().catch(() => ({}));
      return { res, data };
    })();
    try {
      return await Promise.race([req, guard]);
    } finally {
      if (timer) clearTimeout(timer);
      if (cancelPoll) clearInterval(cancelPoll);
    }
  };

  let useThinking = supportsThinkingConfig;
  for (let netAttempt = 0; netAttempt <= MAX_NETWORK_RETRIES; netAttempt++) {
    if (params.isCancelled?.()) return { ok: false, events: [], isCancelled: true, error: 'Cancelled' };
    try {
      let { res, data } = await runAttempt(useThinking);
      if (res.status === 400 && useThinking && /thinkingConfig|thinking_config|thinkingBudget|thinking_budget/i.test(String(data?.error?.message || ''))) {
        useThinking = false;
        ({ res, data } = await runAttempt(useThinking));
      }
      if (res.status >= 500 && res.status < 600) {
        await new Promise((r) => setTimeout(r, 900));
        ({ res, data } = await runAttempt(useThinking));
      }
      if (!res.ok) {
        const rawErr = String(data?.error?.message || '').trim();
        const msg = rawErr ? `HTTP ${res.status}: ${rawErr}` : `HTTP ${res.status}`;
        const isQuota = res.status === 429 || /exceeded your current quota|quota|billing|rate[- ]?limit|RESOURCE_EXHAUSTED/i.test(msg);
        const isModelNotFound =
          !isQuota &&
          (res.status === 404 || /deprecated|no longer available|not found for API version|not supported for generateContent/i.test(msg));
        return { ok: false, events: [], isQuota, isModelNotFound, error: msg };
      }
      const parts: any[] = Array.isArray(data?.candidates?.[0]?.content?.parts) ? data.candidates[0].content.parts : [];
      const rawText = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n');
      const rawSnippet = rawText.replace(/\s+/g, ' ').trim().slice(0, 100);
      const events: LineWordStarts[] = [];
      for (const item of parseCompactWordStartsJson(rawText)) {
        const idx = Math.round(Number(item?.i));
        if (!Number.isFinite(idx) || idx < 0 || idx >= params.lines.length) continue;
        const starts = normalizeWordStartTimes(item?.t, tokenizeLyricLine(params.lines[idx]), params.totalDur);
        if (starts) events.push({ lineIndex: idx, starts });
      }
      return { ok: true, events, rawSnippet };
    } catch (err: any) {
      if (err?.isCancelled || params.isCancelled?.()) return { ok: false, events: [], isCancelled: true, error: 'Cancelled' };
      const errMsg = String(err?.message || err || 'Network request failed');
      const retryable = !err?.isTimeout && (err instanceof TypeError || /network|aborted|connection|socket|offline|failed to fetch/i.test(errMsg));
      if (retryable && netAttempt < MAX_NETWORK_RETRIES) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      return { ok: false, events: [], error: errMsg };
    }
  }
  return { ok: false, events: [], error: 'Network request failed' };
}

function buildEnhancedLrcFromWordStarts(
  lines: string[],
  events: LineWordStarts[],
  totalDur: number,
): MergedSyncResult & { realCoverage: number } {
  const sortedRaw = [...events].sort((a, b) => a.starts[0] - b.starts[0] || a.lineIndex - b.lineIndex);
  const deduped: LineWordStarts[] = [];
  const lastTimeForLine = new Map<number, number>();
  for (const ev of sortedRaw) {
    const t0 = ev.starts[0];
    const prev = lastTimeForLine.get(ev.lineIndex);
    if (prev !== undefined && Math.abs(t0 - prev) < 2.0) continue;
    lastTimeForLine.set(ev.lineIndex, t0);
    deduped.push(ev);
  }
  const primary = new Map<number, LineWordStarts>();
  for (const ev of deduped) {
    if (!primary.has(ev.lineIndex)) primary.set(ev.lineIndex, ev);
  }
  const realUnique = primary.size;
  const matchedIdx = Array.from(primary.keys()).sort((a, b) => a - b);
  const horizon = totalDur > 0 ? totalDur : Math.max(0, ...deduped.map((e) => e.starts[e.starts.length - 1])) + 5;

  if (matchedIdx.length > 0) {
    for (let k = 0; k < lines.length; k++) {
      const tokens = tokenizeLyricLine(lines[k]);
      if (primary.has(k) || tokens.length === 0) continue;
      let p = -1;
      let n = -1;
      for (const m of matchedIdx) {
        if (m < k) p = m;
        else if (m > k) { n = m; break; }
      }
      let t: number;
      if (p >= 0 && n >= 0) {
        const sp = primary.get(p)!.starts[0];
        const sn = primary.get(n)!.starts[0];
        t = sp + ((sn - sp) * (k - p)) / (n - p);
      } else if (p >= 0) {
        t = Math.min(Math.max(0, horizon - 0.5), primary.get(p)!.starts[0] + (k - p) * 3);
      } else {
        t = Math.max(0, primary.get(n)!.starts[0] - (n - k) * 2.5);
      }
      const per = 2.0 / Math.max(1, tokens.length);
      deduped.push({
        lineIndex: k,
        starts: tokens.map((_, wi) => Number((t + wi * per).toFixed(2))),
      });
    }
  }

  deduped.sort((a, b) => a.starts[0] - b.starts[0] || a.lineIndex - b.lineIndex);

  let prevTime = -0.01;
  for (const ev of deduped) {
    ev.starts = ev.starts.map((s) => {
      const clamped = Math.max(prevTime + 0.01, s);
      prevTime = clamped;
      return Number(clamped.toFixed(2));
    });
  }

  const uniqueSet = new Set<number>();
  const out = deduped.map((ev) => {
    uniqueSet.add(ev.lineIndex);
    const tokens = tokenizeLyricLine(lines[ev.lineIndex]);
    const startTag = `[${formatLRCTimestamp(ev.starts[0])}]`;
    if (tokens.length < 2 || ev.starts.length !== tokens.length) {
      return `${startTag} ${lines[ev.lineIndex]}`;
    }
    const body = tokens.map((t, wi) => `<${formatLRCTimestamp(ev.starts[wi])}>${t}`).join(' ');
    return `${startTag} ${body}`;
  });

  return {
    lrc: out.join('\n'),
    matchedEvents: deduped.length,
    uniqueLinesMatched: uniqueSet.size,
    totalLines: lines.length,
    repeatedEvents: Math.max(0, deduped.length - uniqueSet.size),
    realCoverage: lines.length > 0 ? realUnique / lines.length : 0,
  };
}

async function autoSyncLocalFilesApi(opts: {
  localUriRaw: string;
  rawPath: string;
  totalDur: number;
  lines: string[];
  apiKey: string;
  initialModel: string;
  onProgress?: (done: number, total: number, mode?: 'youtube' | 'local') => void;
  isCancelled?: () => boolean;
}): Promise<AutoSyncLyricsResponse> {
  const { localUriRaw, rawPath, totalDur, lines, apiKey } = opts;
  const modelResolver = createModelFallbackResolver(apiKey, opts.initialModel);
  const fileUri = localUriRaw.startsWith('file://') ? localUriRaw : `file://${rawPath}`;
  const mimeType = inferAudioMimeType(rawPath);

  opts.onProgress?.(0, 1, 'local');
  let uploadedFileName = '';

  try {
    const upload = await uploadLocalAudioToGeminiFiles({
      apiKey,
      fileUri,
      mimeType,
      isCancelled: opts.isCancelled,
    });
    if (upload.fileName) uploadedFileName = upload.fileName;
    if (upload.isCancelled || opts.isCancelled?.()) {
      return { ok: false, errorCode: 'cancelled', error: 'Cancelled' };
    }
    if (!upload.ok || !upload.fileUri) {
      return {
        ok: false,
        modelUsed: modelResolver.getModelUsed(),
        errorCode: upload.isQuota ? 'quota' : 'api_error',
        error: upload.error || 'Failed to upload local audio to Gemini Files API',
      };
    }

    const usedMime = upload.mimeType || mimeType;
    let activeModel = modelResolver.getModelUsed();
    let aligned = await alignFileUriWithGemini({
      apiKey,
      model: activeModel,
      fileUri: upload.fileUri,
      mimeType: usedMime,
      totalDur,
      lines,
      isCancelled: opts.isCancelled,
    });
    for (let fb = 0; fb < 2 && !aligned.ok && aligned.isModelNotFound && !opts.isCancelled?.(); fb++) {
      const next = await modelResolver.getNextFallbackModel(activeModel);
      if (!next) break;
      activeModel = next;
      aligned = await alignFileUriWithGemini({
        apiKey,
        model: activeModel,
        fileUri: upload.fileUri,
        mimeType: usedMime,
        totalDur,
        lines,
        isCancelled: opts.isCancelled,
      });
    }

    if (aligned.isCancelled || opts.isCancelled?.()) {
      return { ok: false, errorCode: 'cancelled', error: 'Cancelled' };
    }
    if (!aligned.ok) {
      return {
        ok: false,
        modelUsed: activeModel,
        errorCode: aligned.isQuota ? 'quota' : 'api_error',
        error: aligned.error || 'Gemini alignment failed',
      };
    }

    opts.onProgress?.(1, 1, 'local');
    const merged = buildEnhancedLrcFromWordStarts(lines, aligned.events, totalDur);
    if (merged.realCoverage < LOCAL_MIN_COVERAGE || !merged.lrc) {
      return {
        ok: false,
        modelUsed: activeModel,
        matchedEvents: merged.matchedEvents,
        uniqueLinesMatched: merged.uniqueLinesMatched,
        totalLines: merged.totalLines,
        repeatedEvents: merged.repeatedEvents,
        errorCode: 'low_coverage',
        error: `Only ${Math.round(merged.realCoverage * 100)}% matched (sizeBytes=${upload.sizeBytes ?? 0}, mime=${usedMime}, raw="${aligned.rawSnippet || ''}")`,
      };
    }

    return {
      ok: true,
      lrc: merged.lrc,
      matchedEvents: merged.matchedEvents,
      uniqueLinesMatched: merged.uniqueLinesMatched,
      totalLines: merged.totalLines,
      repeatedEvents: merged.repeatedEvents,
      modelUsed: activeModel,
    };
  } finally {
    if (uploadedFileName) {
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/${uploadedFileName}?key=${encodeURIComponent(apiKey)}`,
        { method: 'DELETE' },
      ).catch(() => {});
    }
  }
}

export async function autoSyncLyricsWithGemini(opts: {
  track: Track;
  plainLyrics: string;
  apiKey?: string;
  model?: string;
  currentPositionSec?: number;
  onProgress?: (done: number, total: number, mode?: 'youtube' | 'local') => void;
  onPartialResult?: (partial: MergedSyncResult) => void;
  isCancelled?: () => boolean;
}): Promise<AutoSyncLyricsResponse> {
  const apiKey = (opts.apiKey || (await loadGeminiApiKey())).trim();
  if (!apiKey) {
    return { ok: false, errorCode: 'no_key', error: 'Missing Gemini API key' };
  }

  const lines = extractPlainLyricLines(opts.plainLyrics);
  if (lines.length === 0) {
    return { ok: false, errorCode: 'low_coverage', error: 'No lyrics lines to sync' };
  }

  const youtubeId = resolveTrackYouTubeId(opts.track);
  const localUriRaw =
    opts.track.localPath ||
    (opts.track.streamURL?.startsWith('file://') ? opts.track.streamURL : '');
  const canRunLocalSync = Boolean(
    localUriRaw && NativeAudioTools?.trimAudioClip && NativeFileSystem?.readFileBase64,
  );

  if (!youtubeId && !canRunLocalSync) {
    return {
      ok: false,
      errorCode: 'no_local_file',
      error: 'Download the track first to auto-sync lyrics',
    };
  }

  const rawPath = localUriRaw.replace(/^file:\/\//i, '');
  let totalDur = Number(opts.track.duration || 0);
  if ((!Number.isFinite(totalDur) || totalDur <= 0) && rawPath) {
    try {
      const meta = await NativeAudioTools.extractAudioMetadata?.(rawPath);
      if (Number(meta?.duration) > 0) totalDur = Number(meta.duration);
    } catch {}
  }

  const initialModel = (opts.model || PRIMARY_SYNC_MODEL).trim().replace(/^models\//i, '');

  // 1. Direct YouTube-URL Gemini Lyrics Sync (<5KB JSON request, ZERO local slicing/Base64/upload)
  //    If Gemini rejects the video (403 Topic videos, 404, 400, unavailable) silently fall back to on-device local sync.
  //    An error is only surfaced if no local fallback is possible or the local path also fails.
  if (youtubeId) {
    let ytResult: AutoSyncLyricsResponse | null = null;
    try {
      ytResult = await autoSyncYouTubeWithGemini({
        youtubeId,
        totalDur: Number.isFinite(totalDur) && totalDur > 0 ? totalDur : 0,
        lines,
        apiKey,
        initialModel,
        currentPositionSec: opts.currentPositionSec,
        onProgress: opts.onProgress,
        onPartialResult: opts.onPartialResult,
        isCancelled: opts.isCancelled,
      });
    } catch (ytErr: any) {
      ytResult = {
        ok: false,
        modelUsed: initialModel,
        errorCode: 'api_error',
        error: String(ytErr?.message || ytErr || 'YouTube URL sync failed'),
      };
    }
    if (opts.isCancelled?.()) {
      return { ok: false, errorCode: 'cancelled', error: 'Cancelled' };
    }
    if (ytResult.ok) return ytResult;
    const blockFallback =
      ytResult.errorCode === 'quota' || ytResult.errorCode === 'no_key' || ytResult.errorCode === 'cancelled';
    if (!canRunLocalSync || blockFallback) {
      return ytResult;
    }
    // else: fall through silently to local on-device sync
  }

  // 2. Local-only tracks (no YouTube ID) use on-device chunked audio sync
  if (!canRunLocalSync) {
    return {
      ok: false,
      errorCode: 'no_local_file',
      error: 'Download the track first to auto-sync lyrics',
    };
  }

  if (!Number.isFinite(totalDur) || totalDur <= 0) {
    totalDur = 240;
  }

  return autoSyncLocalFilesApi({
    localUriRaw,
    rawPath,
    totalDur,
    lines,
    apiKey,
    initialModel,
    onProgress: opts.onProgress,
    isCancelled: opts.isCancelled,
  });
}