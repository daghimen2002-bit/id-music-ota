import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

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

/** Minimalist YouTube Music-style outline gear icon (thin stroke, no filled background) */
export const SettingsGearIcon: React.FC<IconProps & { bgColor?: string }> = ({ size = 22, color = '#FFFFFF', bgColor = '#000000' }) => {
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
          backgroundColor: bgColor,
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

interface TabIconProps {
  size?: number;
  color: string;
  active: boolean;
  bgColor?: string;
}

/** Sleek rounded Settings gear SVG icon (SF Symbols / Lucide aesthetic) */
export const TabSettingsIcon: React.FC<TabIconProps> = ({ size = 26, color, active, bgColor = '#FFFFFF' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {active ? (
      <>
        <Path
          d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
          fill={color}
          stroke={color}
          strokeWidth={0.6}
          strokeLinejoin="round"
        />
        <Circle cx="12" cy="12" r="3.4" fill={bgColor} />
      </>
    ) : (
      <>
        <Path
          d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
          stroke={color}
          strokeWidth={2.05}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx="12" cy="12" r="3" stroke={color} strokeWidth={2.05} />
      </>
    )}
  </Svg>
);

/** Sleek rounded Home SVG icon (SF Symbols / Apple Music aesthetic) */
export const TabHomeIcon: React.FC<TabIconProps> = ({ size = 26, color, active, bgColor = '#FFFFFF' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {active ? (
      <>
        <Path
          d="M11.3 2.5a1.1 1.1 0 0 1 1.4 0l8.2 6.8a1.4 1.4 0 0 1 .5 1.1V19a2.5 2.5 0 0 1-2.5 2.5H5.1A2.5 2.5 0 0 1 2.6 19v-8.6a1.4 1.4 0 0 1 .5-1.1l8.2-6.8Z"
          fill={color}
        />
        <Path
          d="M9.6 21.5v-5.3a2.4 2.4 0 0 1 4.8 0v5.3"
          fill={bgColor}
        />
      </>
    ) : (
      <Path
        d="M3.2 10.6 11.3 3.7a1.1 1.1 0 0 1 1.4 0l8.1 6.9a1.1 1.1 0 0 1 .4.85V19a2.2 2.2 0 0 1-2.2 2.2H15v-5.4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v5.4H5a2.2 2.2 0 0 1-2.2-2.2v-7.55a1.1 1.1 0 0 1 .4-.85Z"
        stroke={color}
        strokeWidth={2.1}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )}
  </Svg>
);

/** Compass / Explore SVG icon */
export const TabExploreIcon: React.FC<TabIconProps> = ({ size = 25, color, active }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={active ? 2.4 : 2.05} />
    <Path
      d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1 5.1-2.1Z"
      fill={active ? color : 'none'}
      stroke={color}
      strokeWidth={1.85}
      strokeLinejoin="round"
    />
  </Svg>
);

/** Sleek rounded Videos / Play-Square SVG icon (crisp rounded play cutout when active) */
export const TabVideosIcon: React.FC<TabIconProps> = ({ size = 26, color, active, bgColor = '#FFFFFF' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {active ? (
      <>
        <Rect x="2.5" y="3.5" width="19" height="17" rx="5.2" fill={color} />
        <Path
          d="M10.1 8.85a.9.9 0 0 1 1.36-.77l5.2 3.15a.9.9 0 0 1 0 1.54l-5.2 3.15a.9.9 0 0 1-1.36-.77V8.85Z"
          fill={bgColor}
        />
      </>
    ) : (
      <>
        <Rect
          x="2.8"
          y="3.8"
          width="18.4"
          height="16.4"
          rx="4.8"
          stroke={color}
          strokeWidth={2.1}
        />
        <Path
          d="M10.2 9.05a.7.7 0 0 1 1.06-.6l4.65 2.95a.7.7 0 0 1 0 1.2l-4.65 2.95a.7.7 0 0 1-1.06-.6V9.05Z"
          fill={color}
        />
      </>
    )}
  </Svg>
);

/** Sleek rounded Music Library / Stack SVG icon (Apple Music / iOS aesthetic) */
export const TabLibraryIcon: React.FC<TabIconProps> = ({ size = 26, color, active, bgColor = '#FFFFFF' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {active ? (
      <>
        <Path d="M7.2 3.2h9.6a1.1 1.1 0 0 1 0 2.2H7.2a1.1 1.1 0 0 1 0-2.2Z" fill={color} />
        <Path d="M5.1 6.7h13.8a1.1 1.1 0 0 1 0 2.2H5.1a1.1 1.1 0 0 1 0-2.2Z" fill={color} />
        <Rect x="2.5" y="10.2" width="19" height="11" rx="3.4" fill={color} />
        <Circle cx="12" cy="15.7" r="2.2" fill={bgColor} />
      </>
    ) : (
      <>
        <Line x1="7.5" y1="4.2" x2="16.5" y2="4.2" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
        <Line x1="5.2" y1="7.7" x2="18.8" y2="7.7" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
        <Rect x="3" y="11" width="18" height="9.8" rx="3" stroke={color} strokeWidth={2.1} />
        <Circle cx="12" cy="15.9" r="1.9" stroke={color} strokeWidth={1.9} />
      </>
    )}
  </Svg>
);

/** Sleek rounded Search magnifying glass SVG icon */
export const TabSearchIcon: React.FC<TabIconProps> = ({ size = 26, color, active }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle
      cx="11"
      cy="11"
      r="7.1"
      stroke={color}
      strokeWidth={active ? 2.75 : 2.2}
    />
    <Line
      x1="16.3"
      y1="16.3"
      x2="20.6"
      y2="20.6"
      stroke={color}
      strokeWidth={active ? 2.85 : 2.3}
      strokeLinecap="round"
    />
  </Svg>
);

/** Clean outline Notification Bell icon for header */
export const NotificationBellIcon: React.FC<IconProps> = ({ size = 22, color = '#FFFFFF' }) => {
  const stroke = Math.max(1.6, size * 0.085);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Top knob */}
      <View
        style={{
          width: size * 0.18,
          height: size * 0.14,
          borderTopLeftRadius: size * 0.09,
          borderTopRightRadius: size * 0.09,
          backgroundColor: color,
          marginBottom: -1,
        }}
      />
      {/* Bell dome */}
      <View
        style={{
          width: size * 0.62,
          height: size * 0.56,
          borderTopLeftRadius: size * 0.31,
          borderTopRightRadius: size * 0.31,
          borderWidth: stroke,
          borderBottomWidth: 0,
          borderColor: color,
        }}
      />
      {/* Bell flare base */}
      <View
        style={{
          width: size * 0.78,
          height: stroke,
          borderRadius: stroke / 2,
          backgroundColor: color,
        }}
      />
      {/* Clapper */}
      <View
        style={{
          width: size * 0.22,
          height: size * 0.12,
          borderBottomLeftRadius: size * 0.11,
          borderBottomRightRadius: size * 0.11,
          backgroundColor: color,
          marginTop: 1,
        }}
      />
    </View>
  );
};

/** Compact 5-bar Haptics / Audio Waveform icon for NowPlayingModal */
export const HapticsWaveIcon: React.FC<{ size?: number; color?: string; active?: boolean }> = ({
  size = 20,
  color = '#FFFFFF',
  active = false,
}) => {
  const barW = Math.max(2.1, size * 0.11);
  const gap = Math.max(2, size * 0.10);
  const heights = active ? [0.42, 0.78, 1.0, 0.78, 0.42] : [0.34, 0.62, 0.88, 0.62, 0.34];
  return (
    <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap }}>
      {heights.map((ratio, idx) => (
        <View
          key={idx}
          style={{
            width: barW,
            height: size * ratio,
            borderRadius: barW / 2,
            backgroundColor: color,
            opacity: active ? 1 : 0.75,
          }}
        />
      ))}
    </View>
  );
};

/** Crisp Crescent Moon icon for Sleep Timer button in NowPlayingModal */
export const SleepMoonIcon: React.FC<{ size?: number; color?: string; bgColor?: string }> = ({
  size = 20,
  color = '#FFFFFF',
  bgColor = '#141418',
}) => {
  const moon = size * 0.78;
  const cutout = moon * 0.82;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: moon,
          height: moon,
          borderRadius: moon / 2,
          backgroundColor: color,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <View
          style={{
            position: 'absolute',
            top: -moon * 0.16,
            right: -moon * 0.22,
            width: cutout,
            height: cutout,
            borderRadius: cutout / 2,
            backgroundColor: bgColor,
          }}
        />
      </View>
    </View>
  );
};

