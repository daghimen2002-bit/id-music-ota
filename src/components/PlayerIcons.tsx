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
