import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

interface IconProps {
  size?: number;
  color: string;
}

export const SettingsIconBadge: React.FC<{
  bg: string;
  size?: number;
  children: React.ReactNode;
}> = ({ bg, size = 30, children }) => (
  <View
    style={[
      styles.badge,
      {
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        backgroundColor: bg,
      },
    ]}>
    {children}
  </View>
);

export const SunIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="4.2" fill={color} stroke={color} strokeWidth={1.6} />
    <Line x1="12" y1="2.2" x2="12" y2="4.6" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Line x1="12" y1="19.4" x2="12" y2="21.8" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Line x1="4.9" y1="4.9" x2="6.6" y2="6.6" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Line x1="17.4" y1="17.4" x2="19.1" y2="19.1" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Line x1="2.2" y1="12" x2="4.6" y2="12" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Line x1="19.4" y1="12" x2="21.8" y2="12" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Line x1="4.9" y1="19.1" x2="6.6" y2="17.4" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Line x1="17.4" y1="6.6" x2="19.1" y2="4.9" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

export const MoonIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"
      fill={color}
      stroke={color}
      strokeWidth={1.6}
      strokeLinejoin="round"
    />
  </Svg>
);

export const ChevronIcon: React.FC<IconProps & { isRTL?: boolean }> = ({
  size = 16,
  color,
  isRTL = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Polyline
      points={isRTL ? '15 6 9 12 15 18' : '9 6 15 12 9 18'}
      stroke={color}
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const CheckIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Polyline
      points="4.5 12.5 9.5 17.5 19.5 6.8"
      stroke={color}
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const RefreshIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M20.5 12a8.5 8.5 0 1 1-2.5-6"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
    />
    <Polyline
      points="18 2.8 18.2 6.8 14.2 6.8"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const HardDriveIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="3" y="5" width="18" height="14" rx="3.2" stroke={color} strokeWidth={2} />
    <Line x1="3.5" y1="13" x2="20.5" y2="13" stroke={color} strokeWidth={2} />
    <Circle cx="16.8" cy="16" r="1.2" fill={color} />
  </Svg>
);

export const TrashSvgIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Line x1="4" y1="6.5" x2="20" y2="6.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Path d="M9 6.5V4.8a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4.8v1.7" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Path d="M6.5 6.5l1 12.2a2 2 0 0 0 2 1.8h5a2 2 0 0 0 2-1.8l1-12.2" stroke={color} strokeWidth={2} strokeLinejoin="round" />
  </Svg>
);

export const SparklesSvgIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3.2l1.9 5.3a2 2 0 0 0 1.2 1.2l5.3 1.9-5.3 1.9a2 2 0 0 0-1.2 1.2L12 20l-1.9-5.3a2 2 0 0 0-1.2-1.2L3.6 11.6l5.3-1.9a2 2 0 0 0 1.2-1.2L12 3.2Z"
      fill={color}
      stroke={color}
      strokeWidth={1.1}
      strokeLinejoin="round"
    />
  </Svg>
);

export const ArchiveIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="3" y="4" width="18" height="4.5" rx="1.6" stroke={color} strokeWidth={2} />
    <Path d="M5 8.5v9a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 17.5v-9" stroke={color} strokeWidth={2} />
    <Line x1="9.5" y1="13" x2="14.5" y2="13" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

export const WifiSvgIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 9a13 13 0 0 1 18 0" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Path d="M6.5 12.6a8.2 8.2 0 0 1 11 0" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Path d="M9.8 16a3.6 3.6 0 0 1 4.4 0" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Circle cx="12" cy="19.2" r="1.4" fill={color} />
  </Svg>
);

export const YoutubeMusicSvgIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9.2" stroke={color} strokeWidth={2} />
    <Circle cx="12" cy="12" r="5.6" stroke={color} strokeWidth={1.3} opacity={0.55} />
    <Path d="M10.4 9.5a.5.5 0 0 1 .76-.43l4.1 2.5a.5.5 0 0 1 0 .86l-4.1 2.5a.5.5 0 0 1-.76-.43v-5Z" fill={color} />
  </Svg>
);

export const GlobeSvgIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={2} />
    <Path d="M3.5 12h17M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" stroke={color} strokeWidth={1.8} />
  </Svg>
);

export const SpotlightSvgIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="11" cy="11" r="6.8" stroke={color} strokeWidth={2.1} />
    <Line x1="16" y1="16" x2="20.4" y2="20.4" stroke={color} strokeWidth={2.3} strokeLinecap="round" />
  </Svg>
);

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
