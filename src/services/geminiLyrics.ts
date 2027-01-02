import { FastKV, NativeFileSystem, NativeKeychain, uploadFileToGeminiNative } from './nativeV3';

export function buildGoogleLyricsSearchUrl(rawQuery: string): {
  finalQuery: string;
  url: string;
} {
  const cleaned = (rawQuery || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { finalQuery: '', url: '' };
  }

  const hasLyricsKeyword =
    /\b(lyrics|paroles|letra)\b|كلمات|şarkı sözleri|sözleri|текст|가사|歌詞/i.test(cleaned);
  const isArabic = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(cleaned);
  const isTurkish = /[ğĞşŞıİ]/.test(cleaned);
  const isCyrillic = /[\u0400-\u04FF]/.test(cleaned);
  const isKorean = /[\uAC00-\uD7AF]/.test(cleaned);
  const isJapanese = /[\u3040-\u30FF]/.test(cleaned);

  let finalQuery = cleaned;
  if (!hasLyricsKeyword) {
    if (isArabic) finalQuery = `كلمات ${cleaned}`;
    else if (isTurkish) finalQuery = `${cleaned} şarkı sözleri`;
    else if (isCyrillic) finalQuery = `${cleaned} текст песни`;
    else if (isKorean) finalQuery = `${cleaned} 가사`;
    else if (isJapanese) finalQuery = `${cleaned} 歌詞`;
    else finalQuery = `${cleaned} lyrics`;
  }

  const langParam = isArabic ? '&hl=ar' : '';
  return {
    finalQuery,
    url: `https://www.google.com/search?q=${encodeURIComponent(finalQuery)}${langParam}`,
  };
}

const KEYCHAIN_GEMINI_KEY = 'idmusic_gemini_api_key_v1';
const FALLBACK_GEMINI_KEY = 'idmusic_gemini_api_key_fallback_v1';
const MODEL_STORAGE_KEY = 'idmusic_gemini_model_v1';
const AUTOSYNC_STORAGE_KEY = 'idmusic_gemini_autosync_v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function getAutoSyncEnabled(): boolean {
  return true;
}

export function setAutoSyncEnabled(_enabled: boolean): void {}

export type GeminiMatchStatus = 'EXACT MATCH' | 'PARTIAL/POSSIBLE MATCH' | 'NO MATCH' | 'UNKNOWN';

export interface GeminiGroundSource {
  title: string;
  url: string;
}

export interface GeminiLyricsSearchResult {
  ok: boolean;
  matchStatus: GeminiMatchStatus;
  matchedTitle: string;
  matchedArtist: string;
  matchReason: string;
  lyrics: string;
  finishReason: string;
  recitationBlocked: boolean;
  isQuotaError?: boolean;
  usedGrounding?: boolean;
  sources: GeminiGroundSource[];
  error?: string;
}

export interface GeminiModelsResult {
  ok: boolean;
  models: string[];
  recommendedModel: string;
  error?: string;
}

export async function loadGeminiApiKey(): Promise<string> {
  try {
    if (NativeKeychain?.getSecret) {
      const secret = await NativeKeychain.getSecret(KEYCHAIN_GEMINI_KEY);
      if (typeof secret === 'string' && secret.trim()) {
        return secret.trim();
      }
    }
  } catch {}
  try {
    return (FastKV.getString(FALLBACK_GEMINI_KEY) || '').trim();
  } catch {
    return '';
  }
}

export async function saveGeminiApiKey(rawKey: string): Promise<void> {
  const clean = (rawKey || '').trim();
  if (!clean) {
    await clearGeminiApiKey();
    return;
  }
  let storedInKeychain = false;
  try {
    if (NativeKeychain?.setSecret) {
      await NativeKeychain.setSecret(KEYCHAIN_GEMINI_KEY, clean);
      storedInKeychain = true;
    }
  } catch {}
  try {
    if (storedInKeychain) {
      FastKV.delete(FALLBACK_GEMINI_KEY);
    } else {
      FastKV.set(FALLBACK_GEMINI_KEY, clean);
    }
  } catch {}
}

