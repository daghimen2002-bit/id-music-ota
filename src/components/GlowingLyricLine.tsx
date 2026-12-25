import React from 'react';
import { StyleSheet, Text } from 'react-native';

interface Props {
  text: string;
  startSec: number;
  endSec: number;
  currentTime: number;
  isRTL: boolean;
  fontSize?: number;
  lineHeight?: number;
}

/**
 * Word-by-word glowing white lyric line (Apple Music Sing style).
 * Zero underline progress bar — each word smoothly lights up bright white as it is sung!
 * Splits strictly on whitespace so Arabic cursive shaping inside every word stays 100% intact.
 */
export const GlowingLyricLine: React.FC<Props> = React.memo(({
  text,
  startSec,
  endSec,
  currentTime,
  isRTL,
  fontSize = 26,
  lineHeight = 39,
}) => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  // Weight each word slightly by length so longer Arabic/English words stay lit naturally
  const weights = words.map((w) => Math.max(2, Math.min(12, w.length + 1)));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  // Cap line singing span so long instrumental pauses never stretch a short line slowly!
  const rawSpan = Math.max(0.45, (endSec - startSec) * 0.90);
  const naturalMaxSpan = Math.max(1.2, words.length * 0.72);
  const span = Math.min(rawSpan, naturalMaxSpan);
  const elapsed = Math.max(0, currentTime + 0.06 - startSec);
  const lineFinished = elapsed >= span + 0.25;

  let acc = 0;
  return (
    <Text
      style={[
        styles.base,
        {
          fontSize,
          lineHeight,
          textAlign: isRTL ? 'right' : 'left',
          writingDirection: isRTL ? 'rtl' : 'ltr',
        },
      ]}>
      {words.map((word, idx) => {
        const wStart = (acc / totalWeight) * span;
        acc += weights[idx];
        const wEnd = (acc / totalWeight) * span;
        const isCurrentWord = !lineFinished && elapsed >= wStart && elapsed < wEnd;
        const isSung = lineFinished || elapsed >= wEnd;

        return (
          <Text
            key={`${idx}-${word}`}
            style={
              isCurrentWord
                ? styles.wordCurrent
                : isSung
                ? styles.wordSung
                : styles.wordUpcoming
            }>
            {word}
            {idx < words.length - 1 ? ' ' : ''}
          </Text>
        );
      })}
    </Text>
  );
});

const styles = StyleSheet.create({
  base: {
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  wordCurrent: {
    color: '#FFFFFF',
    fontWeight: '900',
    textShadowColor: 'rgba(255, 255, 255, 0.85)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8,
  },
  wordSung: {
    color: 'rgba(255, 255, 255, 0.50)',
    fontWeight: '700',
  },
  wordUpcoming: {
    color: 'rgba(255, 255, 255, 0.26)',
    fontWeight: '700',
  },
});
