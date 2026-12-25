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
export const GlowingLyricLine: React.FC<Props> = ({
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

  // Weight each word slightly by length so longer Arabic/English words stay glowing naturally
  const weights = words.map((w) => Math.max(2, w.length + 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  // Leave slight tail breathing room (90% of span) so the final word glows right before next line
  const span = Math.max(0.45, (endSec - startSec) * 0.90);
  const elapsed = Math.max(0, currentTime + 0.08 - startSec);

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
        const isCurrentWord = elapsed >= wStart && elapsed < wEnd;
        const isSung = elapsed >= wEnd;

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
};

const styles = StyleSheet.create({
  base: {
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  wordCurrent: {
    color: '#FFFFFF',
    textShadowColor: 'rgba(255, 255, 255, 0.95)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 18,
  },
  wordSung: {
    color: '#FFFFFF',
    textShadowColor: 'rgba(255, 255, 255, 0.45)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 10,
  },
  wordUpcoming: {
    color: 'rgba(255, 255, 255, 0.34)',
    textShadowColor: 'transparent',
    textShadowRadius: 0,
  },
});
