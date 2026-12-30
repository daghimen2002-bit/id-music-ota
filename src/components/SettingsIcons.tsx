import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Polyline } from 'react-native-svg';

interface IconProps {
  size?: number;
  color: string;
}

export const SettingsIconBadge: React.FC<{
  bg?: string;
  size?: number;
  children: React.ReactNode;
}> = ({ bg = 'transparent', size = 28, children }) => (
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

export const ChevronIcon: React.FC<IconProps & { isRTL?: boolean }> = ({
  size = 15,
  color,
  isRTL = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Polyline
      points={isRTL ? '14.5 6.5 9 12 14.5 17.5' : '9.5 6.5 15 12 9.5 17.5'}
      stroke={color}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const CheckIcon: React.FC<IconProps> = ({ size = 18, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Polyline
      points="5 12.5 9.8 17.2 19 7"
      stroke={color}
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

/** SF Symbol: arrow.clockwise */
export const RefreshIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M20.2 12a8.2 8.2 0 1 1-2.4-5.8L20.2 8.5"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Polyline
      points="20.2 4 20.2 8.5 15.7 8.5"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

/** SF Symbol: internaldrive (sleek tapered perspective drive, not a chunky box) */
export const HardDriveIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M4.2 13.5l2.1-6.7A2.2 2.2 0 0 1 8.4 5.2h7.2a2.2 2.2 0 0 1 2.1 1.6l2.1 6.7"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M3.5 14.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v2.2a2.1 2.1 0 0 1-2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1v-2.2Z"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Circle cx="16.8" cy="15.7" r="1" fill={color} />
  </Svg>
);

/** SF Symbol: trash */
export const TrashSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M4.5 6.5h15M9 6.5V4.8A1.8 1.8 0 0 1 10.8 3h2.4A1.8 1.8 0 0 1 15 4.8v1.7"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M6.3 6.5l.9 12.2a2 2 0 0 0 2 1.8h5.6a2 2 0 0 0 2-1.8l.9-12.2"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Line x1="10.2" y1="10.5" x2="10.5" y2="16.5" stroke={color} strokeWidth={1.55} strokeLinecap="round" />
    <Line x1="13.8" y1="10.5" x2="13.5" y2="16.5" stroke={color} strokeWidth={1.55} strokeLinecap="round" />
  </Svg>
);

/** SF Symbol: sparkles */
export const SparklesSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M10.5 3.5l1.55 4.35a1.5 1.5 0 0 0 .92.92L17.3 10.3l-4.33 1.55a1.5 1.5 0 0 0-.92.92L10.5 17.1l-1.55-4.33a1.5 1.5 0 0 0-.92-.92L3.7 10.3l4.33-1.53a1.5 1.5 0 0 0 .92-.92L10.5 3.5Z"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M18.2 14.5l.65 1.75a.6.6 0 0 0 .35.35l1.75.65-1.75.65a.6.6 0 0 0-.35.35l-.65 1.75-.65-1.75a.6.6 0 0 0-.35-.35l-1.75-.65 1.75-.65a.6.6 0 0 0 .35-.35l.65-1.75Z"
      stroke={color}
      strokeWidth={1.45}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

/** SF Symbol: archivebox */
export const ArchiveIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M3.8 5.2A1.7 1.7 0 0 1 5.5 3.5h13a1.7 1.7 0 0 1 1.7 1.7v2a1.3 1.3 0 0 1-1.3 1.3H5.1a1.3 1.3 0 0 1-1.3-1.3v-2Z"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M5.2 8.5v9.4a2.3 2.3 0 0 0 2.3 2.3h9a2.3 2.3 0 0 0 2.3-2.3V8.5"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Line x1="9.6" y1="13" x2="14.4" y2="13" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
  </Svg>
);

/** SF Symbol: wifi */
export const WifiSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="18.6" r="1.2" fill={color} />
    <Path
      d="M8.6 15.4a4.8 4.8 0 0 1 6.8 0"
      stroke={color}
      strokeWidth={1.65}
      strokeLinecap="round"
    />
    <Path
      d="M5.5 12.2a9.2 9.2 0 0 1 13 0"
      stroke={color}
      strokeWidth={1.65}
      strokeLinecap="round"
    />
    <Path
      d="M2.5 9a13.5 13.5 0 0 1 19 0"
      stroke={color}
      strokeWidth={1.65}
      strokeLinecap="round"
    />
  </Svg>
);

/** SF Symbol: play.circle */
export const YoutubeMusicSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={1.6} />
    <Path
      d="M10.2 8.9l5.2 3.1-5.2 3.1V8.9Z"
      stroke={color}
      strokeWidth={1.55}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

/** SF Symbol: globe */
export const GlobeSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="8.8" stroke={color} strokeWidth={1.6} />
    <Path d="M3.4 12h17.2" stroke={color} strokeWidth={1.5} strokeLinecap="round" />
    <Path
      d="M12 3.2a13.2 13.2 0 0 1 0 17.6M12 3.2a13.2 13.2 0 0 0 0 17.6"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  </Svg>
);

