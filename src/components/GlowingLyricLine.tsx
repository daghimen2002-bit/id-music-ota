import React from 'react';
import { StyleSheet, Text } from 'react-native';
import type { LyricWord } from '../services/lyrics';

interface Props {
  text: string;
  startSec: number;
  endSec: number;
  currentTime: number;
  isRTL: boolean;
  fontSize?: number;
  lineHeight?: number;
  words?: LyricWord[];
}

/**
 * Apple Music Sing–style word-by-word glowing lyric line.
 * Uses exact Enhanced LRC (<mm:ss.xx>) word timestamps when provided;
 * otherwise computes smooth character-weighted progression across the line span.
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
  words: timedWords,
}) => {
  const hasExact = Array.isArray(timedWords) && timedWords.length >= 2;
  const wordTexts = hasExact
    ? timedWords!.map((w) => w.text)
    : text.trim().split(/\s+/).filter(Boolean);
  if (wordTexts.length === 0) return null;

  // Weight each word smoothly by visible length + slight pause factor for punctuation/long vowels
  const weights = wordTexts.map((w) => {
    const base = Math.max(2, Math.min(13, w.length + 1));
    const punctPause = /[،,.!?؛؟]$/.test(w) ? 1.8 : 0;
    return base + punctPause;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const rawSpan = Math.max(0.45, (endSec - startSec) * 0.90);
  const naturalMaxSpan = Math.max(1.5, wordTexts.length * 0.95);
  const span = Math.min(rawSpan, naturalMaxSpan);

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
      {wordTexts.map((word, idx) => {
        let wStart: number;
        let wEnd: number;
        if (hasExact) {
          wStart = timedWords![idx].timeSec;
          wEnd = idx + 1 < timedWords!.length
            ? Math.max(wStart + 0.08, timedWords![idx + 1].timeSec)
            : Math.max(wStart + 0.35, endSec);
        } else {
          wStart = startSec + (acc / totalWeight) * span;
          acc += weights[idx];
          wEnd = startSec + (acc / totalWeight) * span;
        }

        const wordDur = Math.max(0.08, wEnd - wStart);
        let styleObj: any;
        if (currentTime >= wEnd) {
          // Smoothly settled after spoken (slightly brighter than upcoming, like Apple Music Sing)
          styleObj = styles.wordSung;
        } else if (currentTime >= wStart) {
          const p = Math.min(1, Math.max(0, (currentTime - wStart) / wordDur));
          // Crisp luminous white ramp on the active spoken word without heavy blur cost
          const alpha = 0.72 + 0.28 * Math.sin(p * Math.PI * 0.5);
          styleObj = [
            styles.wordCurrent,
            { color: `rgba(255,255,255,${alpha.toFixed(3)})` },
          ];
        } else {
          styleObj = styles.wordUpcoming;
        }

        return (
          <Text key={`${idx}-${word}`} style={styleObj}>
            {word}
            {idx < wordTexts.length - 1 ? ' ' : ''}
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
    textShadowColor: 'rgba(255, 255, 255, 0.88)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8,
  },
  wordSung: {
    color: 'rgba(255, 255, 255, 0.54)',
    fontWeight: '700',
  },
  wordUpcoming: {
    color: 'rgba(255, 255, 255, 0.25)',
    fontWeight: '700',
  },
});