/** Crisp bare emerald-green vector checkmark (no circle, no border ring) with subtle dark shadow */
export const DownloadedCheckBadge: React.FC<{ size?: number }> = ({ size = 14 }) => {
  const stroke = Math.max(2.4, size * 0.22);
  const checkW = size * 0.42;
  const checkH = size * 0.78;
  return (
    <View
      pointerEvents="none"
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000000',
        shadowOpacity: 0.75,
        shadowRadius: 2.5,
        shadowOffset: { width: 0, height: 1 },
        elevation: 3,
      }}>
      <View
        style={{
          width: checkW,
          height: checkH,
          borderRightWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: '#22C55E',
          borderBottomRightRadius: 1,
          marginTop: -size * 0.14,
          transform: [{ rotate: '42deg' }],
        }}
      />
    </View>
  );
};

/** Minimalist history clock icon for Recent searches rows */
export const HistoryClockIcon: React.FC<IconProps> = ({ size = 18, color = '#8E8E93' }) => {
  const stroke = Math.max(1.5, size * 0.1);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: stroke,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <View
        style={{
          position: 'absolute',
          top: size * 0.22,
          width: stroke,
          height: size * 0.28,
          borderRadius: stroke / 2,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          position: 'absolute',
          top: size * 0.45,
          left: size * 0.45,
          width: size * 0.24,
          height: stroke,
          borderRadius: stroke / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
};

/** Diagonal fill-in arrow (↖ in LTR, ↗ in RTL) for search query autofill */
export const DiagonalFillArrowIcon: React.FC<IconProps & { isRTL?: boolean }> = ({
  size = 16,
  color = '#8E8E93',
  isRTL = false,
}) => {
  const stroke = Math.max(1.6, size * 0.11);
  const head = size * 0.42;
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ scaleX: isRTL ? -1 : 1 }],
      }}>
      <View
        style={{
          width: head,
          height: head,
          borderTopWidth: stroke,
          borderLeftWidth: stroke,
          borderColor: color,
          position: 'absolute',
          top: size * 0.18,
          left: size * 0.18,
        }}
      />
      <View
        style={{
          width: size * 0.68,
          height: stroke,
          borderRadius: stroke / 2,
          backgroundColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
};

/** Clean back chevron (< in LTR, > in RTL) */
export const BackChevronIcon: React.FC<IconProps & { isRTL?: boolean }> = ({
  size = 18,
  color = '#FFFFFF',
  isRTL = false,
}) => {
  const stroke = Math.max(2, size * 0.13);
  const arm = size * 0.48;
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ scaleX: isRTL ? -1 : 1 }],
      }}>
      <View
        style={{
          width: arm,
          height: arm,
          borderLeftWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          borderBottomLeftRadius: 1,
          marginLeft: size * 0.16,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
};

/** Crisp angled vector push-pin (outline/subtle when unpinned, accent-filled when pinned) */
export const PinVectorIcon: React.FC<IconProps & { filled?: boolean }> = ({
  size = 20,
  color = '#FFFFFF',
  filled = false,
}) => {
  const stroke = Math.max(1.7, size * 0.09);
  const headW = size * 0.44;
  const baseW = size * 0.62;
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ rotate: '35deg' }],
      }}>
      {/* Top cap */}
      <View
        style={{
          width: headW,
          height: size * 0.16,
          borderRadius: 2,
          borderWidth: stroke,
          borderColor: color,
          backgroundColor: filled ? color : 'transparent',
        }}
      />
      {/* Body */}
      <View
        style={{
          width: headW * 0.72,
          height: size * 0.24,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderColor: color,
          backgroundColor: filled ? color : 'transparent',
        }}
      />
      {/* Collar */}
      <View
        style={{
          width: baseW,
          height: size * 0.14,
          borderRadius: 2,
          borderWidth: stroke,
          borderColor: color,
          backgroundColor: filled ? color : 'transparent',
        }}
      />
      {/* Needle */}
      <View
        style={{
          width: stroke,
          height: size * 0.28,
          borderRadius: stroke / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
};

/** Sleek iOS-style Share icon (open tray + upward arrow) */
export const ShareTrayIcon: React.FC<IconProps> = ({ size = 20, color = '#FFFFFF' }) => {
  const stroke = Math.max(1.7, size * 0.09);
  const boxW = size * 0.68;
  const boxH = size * 0.44;
  const head = size * 0.28;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Upward arrow head */}
      <View
        style={{
          width: head,
          height: head,
          borderTopWidth: stroke,
          borderLeftWidth: stroke,
          borderColor: color,
          transform: [{ rotate: '45deg' }],
          marginBottom: -head * 0.5,
        }}
      />
      {/* Arrow shaft */}
      <View
        style={{
          width: stroke,
          height: size * 0.52,
          borderRadius: stroke / 2,
          backgroundColor: color,
          marginBottom: -size * 0.16,
          zIndex: 2,
        }}
      />
      {/* Open-top tray */}
      <View
        style={{
          width: boxW,
          height: boxH,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          borderBottomLeftRadius: size * 0.14,
          borderBottomRightRadius: size * 0.14,
        }}
      />
    </View>
  );
};