/** SF Symbol: magnifyingglass */
export const SpotlightSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="10.8" cy="10.8" r="6.6" stroke={color} strokeWidth={1.65} />
    <Line x1="15.6" y1="15.6" x2="20.2" y2="20.2" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
  </Svg>
);

/** SF Symbol: faceid */
export const FaceIdIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M4.2 8.2V6.3a2.1 2.1 0 0 1 2.1-2.1h1.9" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Path d="M15.8 4.2h1.9a2.1 2.1 0 0 1 2.1 2.1v1.9" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Path d="M19.8 15.8v1.9a2.1 2.1 0 0 1-2.1 2.1h-1.9" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Path d="M8.2 19.8H6.3a2.1 2.1 0 0 1-2.1-2.1v-1.9" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Line x1="9" y1="9" x2="9" y2="11" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Line x1="15" y1="9" x2="15" y2="11" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Path d="M12 9v3.7a1 1 0 0 1-1 1h-.4" stroke={color} strokeWidth={1.55} strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M8.8 15.9a4.4 4.4 0 0 0 6.4 0" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
  </Svg>
);

/** SF Symbol: music.note */
export const MusicNoteSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M9.5 17.5V6.4a1.2 1.2 0 0 1 .85-1.15l7.2-2.1A.9.9 0 0 1 18.7 4v10.5"
      stroke={color}
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Circle cx="7" cy="17.5" r="2.6" stroke={color} strokeWidth={1.65} />
    <Circle cx="16.1" cy="14.7" r="2.6" stroke={color} strokeWidth={1.65} />
  </Svg>
);

/** SF Symbol: arrow.down.circle */
export const DownloadArrowIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={1.6} />
    <Line x1="12" y1="8" x2="12" y2="15.4" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Polyline
      points="8.8 12.6 12 15.8 15.2 12.6"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

/** SF Symbol: waveform */
export const WaveformSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Line x1="4" y1="10" x2="4" y2="14" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Line x1="8" y1="7" x2="8" y2="17" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Line x1="12" y1="4.5" x2="12" y2="19.5" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Line x1="16" y1="7" x2="16" y2="17" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Line x1="20" y1="10" x2="20" y2="14" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
  </Svg>
);

/** SF Symbol: paintpalette */
export const PaintPaletteSvgIcon: React.FC<IconProps> = ({ size = 20, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3.2a8.8 8.8 0 0 0 0 17.6c1.2 0 1.9-.7 1.9-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6h1.9a4.3 4.3 0 0 0 4.3-4.3c0-4.3-3.9-7.8-8.8-7.8Z"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Circle cx="7.8" cy="11.2" r="1.1" fill={color} />
    <Circle cx="10.2" cy="7.6" r="1.1" fill={color} />
    <Circle cx="14.4" cy="7.6" r="1.1" fill={color} />
    <Circle cx="16.6" cy="11.2" r="1.1" fill={color} />
  </Svg>
);

/** SF Symbol: eye / eye.slash */
export const EyeSvgIcon: React.FC<IconProps & { slashed?: boolean }> = ({
  size = 19,
  color,
  slashed = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Circle cx="12" cy="12" r="2.6" stroke={color} strokeWidth={1.6} />
    {slashed ? (
      <Line x1="4" y1="4" x2="20" y2="20" stroke={color} strokeWidth={1.65} strokeLinecap="round" />
    ) : null}
  </Svg>
);

/** SF Symbol: arrow.up.right.square */
export const ExternalLinkSvgIcon: React.FC<IconProps> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M14 4.5h5.5V10"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Line x1="10.5" y1="13.5" x2="19.3" y2="4.7" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    <Path
      d="M18.5 13.5v4.2a2.1 2.1 0 0 1-2.1 2.1H6.3a2.1 2.1 0 0 1-2.1-2.1V7.6a2.1 2.1 0 0 1 2.1-2.1h4.2"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
