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
import { ExternalLinkSvgIcon, SparklesSvgIcon } from './SettingsIcons';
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
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<GeminiLyricsSearchResult | null>(null);
  const [copied, setCopied] = useState(false);

  const rowDir = isRTL ? ('row-reverse' as const) : ('row' as const);
  const txtAlign = isRTL ? ('right' as const) : ('left' as const);
  const groupBg = isDark ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.62)';
  const dividerColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
  const subtleBorder = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.07)';
  const activeModel = getSavedGeminiModel();

  useEffect(() => {
    if (!visible) return;
    setCopied(false);
    setResult(null);
    const title = track?.title ? cleanTrackTitle(track.title) : '';
    const artist = (track?.artist || '').trim();
    const initialQuery =
      title && artist && !/^(unknown|offline|local|unknown artist)$/i.test(artist)
        ? `${title} - ${artist}`
        : title || artist;
    setQuery(initialQuery);
    setCheckingKey(true);
    loadGeminiApiKey()
      .then((k) => setApiKey(k))
      .catch(() => setApiKey(''))
      .finally(() => setCheckingKey(false));
  }, [visible, track?.id, track?.title, track?.artist]);

  const handleSearch = async () => {
    const q = query.trim();
    if (!q || !apiKey) return;
    Keyboard.dismiss();
    triggerTapHaptic();
    setCopied(false);
    setSearching(true);
    try {
      const res = await searchLyricsWithGemini({
        apiKey,
        model: activeModel || undefined,
        query: q,
        trackTitle: track?.title ? cleanTrackTitle(track.title) : undefined,
        trackArtist: track?.artist,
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

  const handleOpenSource = (url: string) => {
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
                {isRTL ? 'البحث عبر Gemini' : 'Search with Gemini'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)',
              }}>
              <Text style={{ color: colors.textSecondary, fontSize: 13.5, fontWeight: '500' }}>
                {isRTL ? 'إغلاق' : 'Close'}
              </Text>
            </TouchableOpacity>
          </View>

          {checkingKey ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={accentColor} />
            </View>
          ) : !apiKey ? (
            <View
              style={{
                borderRadius: 16,
                borderCurve: 'continuous',
                backgroundColor: groupBg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: subtleBorder,
                padding: 16,
                gap: 12,
              }}>
              <Text style={{ color: colors.text, fontSize: 15.5, fontWeight: '600', textAlign: txtAlign }}>
                {isRTL ? 'مفتاح Gemini API غير مضاف' : 'Gemini API Key Required'}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 13.5, lineHeight: 19, textAlign: txtAlign }}>
                {isRTL
                  ? 'أضف مفتاح Gemini API الخاص بك في الإعدادات للبحث عن الكلمات عبر بحث Google وتبقى بياناتك على جهازك فقط.'
                  : 'Add your own Gemini API key in Settings to search web lyrics with Google Search grounding. Your key stays on this device.'}
              </Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  triggerTapHaptic();
                  onClose();
                  onOpenSettings();
                }}
                style={[styles.primaryBtn, { backgroundColor: accentColor }]}>
                <Text style={{ color: btnTextContrast, fontSize: 14.5, fontWeight: '600' }}>
                  {isRTL ? 'الإعدادات ← AI Lyrics (Gemini)' : 'Open Settings → AI Lyrics (Gemini)'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Search Bar */}
              <View style={{ flexDirection: rowDir, gap: 8, alignItems: 'center' }}>
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  returnKeyType="search"
                  onSubmitEditing={handleSearch}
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
                <TouchableOpacity
                  disabled={searching || !query.trim()}
                  activeOpacity={0.8}
                  onPress={handleSearch}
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
              </View>

              {/* Results Area */}
              <ScrollView
                style={styles.resultsScroll}
                contentContainerStyle={{ gap: 12, paddingBottom: 6 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                {result && !result.ok && (
                  <View
                    style={{
                      borderRadius: 14,
                      borderCurve: 'continuous',
                      padding: 13,
                      backgroundColor: isDark ? 'rgba(255,69,58,0.14)' : 'rgba(255,59,48,0.09)',
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: isDark ? 'rgba(255,69,58,0.28)' : 'rgba(255,59,48,0.20)',
                      gap: 4,
                    }}>
                    <Text style={{ color: isDark ? '#FF6961' : '#D70015', fontSize: 13.5, fontWeight: '600', textAlign: txtAlign }}>
                      {isRTL ? 'تعذّر إتمام البحث' : 'Search Failed'}
                    </Text>
                    <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18, textAlign: txtAlign }}>
                      {result.error}
                    </Text>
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
                              backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)',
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
                                onPress={() => handleOpenSource(src.url)}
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
            </>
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
    maxHeight: 440,
  },
});
