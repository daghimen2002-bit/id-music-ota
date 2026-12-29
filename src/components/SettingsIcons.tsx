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
}> = ({ bg, size = 32, children }) => (
  <View
    style={[
      styles.badge,
      {
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.27),
        backgroundColor: bg,
      },
    ]}>
    {children}
  </View>
);

export const SunIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="4.5" fill={color} />
    <Path
      d="M12 2.2v2.1M12 19.7v2.1M4.93 4.93l1.48 1.48M17.59 17.59l1.48 1.48M2.2 12h2.1M19.7 12h2.1M4.93 19.07l1.48-1.48M17.59 6.41l1.48-1.48"
      stroke={color}
      strokeWidth={2.1}
      strokeLinecap="round"
    />
  </Svg>
);

export const MoonIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"
      fill={color}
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

export const RefreshIcon: React.FC<IconProps> = ({ size = 17, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M21 12a9 9 0 1 1-2.64-6.36L21 8"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Polyline
      points="21 3 21 8 16 8"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const HardDriveIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="2.5" y="4.5" width="19" height="15" rx="3.2" stroke={color} strokeWidth={2.05} />
    <Line x1="2.5" y1="13" x2="21.5" y2="13" stroke={color} strokeWidth={2.05} />
    <Circle cx="17" cy="16.2" r="1.25" fill={color} />
    <Circle cx="13.2" cy="16.2" r="1.25" fill={color} opacity={0.55} />
  </Svg>
);

export const TrashSvgIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke={color} strokeWidth={2.05} strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" stroke={color} strokeWidth={2.05} strokeLinecap="round" strokeLinejoin="round" />
    <Line x1="10" y1="11" x2="10" y2="17" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    <Line x1="14" y1="11" x2="14" y2="17" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
  </Svg>
);

export const SparklesSvgIcon: React.FC<IconProps> = ({ size = 17, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 2.5l2.2 6.1a2 2 0 0 0 1.2 1.2L21.5 12l-6.1 2.2a2 2 0 0 0-1.2 1.2L12 21.5l-2.2-6.1a2 2 0 0 0-1.2-1.2L2.5 12l6.1-2.2a2 2 0 0 0 1.2-1.2L12 2.5Z"
      fill={color}
    />
  </Svg>
);

export const ArchiveIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="2.5" y="3.5" width="19" height="5" rx="1.6" stroke={color} strokeWidth={2.05} />
    <Path d="M4.5 8.5v9.5a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5V8.5" stroke={color} strokeWidth={2.05} />
    <Line x1="9.5" y1="13.5" x2="14.5" y2="13.5" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
  </Svg>
);

/** Clean universal Apple / Lucide Wi-Fi symbol */
export const WifiSvgIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 18.6a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Z"
      fill={color}
    />
    <Path
      d="M8.46 15.54a5 5 0 0 1 7.08 0"
      stroke={color}
      strokeWidth={2.25}
      strokeLinecap="round"
    />
    <Path
      d="M4.93 12.01a10 10 0 0 1 14.14 0"
      stroke={color}
      strokeWidth={2.25}
      strokeLinecap="round"
    />
    <Path
      d="M1.42 8.5a15 15 0 0 1 21.16 0"
      stroke={color}
      strokeWidth={2.25}
      strokeLinecap="round"
    />
  </Svg>
);

/** Official YouTube Music concentric play disc symbol */
export const YoutubeMusicSvgIcon: React.FC<IconProps> = ({ size = 19, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="10.2" fill={color} />
    <Circle cx="12" cy="12" r="6" stroke="#FFFFFF" strokeWidth={1.35} />
    <Path d="M10.2 9.15l5.1 2.85-5.1 2.85v-5.7Z" fill="#FFFFFF" />
  </Svg>
);

export const GlobeSvgIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9.2" stroke={color} strokeWidth={2.05} />
    <Path d="M2.8 12h18.4" stroke={color} strokeWidth={1.9} />
    <Path d="M12 2.8a14.2 14.2 0 0 1 0 18.4M12 2.8a14.2 14.2 0 0 0 0 18.4" stroke={color} strokeWidth={1.9} />
  </Svg>
);

export const SpotlightSvgIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth={2.25} />
    <Line x1="16.2" y1="16.2" x2="20.6" y2="20.6" stroke={color} strokeWidth={2.45} strokeLinecap="round" />
  </Svg>
);

/** Official Apple Face ID SVG symbol */
export const FaceIdIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M4 8V6a2 2 0 0 1 2-2h2" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Path d="M16 4h2a2 2 0 0 1 2 2v2" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Path d="M20 16v2a2 2 0 0 1-2 2h-2" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Path d="M8 20H6a2 2 0 0 1-2-2v-2" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Line x1="9" y1="9.2" x2="9" y2="11.2" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Line x1="15" y1="9.2" x2="15" y2="11.2" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    <Path d="M12 9.2v3.6a1.1 1.1 0 0 1-1.1 1.1h-.4" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M8.8 15.9a4.5 4.5 0 0 0 6.4 0" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