/** High-contrast vector Heart (crisp theme-ink outline when off, filled red when favorited) */
export const HeartVectorIcon: React.FC<IconProps & { filled?: boolean; bgColor?: string }> = ({
  size = 20,
  color = '#1C1C1E',
  filled = false,
  bgColor = '#FFFFFF',
}) => {
  const renderShape = (s: number, c: string) => {
    const lobe = s * 0.52;
    const sq = s * 0.52;
    return (
      <View style={{ width: s, height: s * 0.9, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            position: 'absolute',
            top: s * 0.08,
            left: s * 0.06,
            width: lobe,
            height: lobe,
            borderRadius: lobe / 2,
            backgroundColor: c,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: s * 0.08,
            right: s * 0.06,
            width: lobe,
            height: lobe,
            borderRadius: lobe / 2,
            backgroundColor: c,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: s * 0.24,
            width: sq,
            height: sq,
            backgroundColor: c,
            transform: [{ rotate: '45deg' }],
          }}
        />
      </View>
    );
  };

  if (filled) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {renderShape(size * 0.92, color)}
      </View>
    );
  }

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {renderShape(size * 0.94, color)}
      <View style={{ position: 'absolute', alignItems: 'center', justifyContent: 'center' }}>
        {renderShape(size * 0.72, bgColor)}
      </View>
    </View>
  );
};

