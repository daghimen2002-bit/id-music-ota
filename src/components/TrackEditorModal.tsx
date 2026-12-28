import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { fetchCanonicalTrackMeta } from '../services/metadata';
import { searchYouTubeAPI } from '../services/youtube';
import { cleanTrackTitle, type Track } from '../types';
import { Artwork } from './Artwork';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  visible: boolean;
  track: Track | null;
  accent: string;
  isRTL: boolean;
  onClose: () => void;
  onSave: (trackId: string, patch: { title: string; artist: string; artworkURL?: string }) => void;
}

export const TrackEditorModal: React.FC<Props> = ({
  visible,
  track,
  accent,
  isRTL,
  onClose,
  onSave,
}) => {
  const { colors } = useAppTheme();
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [artworkURL, setArtworkURL] = useState('');
  const [searchingCover, setSearchingCover] = useState(false);

  useEffect(() => {
    if (visible && track) {
      setTitle(cleanTrackTitle(track.title || ''));
      setArtist(track.artist || '');
      setArtworkURL(track.artworkURL || '');
    }
  }, [visible, track]);

  if (!visible || !track) return null;

  const handleSearchCover = async () => {
    const qTitle = title.trim() || track.title;
    const qArtist = artist.trim();
    if (!qTitle) return;
    setSearchingCover(true);
    try {
      const canon = await fetchCanonicalTrackMeta(qTitle, qArtist, track.duration);
      if (canon?.artworkURL) {
        setArtworkURL(canon.artworkURL);
        if (!qArtist && canon.artist) setArtist(canon.artist);
        setSearchingCover(false);
        return;
      }
      const yt = await searchYouTubeAPI(`${qArtist} ${qTitle}`.trim(), '', 3);
      const hit = yt.tracks.find((x) => Boolean(x.artworkURL));
      if (hit?.artworkURL) {
        setArtworkURL(hit.artworkURL);
        if (!qArtist && hit.artist) setArtist(hit.artist);
      } else {
        Alert.alert('iD Music', isRTL ? 'لم يتم العثور على غلاف مطابق.' : 'No matching cover art found.');
      }
    } catch {
      Alert.alert('iD Music', isRTL ? 'تعذّر البحث عن الغلاف حالياً.' : 'Could not search cover art right now.');
    } finally {
      setSearchingCover(false);
    }
  };

  const handleSave = () => {
    const cleanT = title.trim();
    if (!cleanT) {
      Alert.alert('iD Music', isRTL ? 'يرجى إدخال اسم الأغنية.' : 'Please enter a track title.');
      return;
    }
    const cleanArt = artworkURL.trim();
    onSave(track.id, {
      title: cleanT,
      artist: artist.trim(),
      artworkURL: /^https?:\/\//i.test(cleanArt) ? cleanArt : undefined,
    });
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.root, { backgroundColor: colors.modalBg }]}>
        <View style={[styles.header, { borderBottomColor: colors.border, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity onPress={onClose}>
            <Text style={[styles.cancelTxt, { color: colors.textSecondary }]}>{isRTL ? 'إلغاء' : 'Cancel'}</Text>
          </TouchableOpacity>
          <Text style={[styles.headTitle, { color: colors.text }]}>{isRTL ? 'تعديل بيانات الأغنية' : 'Edit Track Info'}</Text>
          <TouchableOpacity onPress={handleSave} style={[styles.saveBtn, { backgroundColor: accent }]}>
            <Text style={styles.saveTxt}>{isRTL ? 'حفظ' : 'Save'}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.coverPreview}>
            <Artwork uri={artworkURL.trim() || undefined} size={136} radius={18} accent={accent} iconSize={44} />
            <TouchableOpacity
              disabled={searchingCover}
              onPress={handleSearchCover}
              style={[styles.searchCoverBtn, { borderColor: accent, backgroundColor: colors.card }]}>
              {searchingCover ? (
                <ActivityIndicator color={accent} size="small" />
              ) : (
                <Text style={[styles.searchCoverTxt, { color: accent }]}>
                  {isRTL ? '🔍 بحث عن غلاف تلقائياً' : '🔍 Search Cover Art'}
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary, textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'اسم الأغنية' : 'Track Title'}
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={isRTL ? 'اسم الأغنية' : 'Title'}
              placeholderTextColor={colors.placeholder}
              style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text, textAlign: isRTL ? 'right' : 'left' }]}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary, textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'اسم الفنان' : 'Artist'}
            </Text>
            <TextInput
              value={artist}
              onChangeText={setArtist}
              placeholder={isRTL ? 'اسم الفنان' : 'Artist'}
              placeholderTextColor={colors.placeholder}
              style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text, textAlign: isRTL ? 'right' : 'left' }]}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary, textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'رابط صورة الغلاف (اختياري)' : 'Cover Image URL (optional)'}
            </Text>
            <TextInput
              value={artworkURL}
              onChangeText={setArtworkURL}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://..."
              placeholderTextColor={colors.placeholder}
              style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text, textAlign: 'left' }]}
            />
          </View>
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
  cancelTxt: { color: '#AAA', fontSize: 15, fontWeight: '600' },
  headTitle: { color: '#FFF', fontSize: 15.5, fontWeight: '800' },
  saveBtn: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 16 },
  saveTxt: { color: '#FFF', fontSize: 14, fontWeight: '800' },
  body: { padding: 20, gap: 18 },
  coverPreview: { alignItems: 'center', gap: 12, marginBottom: 4 },
  searchCoverBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    minWidth: 180,
    alignItems: 'center',
  },
  searchCoverTxt: { fontSize: 13.5, fontWeight: '800' },
  field: { gap: 6 },
  label: { color: 'rgba(255,255,255,0.68)', fontSize: 13, fontWeight: '700' },
  input: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#FFFFFF',
    fontSize: 15,
  },
});