export async function clearGeminiApiKey(): Promise<void> {
  try {
    if (NativeKeychain?.deleteSecret) {
      await NativeKeychain.deleteSecret(KEYCHAIN_GEMINI_KEY);
    }
  } catch {}
  try {
    FastKV.delete(FALLBACK_GEMINI_KEY);
  } catch {}
}

export function getSavedGeminiModel(): string {
  try {
    const raw = (FastKV.getString(MODEL_STORAGE_KEY) || '').trim().replace(/^models\//i, '');
    if (!raw || /^gemini-(1\.5|2\.5-flash$)/i.test(raw)) {
      return DEFAULT_GEMINI_MODEL;
    }
    return raw;
  } catch {
    return DEFAULT_GEMINI_MODEL;
  }
}

export function saveGeminiModel(model: string): void {
  const clean = (model || '').trim().replace(/^models\//i, '');
  try {
    if (clean) FastKV.set(MODEL_STORAGE_KEY, clean);
    else FastKV.delete(MODEL_STORAGE_KEY);
  } catch {}
}

function pickRecommendedModel(models: string[]): string {
  if (models.length === 0) return DEFAULT_GEMINI_MODEL;
  const preferences = [
    /^gemini-3\.5-flash-lite$/i,
    /^gemini-3\.5-flash$/i,
    /^gemini-2\.5-flash-lite/i,
    /^gemini-2\.5-flash$/i,
    /^gemini-2\.0-flash$/i,
    /flash-lite/i,
    /flash/i,
  ];
  for (const rx of preferences) {
    const found = models.find((m) => rx.test(m));
    if (found) return found;
  }
  return models[0];
}

export async function fetchGeminiModels(apiKey: string): Promise<GeminiModelsResult> {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    return { ok: false, models: [], recommendedModel: '', error: 'Missing API key' };
  }
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`;
    const res = await fetch(url, { method: 'GET' });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      return { ok: false, models: [], recommendedModel: '', error: msg };
    }
    const rawList: any[] = Array.isArray(data?.models) ? data.models : [];
    const usable = rawList
      .filter((m) => {
        const name = String(m?.name || '');
        const methods: string[] = Array.isArray(m?.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];
        return (
          /gemini/i.test(name) &&
          methods.includes('generateContent') &&
          !/embedding|imagen|veo|tts|robotics|computer-use/i.test(name)
        );
      })
      .map((m) => String(m.name).replace(/^models\//i, ''));

    const unique = Array.from(new Set(usable));
    const recommendedModel = pickRecommendedModel(unique);
    return {
      ok: unique.length > 0,
      models: unique,
      recommendedModel,
      error: unique.length === 0 ? 'No generateContent Gemini models returned for this key.' : undefined,
    };
  } catch (e: any) {
    return {
      ok: false,
      models: [],
      recommendedModel: '',
      error: e?.message || 'Network error while contacting Gemini API',
    };
  }
}

function buildLyricsPrompt(query: string, trackTitle?: string, trackArtist?: string): string {
  const hint =
    trackTitle || trackArtist
      ? `Track metadata context: Title="${trackTitle || ''}", Artist="${trackArtist || ''}".`
      : '';
  return [
    `Search Google web pages for the exact song lyrics matching: "${query}".`,
    hint,
    'Handle Arabic, English, and transliterated titles/artists (for example: Bosny <-> بوسني).',
    'Verify whether the web page title, song name, and artist genuinely match the requested song.',
    'Do NOT invent, guess, or fill in missing lyrics from memory.',
    'If you cannot return the full lyrics verbatim from the matching page, state so explicitly in MATCH_REASON and return only what is verified (or NONE).',
    '',
    'Respond strictly using these exact headers:',
    'MATCH_STATUS: EXACT MATCH | PARTIAL/POSSIBLE MATCH | NO MATCH',
    'MATCHED_TITLE: <matched song title or Unknown>',
    'MATCHED_ARTIST: <matched artist name or Unknown>',
    'MATCH_REASON: <one concise sentence explaining match verification>',
    'LYRICS:',
    '<exact lyrics text preserving line breaks, or NONE>',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseGeminiLyricsText(rawText: string): {
  matchStatus: GeminiMatchStatus;
  matchedTitle: string;
  matchedArtist: string;
  matchReason: string;
  lyrics: string;
} {
  const text = (rawText || '').trim();
  const statusMatch = /^MATCH_STATUS:\s*(.+)$/im.exec(text);
  const titleMatch = /^MATCHED_TITLE:\s*(.+)$/im.exec(text);
  const artistMatch = /^MATCHED_ARTIST:\s*(.+)$/im.exec(text);
  const reasonMatch = /^MATCH_REASON:\s*(.+)$/im.exec(text);

  const rawStatus = (statusMatch?.[1] || '').toUpperCase();
  let matchStatus: GeminiMatchStatus = 'UNKNOWN';
  if (rawStatus.includes('EXACT')) matchStatus = 'EXACT MATCH';
  else if (rawStatus.includes('PARTIAL') || rawStatus.includes('POSSIBLE')) {
    matchStatus = 'PARTIAL/POSSIBLE MATCH';
  } else if (rawStatus.includes('NO MATCH')) {
    matchStatus = 'NO MATCH';
  }

  let lyrics = '';
  const lyricsMarker = /^LYRICS:\s*([\s\S]*)$/im.exec(text);
  if (lyricsMarker) {
    lyrics = lyricsMarker[1].trim();
  } else if (!statusMatch && text.length > 0) {
    lyrics = text;
  }

  if (/^(NONE|N\/A|UNAVAILABLE)$/i.test(lyrics.trim())) {
    lyrics = '';
  }

  return {
    matchStatus,
    matchedTitle: (titleMatch?.[1] || '').trim(),
    matchedArtist: (artistMatch?.[1] || '').trim(),
    matchReason: (reasonMatch?.[1] || '').trim(),
    lyrics,
  };
}

export async function searchLyricsWithGemini(opts: {
  apiKey: string;
  model?: string;
  query: string;
  trackTitle?: string;
  trackArtist?: string;
  useGrounding?: boolean;
}): Promise<GeminiLyricsSearchResult> {
  const useGrounding = opts.useGrounding !== false;
  const cleanKey = (opts.apiKey || '').trim();
  if (!cleanKey) {
    return {
      ok: false,
      matchStatus: 'UNKNOWN',
      matchedTitle: '',
      matchedArtist: '',
      matchReason: '',
      lyrics: '',
      finishReason: '',
      recitationBlocked: false,
      usedGrounding: useGrounding,
      sources: [],
      error: 'Missing Gemini API key',
    };
  }

  let model = (opts.model || getSavedGeminiModel()).trim().replace(/^models\//i, '');
  if (!model) {
    const fetched = await fetchGeminiModels(cleanKey);
    if (!fetched.ok || !fetched.recommendedModel) {
      return {
        ok: false,
        matchStatus: 'UNKNOWN',
        matchedTitle: '',
        matchedArtist: '',
        matchReason: '',
        lyrics: '',
        finishReason: '',
        recitationBlocked: false,
        usedGrounding: useGrounding,
        sources: [],
        error: fetched.error || 'Could not resolve a Gemini model',
      };
    }
    model = fetched.recommendedModel;
    saveGeminiModel(model);
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
  const prompt = buildLyricsPrompt(opts.query, opts.trackTitle, opts.trackArtist);

  const callGemini = async (toolPayload?: Record<string, any>) => {
    const body: Record<string, any> = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1 },
    };
    if (toolPayload) {
      body.tools = [toolPayload];
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data: any = await res.json().catch(() => ({}));
    return { res, data };
  };

  try {
    let { res, data } = await callGemini(useGrounding ? { google_search: {} } : undefined);
    if (
      useGrounding &&
      res.status === 400 &&
      /google_search|SearchRetrieval|tools/i.test(String(data?.error?.message || ''))
    ) {
      const retry = await callGemini({ google_search_retrieval: {} });
      res = retry.res;
      data = retry.data;
    }

    if (!res.ok) {
      const msg = String(data?.error?.message || `HTTP ${res.status}`);
      const isQuotaError =
        res.status === 429 ||
        /exceeded your current quota|quota|billing|rate[- ]?limit|RESOURCE_EXHAUSTED/i.test(msg);
      return {
        ok: false,
        matchStatus: 'UNKNOWN',
        matchedTitle: '',
        matchedArtist: '',
        matchReason: '',
        lyrics: '',
        finishReason: '',
        recitationBlocked: false,
        isQuotaError,
        usedGrounding: useGrounding,
        sources: [],
        error: msg,
      };
    }

    const candidate = data?.candidates?.[0] || {};
    const finishReason = String(candidate?.finishReason || '');
    const parts: any[] = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const rawText = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();

    const chunks: any[] = Array.isArray(candidate?.groundingMetadata?.groundingChunks)
      ? candidate.groundingMetadata.groundingChunks
      : [];
    const seenUrls = new Set<string>();
    const sources: GeminiGroundSource[] = [];
    for (const ch of chunks) {
      const uri = String(ch?.web?.uri || '').trim();
      if (!uri || seenUrls.has(uri)) continue;
      seenUrls.add(uri);
      sources.push({
        title: String(ch?.web?.title || uri).trim(),
        url: uri,
      });
    }

    const parsed = parseGeminiLyricsText(rawText);
    const recitationBlocked =
      finishReason === 'RECITATION' ||
      (finishReason !== '' && finishReason !== 'STOP' && !parsed.lyrics);

    return {
      ok: true,
      matchStatus: parsed.matchStatus,
      matchedTitle: parsed.matchedTitle,
      matchedArtist: parsed.matchedArtist,
      matchReason: parsed.matchReason,
      lyrics: parsed.lyrics,
      finishReason,
      recitationBlocked,
      usedGrounding: useGrounding,
      sources,
    };
  } catch (e: any) {
    return {
      ok: false,
      matchStatus: 'UNKNOWN',
      matchedTitle: '',
      matchedArtist: '',
      matchReason: '',
      lyrics: '',
      finishReason: '',
      recitationBlocked: false,
      usedGrounding: useGrounding,
      sources: [],
      error: e?.message || 'Network error while searching with Gemini',
    };
  }
}

export interface GeminiTranscribeResult {
  ok: boolean;
  lrc?: string;
  errorCode?: 'no_key' | 'no_audio' | 'quota' | 'api_error';
  error?: string;
  modelUsed?: string;
}

function fmtLrcTs(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const cs = Math.min(99, Math.round((rem - whole) * 100));
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function buildVerbatimTranscribePrompt(title: string, artist: string, durationSec: number): string {
  const durHint = durationSec > 0 ? ` (~${Math.round(durationSec)}s)` : '';
  return [
    `Listen carefully to the audio of "${title}"${artist ? ` by ${artist}` : ''}${durHint}.`,
    'Transcribe EVERY word the singer ACTUALLY SINGS/SPEAKS in exact chronological order from start to end.',
    'Do NOT omit repeated choruses, hooks, ad-libs, or repeated verses — transcribe EVERY repetition each time it is actually sung.',
    'Output ONLY Enhanced LRC format, one sung phrase/line per row:',
    '[mm:ss.xx] <mm:ss.xx>word1 <mm:ss.xx>word2 <mm:ss.xx>word3',
    'Rules:',
    '- Use exact decimal timestamps (hundredths of a second) matching when each word begins to be sung.',
    '- Keep the original language and script (Arabic, Turkish, English, etc.). Do NOT translate.',
    '- Do NOT include intro/outro notes, markdown code fences, or commentary — ONLY LRC lines.',
    '- Skip pure instrumental sections without singing.',
  ].join('\n');
}

function normalizeEnhancedLrcOutput(raw: string): string {
  const cleaned = (raw || '')
    .replace(/^```(?:lrc|text|markdown)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const out: string[] = [];
  for (const lineRaw of cleaned.split(/\r?\n/)) {
    const line = lineRaw.trim();
    if (!line) continue;
    const m = /^\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]\s*(.+)$/.exec(line);
    if (!m) continue;
    const baseSec = Number(m[1]) * 60 + Number(m[2]);
    const rest = m[3].trim();
    if (!rest) continue;
    if (/<(\d{1,2}):(\d{2}(?:\.\d+)?)>/.test(rest)) {
      out.push(`[${fmtLrcTs(baseSec)}] ${rest}`);
    } else {
      out.push(`[${fmtLrcTs(baseSec)}] ${rest}`);
    }
  }
  return out.join('\n');
}

