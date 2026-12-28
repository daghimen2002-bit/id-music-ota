import React from 'react';
import { View } from 'react-native';

interface IconProps {
  size?: number;
  color?: string;
}

/** Pure-View monochrome Play triangle (no iOS emoji box!) */
export const PlayIcon: React.FC<IconProps> = ({ size = 26, color = '#FFFFFF' }) => (
  <View
    style={{
      width: 0,
      height: 0,
      marginLeft: size * 0.14,
      borderTopWidth: size * 0.5,
      borderBottomWidth: size * 0.5,
      borderLeftWidth: size * 0.82,
      borderTopColor: 'transparent',
      borderBottomColor: 'transparent',
      borderLeftColor: color,
    }}
  />
);

/** Pure-View monochrome Pause bars (crisp Apple Music style) */
export const PauseIcon: React.FC<IconProps> = ({ size = 26, color = '#FFFFFF' }) => {
  const barW = Math.max(4, size * 0.25);
  const gap = Math.max(4, size * 0.24);
  const h = size * 0.92;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap }}>
      <View style={{ width: barW, height: h, borderRadius: barW * 0.4, backgroundColor: color }} />
      <View style={{ width: barW, height: h, borderRadius: barW * 0.4, backgroundColor: color }} />
    </View>
  );
};

/** Pure-View Skip Next icon (triangle + bar) */
export const NextIcon: React.FC<IconProps> = ({ size = 24, color = '#FFFFFF' }) => {
  const barW = Math.max(3, size * 0.16);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: 0,
          height: 0,
          borderTopWidth: size * 0.42,
          borderBottomWidth: size * 0.42,
          borderLeftWidth: size * 0.66,
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
          borderLeftColor: color,
        }}
      />
      <View
        style={{
          width: barW,
          height: size * 0.82,
          borderRadius: barW * 0.4,
          backgroundColor: color,
          marginLeft: 1,
        }}
      />
    </View>
  );
};

/** Pure-View Skip Previous icon (bar + left triangle) */
export const PrevIcon: React.FC<IconProps> = ({ size = 24, color = '#FFFFFF' }) => {
  const barW = Math.max(3, size * 0.16);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: barW,
          height: size * 0.82,
          borderRadius: barW * 0.4,
          backgroundColor: color,
          marginRight: 1,
        }}
      />
      <View
        style={{
          width: 0,
          height: 0,
          borderTopWidth: size * 0.42,
          borderBottomWidth: size * 0.42,
          borderRightWidth: size * 0.66,
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
          borderRightColor: color,
        }}
      />
    </View>
  );
};

/** Minimalist YouTube Music-style outline gear icon (thin white stroke, no filled background) */
export const SettingsGearIcon: React.FC<IconProps> = ({ size = 22, color = '#FFFFFF' }) => {
  const stroke = Math.max(1.5, size * 0.085);
  const outer = size * 0.72;
  const inner = size * 0.30;
  const toothW = Math.max(2.2, size * 0.13);
  const toothH = size * 0.96;
  const angles = ['0deg', '60deg', '120deg'];
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {angles.map((deg) => (
        <View
          key={deg}
          style={{
            position: 'absolute',
            width: toothW,
            height: toothH,
            borderRadius: toothW * 0.45,
            borderWidth: stroke * 0.85,
            borderColor: color,
            transform: [{ rotate: deg }],
          }}
        />
      ))}
      <View
        style={{
          width: outer,
          height: outer,
          borderRadius: outer / 2,
          backgroundColor: '#0A0B10',
          borderWidth: stroke,
          borderColor: color,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <View
          style={{
            width: inner,
            height: inner,
            borderRadius: inner / 2,
            borderWidth: stroke,
            borderColor: color,
          }}
        />
      </View>
    </View>
  );
};
