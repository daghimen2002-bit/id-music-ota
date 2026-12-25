import React, { useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Artwork } from './Artwork';
import { cleanTrackTitle, fmtTime, isCleanArtworkURL, type RepeatMode, type Track } from '../types';
import { NativeAudio } from '../services/native';

interface Props {
  visible: boolean;
  track: Track | null;
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  playbackSpeed: number;
  isFavorite: boolean;
  isDownloaded: boolean;
  hapticsEnabled: boolean;
  supportsHaptics: boolean;
  lyrics: string;
  accent: string;
  isRTL: boolean;
  s: Record<string, string>;
  onClose: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onToggleHaptics: () => void;
  onChangeSpeed: (rate: number) => void;
  onDownload: () => void;
  onSelectTrack: (t: Track) => void;
  onClearQueue: () => void;
  onSaveLyrics: (text: string) => void;
  onSetSleep: (min: number) => void;
  sleepMinLeft: number;
}

export const NowPlayingModal: React.FC<Props> = ({
  visible,
  track,
  queue,
  currentIndex,
  isPlaying,
  isBuffering,
  currentTime,
  duration,
  isShuffle,
  repeatMode,
  playbackSpeed,
  isFavorite,
  isDownloaded,
  hapticsEnabled,
  supportsHaptics,
  lyrics,
  accent,
  isRTL,
  s,
  onClose,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onToggleHaptics,
  onChangeSpeed,
  onDownload,
  onSelectTrack,
  onClearQueue,
  onSaveLyrics,
  onSetSleep,
  sleepMinLeft,
}) => {
  const [panel, setPanel] = useState<'art' | 'lyrics' | 'queue'>('art');
  const [editingLyrics, setEditingLyrics] = useState(false);
  const [draft, setDraft] = useState('');
  const [barWidth, setBarWidth] = useState(300);

  if (!track) return null;
  const total = Math.max(duration || track.duration || 1, 1);
  const pct = Math.min(Math.max(currentTime / total, 0), 1);
  const artSize = Math.min(Dimensions.get('window').width - 64, 340);

  const handleBarPress = (e: any) => {
    const x = e.nativeEvent.locationX;
    const ratio = Math.min(Math.max(x / Math.max(barWidth, 1), 0), 1);
    onSeek(ratio * total);
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        {/* Ambient Blurred Cover Art Background */}
        {isCleanArtworkURL(track.artworkURL) && (
          <Image
            source={{ uri: track.artworkURL }}
            style={StyleSheet.absoluteFillObject}
            blurRadius={45}
            resizeMode="cover"
          />
        )}
        <View style={styles.scrim} />

        {/* Drag Grabber */}
        <TouchableOpacity onPress={onClose} style={styles.grabWrap}>
          <View style={styles.grabber} />
        </TouchableOpacity>

        {/* Main Art OR Compact Header */}
        {panel === 'art' ? (
          <View style={styles.artWrap}>
            <View style={{ transform: [{ scale: isPlaying ? 1 : 0.89 }] }}>
              <Artwork uri={track.artworkURL} size={artSize} radius={18} accent={accent} iconSize={72} />
            </View>
          </View>
        ) : (
          <TouchableOpacity
            onPress={() => setPanel('art')}
            style={[styles.compactHead, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <Artwork uri={track.artworkURL} size={48} radius={8} accent={accent} iconSize={20} />
            <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
              <Text numberOfLines={1} style={styles.compactTitle}>{cleanTrackTitle(track.title)}</Text>
              <Text numberOfLines={1} style={styles.compactSub}>{track.artist}</Text>
            </View>
            <TouchableOpacity onPress={onToggleFavorite}>
              <Text style={{ fontSize: 22, color: isFavorite ? accent : '#FFFFFFBB' }}>
                {isFavorite ? '♥' : '♡'}
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        )}

        {/* Lyrics Panel */}
        {panel === 'lyrics' && (
          <View style={styles.midPanel}>
            <View style={[styles.panelHeader, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Text style={styles.panelTitle}>{s.lyrics}</Text>
              <TouchableOpacity
                onPress={() => {
                  setDraft(lyrics);
                  setEditingLyrics(!editingLyrics);
                }}
                style={styles.pillBtn}>
                <Text style={styles.pillTxt}>{editingLyrics ? s.cancel : s.editLyrics}</Text>
              </TouchableOpacity>
            </View>
            {editingLyrics ? (
              <View style={{ flex: 1, gap: 10 }}>
                <TextInput
                  multiline
                  value={draft}
                  onChangeText={setDraft}
                  style={styles.lyricsInput}
                  placeholderTextColor="#888"
                />
                <TouchableOpacity
                  onPress={() => {
                    onSaveLyrics(draft);
                    setEditingLyrics(false);
                  }}
                  style={[styles.saveBtn, { backgroundColor: accent }]}>
                  <Text style={styles.saveTxt}>{s.save}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView>
                <Text style={styles.lyricsBody}>{lyrics?.trim() || s.noLyrics}</Text>
              </ScrollView>
            )}
          </View>
        )}

        {/* Queue Panel */}
        {panel === 'queue' && (
          <View style={styles.midPanel}>
            <View style={[styles.panelHeader, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Text style={styles.panelTitle}>{s.playingNext}</Text>
              {queue.length > 1 && (
                <TouchableOpacity onPress={onClearQueue} style={styles.pillBtn}>
                  <Text style={styles.pillTxt}>{s.clearQueue}</Text>
                </TouchableOpacity>
              )}
            </View>
            <ScrollView>
              {queue.map((item, idx) => (
                <TouchableOpacity
                  key={`${item.id}-${idx}`}
                  onPress={() => onSelectTrack(item)}
                  style={[styles.queueRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <Artwork uri={item.artworkURL} size={42} radius={6} accent={accent} iconSize={16} />
                  <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                    <Text numberOfLines={1} style={{ color: idx === currentIndex ? accent : '#FFF', fontWeight: idx === currentIndex ? '700' : '500', fontSize: 15 }}>
                      {cleanTrackTitle(item.title)}
                    </Text>
                    <Text numberOfLines={1} style={{ color: '#AAA', fontSize: 12 }}>{item.artist}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Title Row */}
        {panel === 'art' && (
          <View style={[styles.titleRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
              <Text numberOfLines={1} style={styles.mainTitle}>{cleanTrackTitle(track.title)}</Text>
              <Text numberOfLines={1} style={styles.mainSub}>
                {track.artist} · {isDownloaded ? 'OFFLINE' : track.source.toUpperCase()}
              </Text>
            </View>
            {!isDownloaded && (track.isDownloadable || track.downloadURL) && (
              <TouchableOpacity onPress={onDownload} style={styles.circleBtn}>
                <Text style={styles.circleIcon}>↓</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onToggleFavorite} style={styles.circleBtn}>
              <Text style={[styles.circleIcon, { color: isFavorite ? accent : '#FFF' }]}>
                {isFavorite ? '♥' : '♡'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Scrubber */}
        <View style={styles.scrubWrap}>
          <TouchableOpacity
            activeOpacity={1}
            onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
            onPress={handleBarPress}
            style={styles.barTouch}>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${pct * 100}%`, backgroundColor: '#FFF' }]} />
            </View>
          </TouchableOpacity>
          <View style={styles.timeRow}>
            <Text style={styles.timeTxt}>{fmtTime(currentTime)}</Text>
            <Text style={styles.timeTxt}>
              {isBuffering ? '•••' : playbackSpeed !== 1 ? `${playbackSpeed}×` : ''}
            </Text>
            <Text style={styles.timeTxt}>-{fmtTime(Math.max(0, total - currentTime))}</Text>
          </View>
        </View>

        {/* Transport Controls */}
        <View style={styles.transport}>
          <TouchableOpacity onPress={onToggleShuffle}>
            <Text style={[styles.sideIcon, { color: isShuffle ? accent : '#FFFFFF99' }]}>⇄</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onPrev}>
            <Text style={styles.stepIcon}>⏮</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onTogglePlay} style={styles.playBtn}>
            <Text style={styles.playIcon}>{isPlaying ? '⏸' : '▶'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onNext}>
            <Text style={styles.stepIcon}>⏭</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onCycleRepeat}>
            <Text style={[styles.sideIcon, { color: repeatMode !== 'off' ? accent : '#FFFFFF99' }]}>
              {repeatMode === 'one' ? '↻1' : '↻'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Speed & Sleep quick pills */}
        <View style={styles.utilRow}>
          {[0.75, 1, 1.25, 1.5, 2].map((r) => (
            <TouchableOpacity
              key={r}
              onPress={() => onChangeSpeed(r)}
              style={[styles.tinyPill, playbackSpeed === r && { backgroundColor: accent }]}>
              <Text style={styles.tinyTxt}>{r}×</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Bottom Mode Bar */}
        <View style={styles.bottomBar}>
          <TouchableOpacity onPress={() => setPanel(panel === 'lyrics' ? 'art' : 'lyrics')} style={[styles.modeBtn, panel === 'lyrics' && styles.modeActive]}>
            <Text style={styles.modeTxt}>❞</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => NativeAudio.openAirPlayPicker()} style={styles.modeBtn}>
            <Text style={styles.modeTxt}>◉</Text>
          </TouchableOpacity>
          {supportsHaptics && (
            <TouchableOpacity onPress={onToggleHaptics} style={[styles.modeBtn, hapticsEnabled && { backgroundColor: accent + '55' }]}>
              <Text style={styles.modeTxt}>〰</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => onSetSleep(sleepMinLeft > 0 ? 0 : 30)} style={[styles.modeBtn, sleepMinLeft > 0 && { backgroundColor: accent + '55' }]}>
            <Text style={[styles.modeTxt, { fontSize: 15 }]}>{sleepMinLeft > 0 ? `${sleepMinLeft}m` : '☾'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setPanel(panel === 'queue' ? 'art' : 'queue')} style={[styles.modeBtn, panel === 'queue' && styles.modeActive]}>
            <Text style={styles.modeTxt}>☰</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0C0C10', paddingHorizontal: 24, paddingBottom: 24 },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.62)' },
  grabWrap: { alignItems: 'center', paddingTop: 12, paddingBottom: 10 },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.38)' },
  artWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  compactHead: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  compactTitle: { fontSize: 17, fontWeight: '700', color: '#FFF' },
  compactSub: { fontSize: 13, color: '#BBBBCC' },
  midPanel: { flex: 1, marginVertical: 12 },
  panelHeader: { alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  panelTitle: { fontSize: 18, fontWeight: '700', color: '#FFF' },
  pillBtn: { backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  pillTxt: { color: '#FFF', fontSize: 12, fontWeight: '600' },
  lyricsBody: { color: '#FFFFFFEE', fontSize: 20, fontWeight: '600', lineHeight: 32 },
  lyricsInput: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, color: '#FFF', padding: 14, fontSize: 15, textAlignVertical: 'top' },
  saveBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  saveTxt: { color: '#FFF', fontWeight: '700', fontSize: 15 },
  queueRow: { alignItems: 'center', gap: 12, paddingVertical: 7 },
  titleRow: { alignItems: 'center', gap: 10, marginTop: 10 },
  mainTitle: { fontSize: 22, fontWeight: '800', color: '#FFF' },
  mainSub: { fontSize: 14, color: '#CCCCDD', marginTop: 2 },
  circleBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  circleIcon: { fontSize: 19, color: '#FFF', fontWeight: '700' },
  scrubWrap: { marginTop: 16 },
  barTouch: { paddingVertical: 12 },
  barTrack: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 3 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  timeTxt: { fontSize: 12, color: '#FFFFFFAA', fontVariant: ['tabular-nums'] },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', marginVertical: 14 },
  sideIcon: { fontSize: 21, fontWeight: '700', padding: 8 },
  stepIcon: { fontSize: 30, color: '#FFF', padding: 8 },
  playBtn: { width: 68, height: 68, borderRadius: 34, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { fontSize: 32, color: '#FFF' },
  utilRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 14 },
  tinyPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  tinyTxt: { color: '#FFF', fontSize: 11.5, fontWeight: '700' },
  bottomBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 },
  modeBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  modeActive: { backgroundColor: 'rgba(255,255,255,0.22)' },
  modeTxt: { color: '#FFFFFFCC', fontSize: 19, fontWeight: '700' },
});