/**
 * Transcribes the actual sung audio into word-level Enhanced LRC using the user's Gemini API key.
 */
const GEMINI_LYRICS_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    lines: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          s: { type: 'INTEGER' },
          e: { type: 'INTEGER' },
          t: { type: 'STRING' },
          w: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                w: { type: 'STRING' },
                s: { type: 'INTEGER' },
                e: { type: 'INTEGER' },
              },
              required: ['w', 's', 'e'],
            },
          },
        },
        required: ['s', 'e', 't', 'w'],
      },
    },
  },
  required: ['lines'],
};

function fmtLrcMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const cs = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

interface StructuredWord {
  w: string;
  s: number;
  e: number;
}

interface StructuredLine {
  s: number;
  e: number;
  t: string;
  w: StructuredWord[];
}

function recoverTruncatedGeminiLines(rawText: string): StructuredLine[] {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed?.lines)) {
      return parsed.lines;
    }
  } catch {}

  // Salvage individual complete {...} line objects even if response hit MAX_TOKENS
  const salvaged: StructuredLine[] = [];
  const startIdx = cleaned.indexOf('[');
  const slice = startIdx >= 0 ? cleaned.slice(startIdx) : cleaned;
  let depth = 0;
  let objStart = -1;
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart >= 0) {
        const candidate = slice.slice(objStart, i + 1);
        objStart = -1;
        try {
          const obj = JSON.parse(candidate);
          if (obj && typeof obj.t === 'string' && Number.isFinite(Number(obj.s))) {
            salvaged.push(obj as StructuredLine);
          }
        } catch {}
      }
    }
  }
  return salvaged;
}

