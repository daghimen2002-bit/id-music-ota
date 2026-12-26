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

  // Weight each word smoothly by visible character length (+ tiny pause on punctuation)
  const weights = wordTexts.map((w) => {
    const cleanLen = w.replace(/[\u064B-\u065F\u0670]/g, '').length;
    const base = Math.max(1.5, Math.min(16, cleanLen + 0.5));
    const punctPause = /[،,.!?؛؟]$/.test(w) ? 1.2 : 0;
    return base + punctPause;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const rawDur = Math.max(0.4, endSec - startSec);
  // Track exact line start-to-end duration, only capping unusually long instrumental gaps (>10s)
  const span = rawDur > 10 ? Math.min(rawDur * 0.94, Math.max(5.5, wordTexts.length * 1.15)) : rawDur * 0.96;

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
            ? Math.max(wStart + 0.06, timedWords![idx + 1].timeSec)
            : Math.max(wStart + 0.3, endSec);
        } else {
          wStart = startSec + (acc / totalWeight) * span;
          acc += weights[idx];
          wEnd = startSec + (acc / totalWeight) * span;
        }

        const wordDur = Math.max(0.06, wEnd - wStart);
        let styleObj: any;
        if (currentTime >= wEnd) {
          styleObj = styles.wordSung;
        } else if (currentTime >= wStart) {
          const p = Math.min(1, Math.max(0, (currentTime - wStart) / wordDur));
          // Smooth ease-out alpha ramp from upcoming (0.34) to full luminous white (1.0)
          const eased = 1 - (1 - p) * (1 - p);
          const alpha = 0.34 + 0.66 * eased;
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
    fontWeight: '700',
    textShadowColor: 'rgba(255, 255, 255, 0.72)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8,
  },
  wordSung: {
    color: 'rgba(255, 255, 255, 0.94)',
    fontWeight: '700',
  },
  wordUpcoming: {
    color: 'rgba(255, 255, 255, 0.30)',
    fontWeight: '700',
  },
});