/** Crisp vector Download arrow into open tray */
export const DownloadTrayIcon: React.FC<IconProps> = ({ size = 20, color = '#FFFFFF' }) => {
  const stroke = Math.max(1.7, size * 0.09);
  const head = size * 0.28;
  const trayW = size * 0.72;
  const trayH = size * 0.28;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Arrow shaft */}
      <View
        style={{
          width: stroke,
          height: size * 0.46,
          borderRadius: stroke / 2,
          backgroundColor: color,
          marginBottom: -head * 0.55,
        }}
      />
      {/* Downward chevron */}
      <View
        style={{
          width: head,
          height: head,
          borderRightWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          transform: [{ rotate: '45deg' }],
          marginBottom: size * 0.08,
        }}
      />
      {/* Tray */}
      <View
        style={{
          width: trayW,
          height: trayH,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          borderBottomLeftRadius: size * 0.12,
          borderBottomRightRadius: size * 0.12,
        }}
      />
    </View>
  );
};

/** Sleek minimal thin-stroke angled Pencil/Edit vector icon */
export const EditPencilIcon: React.FC<IconProps> = ({ size = 20, color = '#FFFFFF' }) => {
  const stroke = Math.max(1.6, size * 0.085);
  const bodyW = size * 0.28;
  const bodyH = size * 0.62;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          alignItems: 'center',
          transform: [{ rotate: '42deg' }],
        }}>
        {/* Pencil body */}
        <View
          style={{
            width: bodyW,
            height: bodyH,
            borderWidth: stroke,
            borderColor: color,
            borderTopLeftRadius: bodyW * 0.4,
            borderTopRightRadius: bodyW * 0.4,
            borderBottomWidth: 0,
          }}>
          <View
            style={{
              position: 'absolute',
              top: bodyH * 0.22,
              left: 0,
              right: 0,
              height: stroke * 0.85,
              backgroundColor: color,
            }}
          />
        </View>
        {/* Pencil tip */}
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: bodyW / 2,
            borderRightWidth: bodyW / 2,
            borderTopWidth: size * 0.2,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderTopColor: color,
          }}
        />
      </View>
    </View>
  );
};

