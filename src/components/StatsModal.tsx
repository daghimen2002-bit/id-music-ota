import React, { useEffect, useState } from 'react';
import {
  Alert,
  InteractionManager,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  getTopArtists,
  getTopTracks,
  loadListeningStats,
  resetListeningStats,
  type ListeningStats,
} from '../services/listeningStats';
import { Artwork } from './Artwork';
import { LiquidGlassLayer } from './LiquidGlass';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  visible: boolean;
  accent: string;
  bg: string;
  cardBg: string;
  borderColor: string;
  isRTL: boolean;
  onClose: () => void;
}

function fmtHoursMin(totalSec: number, isRTL: boolean): string {
  const mins = Math.floor(totalSec / 60);
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  if (hrs > 0) {
    return isRTL ? `${hrs} س ${remMin} د` : `${hrs}h ${remMin}m`;
  }
  return isRTL ? `${Math.max(0, mins)} دقيقة` : `${Math.max(0, mins)} min`;
}

export const StatsModal: React.FC<Props> = ({
  visible,
  accent,
  bg,
  cardBg,
  borderColor,
  isRTL,
  onClose,
}) => {
  const { colors, isDark } = useAppTheme();
  const [stats, setStats] = useState<ListeningStats>({
    totalSeconds: 0,
    totalPlays: 0,
    tracks: {},
    artists: {},
  });

  useEffect(() => {
    if (!visible) return;
    const task = InteractionManager.runAfterInteractions(() => {
      loadListeningStats().then(setStats).catch(() => {});
    });
    return () => task.cancel();
  }, [visible]);

  if (!visible) return null;

  const topTracks = getTopTracks(stats, 5);
  const topArtists = getTopArtists(stats, 5);
  const rowDir = isRTL ? ('row-reverse' as const) : ('row' as const);
  const txtAlign = isRTL ? ('right' as const) : ('left' as const);

  const confirmReset = () => {
    Alert.alert(
      isRTL ? 'تصفير الإحصائيات' : 'Reset Stats',
      isRTL ? 'هل تريد مسح سجل إحصائيات الاستماع المحلية على هذا الجهاز؟' : 'Clear local listening statistics on this device?',
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: isRTL ? 'مسح' : 'Reset',
          style: 'destructive',
          onPress: async () => setStats(await resetListeningStats()),
        },
      ],
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.root, { backgroundColor: bg }]}>
        <View style={[styles.header, { borderBottomColor: borderColor, flexDirection: rowDir }]}>
          <Text style={[styles.headTitle, { color: colors.text }]}>{isRTL ? '✨ إحصائياتي' : '✨ My Listening Stats'}</Text>
          <TouchableOpacity onPress={onClose}>
            <Text style={[styles.closeTxt, { color: accent }]}>{isRTL ? 'إغلاق' : 'Close'}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {/* Summary Hero Cards */}
          <View style={[styles.heroRow, { flexDirection: rowDir }]}>
            <View style={[styles.heroCard, { backgroundColor: 'transparent', overflow: 'hidden', borderColor: 'transparent' }]}>
              <LiquidGlassLayer isDark={isDark} radius={18} variant="card" />
              <Text style={[styles.heroNum, { color: accent }]}>{fmtHoursMin(stats.totalSeconds, isRTL)}</Text>
              <Text style={[styles.heroLbl, { color: colors.textSecondary }]}>{isRTL ? 'إجمالي وقت الاستماع' : 'Total Listening Time'}</Text>
            </View>
            <View style={[styles.heroCard, { backgroundColor: 'transparent', overflow: 'hidden', borderColor: 'transparent' }]}>
              <LiquidGlassLayer isDark={isDark} radius={18} variant="card" />
              <Text style={[styles.heroNum, { color: accent }]}>{stats.totalPlays}</Text>
              <Text style={[styles.heroLbl, { color: colors.textSecondary }]}>{isRTL ? 'مرات التشغيل' : 'Total Plays'}</Text>
            </View>
          </View>

          {/* Top 5 Tracks */}
          <View style={[styles.sectionCard, { backgroundColor: 'transparent', overflow: 'hidden', borderColor: 'transparent' }]}>
            <LiquidGlassLayer isDark={isDark} radius={18} variant="card" />
            <Text style={[styles.sectionTitle, { color: colors.text, textAlign: txtAlign }]}>
              {isRTL ? '🏆 أكثر 5 أغاني استماعاً' : '🏆 Top 5 Tracks'}
            </Text>
            {topTracks.length === 0 ? (
              <Text style={[styles.emptyTxt, { color: colors.textMuted }]}>
                {isRTL ? 'ابدأ بالاستماع لتظهر أغانيك المفضلة هنا.' : 'Play some music to see your top tracks here.'}
              </Text>
            ) : (
              topTracks.map((t, idx) => (
                <View key={t.id} style={[styles.rankRow, { flexDirection: rowDir, borderTopColor: borderColor }]}>
                  <Text style={[styles.rankNum, { color: idx === 0 ? accent : colors.textMuted }]}>
                    {idx + 1}
                  </Text>
                  <Artwork uri={t.artworkURL} size={42} radius={9} accent={accent} iconSize={16} />
                  <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                    <Text numberOfLines={1} style={[styles.rowTitle, { color: colors.text, textAlign: txtAlign }]}>{t.title}</Text>
                    <Text numberOfLines={1} style={[styles.rowSub, { color: colors.textSecondary, textAlign: txtAlign }]}>
                      {t.artist || 'iD Music'}
                    </Text>
                  </View>
                  <Text style={[styles.playsPill, { color: colors.textSecondary }]}>
                    {isRTL ? `${t.plays} تشغيل` : `${t.plays} plays`}
                  </Text>
                </View>
              ))
            )}
          </View>

          {/* Top 5 Artists */}
          <View style={[styles.sectionCard, { backgroundColor: 'transparent', overflow: 'hidden', borderColor: 'transparent' }]}>
            <LiquidGlassLayer isDark={isDark} radius={18} variant="card" />
            <Text style={[styles.sectionTitle, { color: colors.text, textAlign: txtAlign }]}>
              {isRTL ? '🎤 أكثر 5 فنانين استماعاً' : '🎤 Top 5 Artists'}
            </Text>
            {topArtists.length === 0 ? (
              <Text style={[styles.emptyTxt, { color: colors.textMuted }]}>
                {isRTL ? 'لا توجد بيانات فنانين بعد.' : 'No artist stats yet.'}
              </Text>
            ) : (
              topArtists.map((a, idx) => (
                <View key={a.name} style={[styles.rankRow, { flexDirection: rowDir, borderTopColor: borderColor }]}>
                  <Text style={[styles.rankNum, { color: idx === 0 ? accent : colors.textMuted }]}>
                    {idx + 1}
                  </Text>
                  <View style={[styles.artistAvatar, { backgroundColor: accent + '26', borderColor: accent + '55' }]}>
                    <Text style={[styles.artistInitial, { color: accent }]}>{a.name.slice(0, 1).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                    <Text numberOfLines={1} style={[styles.rowTitle, { color: colors.text, textAlign: txtAlign }]}>{a.name}</Text>
                    <Text numberOfLines={1} style={[styles.rowSub, { color: colors.textSecondary, textAlign: txtAlign }]}>
                      {fmtHoursMin(a.seconds, isRTL)}
                    </Text>
                  </View>
                  <Text style={[styles.playsPill, { color: colors.textSecondary }]}>
                    {isRTL ? `${a.plays} تشغيل` : `${a.plays} plays`}
                  </Text>
                </View>
              ))
            )}
          </View>

          {stats.totalPlays > 0 && (
            <TouchableOpacity onPress={confirmReset} style={styles.resetBtn}>
              <Text style={styles.resetTxt}>{isRTL ? 'تصفير الإحصائيات المحلية' : 'Reset Local Stats'}</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  closeTxt: { fontSize: 15, fontWeight: '700' },
  body: { padding: 16, gap: 16, paddingBottom: 40 },
  heroRow: { gap: 10 },
  heroCard: {
    flex: 1,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  heroNum: { fontSize: 22, fontWeight: '900' },
  heroLbl: { color: 'rgba(255,255,255,0.68)', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  sectionCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionTitle: { color: '#FFF', fontSize: 15.5, fontWeight: '800' },
  emptyTxt: { color: 'rgba(255,255,255,0.48)', fontSize: 13, textAlign: 'center', paddingVertical: 14 },
  rankRow: {
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rankNum: { width: 20, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  rowTitle: { color: '#FFF', fontSize: 14.5, fontWeight: '700' },
  rowSub: { color: 'rgba(255,255,255,0.58)', fontSize: 12, marginTop: 2 },
  playsPill: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '700' },
  artistAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artistInitial: { fontSize: 16, fontWeight: '900' },
  resetBtn: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 18 },
  resetTxt: { color: '#FF6B6B', fontSize: 13, fontWeight: '700' },
});
