import { FastKV, NativeKeychain } from './nativeV3';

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
 * Supports YouTube URLs directly (fast JSON request) and falls back cleanly with clear error messages.
 */
export async function transcribeTrackLyricsWithGemini(opts: {
  title: string;
  artist?: string;
  youtubeVideoId?: string;
  durationSec?: number;
  apiKey?: string;
  model?: string;
}): Promise<GeminiTranscribeResult> {
  const cleanKey = (opts.apiKey || (await loadGeminiApiKey())).trim();
  if (!cleanKey) {
    return { ok: false, errorCode: 'no_key', error: 'Missing Gemini API key' };
  }
  const ytId = (opts.youtubeVideoId || '').trim();
  if (!ytId) {
    return {
      ok: false,
      errorCode: 'no_audio',
      error: 'No YouTube audio stream URL available for direct transcription',
    };
  }

  const saved = (opts.model || getSavedGeminiModel() || DEFAULT_GEMINI_MODEL)
    .trim()
    .replace(/^models\//i, '');
  const candidates = Array.from(
    new Set([saved, 'gemini-2.5-flash', 'gemini-2.5-flash-lite', DEFAULT_GEMINI_MODEL].filter(Boolean)),
  );
  const prompt = buildVerbatimTranscribePrompt(opts.title || 'Unknown', opts.artist || '', opts.durationSec || 0);
  const ytUrl = `https://www.youtube.com/watch?v=${ytId}`;

  let lastErr = 'Transcription failed';
  for (const model of candidates) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { fileData: { fileUri: ytUrl, mimeType: 'video/mp4' } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: { temperature: 0.0 },
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = String(data?.error?.message || `HTTP ${res.status}`);
        lastErr = msg;
        if (res.status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(msg)) {
          return { ok: false, errorCode: 'quota', error: msg, modelUsed: model };
        }
        continue;
      }
      const parts: any[] = Array.isArray(data?.candidates?.[0]?.content?.parts)
        ? data.candidates[0].content.parts
        : [];
      const rawText = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim();
      const lrc = normalizeEnhancedLrcOutput(rawText);
      if (lrc && lrc.split('\n').length >= 2) {
        return { ok: true, lrc, modelUsed: model };
      }
      lastErr = 'Gemini returned no timestamped lyrics';
    } catch (e: any) {
      lastErr = e?.message || 'Network error during transcription';
    }
  }
  return { ok: false, errorCode: 'api_error', error: lastErr };
}

