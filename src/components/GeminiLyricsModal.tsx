import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { cleanTrackTitle, type Track } from '../types';
import { getContrastTextColor, useAppTheme } from '../theme/ThemeContext';
import { NativeBrowser } from '../services/native';
import {
  getSavedGeminiModel,
  loadGeminiApiKey,
  searchLyricsWithGemini,
  type GeminiLyricsSearchResult,
} from '../services/geminiLyrics';
import { LiquidGlassLayer } from './LiquidGlass';
import { ExternalLinkSvgIcon, GlobeSvgIcon, SparklesSvgIcon } from './SettingsIcons';
import { triggerTapHaptic } from '../utils/tapHaptics';

interface Props {
  visible: boolean;
  track: Track | null;
  isRTL: boolean;
  onClose: () => void;
  onUseLyrics: (lyrics: string) => void;
  onOpenSettings: () => void;
}

export const GeminiLyricsModal: React.FC<Props> = ({
  visible,
  track,
  isRTL,
  onClose,
  onUseLyrics,
  onOpenSettings,
}) => {
  const { colors, isDark, accentColor } = useAppTheme();
  const [apiKey, setApiKey] = useState<string>('');
  const [checkingKey, setCheckingKey] = useState(true);
  const [query, setQuery] = useState('');
  const [arabicWebPrefix, setArabicWebPrefix] = useState(false);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<GeminiLyricsSearchResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const rowDir = isRTL ? ('row-reverse' as const) : ('row' as const);
  const txtAlign = isRTL ? ('right' as const) : ('left' as const);
  const groupBg = isDark ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.62)';
  const dividerColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
  const subtleBorder = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.07)';
  const chipBg = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)';
  const activeModel = getSavedGeminiModel();

  useEffect(() => {
    if (!visible) return;
    setCopied(false);
    setPasteNotice(null);
    setResult(null);
    const title = track?.title ? cleanTrackTitle(track.title) : '';
    const artist = (track?.artist || '').trim();
    const initialQuery =
      title && artist && !/^(unknown|offline|local|unknown artist)$/i.test(artist)
        ? `${title} - ${artist}`
        : title || artist;
    setQuery(initialQuery);
    setArabicWebPrefix(/[\u0600-\u06FF]/.test(initialQuery));
    setCheckingKey(true);
    loadGeminiApiKey()
      .then((k) => setApiKey(k))
      .catch(() => setApiKey(''))
      .finally(() => setCheckingKey(false));
  }, [visible, track?.id, track?.title, track?.artist]);

  const handleSearch = async (useGrounding = true) => {
    const q = query.trim();
    if (!q || !apiKey) return;
    Keyboard.dismiss();
    triggerTapHaptic();
    setCopied(false);
    setPasteNotice(null);
    setSearching(true);
    try {
      const res = await searchLyricsWithGemini({
        apiKey,
        model: activeModel || undefined,
        query: q,
        trackTitle: track?.title ? cleanTrackTitle(track.title) : undefined,
        trackArtist: track?.artist,
        useGrounding,
      });
      setResult(res);
    } finally {
      setSearching(false);
    }
  };

  const handleCopy = () => {
    if (!result?.lyrics) return;
    triggerTapHaptic();
    try {
      Clipboard.setString(result.lyrics);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handlePasteAndSave = async () => {
    triggerTapHaptic();
    setPasteNotice(null);
    try {
      const clip = (await Clipboard.getString())?.trim() || '';
      if (!clip) {
        setPasteNotice(
          isRTL
            ? 'الحافظة فارغة — انسخ الكلمات من صفحة الويب أولاً.'
            : 'Clipboard is empty — copy lyrics from the web page first.',
        );
        return;
      }
      onUseLyrics(clip);
      onClose();
    } catch {
      setPasteNotice(
        isRTL ? 'تعذّر قراءة الحافظة.' : 'Could not read clipboard.',
      );
    }
  };

  const openUrlInApp = (url: string) => {
    if (!url) return;
    triggerTapHaptic();
    try {
      if (NativeBrowser?.isAvailable && NativeBrowser?.openBrowser) {
        NativeBrowser.openBrowser(url);
        return;
      }
    } catch {}
    Linking.openURL(url).catch(() => {});
  };

  const handleSearchOnGoogleFree = () => {
    const q = query.trim();
    if (!q) return;
    const searchTerm = arabicWebPrefix ? `كلمات ${q}` : `${q} lyrics`;
    const url = `https://www.google.com/search?q=${encodeURIComponent(searchTerm)}`;
    openUrlInApp(url);
  };

  const statusMeta = (() => {
    if (!result) return null;
    if (result.matchStatus === 'EXACT MATCH') {
      return {
        label: isRTL ? 'مطابقة دقيقة' : 'Exact Match',
        color: isDark ? '#4ADE80' : '#16A34A',
        bg: isDark ? 'rgba(34,197,94,0.14)' : 'rgba(22,163,74,0.10)',
      };
    }
    if (result.matchStatus === 'NO MATCH') {
      return {
        label: isRTL ? 'لا توجد مطابقة' : 'No Match',
        color: isDark ? '#FF453A' : '#FF3B30',
        bg: isDark ? 'rgba(255,69,58,0.14)' : 'rgba(255,59,48,0.10)',
      };
    }
    return {
      label: isRTL ? 'تحقّق من المطابقة' : 'Verify Match',
      color: isDark ? '#FBBF24' : '#D97706',
      bg: isDark ? 'rgba(245,158,11,0.14)' : 'rgba(217,119,6,0.10)',
    };
  })();

  const btnTextContrast = getContrastTextColor(accentColor);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}>
        <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
        <TouchableOpacity activeOpacity={1} onPress={onClose} style={StyleSheet.absoluteFillObject} />
        <View
          style={[
            styles.sheet,
            {
              shadowOpacity: isDark ? 0.45 : 0.14,
            },
          ]}>
          <LiquidGlassLayer isDark={isDark} radius={24} variant="sheet" />

          {/* Header Bar */}
          <View style={[styles.header, { flexDirection: rowDir }]}>
            <View style={{ flexDirection: rowDir, alignItems: 'center', gap: 8, flex: 1 }}>
              <SparklesSvgIcon size={19} color={accentColor} />
              <Text
                numberOfLines={1}
                style={{
                  color: colors.text,
                  fontSize: 17,
                  fontWeight: '600',
                  letterSpacing: -0.3,
                }}>
                {isRTL ? 'البحث عن الكلمات' : 'Search Lyrics'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: chipBg,
              }}>
              <Text style={{ color: colors.textSecondary, fontSize: 13.5, fontWeight: '500' }}>
                {isRTL ? 'إغلاق' : 'Close'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Single-Line Search Input + Gemini Search */}
          <View style={{ flexDirection: rowDir, gap: 8, alignItems: 'center' }}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              multiline={false}
              numberOfLines={1}
              returnKeyType="search"
              onSubmitEditing={() => {
                if (apiKey) handleSearch(true);
                else handleSearchOnGoogleFree();
              }}
              placeholder={isRTL ? 'اسم الأغنية والفنان...' : 'Song title and artist...'}
              placeholderTextColor={colors.placeholder}
              style={{
                flex: 1,
                height: 42,
                borderRadius: 13,
                borderCurve: 'continuous',
                paddingHorizontal: 12,
                fontSize: 15,
                color: colors.text,
                backgroundColor: colors.inputBg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
                textAlign: txtAlign,
              }}
            />
            {apiKey ? (
              <TouchableOpacity
                disabled={searching || !query.trim()}
                activeOpacity={0.8}
                onPress={() => handleSearch(true)}
                style={{
                  height: 42,
                  paddingHorizontal: 16,
                  borderRadius: 13,
                  borderCurve: 'continuous',
                  backgroundColor: accentColor,
                  opacity: searching || !query.trim() ? 0.55 : 1,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                {searching ? (
                  <ActivityIndicator size="small" color={btnTextContrast} />
                ) : (
                  <Text style={{ color: btnTextContrast, fontSize: 14.5, fontWeight: '600' }}>
                    {isRTL ? 'بحث' : 'Search'}
                  </Text>
                )}
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Free Zero-Quota Web Search + Arabic Toggle + One-Tap Paste & Save */}
          <View style={{ flexDirection: rowDir, gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <TouchableOpacity
              disabled={!query.trim()}
              activeOpacity={0.78}
              onPress={handleSearchOnGoogleFree}
              style={{
                flex: 1,
                minWidth: 160,
                height: 38,
                paddingHorizontal: 12,
                borderRadius: 12,
                borderCurve: 'continuous',
                backgroundColor: chipBg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: subtleBorder,
                flexDirection: rowDir,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                opacity: query.trim() ? 1 : 0.5,
              }}>
              <GlobeSvgIcon size={16} color={colors.text} />
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>
                {isRTL ? 'بحث Google (مجاني)' : 'Search on Google (Free)'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.78}
              onPress={() => {
                triggerTapHaptic();
                setArabicWebPrefix((v) => !v);
              }}
              style={{
                height: 38,
                paddingHorizontal: 11,
                borderRadius: 12,
                borderCurve: 'continuous',
                backgroundColor: arabicWebPrefix ? accentColor + '1F' : chipBg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: arabicWebPrefix ? accentColor + '66' : subtleBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <Text style={{ color: arabicWebPrefix ? accentColor : colors.textSecondary, fontSize: 12.5, fontWeight: '600' }}>
                {arabicWebPrefix ? 'كلمات' : 'lyrics'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.78}
              onPress={handlePasteAndSave}
              style={{
                height: 38,
                paddingHorizontal: 12,
                borderRadius: 12,
                borderCurve: 'continuous',
                backgroundColor: chipBg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: subtleBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 13, fontWeight: '500' }}>
                {isRTL ? 'لصق وحفظ' : 'Paste & Save'}
              </Text>
            </TouchableOpacity>
          </View>

          {pasteNotice ? (
            <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: txtAlign }}>
              {pasteNotice}
            </Text>
          ) : null}

          {checkingKey ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={accentColor} />
            </View>
          ) : (
            <ScrollView
              style={styles.resultsScroll}
              contentContainerStyle={{ gap: 12, paddingBottom: 6 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              {!apiKey ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderCurve: 'continuous',
                    backgroundColor: groupBg,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: subtleBorder,
                    padding: 14,
                    gap: 10,
                  }}>
                  <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '600', textAlign: txtAlign }}>
                    {isRTL ? 'مفتاح Gemini API اختياري' : 'Gemini API Key (Optional)'}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 18, textAlign: txtAlign }}>
                    {isRTL
                      ? 'يمكنك استخدام «بحث Google (مجاني)» أعلاه فوراً بدون مفتاح، أو إضافة مفتاح Gemini API في الإعدادات.'
                      : 'Use “Search on Google (Free)” above with zero quota limits, or add your Gemini API key in Settings.'}
                  </Text>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => {
                      triggerTapHaptic();
                      onClose();
                      onOpenSettings();
                    }}
                    style={[styles.primaryBtn, { backgroundColor: accentColor }]}>
                    <Text style={{ color: btnTextContrast, fontSize: 14, fontWeight: '600' }}>
                      {isRTL ? 'الإعدادات ← AI Lyrics (Gemini)' : 'Open Settings → AI Lyrics (Gemini)'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {result && !result.ok && (
                <View
                  style={{
                    borderRadius: 16,
                    borderCurve: 'continuous',
                    padding: 14,
                    backgroundColor: isDark ? 'rgba(255,69,58,0.12)' : 'rgba(255,59,48,0.08)',
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: isDark ? 'rgba(255,69,58,0.26)' : 'rgba(255,59,48,0.18)',
                    gap: 8,
                  }}>
                  <Text style={{ color: isDark ? '#FF6961' : '#D70015', fontSize: 14, fontWeight: '600', textAlign: txtAlign }}>
                    {result.isQuotaError
                      ? (isRTL ? 'تجاوز حصة Gemini / بحث Google' : 'Gemini Quota / Grounding Limit')
                      : (isRTL ? 'تعذّر إتمام البحث' : 'Search Failed')}
                  </Text>
                  {result.isQuotaError ? (
                    <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18.5, textAlign: txtAlign }}>
                      {isRTL
                        ? 'غالباً تكون حصة Google Search Grounding على الباقة المجانية (0) أو الفوترة غير مفعّلة في مشروع AI Studio. يمكنك البحث مجاناً عبر Google أعلاه.'
                        : 'This usually means Free Tier quota is 0 for Google Search Grounding or Billing is disabled on your AI Studio project. Use “Search on Google (Free)” above with zero limits.'}
                    </Text>
                  ) : null}
                  <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17, textAlign: txtAlign }}>
                    {result.error}
                  </Text>

                  {result.isQuotaError ? (
                    <View style={{ flexDirection: rowDir, gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => openUrlInApp('https://aistudio.google.com/docs/rate-limits')}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 11,
                          borderCurve: 'continuous',
                          backgroundColor: chipBg,
                        }}>
                        <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '500' }}>
                          {isRTL ? 'عرض حدود الحصة' : 'Open Rate Limits'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => handleSearch(false)}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 11,
                          borderCurve: 'continuous',
                          backgroundColor: chipBg,
                        }}>
                        <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '500' }}>
                          {isRTL ? 'تجربة Gemini بدون بحث ويب (ذاكرة فقط)' : 'Try Gemini without Web Search'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              )}

              {result && result.ok && (
                <>
                  {/* Match Verification Card */}
                  <View
                    style={{
                      borderRadius: 16,
                      borderCurve: 'continuous',
                      backgroundColor: groupBg,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: subtleBorder,
                      padding: 13,
                      gap: 6,
                    }}>
                    <View style={{ flexDirection: rowDir, alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 }}>
                          {result.matchedTitle || query}
                        </Text>
                        {result.matchedArtist ? (
                          <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 13, marginTop: 1 }}>
                            {result.matchedArtist}
                          </Text>
                        ) : null}
                      </View>
                      {statusMeta ? (
                        <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: statusMeta.bg }}>
                          <Text style={{ color: statusMeta.color, fontSize: 11.5, fontWeight: '600' }}>
                            {statusMeta.label}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    {result.usedGrounding === false ? (
                      <Text style={{ color: isDark ? '#FBBF24' : '#D97706', fontSize: 12, fontWeight: '500', textAlign: txtAlign }}>
                        {isRTL
                          ? 'من ذاكرة الذكاء الاصطناعي فقط (بدون بحث Google) — يُرجى التحقق من الكلمات.'
                          : 'AI memory only (without Google Search) — verify match carefully.'}
                      </Text>
                    ) : null}
                    {result.matchReason ? (
                      <Text style={{ color: colors.textSecondary, fontSize: 12.5, lineHeight: 18, textAlign: txtAlign }}>
                        {result.matchReason}
                      </Text>
                    ) : null}
                  </View>

                  {/* Honest RECITATION / Copyright Filter Notice */}
                  {result.recitationBlocked ? (
                    <View
                      style={{
                        borderRadius: 14,
                        borderCurve: 'continuous',
                        padding: 12,
                        backgroundColor: isDark ? 'rgba(245,158,11,0.14)' : 'rgba(217,119,6,0.09)',
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: isDark ? 'rgba(245,158,11,0.28)' : 'rgba(217,119,6,0.20)',
                      }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 12.5, lineHeight: 18, textAlign: txtAlign }}>
                        {isRTL
                          ? `قام فلتر حقوق النشر في Google (${result.finishReason || 'RECITATION'}) باختصار أو حجب النص الكامل. يمكنك فتح الروابط الموثّقة بالأسفل لعرض الكلمات كاملة ونسخها.`
                          : `Google's copyright output filter (${result.finishReason || 'RECITATION'}) shortened or blocked the full lyrics. Open one of the verified web sources below to view and copy them directly.`}
                      </Text>
                    </View>
                  ) : null}

                  {/* Lyrics Text Preview + Copy & Use/Save */}
                  {result.lyrics ? (
                    <View
                      style={{
                        borderRadius: 16,
                        borderCurve: 'continuous',
                        backgroundColor: groupBg,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: subtleBorder,
                        padding: 14,
                        gap: 12,
                      }}>
                      <Text
                        selectable
                        style={{
                          color: colors.text,
                          fontSize: 16,
                          lineHeight: 25,
                          fontWeight: '400',
                          textAlign: txtAlign,
                        }}>
                        {result.lyrics}
                      </Text>
                      <View style={{ flexDirection: rowDir, gap: 8 }}>
                        <TouchableOpacity
                          activeOpacity={0.78}
                          onPress={handleCopy}
                          style={{
                            flex: 1,
                            height: 40,
                            borderRadius: 12,
                            borderCurve: 'continuous',
                            backgroundColor: chipBg,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}>
                          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>
                            {copied
                              ? (isRTL ? 'تم النسخ ✓' : 'Copied ✓')
                              : (isRTL ? 'نسخ الكلمات' : 'Copy Lyrics')}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          activeOpacity={0.82}
                          onPress={() => {
                            triggerTapHaptic();
                            onUseLyrics(result.lyrics);
                            onClose();
                          }}
                          style={{
                            flex: 1,
                            height: 40,
                            borderRadius: 12,
                            borderCurve: 'continuous',
                            backgroundColor: accentColor,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}>
                          <Text style={{ color: btnTextContrast, fontSize: 14, fontWeight: '600' }}>
                            {isRTL ? 'اعتماد وحفظ' : 'Use / Save Lyrics'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : null}

                  {/* Verified Web Sources (Grounding Chunks) */}
                  {result.sources.length > 0 && (
                    <View style={{ gap: 6 }}>
                      <Text
                        style={{
                          color: colors.textMuted,
                          fontSize: 12,
                          fontWeight: '600',
                          letterSpacing: 0.4,
                          paddingHorizontal: 4,
                          textAlign: txtAlign,
                        }}>
                        {isRTL ? 'المصادر الموثّقة من بحث Google' : 'VERIFIED WEB SOURCES'}
                      </Text>
                      <View
                        style={{
                          borderRadius: 16,
                          borderCurve: 'continuous',
                          backgroundColor: groupBg,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: subtleBorder,
                          overflow: 'hidden',
                        }}>
                        {result.sources.map((src, idx) => (
                          <React.Fragment key={`${src.url}-${idx}`}>
                            {idx > 0 && (
                              <View
                                style={{
                                  height: StyleSheet.hairlineWidth,
                                  backgroundColor: dividerColor,
                                  marginHorizontal: 14,
                                }}
                              />
                            )}
                            <TouchableOpacity
                              activeOpacity={0.72}
                              onPress={() => openUrlInApp(src.url)}
                              style={{
                                flexDirection: rowDir,
                                alignItems: 'center',
                                gap: 10,
                                paddingHorizontal: 14,
                                paddingVertical: 11,
                              }}>
                              <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 14.5, fontWeight: '500' }}>
                                  {src.title}
                                </Text>
                                <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 12, marginTop: 1 }}>
                                  {src.url}
                                </Text>
                              </View>
                              <ExternalLinkSvgIcon size={16} color={colors.textMuted} />
                            </TouchableOpacity>
                          </React.Fragment>
                        ))}
                      </View>
                    </View>
                  )}
                </>
              )}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 28,
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '86%',
    alignSelf: 'center',
    borderRadius: 24,
    borderCurve: 'continuous',
    overflow: 'hidden',
    padding: 16,
    gap: 12,
    shadowColor: '#000000',
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 14,
  },
  header: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  centerBox: {
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    height: 42,
    borderRadius: 13,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  resultsScroll: {
    maxHeight: 420,
  },
});