function structuredLinesToEnhancedLrc(rawLines: StructuredLine[], durationSec?: number): string {
  if (!Array.isArray(rawLines) || rawLines.length === 0) return '';
  let maxVal = 0;
  for (const ln of rawLines) {
    const s = Number(ln?.s || 0);
    const e = Number(ln?.e || 0);
    if (s > maxVal) maxVal = s;
    if (e > maxVal) maxVal = e;
  }
  // Auto-detect seconds vs milliseconds
  const looksLikeSeconds =
    maxVal > 0 && maxVal <= Math.max(600, (durationSec || 0) * 1.5) && maxVal < 1200;
  const scale = looksLikeSeconds ? 1000 : 1;

  const outLines: string[] = [];
  for (const ln of rawLines) {
    const text = String(ln?.t || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const sMs = Math.max(0, Math.round(Number(ln?.s || 0) * scale));
    const rawEMs = Math.round(Number(ln?.e || 0) * scale);
    const eMs = Math.max(sMs + 250, rawEMs > 0 ? rawEMs : sMs + 3000);

    const rawWords = Array.isArray(ln?.w) ? ln.w : [];
    const validWords = rawWords
      .map((w) => ({
        w: String(w?.w || '').trim(),
        s: Math.max(0, Math.round(Number(w?.s || 0) * scale)),
        e: Math.max(0, Math.round(Number(w?.e || 0) * scale)),
      }))
      .filter((w) => w.w.length > 0);

    if (validWords.length >= 2) {
      const enhancedBody = validWords
        .map((w) => `<${fmtLrcMs(w.s)}>${w.w}`)
        .join(' ');
      outLines.push(`[${fmtLrcMs(sMs)}]${enhancedBody}`);
    } else {
      const tokens = text.split(/\s+/).filter(Boolean);
      if (tokens.length >= 2) {
        const step = Math.max(80, Math.floor((eMs - sMs) / tokens.length));
        const enhancedBody = tokens
          .map((tok, idx) => `<${fmtLrcMs(sMs + idx * step)}>${tok}`)
          .join(' ');
        outLines.push(`[${fmtLrcMs(sMs)}]${enhancedBody}`);
      } else {
        outLines.push(`[${fmtLrcMs(sMs)}]${text}`);
      }
    }
  }
  return outLines.join('\n');
}

function normalizeGeminiResourcePath(fileName: string): string {
  const clean = (fileName || '').trim().replace(/^\/+/, '');
  return clean.startsWith('files/') ? clean : `files/${clean}`;
}

async function deleteGeminiFileQuietly(fileName: string, apiKey: string): Promise<void> {
  if (!fileName || !apiKey) return;
  try {
    const resourcePath = normalizeGeminiResourcePath(fileName);
    await fetch(`https://generativelanguage.googleapis.com/v1beta/${resourcePath}`, {
      method: 'DELETE',
      headers: { 'x-goog-api-key': apiKey },
    });
  } catch {}
}

async function pollGeminiFileActive(fileName: string, apiKey: string): Promise<{ ok: boolean; error?: string }> {
  const resourcePath = normalizeGeminiResourcePath(fileName);
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${resourcePath}`, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
      });
      const data: any = await res.json().catch(() => ({}));
      const state = String(data?.state || '').toUpperCase();
      if (state === 'ACTIVE') return { ok: true };
      if (state === 'FAILED') {
        return { ok: false, error: data?.error?.message || 'Gemini file processing failed' };
      }
    } catch {}
    await new Promise<void>((r) => setTimeout(() => r(), 1500));
  }
  return { ok: false, error: 'Timed out waiting for Gemini audio processing' };
}

/**
 * Transcribes verbatim sung lyrics with word-level timestamps using Gemini API.
 * Uses zero-RAM disk-streaming native upload (IDOTAModule.uploadFileToGemini) when `localPath`
 * is provided, with strict temp-file cleanup guard and truncated JSON recovery.
 */
export async function transcribeTrackLyricsWithGemini(opts: {
  title: string;
  artist?: string;
  youtubeVideoId?: string;
  localPath?: string;
  isTempFile?: boolean;
  durationSec?: number;
  apiKey?: string;
  model?: string;
  onProgress?: (status: string) => void;
}): Promise<GeminiTranscribeResult> {
  const cleanKey = (opts.apiKey || (await loadGeminiApiKey())).trim();
  if (!cleanKey) {
    return { ok: false, errorCode: 'no_key', error: 'Missing Gemini API key' };
  }

  const localPath = (opts.localPath || '').trim();
  const isTempFile = Boolean(opts.isTempFile);
  const ytId = (opts.youtubeVideoId || '').trim();

  if (localPath && /\.m3u8(\?|$)/i.test(localPath)) {
    return {
      ok: false,
      errorCode: 'no_audio',
      error: 'HLS (.m3u8) playlist cannot be transcribed directly. Please download the song offline first.',
    };
  }

  const prompt = [
    `Verbatim audio transcription for "${opts.title || 'Unknown'}"${opts.artist ? ` by ${opts.artist}` : ''}.`,
    'Transcribe EVERY word actually sung in its original language from the first second to the very last second.',
    'Include ALL repeated choruses, verses, hooks, and ad-libs exactly as sung — NEVER summarize or skip repeats.',
    'Return strict JSON matching the schema with millisecond integer timestamps: line start `s`, line end `e`, full line text `t`, and word array `w` where each item has `{ w, s, e }`.',
    'Ensure `e >= s` and word timestamps match exact vocal onset and offset.',
  ].join('\n');

  const modelCandidates = Array.from(
    new Set(['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'].filter(Boolean)),
  );

  let uploadedFileName = '';
  let fileDataPart: { fileData: { fileUri: string; mimeType: string } } | null = null;

  try {
    if (localPath) {
      opts.onProgress?.('uploading');
      const uploadRes = await uploadFileToGeminiNative(
        localPath,
        cleanKey,
        '',
        (opts.title || 'audio').slice(0, 64),
      );
      uploadedFileName = uploadRes.fileName || '';
      if (String(uploadRes.state || '').toUpperCase() !== 'ACTIVE' && uploadedFileName) {
        const poll = await pollGeminiFileActive(uploadedFileName, cleanKey);
        if (!poll.ok) {
          return { ok: false, errorCode: 'api_error', error: poll.error || 'File processing failed' };
        }
      }
      fileDataPart = {
        fileData: {
          fileUri: uploadRes.fileUri,
          mimeType: uploadRes.mimeType || 'audio/mp4',
        },
      };
    } else if (ytId) {
      fileDataPart = {
        fileData: {
          fileUri: `https://www.youtube.com/watch?v=${ytId}`,
          mimeType: 'video/mp4',
        },
      };
    } else {
      return {
        ok: false,
        errorCode: 'no_audio',
        error: 'No audio file or YouTube video ID available for transcription',
      };
    }

    opts.onProgress?.('transcribing');
    let lastErr = 'Transcription failed';
    for (const model of modelCandidates) {
      for (const useThinkingBudget of [true, false]) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 240000);
        try {
          const genConfig: Record<string, any> = {
            responseMimeType: 'application/json',
            responseSchema: GEMINI_LYRICS_RESPONSE_SCHEMA,
            maxOutputTokens: 65536,
            temperature: 0.1,
          };
          if (useThinkingBudget) {
            genConfig.thinkingConfig = { thinkingBudget: 0 };
          }
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': cleanKey,
            },
            signal: ctrl.signal,
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [fileDataPart, { text: prompt }],
                },
              ],
              generationConfig: genConfig,
            }),
          });
          clearTimeout(timer);
          const data: any = await res.json().catch(() => ({}));
          if (!res.ok) {
            const msg = String(data?.error?.message || `HTTP ${res.status}`);
            lastErr = msg;
            if (res.status === 400 && useThinkingBudget && /thinking/i.test(msg)) {
              continue; // Retry same model without thinkingConfig
            }
            if (res.status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(msg)) {
              return { ok: false, errorCode: 'quota', error: msg, modelUsed: model };
            }
            if (res.status === 404) {
              break; // Fallback to next model ONLY on 404
            }
            return { ok: false, errorCode: 'api_error', error: msg, modelUsed: model };
          }
          const parts: any[] = Array.isArray(data?.candidates?.[0]?.content?.parts)
            ? data.candidates[0].content.parts
            : [];
          const rawText = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim();
          const recoveredLines = recoverTruncatedGeminiLines(rawText);
          const structuredLrc = structuredLinesToEnhancedLrc(recoveredLines, opts.durationSec);
          if (structuredLrc && structuredLrc.split('\n').length >= 1) {
            return { ok: true, lrc: structuredLrc, modelUsed: model };
          }
          const fallbackLrc = normalizeEnhancedLrcOutput(rawText);
          if (fallbackLrc && fallbackLrc.split('\n').length >= 2) {
            return { ok: true, lrc: fallbackLrc, modelUsed: model };
          }
          lastErr = 'Gemini returned no timestamped lyrics';
          break;
        } catch (e: any) {
          clearTimeout(timer);
          lastErr = e?.name === 'AbortError' ? 'Transcription timed out (240s)' : (e?.message || 'Network error during transcription');
          break;
        }
      }
    }
    return { ok: false, errorCode: 'api_error', error: lastErr };
  } finally {
    if (uploadedFileName) {
      await deleteGeminiFileQuietly(uploadedFileName, cleanKey);
    }
    // STRICT GUARD: ONLY delete temporary Gemini files; NEVER touch offline user files!
    if (isTempFile === true && localPath.includes('gemini_lyrics_tmp_')) {
      try {
        await NativeFileSystem?.deleteFile?.(localPath.replace(/^file:\/\//i, ''));
      } catch {}
    }
  }
}