/** Crisp vector Copy / Duplicate squares icon */
export const CopyLinkIcon: React.FC<IconProps> = ({ size = 20, color = '#FFFFFF' }) => {
  const stroke = Math.max(1.7, size * 0.095);
  const box = size * 0.56;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Back square (top-right offset) */}
      <View
        style={{
          position: 'absolute',
          top: size * 0.14,
          right: size * 0.14,
          width: box,
          height: box,
          borderRadius: size * 0.12,
          borderTopWidth: stroke,
          borderRightWidth: stroke,
          borderColor: color,
        }}
      />
      {/* Front square (bottom-left) */}
      <View
        style={{
          position: 'absolute',
          bottom: size * 0.14,
          left: size * 0.14,
          width: box,
          height: box,
          borderRadius: size * 0.12,
          borderWidth: stroke,
          borderColor: color,
        }}
      />
    </View>
  );
};

/** Crisp vector Trash / Delete icon */
export const TrashIcon: React.FC<IconProps> = ({ size = 20, color = '#EF4444' }) => {
  const stroke = Math.max(1.7, size * 0.095);
  const lidW = size * 0.72;
  const binW = size * 0.56;
  const binH = size * 0.54;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Top handle */}
      <View
        style={{
          width: size * 0.28,
          height: size * 0.12,
          borderTopLeftRadius: 2,
          borderTopRightRadius: 2,
          borderTopWidth: stroke,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderColor: color,
          marginBottom: -stroke * 0.2,
        }}
      />
      {/* Lid */}
      <View
        style={{
          width: lidW,
          height: stroke,
          borderRadius: stroke / 2,
          backgroundColor: color,
          marginBottom: size * 0.07,
        }}
      />
      {/* Bin */}
      <View
        style={{
          width: binW,
          height: binH,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          borderBottomLeftRadius: size * 0.12,
          borderBottomRightRadius: size * 0.12,
          flexDirection: 'row',
          justifyContent: 'space-evenly',
          alignItems: 'center',
          paddingVertical: size * 0.08,
        }}>
        <View style={{ width: stroke * 0.85, height: '80%', borderRadius: 1, backgroundColor: color }} />
        <View style={{ width: stroke * 0.85, height: '80%', borderRadius: 1, backgroundColor: color }} />
      </View>
    </View>
  );
};

