import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Clipboard,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { cleanTrackTitle, type Track } from '../types';
import { getContrastTextColor, useAppTheme } from '../theme/ThemeContext';
import { NativeBrowser } from '../services/native';
import { buildGoogleLyricsSearchUrl } from '../services/geminiLyrics';
import { cleanLyricsText } from '../services/lyrics';
import { LiquidGlassLayer } from './LiquidGlass';
import { GlobeSvgIcon } from './SettingsIcons';
import { triggerTapHaptic } from '../utils/tapHaptics';

interface Props {
  visible: boolean;
  track: Track | null;
  isRTL: boolean;
  onClose: () => void;
  onUseLyrics: (lyrics: string) => void;
  onOpenSettings?: () => void;
}

export const GeminiLyricsModal: React.FC<Props> = ({
  visible,
  track,
  isRTL,
  onClose,
  onUseLyrics,
}) => {
  const { colors, isDark, accentColor } = useAppTheme();
  const [query, setQuery] = useState('');
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [grabbedPreview, setGrabbedPreview] = useState<{ text: string; lineCount: number } | null>(null);
  const inputRef = useRef<TextInput | null>(null);
  const openedBrowserRef = useRef(false);
  const lastClipSnapshotRef = useRef('');

  const rowDir = isRTL ? ('row-reverse' as const) : ('row' as const);
  const txtAlign = isRTL ? ('right' as const) : ('left' as const);
  const subtleBorder = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.07)';
  const chipBg = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)';
  const btnTextContrast = getContrastTextColor(accentColor);

  useEffect(() => {
    if (!visible) return;
    setPasteNotice(null);
    setGrabbedPreview(null);
    openedBrowserRef.current = false;
    const title = track?.title ? cleanTrackTitle(track.title) : '';
    const artist = (track?.artist || '').trim();
    const initialQuery =
      title && artist && !/^(unknown|offline|local|unknown artist)$/i.test(artist)
        ? `${title} - ${artist}`
        : title || artist;
    setQuery(initialQuery);
  }, [visible, track?.id, track?.title, track?.artist]);

  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'active' && openedBrowserRef.current) {
        openedBrowserRef.current = false;
        try {
          const clip = (await Clipboard.getString())?.trim() || '';
          if (!clip || clip === lastClipSnapshotRef.current) return;
          const cleaned = cleanLyricsText(clip);
          const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
          if (lines.length >= 4) {
            setGrabbedPreview({ text: cleaned, lineCount: lines.length });
            setPasteNotice(null);
          }
        } catch {}
      }
    });
    return () => sub.remove();
  }, [visible]);

  const { finalQuery, url: googleUrl } = useMemo(
    () => buildGoogleLyricsSearchUrl(query),
    [query],
  );

  const handleClose = () => {
    inputRef.current?.blur();
    Keyboard.dismiss();
    onClose();
  };

  const handleSearchOnGoogle = async () => {
    if (!googleUrl) return;
    inputRef.current?.blur();
    Keyboard.dismiss();
    triggerTapHaptic();
    try {
      lastClipSnapshotRef.current = (await Clipboard.getString())?.trim() || '';
    } catch {
      lastClipSnapshotRef.current = '';
    }
    openedBrowserRef.current = true;
    try {
      if (NativeBrowser?.isAvailable && NativeBrowser?.openBrowser) {
        NativeBrowser.openBrowser(googleUrl);
        return;
      }
    } catch {}
    Linking.openURL(googleUrl).catch(() => {});
  };

  const handlePasteAndSave = async () => {
    inputRef.current?.blur();
    Keyboard.dismiss();
    triggerTapHaptic();
    setPasteNotice(null);
    try {
      const clip = (await Clipboard.getString())?.trim() || '';
      const cleaned = cleanLyricsText(clip);
      if (!cleaned) {
        setPasteNotice(
          isRTL
            ? 'الحافظة فارغة — انسخ الكلمات من صفحة الويب أولاً.'
            : 'Clipboard is empty — copy lyrics from the web page first.',
        );
        return;
      }
      onUseLyrics(cleaned);
      onClose();
    } catch {
      setPasteNotice(isRTL ? 'تعذّر قراءة الحافظة.' : 'Could not read clipboard.');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}>
        <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
        <TouchableOpacity activeOpacity={1} onPress={handleClose} style={StyleSheet.absoluteFillObject} />
        <View
          onStartShouldSetResponderCapture={(e) => {
            try {
              const focused = (TextInput as any).State?.currentlyFocusedInput?.();
              if (focused && e.target !== focused) {
                Keyboard.dismiss();
              }
            } catch {}
            return false;
          }}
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
              <GlobeSvgIcon size={19} color={accentColor} />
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
              onPress={handleClose}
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

          {/* Editable Single-Line Search Input + Language-Aware Query Preview */}
          <View style={{ gap: 6 }}>
            <TextInput
              ref={inputRef}
              value={query}
              onChangeText={setQuery}
              multiline={false}
              numberOfLines={1}
              returnKeyType="search"
              blurOnSubmit={true}
              onSubmitEditing={handleSearchOnGoogle}
              placeholder={isRTL ? 'اسم الأغنية والفنان...' : 'Song title and artist...'}
              placeholderTextColor={colors.placeholder}
              style={{
                height: 44,
                borderRadius: 13,
                borderCurve: 'continuous',
                paddingHorizontal: 13,
                fontSize: 15,
                color: colors.text,
                backgroundColor: colors.inputBg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
                textAlign: txtAlign,
              }}
            />
            {finalQuery ? (
              <Text
                numberOfLines={1}
                style={{
                  color: colors.textMuted,
                  fontSize: 12,
                  paddingHorizontal: 4,
                  textAlign: txtAlign,
                }}>
                {finalQuery}
              </Text>
            ) : null}
          </View>

          {/* Action Buttons: Search on Google + Paste & Save */}
          <View style={{ flexDirection: rowDir, gap: 9 }}>
            <TouchableOpacity
              disabled={!googleUrl}
              activeOpacity={0.82}
              onPress={handleSearchOnGoogle}
              style={{
                flex: 1.35,
                height: 42,
                paddingHorizontal: 12,
                borderRadius: 13,
                borderCurve: 'continuous',
                backgroundColor: accentColor,
                flexDirection: rowDir,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                opacity: googleUrl ? 1 : 0.5,
              }}>
              <GlobeSvgIcon size={17} color={btnTextContrast} />
              <Text numberOfLines={1} style={{ color: btnTextContrast, fontSize: 14, fontWeight: '600' }}>
                {isRTL ? 'بحث في Google' : 'Search on Google'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.78}
              onPress={handlePasteAndSave}
              style={{
                flex: 1,
                height: 42,
                paddingHorizontal: 12,
                borderRadius: 13,
                borderCurve: 'continuous',
                backgroundColor: chipBg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: subtleBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 14, fontWeight: '500' }}>
                {isRTL ? 'لصق وحفظ' : 'Paste & Save'}
              </Text>
            </TouchableOpacity>
          </View>

          {grabbedPreview ? (
            <View
              style={{
                borderRadius: 15,
                borderCurve: 'continuous',
                padding: 12,
                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: subtleBorder,
                gap: 8,
              }}>
              <View style={{ flexDirection: rowDir, alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>
                  {isRTL ? 'تم اكتشاف كلمات منسوخة' : 'Copied Lyrics Detected'}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {isRTL ? `${grabbedPreview.lineCount} سطر` : `${grabbedPreview.lineCount} lines`}
                </Text>
              </View>
              <Text
                numberOfLines={4}
                style={{
                  color: colors.textSecondary,
                  fontSize: 12.5,
                  lineHeight: 18,
                  textAlign: txtAlign,
                }}>
                {grabbedPreview.text}
              </Text>
              <View style={{ flexDirection: rowDir, gap: 8, marginTop: 2 }}>
                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() => {
                    triggerTapHaptic();
                    onUseLyrics(grabbedPreview.text);
                    onClose();
                  }}
                  style={{
                    flex: 1.4,
                    height: 36,
                    borderRadius: 11,
                    borderCurve: 'continuous',
                    backgroundColor: accentColor,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <Text style={{ color: btnTextContrast, fontSize: 13.5, fontWeight: '600' }}>
                    {isRTL ? 'حفظ ومزامنة' : 'Save Lyrics'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.78}
                  onPress={() => setGrabbedPreview(null)}
                  style={{
                    flex: 1,
                    height: 36,
                    borderRadius: 11,
                    borderCurve: 'continuous',
                    backgroundColor: chipBg,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: subtleBorder,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <Text style={{ color: colors.textSecondary, fontSize: 13.5, fontWeight: '500' }}>
                    {isRTL ? 'إلغاء' : 'Cancel'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {pasteNotice ? (
            <Text style={{ color: colors.textMuted, fontSize: 12.5, textAlign: txtAlign }}>
              {pasteNotice}
            </Text>
          ) : null}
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
    maxWidth: 480,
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
});
