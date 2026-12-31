import React, { useCallback } from 'react';
import { FlatList, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import { TrackRow } from './TrackRow';
import type { Track } from '../types';

let FlashList: any = null;
try {
  FlashList = require('@shopify/flash-list').FlashList;
} catch {}

interface MemoItemProps {
  track: Track;
  tracks: Track[];
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isFavorite: boolean;
  isDownloaded: boolean;
  dlProgress?: number;
  accent: string;
  isRTL: boolean;
  numbered: boolean;
  allowDelete: boolean;
  selectMode: boolean;
  selected: boolean;
  cardStyle: boolean;
  minimalMeta: boolean;
  searchBadge?: 'Library' | 'YT';
  copied: boolean;
  onPressTrack: (tr: Track, list: Track[]) => void;
  onOpenMenu: (tr: Track) => void;
  onDownload: (tr: Track) => void;
  onFavorite: (tr: Track) => void;
  onPlayNext: (tr: Track) => void;
  onAddToPlaylist: (tr: Track) => void;
  onCopyLink: (tr: Track) => void;
  onDelete?: (tr: Track) => void;
}

const MemoTrackItem: React.FC<MemoItemProps> = React.memo(({
  track,
  tracks,
  index,
  isCurrent,
  isPlaying,
  isFavorite,
  isDownloaded,
  dlProgress,
  accent,
  isRTL,
  numbered,
  allowDelete,
  selectMode,
  selected,
  cardStyle,
  minimalMeta,
  searchBadge,
  copied,
  onPressTrack,
  onOpenMenu,
  onDownload,
  onFavorite,
  onPlayNext,
  onAddToPlaylist,
  onCopyLink,
  onDelete,
}) => {
  const handlePress = useCallback(() => onPressTrack(track, tracks), [onPressTrack, track, tracks]);
  const handleMenu = useCallback(() => onOpenMenu(track), [onOpenMenu, track]);
  const handleDownload = useCallback(() => onDownload(track), [onDownload, track]);
  const handleFavorite = useCallback(() => onFavorite(track), [onFavorite, track]);
  const handlePlayNext = useCallback(() => onPlayNext(track), [onPlayNext, track]);
  const handleAddToPlaylist = useCallback(() => onAddToPlaylist(track), [onAddToPlaylist, track]);
  const handleCopyLink = useCallback(() => onCopyLink(track), [onCopyLink, track]);
  const handleDelete = useCallback(() => onDelete?.(track), [onDelete, track]);

  const canCopy = track.source === 'youtube' && Boolean(track.externalURL || track.youtubeVideoId);

  return (
    <TrackRow
      track={track}
      isCurrent={isCurrent}
      isPlaying={isPlaying}
      isFavorite={isFavorite}
      isDownloaded={isDownloaded}
      dlProgress={dlProgress}
      accent={accent}
      isRTL={isRTL}
      indexNumber={numbered ? index + 1 : undefined}
      staggerIndex={index < 10 ? index : undefined}
      selectMode={selectMode}
      selected={selected}
      cardStyle={cardStyle}
      minimalMeta={minimalMeta}
      searchBadge={searchBadge}
      onPress={handlePress}
      onOpenMenu={handleMenu}
      onDownload={handleDownload}
      onFavorite={handleFavorite}
      onPlayNext={handlePlayNext}
      onAddToPlaylist={handleAddToPlaylist}
      onCopyLink={canCopy ? handleCopyLink : undefined}
      copied={copied}
      onDelete={allowDelete && onDelete ? handleDelete : undefined}
    />
  );
});

export interface VirtualizedTrackListProps {
  tracks: Track[];
  currentTrackId?: string;
  isPlaying?: boolean;
  favoriteIds: Set<string>;
  isTrackDownloaded: (tr: Track) => boolean;
  dlProgress: Record<string, number>;
  accent: string;
  isRTL: boolean;
  numbered?: boolean;
  allowDelete?: boolean;
  selectMode?: boolean;
  selectedIdSet?: Set<string> | null;
  cardStyle?: boolean;
  minimalMeta?: boolean;
  searchBadge?: 'Library' | 'YT';
  copiedTrackId?: string | null;
  onPressTrack: (tr: Track, list: Track[]) => void;
  onOpenMenu: (tr: Track) => void;
  onDownload: (tr: Track) => void;
  onFavorite: (tr: Track) => void;
  onPlayNext: (tr: Track) => void;
  onAddToPlaylist: (tr: Track) => void;
  onCopyLink: (tr: Track) => void;
  onDelete?: (tr: Track) => void;
  ListHeaderComponent?: React.ReactElement | null;
  ListFooterComponent?: React.ReactElement | null;
  ListEmptyComponent?: React.ReactElement | null;
  contentContainerStyle?: StyleProp<ViewStyle>;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  listRef?: React.RefObject<any>;
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  keyboardDismissMode?: 'none' | 'interactive' | 'on-drag';
}

export const VirtualizedTrackList: React.FC<VirtualizedTrackListProps> = React.memo(({
  tracks,
  currentTrackId,
  isPlaying = false,
  favoriteIds,
  isTrackDownloaded,
  dlProgress,
  accent,
  isRTL,
  numbered = false,
  allowDelete = false,
  selectMode = false,
  selectedIdSet,
  cardStyle = false,
  minimalMeta = false,
  searchBadge,
  copiedTrackId,
  onPressTrack,
  onOpenMenu,
  onDownload,
  onFavorite,
  onPlayNext,
  onAddToPlaylist,
  onCopyLink,
  onDelete,
  ListHeaderComponent,
  ListFooterComponent,
  ListEmptyComponent,
  contentContainerStyle,
  onScroll,
  listRef,
  keyboardShouldPersistTaps = 'handled',
  keyboardDismissMode = 'interactive',
}) => {
  const keyExtractor = useCallback((item: Track, idx: number) => item.id || `tr-${idx}`, []);

  const renderItem = useCallback(
    ({ item, index }: { item: Track; index: number }) => (
      <MemoTrackItem
        track={item}
        tracks={tracks}
        index={index}
        isCurrent={currentTrackId === item.id}
        isPlaying={isPlaying}
        isFavorite={favoriteIds.has(item.id)}
        isDownloaded={isTrackDownloaded(item)}
        dlProgress={dlProgress[item.id]}
        accent={accent}
        isRTL={isRTL}
        numbered={numbered}
        allowDelete={allowDelete}
        selectMode={selectMode}
        selected={Boolean(selectedIdSet?.has(item.id))}
        cardStyle={cardStyle}
        minimalMeta={minimalMeta}
        searchBadge={searchBadge}
        copied={copiedTrackId === item.id}
        onPressTrack={onPressTrack}
        onOpenMenu={onOpenMenu}
        onDownload={onDownload}
        onFavorite={onFavorite}
        onPlayNext={onPlayNext}
        onAddToPlaylist={onAddToPlaylist}
        onCopyLink={onCopyLink}
        onDelete={onDelete}
      />
    ),
    [
      tracks,
      currentTrackId,
      isPlaying,
      favoriteIds,
      isTrackDownloaded,
      dlProgress,
      accent,
      isRTL,
      numbered,
      allowDelete,
      selectMode,
      selectedIdSet,
      cardStyle,
      minimalMeta,
      searchBadge,
      copiedTrackId,
      onPressTrack,
      onOpenMenu,
      onDownload,
      onFavorite,
      onPlayNext,
      onAddToPlaylist,
      onCopyLink,
      onDelete,
    ],
  );

  if (FlashList) {
    return (
      <FlashList
        ref={listRef}
        data={tracks}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        estimatedItemSize={76}
        ListHeaderComponent={ListHeaderComponent}
        ListFooterComponent={ListFooterComponent}
        ListEmptyComponent={ListEmptyComponent}
        contentContainerStyle={contentContainerStyle}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        keyboardDismissMode={keyboardDismissMode}
      />
    );
  }

  return (
    <FlatList
      ref={listRef}
      data={tracks}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      ListHeaderComponent={ListHeaderComponent}
      ListFooterComponent={ListFooterComponent}
      ListEmptyComponent={ListEmptyComponent}
      contentContainerStyle={contentContainerStyle}
      onScroll={onScroll}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      keyboardDismissMode={keyboardDismissMode}
      initialNumToRender={12}
      maxToRenderPerBatch={10}
      windowSize={7}
      removeClippedSubviews
    />
  );
});