/** Crisp pure-View vector WhatsApp speech-bubble + phone handset icon */
export const WhatsAppIcon: React.FC<IconProps> = ({ size = 24, color = '#25D366' }) => {
  const stroke = Math.max(1.8, size * 0.095);
  const bubble = size * 0.84;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* Outer speech bubble ring */}
      <View
        style={{
          width: bubble,
          height: bubble,
          borderRadius: bubble / 2,
          borderWidth: stroke,
          borderColor: color,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        {/* Phone handset silhouette inside bubble */}
        <View style={{ width: bubble * 0.46, height: bubble * 0.46, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-35deg' }] }}>
          <View
            style={{
              width: bubble * 0.42,
              height: bubble * 0.16,
              borderRadius: bubble * 0.08,
              backgroundColor: color,
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: 0,
              top: bubble * 0.09,
              width: bubble * 0.14,
              height: bubble * 0.14,
              borderRadius: bubble * 0.05,
              backgroundColor: color,
            }}
          />
          <View
            style={{
              position: 'absolute',
              right: 0,
              top: bubble * 0.09,
              width: bubble * 0.14,
              height: bubble * 0.14,
              borderRadius: bubble * 0.05,
              backgroundColor: color,
            }}
          />
        </View>
      </View>
      {/* Bottom-left speech tail */}
      <View
        style={{
          position: 'absolute',
          left: size * 0.06,
          bottom: size * 0.06,
          width: 0,
          height: 0,
          borderTopWidth: size * 0.16,
          borderRightWidth: size * 0.16,
          borderTopColor: color,
          borderRightColor: 'transparent',
          transform: [{ rotate: '12deg' }],
        }}
      />
    </View>
  );
};

/** Pure-View YouTube-style curved-arrow -10s seek icon (↺ 10) */
export const SeekBack10Icon: React.FC<IconProps> = ({ size = 26, color = '#FFFFFF' }) => {
  const { Text } = require('react-native');
  const stroke = Math.max(1.8, size * 0.085);
  const ring = size * 0.84;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', direction: 'ltr' }}>
      <View
        style={{
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: stroke,
          borderColor: color,
          borderTopColor: 'transparent',
          transform: [{ rotate: '-45deg' }],
        }}
      />
      {/* Arrowhead pointing counter-clockwise at top-left */}
      <View
        style={{
          position: 'absolute',
          top: size * 0.07,
          left: size * 0.16,
          width: 0,
          height: 0,
          borderTopWidth: size * 0.15,
          borderBottomWidth: size * 0.15,
          borderRightWidth: size * 0.22,
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
          borderRightColor: color,
          transform: [{ rotate: '-18deg' }],
        }}
      />
      <Text
        style={{
          position: 'absolute',
          color,
          fontSize: Math.max(9, Math.round(size * 0.34)),
          fontWeight: '800',
          fontVariant: ['tabular-nums'],
          marginTop: 1,
        }}>
        10
      </Text>
    </View>
  );
};

/** Pure-View YouTube-style curved-arrow +10s seek icon (↻ 10) */
export const SeekForward10Icon: React.FC<IconProps> = ({ size = 26, color = '#FFFFFF' }) => {
  const { Text } = require('react-native');
  const stroke = Math.max(1.8, size * 0.085);
  const ring = size * 0.84;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', direction: 'ltr' }}>
      <View
        style={{
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: stroke,
          borderColor: color,
          borderTopColor: 'transparent',
          transform: [{ rotate: '45deg' }],
        }}
      />
      {/* Arrowhead pointing clockwise at top-right */}
      <View
        style={{
          position: 'absolute',
          top: size * 0.07,
          right: size * 0.16,
          width: 0,
          height: 0,
          borderTopWidth: size * 0.15,
          borderBottomWidth: size * 0.15,
          borderLeftWidth: size * 0.22,
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
          borderLeftColor: color,
          transform: [{ rotate: '18deg' }],
        }}
      />
      <Text
        style={{
          position: 'absolute',
          color,
          fontSize: Math.max(9, Math.round(size * 0.34)),
          fontWeight: '800',
          fontVariant: ['tabular-nums'],
          marginTop: 1,
        }}>
        10
      </Text>
    </View>
  );
};

/** Crisp pure-View Multi-Select / Check-Circle icon */
export const SelectCheckIcon: React.FC<IconProps> = ({ size = 20, color = '#FFFFFF' }) => {
  const stroke = Math.max(1.7, size * 0.095);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        borderWidth: stroke,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <View
        style={{
          width: size * 0.44,
          height: size * 0.24,
          borderLeftWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          transform: [{ rotate: '-45deg' }, { translateY: -size * 0.04 }],
        }}
      />
    </View>
  );
};

/** Compact three-dots menu icon (⋯) */
export const MoreDotsIcon: React.FC<IconProps> = ({ size = 18, color = '#FFFFFF' }) => {
  const dot = Math.max(2.6, size * 0.17);
  const gap = Math.max(2.4, size * 0.14);
  return (
    <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap }}>
      <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
      <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
      <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
    </View>
  );
};


