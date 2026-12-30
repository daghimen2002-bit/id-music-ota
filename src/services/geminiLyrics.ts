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
  try {
    const v = FastKV.getString(AUTOSYNC_STORAGE_KEY);
    return v !== '0';
  } catch {
    return true;
  }
}

export function setAutoSyncEnabled(enabled: boolean): void {
  try {
    FastKV.set(AUTOSYNC_STORAGE_KEY, enabled ? '1' : '0');
  } catch {}
}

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
