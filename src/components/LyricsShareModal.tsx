import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { cleanTrackTitle, isCleanArtworkURL, type Track } from '../types';
import { getCachedArtworkUri } from '../services/artworkCache';
import { NativeHaptics, NativeShare } from '../services/nativeV3';
import { Artwork } from './Artwork';

interface Props {
  visible: boolean;
  track: Track | null;
  lines: string[];
  accent: string;
  isRTL: boolean;
  onClose: () => void;
}

const isArabicText = (s: string) => /[\u0600-\u06FF]/.test(s);

export const LyricsShareModal: React.FC<Props> = ({
  visible,
  track,
  lines,
  accent,
  isRTL,
  onClose,
}) => {
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelected(lines.length > 0 ? [0] : []);
    }
  }, [visible, lines.length]);

  const toggleLine = (idx: number) => {
    NativeHaptics?.selection?.();
    setSelected((prev) => {
      if (prev.includes(idx)) return prev.filter((x) => x !== idx);
      if (prev.length >= 4) {
        return [...prev.slice(1), idx].sort((a, b) => a - b);
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const selectedTexts = useMemo(
    () => selected.map((i) => lines[i]).filter(Boolean),
    [selected, lines],
  );

  if (!visible || !track) return null;

  const cleanTitle = cleanTrackTitle(track.title);
  const localArtPath = (() => {
    const u = getCachedArtworkUri(track.artworkURL);
    return u && u.startsWith('file://') ? u.slice(7) : '';
  })();

  const handleShare = async () => {
    if (selectedTexts.length === 0) {
      Alert.alert('iD Music', isRTL ? 'اختر سطراً واحداً على الأقل للمشاركة.' : 'Select at least 1 lyric line to share.');
      return;
    }
    NativeHaptics?.impact?.('medium');
    if (NativeShare?.shareLyricsCardImage) {
      setBusy(true);
      try {
        await NativeShare.shareLyricsCardImage({
          lyrics: selectedTexts.join('\n'),
          title: cleanTitle,
          artist: track.artist || 'ID Music',
          watermark: 'ID Music',
          artworkPath: localArtPath,
          bgColors: [accent, '#08080D'],
          share: true,
        });
        return;
      } catch {
        // Fall through to text share
      } finally {
        setBusy(false);
      }
    }
    const quote = selectedTexts.map((l) => `“${l}”`).join('\n');
    const byline = track.artist ? `${cleanTitle} — ${track.artist}` : cleanTitle;
    const message = `${quote}\n\n♪ ${byline}\n— ID Music`;
    try {
      await Share.share({ message, title: cleanTitle });
    } catch {}
  };

  const handleSaveToPhotos = async () => {
    if (selectedTexts.length === 0 || !NativeShare?.shareLyricsCardImage || !NativeShare?.saveMediaToPhotos) return;
    setBusy(true);
    try {
      const rendered = await NativeShare.shareLyricsCardImage({
        lyrics: selectedTexts.join('\n'),
        title: cleanTitle,
        artist: track.artist || 'ID Music',
        watermark: 'ID Music',
        artworkPath: localArtPath,
        bgColors: [accent, '#08080D'],
        share: false,
      });
      if (rendered?.path) {
        await NativeShare.saveMediaToPhotos(rendered.path, false);
        NativeHaptics?.notification?.('success');
        Alert.alert('ID Music', isRTL ? 'تم حفظ بطاقة الكلمات في الصور!' : 'Lyrics card saved to Photos!');
      }
    } catch (e: any) {
      Alert.alert('ID Music', e?.message || (isRTL ? 'تعذّر الحفظ في الصور.' : 'Could not save to Photos.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.root}>
        {/* Header */}
        <View style={[styles.header, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity onPress={onClose}>
            <Text style={styles.closeTxt}>{isRTL ? 'إغلاق' : 'Close'}</Text>
          </TouchableOpacity>
          <Text style={styles.headTitle}>{isRTL ? 'مشاركة بطاقة الكلمات' : 'Share Lyrics Card'}</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {NativeShare?.saveMediaToPhotos && (
              <TouchableOpacity
                disabled={busy || selectedTexts.length === 0}
                onPress={handleSaveToPhotos}
                style={[styles.sharePill, { backgroundColor: 'rgba(255,255,255,0.14)', opacity: selectedTexts.length > 0 && !busy ? 1 : 0.45 }]}>
                <Text style={styles.sharePillTxt}>{isRTL ? 'حفظ' : 'Save'}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              disabled={busy}
              onPress={handleShare}
              style={[styles.sharePill, { backgroundColor: accent, opacity: selectedTexts.length > 0 && !busy ? 1 : 0.45 }]}>
              <Text style={styles.sharePillTxt}>{isRTL ? 'مشاركة ↗' : 'Share ↗'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Apple Music–Style Live Card Preview */}
        <View style={styles.previewWrap}>
          <View style={styles.card}>
            {isCleanArtworkURL(track.artworkURL) ? (
              <Image
                source={{ uri: track.artworkURL }}
                style={StyleSheet.absoluteFillObject}
                blurRadius={45}
                resizeMode="cover"
              />
            ) : null}
            <View style={styles.cardScrim} />
            <View style={[styles.cardHead, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Artwork uri={track.artworkURL} size={46} radius={10} accent={accent} iconSize={18} />
              <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                <Text numberOfLines={1} style={styles.cardTitle}>{cleanTitle}</Text>
                <Text numberOfLines={1} style={styles.cardArtist}>{track.artist || 'iD Music'}</Text>
              </View>
            </View>

            <View style={styles.cardQuoteBox}>
              {selectedTexts.length > 0 ? (
                selectedTexts.map((txt, idx) => {
                  const rtlLine = isArabicText(txt);
                  return (
                    <Text
                      key={`${idx}-${txt}`}
                      style={[
                        styles.cardLine,
                        { textAlign: rtlLine ? 'right' : 'left', writingDirection: rtlLine ? 'rtl' : 'ltr' },
                      ]}>
                      {txt}
                    </Text>
                  );
                })
              ) : (
                <Text style={styles.cardPlaceholder}>
                  {isRTL ? 'اختر من 1 إلى 4 أسطر بالأسفل...' : 'Tap 1–4 lyric lines below...'}
                </Text>
              )}
            </View>

            <View style={[styles.cardFooter, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Text style={[styles.brandBadge, { color: accent }]}>♪ iD Music</Text>
              <Text style={styles.countBadge}>
                {selectedTexts.length}/4
              </Text>
            </View>
          </View>
        </View>

        {/* Selectable Lyric Lines */}
        <Text style={[styles.hintTxt, { textAlign: isRTL ? 'right' : 'left' }]}>
          {isRTL ? 'اضغط لاختيار من 1 إلى 4 أسطر:' : 'Tap to select 1–4 lines:'}
        </Text>
        <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          {lines.map((line, i) => {
            const active = selected.includes(i);
            const rtlLine = isArabicText(line);
            return (
              <TouchableOpacity
                key={`${i}-${line.slice(0, 12)}`}
                activeOpacity={0.75}
                onPress={() => toggleLine(i)}
                style={[
                  styles.lineItem,
                  active && { backgroundColor: accent + '2E', borderColor: accent },
                ]}>
                <Text
                  style={[
                    styles.lineItemTxt,
                    active && { color: '#FFFFFF', fontWeight: '800' },
                    { textAlign: rtlLine ? 'right' : 'left' },
                  ]}>
                  {line}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0B10' },
  header: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  closeTxt: { color: '#AAA', fontSize: 15, fontWeight: '600' },
  headTitle: { color: '#FFF', fontSize: 15.5, fontWeight: '800' },
  sharePill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16 },
  sharePillTxt: { color: '#FFF', fontSize: 13.5, fontWeight: '800' },
  previewWrap: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  card: {
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: '#161A24',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    padding: 18,
    gap: 14,
  },
  cardScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10, 12, 18, 0.56)',
  },
  cardHead: { alignItems: 'center', gap: 12 },
  cardTitle: { color: '#FFF', fontSize: 15.5, fontWeight: '800' },
  cardArtist: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, marginTop: 2 },
  cardQuoteBox: { gap: 6, paddingVertical: 4 },
  cardLine: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', lineHeight: 28 },
  cardPlaceholder: { color: 'rgba(255,255,255,0.45)', fontSize: 14, textAlign: 'center', paddingVertical: 12 },
  cardFooter: { justifyContent: 'space-between', alignItems: 'center', marginTop: 2 },
  brandBadge: { fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
  countBadge: { color: 'rgba(255,255,255,0.55)', fontSize: 11.5, fontWeight: '700' },
  hintTxt: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, fontWeight: '700', paddingHorizontal: 18, paddingTop: 6, paddingBottom: 6 },
  listContent: { paddingHorizontal: 16, paddingBottom: 36, gap: 8 },
  lineItem: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  lineItemTxt: { color: 'rgba(255,255,255,0.78)', fontSize: 15, fontWeight: '600', lineHeight: 22 },
});
