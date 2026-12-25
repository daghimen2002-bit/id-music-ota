import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { API_BASE_URL } from '../config/fetcherConfig';
import { NativeStorage } from '../services/native';
import { cleanTrackTitle, fmtTime, type Track } from '../types';
import { Artwork } from './Artwork';

export interface ExtractFormat {
  id: string;
  ext: string;
  quality: string;
  download_url: string;
  filesize?: number;
}

export interface ExtractResponse {
  title: string;
  thumbnail?: string;
  formats: ExtractFormat[];
}

export interface ActiveDownloadMeta {
  id: string;
  title: string;
  ext: string;
  quality: string;
  thumbnail?: string;
}

interface Props {
  offlineTracks: Track[];
  dlProgress: Record<string, number>;
  activeDownloadsMeta: Record<string, ActiveDownloadMeta>;
  accent: string;
  cardBg: string;
  borderColor: string;
  isRTL: boolean;
  onStartDownload: (track: Track, url: string, ext: string, meta: ActiveDownloadMeta) => void;
  onCancelDownload: (id: string) => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onRenameTrack: (id: string, newTitle: string) => void;
  onDeleteTrack: (track: Track) => void;
}

const API_OVERRIDE_KEY = 'idmusic_fetcher_api_base_v1';
const AUDIO_EXTS = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'weba']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'm4v']);

function normalizeBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isPlaceholderBase(base: string): boolean {
  return !base || base.includes('YOUR_API_BASE_URL');
}

function formatSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const MediaFetcherSection: React.FC<Props> = ({
  offlineTracks,
  dlProgress,
  activeDownloadsMeta,
  accent,
  cardBg,
  borderColor,
  isRTL,
  onStartDownload,
  onCancelDownload,
  onPlayTrack,
  onRenameTrack,
  onDeleteTrack,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractResponse | null>(null);
  const [showQualitySheet, setShowQualitySheet] = useState(false);

  // Optional runtime override for API_BASE_URL stored locally (OTA-safe, zero native deps)
  const [apiBase, setApiBase] = useState(API_BASE_URL);
  const [apiDraft, setApiDraft] = useState(API_BASE_URL);
  const [showApiConfig, setShowApiConfig] = useState(false);

  // Rename modal state
  const [renameTarget, setRenameTarget] = useState<Track | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    (async () => {
      const saved = await NativeStorage.getItem(API_OVERRIDE_KEY);
      if (saved && saved.trim()) {
        setApiBase(normalizeBase(saved));
        setApiDraft(normalizeBase(saved));
      }
    })();
  }, []);

  const handleSaveApiBase = async () => {
    const clean = normalizeBase(apiDraft);
    if (clean && !/^https?:\/\//i.test(clean)) {
      Alert.alert('iD Music', isRTL ? 'يجب أن يبدأ الرابط بـ https:// أو http://' : 'Base URL must start with https:// or http://');
      return;
    }
    const next = clean || API_BASE_URL;
    setApiBase(next);
    await NativeStorage.setItem(API_OVERRIDE_KEY, clean);
    setShowApiConfig(false);
    setFetchError(null);
  };

  const handleFetch = async () => {
    const target = urlInput.trim();
    if (!target || !/^https?:\/\//i.test(target)) {
      setFetchError(isRTL ? 'أدخل رابطاً صالحاً يبدأ بـ https://' : 'Enter a valid URL starting with https://');
      return;
    }
    const base = normalizeBase(apiBase);
    if (isPlaceholderBase(base)) {
      setShowApiConfig(true);
      setFetchError(
        isRTL
          ? 'قم بضبط API_BASE_URL أولاً في خانة الخادم أعلاه ثم أعد المحاولة.'
          : 'Configure API_BASE_URL first in the server field above, then try again.',
      );
      return;
    }

    setFetching(true);
    setFetchError(null);
    setExtracted(null);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(`${base}/extract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ url: target }),
        signal: ctrl.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = json?.error || json?.message || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      if (!json || !Array.isArray(json.formats) || json.formats.length === 0) {
        throw new Error(isRTL ? 'لم يتم العثور على صيغ قابلة للتنزيل.' : 'No downloadable formats returned.');
      }
      const validFormats: ExtractFormat[] = json.formats
        .filter((f: any) => f && typeof f.download_url === 'string' && f.download_url.trim().length > 0)
        .map((f: any, idx: number) => ({
          id: String(f.id ?? `fmt-${idx}`),
          ext: String(f.ext || 'mp3').toLowerCase().replace(/^\./, ''),
          quality: String(f.quality || f.ext || 'Standard'),
          download_url: String(f.download_url).trim(),
          filesize: typeof f.filesize === 'number' ? f.filesize : undefined,
        }));
      if (validFormats.length === 0) {
        throw new Error(isRTL ? 'الاستجابة لا تحتوي على روابط تنزيل صالحة.' : 'No valid download_url entries found.');
      }
      setExtracted({
        title: String(json.title || 'Media'),
        thumbnail: typeof json.thumbnail === 'string' ? json.thumbnail : undefined,
        formats: validFormats,
      });
      setShowQualitySheet(true);
    } catch (e: any) {
      setFetchError(e?.name === 'AbortError'
        ? (isRTL ? 'انتهت مهلة الاتصال بالخادم.' : 'Request timed out.')
        : String(e?.message || 'Fetch error'));
    } finally {
      clearTimeout(timer);
      setFetching(false);
    }
  };

  const { audioFormats, videoFormats } = useMemo(() => {
    const audio: ExtractFormat[] = [];
    const video: ExtractFormat[] = [];
    for (const f of extracted?.formats || []) {
      const ext = f.ext.toLowerCase();
      if (AUDIO_EXTS.has(ext) && !video.some((v) => v.id === f.id)) {
        audio.push(f);
      } else if (VIDEO_EXTS.has(ext)) {
        video.push(f);
      } else if (f.quality.toLowerCase().includes('kbps') || f.quality.toLowerCase().includes('audio')) {
        audio.push(f);
      } else {
        video.push(f);
      }
    }
    return { audioFormats: audio, videoFormats: video };
  }, [extracted]);

  const handleSelectFormat = (fmt: ExtractFormat) => {
    if (!extracted) return;
    const dlId = `fetch-${Date.now()}-${fmt.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const ext = fmt.ext || 'mp3';
    const track: Track = {
      id: dlId,
      title: cleanTrackTitle(extracted.title),
      artist: isRTL ? `ملف محلي (${ext.toUpperCase()})` : `Downloaded (${ext.toUpperCase()})`,
      album: isRTL ? 'ملفاتي' : 'My Files',
      duration: 0,
      genre: VIDEO_EXTS.has(ext) ? 'Video' : 'Audio',
      artworkURL: extracted.thumbnail,
      downloadURL: fmt.download_url,
      isDownloadable: true,
      source: 'local',
      notes: `${fmt.quality} • ${ext.toUpperCase()}`,
    };
    setShowQualitySheet(false);
    onStartDownload(track, fmt.download_url, ext, {
      id: dlId,
      title: track.title,
      ext,
      quality: fmt.quality,
      thumbnail: extracted.thumbnail,
    });
  };

  const activeIds = Object.keys(dlProgress);

  const confirmDelete = (track: Track) => {
    Alert.alert(
      isRTL ? 'حذف الملف' : 'Delete File',
      isRTL
        ? `هل تريد حذف «${cleanTrackTitle(track.title)}» من الجهاز؟`
        : `Delete "${cleanTrackTitle(track.title)}" from local storage?`,
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: isRTL ? 'حذف' : 'Delete',
          style: 'destructive',
          onPress: () => onDeleteTrack(track),
        },
      ],
    );
  };

  return (
    <View style={styles.wrap}>
      {/* 1. URL Input & Format Fetcher */}
      <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
        <View style={[styles.cardHeader, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL ? 'جلب الصيغ والتنزيل من رابط' : 'URL Format Fetcher'}
          </Text>
          <TouchableOpacity onPress={() => setShowApiConfig((v) => !v)} style={styles.cfgToggle}>
            <Text style={{ color: accent, fontSize: 12, fontWeight: '700' }}>
              {showApiConfig ? (isRTL ? 'إخفاء الخادم' : 'Hide API') : (isRTL ? 'الخادم' : 'API URL')}
            </Text>
          </TouchableOpacity>
        </View>

        {showApiConfig && (
          <View style={styles.apiBox}>
            <Text style={[styles.hint, { textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL
                ? 'عنوان الخادم (يُرسل إليه POST /extract)'
                : 'Configurable server base URL (receives POST /extract)'}
            </Text>
            <View style={[styles.inputRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <TextInput
                value={apiDraft}
                onChangeText={setApiDraft}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://your-api.example.com"
                placeholderTextColor="#666"
                style={[styles.input, { flex: 1, textAlign: 'left' }]}
              />
              <TouchableOpacity onPress={handleSaveApiBase} style={[styles.btn, { backgroundColor: accent }]}>
                <Text style={styles.btnTxt}>{isRTL ? 'حفظ' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <View style={[styles.inputRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TextInput
            value={urlInput}
            onChangeText={(t) => {
              setUrlInput(t);
              if (fetchError) setFetchError(null);
            }}
            onSubmitEditing={handleFetch}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            placeholder={isRTL ? 'الصق الرابط هنا (https://...)' : 'Paste media URL (https://...)'}
            placeholderTextColor="#71717A"
            style={[styles.input, { flex: 1, textAlign: 'left' }]}
          />
          <TouchableOpacity
            disabled={fetching}
            onPress={handleFetch}
            style={[styles.btn, { backgroundColor: accent, opacity: fetching ? 0.65 : 1 }]}>
            {fetching ? (
              <ActivityIndicator color="#FFF" size="small" />
            ) : (
              <Text style={styles.btnTxt}>{isRTL ? 'جلب' : 'Fetch'}</Text>
            )}
          </TouchableOpacity>
        </View>

        {fetchError && (
          <Text style={[styles.errorTxt, { textAlign: isRTL ? 'right' : 'left' }]}>{fetchError}</Text>
        )}

        {extracted && !showQualitySheet && (
          <TouchableOpacity
            onPress={() => setShowQualitySheet(true)}
            style={[styles.lastResult, { borderColor }]}>
            <Text numberOfLines={1} style={styles.lastResultTxt}>
              {isRTL ? `عرض الصيغ (${extracted.formats.length}): ${extracted.title}` : `Show Formats (${extracted.formats.length}): ${extracted.title}`}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 3. Active Download Manager (Live Progress Bars) */}
      {activeIds.length > 0 && (
        <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
          <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL ? `التنزيلات الجارية (${activeIds.length})` : `Active Downloads (${activeIds.length})`}
          </Text>
          {activeIds.map((id) => {
            const p = Math.min(1, Math.max(0, dlProgress[id] || 0));
            const meta = activeDownloadsMeta[id];
            return (
              <View key={id} style={styles.dlItem}>
                <View style={[styles.dlTop, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                    <Text numberOfLines={1} style={styles.dlTitle}>
                      {meta?.title || id}
                    </Text>
                    <Text style={styles.dlMeta}>
                      {meta ? `${meta.ext.toUpperCase()} · ${meta.quality}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.dlPct, { color: accent }]}>{Math.round(p * 100)}%</Text>
                  <TouchableOpacity onPress={() => onCancelDownload(id)} style={styles.smallAction}>
                    <Text style={{ color: '#FF453A', fontSize: 13, fontWeight: '800' }}>✕</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${Math.max(4, p * 100)}%`, backgroundColor: accent }]} />
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* 4. Offline 'My Files' List */}
      <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
        <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
          {isRTL ? `ملفاتي بدون إنترنت (${offlineTracks.length})` : `My Files (${offlineTracks.length})`}
        </Text>
        {offlineTracks.length === 0 ? (
          <Text style={[styles.emptyTxt, { textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL
              ? 'لا توجد ملفات منزّلة بعد. استخدم شريط الجلب أعلاه أو زر التنزيل لحفظ المقاطع وتشغيلها بدون إنترنت.'
              : 'No downloaded files yet. Use the fetcher above or download tracks to play them offline.'}
          </Text>
        ) : (
          offlineTracks.map((t) => (
            <View key={t.id} style={[styles.fileRow, { borderTopColor: borderColor, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => onPlayTrack(t, offlineTracks)}
                style={[styles.fileMain, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <Artwork uri={t.artworkURL} size={46} radius={8} accent={accent} iconSize={18} />
                <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                  <Text numberOfLines={1} style={[styles.fileTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                    {cleanTrackTitle(t.title)}
                  </Text>
                  <Text numberOfLines={1} style={styles.fileSub}>
                    {t.artist}
                    {t.duration > 0 ? ` · ${fmtTime(t.duration)}` : ''}
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setRenameTarget(t);
                  setRenameDraft(cleanTrackTitle(t.title));
                }}
                style={styles.smallAction}>
                <Text style={{ color: '#DDD', fontSize: 15 }}>✎</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => confirmDelete(t)} style={styles.smallAction}>
                <Text style={{ color: '#FF453A', fontSize: 15 }}>🗑</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      {/* 2. Quality Picker Sheet (Modal grouped by Audio & Video) */}
      <Modal
        visible={showQualitySheet}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowQualitySheet(false)}>
        <View style={styles.sheetRoot}>
          <View style={[styles.sheetHeader, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <Text style={styles.sheetTitle}>{isRTL ? 'اختيار الجودة والصيغة' : 'Choose Format & Quality'}</Text>
            <TouchableOpacity onPress={() => setShowQualitySheet(false)}>
              <Text style={{ color: accent, fontWeight: '700', fontSize: 15 }}>{isRTL ? 'إغلاق' : 'Close'}</Text>
            </TouchableOpacity>
          </View>

          {extracted && (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
              <View style={[styles.previewRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                {extracted.thumbnail ? (
                  <Image source={{ uri: extracted.thumbnail }} style={styles.previewThumb} resizeMode="cover" />
                ) : (
                  <Artwork uri={undefined} size={68} radius={10} accent={accent} iconSize={26} />
                )}
                <Text numberOfLines={2} style={[styles.previewTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                  {extracted.title}
                </Text>
              </View>

              {audioFormats.length > 0 && (
                <View style={styles.group}>
                  <Text style={[styles.groupTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                    {isRTL ? 'الصوت (Audio — MP3 / M4A)' : 'Audio (MP3 / M4A)'}
                  </Text>
                  {audioFormats.map((f) => (
                    <TouchableOpacity
                      key={`aud-${f.id}`}
                      onPress={() => handleSelectFormat(f)}
                      style={[styles.fmtRow, { backgroundColor: cardBg, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <View style={[styles.fmtBadge, { backgroundColor: accent + '33' }]}>
                        <Text style={[styles.fmtBadgeTxt, { color: accent }]}>{f.ext.toUpperCase()}</Text>
                      </View>
                      <Text style={[styles.fmtQuality, { textAlign: isRTL ? 'right' : 'left' }]}>{f.quality}</Text>
                      {f.filesize ? <Text style={styles.fmtSize}>{formatSize(f.filesize)}</Text> : null}
                      <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 16 }}>↓</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {videoFormats.length > 0 && (
                <View style={styles.group}>
                  <Text style={[styles.groupTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                    {isRTL ? 'الفيديو (Video — MP4)' : 'Video (MP4 Qualities)'}
                  </Text>
                  {videoFormats.map((f) => (
                    <TouchableOpacity
                      key={`vid-${f.id}`}
                      onPress={() => handleSelectFormat(f)}
                      style={[styles.fmtRow, { backgroundColor: cardBg, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <View style={[styles.fmtBadge, { backgroundColor: '#0A84FF33' }]}>
                        <Text style={[styles.fmtBadgeTxt, { color: '#0A84FF' }]}>{f.ext.toUpperCase()}</Text>
                      </View>
                      <Text style={[styles.fmtQuality, { textAlign: isRTL ? 'right' : 'left' }]}>{f.quality}</Text>
                      {f.filesize ? <Text style={styles.fmtSize}>{formatSize(f.filesize)}</Text> : null}
                      <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 16 }}>↓</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          )}
        </View>
      </Modal>

      {/* Rename Modal */}
      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}>
        <View style={styles.overlayBg}>
          <View style={[styles.renameBox, { backgroundColor: cardBg }]}>
            <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'إعادة تسمية الملف' : 'Rename File'}
            </Text>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              autoFocus
              style={[styles.input, { textAlign: isRTL ? 'right' : 'left' }]}
              placeholder={isRTL ? 'الاسم الجديد' : 'New title'}
              placeholderTextColor="#777"
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setRenameTarget(null)}
                style={[styles.btn, { flex: 1, backgroundColor: '#2C2C34' }]}>
                <Text style={styles.btnTxt}>{isRTL ? 'إلغاء' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const n = renameDraft.trim();
                  if (renameTarget && n) {
                    onRenameTrack(renameTarget.id, n);
                  }
                  setRenameTarget(null);
                }}
                style={[styles.btn, { flex: 1, backgroundColor: accent }]}>
                <Text style={styles.btnTxt}>{isRTL ? 'حفظ' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, gap: 14, paddingTop: 4 },
  card: { borderRadius: 16, padding: 14, gap: 10, borderWidth: 1 },
  cardHeader: { alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  cfgToggle: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)' },
  apiBox: { gap: 6, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  hint: { color: '#999', fontSize: 12 },
  inputRow: { gap: 8, alignItems: 'center' },
  input: { backgroundColor: '#25252D', color: '#FFFFFF', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
  btn: { paddingHorizontal: 16, paddingVertical: 11, borderRadius: 12, alignItems: 'center', justifyContent: 'center', minWidth: 72 },
  btnTxt: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  errorTxt: { color: '#FF6B81', fontSize: 12.5, lineHeight: 18 },
  lastResult: { padding: 10, borderRadius: 10, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.05)' },
  lastResultTxt: { color: '#FFFFFFDD', fontSize: 13, fontWeight: '600' },
  dlItem: { gap: 6, paddingVertical: 4 },
  dlTop: { alignItems: 'center', gap: 8 },
  dlTitle: { color: '#FFF', fontSize: 13.5, fontWeight: '700' },
  dlMeta: { color: '#999', fontSize: 11.5 },
  dlPct: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  emptyTxt: { color: '#8E8E98', fontSize: 13, lineHeight: 19 },
  fileRow: { alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: 1 },
  fileMain: { flex: 1, alignItems: 'center', gap: 10 },
  fileTitle: { color: '#FFF', fontSize: 14.5, fontWeight: '700' },
  fileSub: { color: '#9A9AA6', fontSize: 12, marginTop: 1 },
  smallAction: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  sheetRoot: { flex: 1, backgroundColor: '#0E0E13' },
  sheetHeader: { alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: '#22222A' },
  sheetTitle: { color: '#FFF', fontSize: 18, fontWeight: '800' },
  previewRow: { alignItems: 'center', gap: 12 },
  previewThumb: { width: 68, height: 68, borderRadius: 10, backgroundColor: '#1C1C22' },
  previewTitle: { flex: 1, color: '#FFF', fontSize: 15.5, fontWeight: '700', lineHeight: 22 },
  group: { gap: 8 },
  groupTitle: { color: '#BBBBCC', fontSize: 13.5, fontWeight: '700', marginBottom: 2 },
  fmtRow: { alignItems: 'center', gap: 10, padding: 13, borderRadius: 12 },
  fmtBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  fmtBadgeTxt: { fontSize: 11.5, fontWeight: '800' },
  fmtQuality: { flex: 1, color: '#FFF', fontSize: 14.5, fontWeight: '700' },
  fmtSize: { color: '#999', fontSize: 12 },
  overlayBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: 24 },
  renameBox: { borderRadius: 18, padding: 18, gap: 12 },
});
