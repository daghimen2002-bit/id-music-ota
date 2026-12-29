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

/** Crisp Settings gear tab icon: solid filled when active, clean outline when inactive */
export const TabSettingsIcon: React.FC<TabIconProps> = ({ size = 23, color, active, bgColor = '#FFFFFF' }) => {
  const stroke = 1.9;
  const outer = size * 0.72;
  const inner = size * 0.28;
  const toothW = Math.max(3.2, size * 0.17);
  const toothH = size * 0.96;
  const angles = ['0deg', '45deg', '90deg', '135deg'];

  if (active) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {angles.map((deg) => (
          <View
            key={deg}
            style={{
              position: 'absolute',
              width: toothW,
              height: toothH,
              borderRadius: toothW * 0.35,
              backgroundColor: color,
              transform: [{ rotate: deg }],
            }}
          />
        ))}
        <View
          style={{
            width: outer,
            height: outer,
            borderRadius: outer / 2,
            backgroundColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <View
            style={{
              width: inner,
              height: inner,
              borderRadius: inner / 2,
              backgroundColor: bgColor,
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {angles.map((deg) => (
        <View
          key={deg}
          style={{
            position: 'absolute',
            width: toothW * 0.92,
            height: toothH,
            borderRadius: toothW * 0.35,
            borderWidth: stroke * 0.82,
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

/** Instagram-style Home icon: solid filled when active, clean outline when inactive */
export const TabHomeIcon: React.FC<TabIconProps> = ({ size = 22, color, active, bgColor = '#000000' }) => {
  const stroke = 1.9;
  const roofW = size * 0.92;
  const roofH = size * 0.40;
  const bodyW = size * 0.72;
  const bodyH = size * 0.48;

  if (active) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: roofW * 0.5,
            borderRightWidth: roofW * 0.5,
            borderBottomWidth: roofH,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderBottomColor: color,
            marginBottom: -1,
          }}
        />
        <View
          style={{
            width: bodyW,
            height: bodyH,
            backgroundColor: color,
            borderBottomLeftRadius: 3.5,
            borderBottomRightRadius: 3.5,
            alignItems: 'center',
            justifyContent: 'flex-end',
          }}>
          <View
            style={{
              width: size * 0.24,
              height: size * 0.25,
              backgroundColor: bgColor,
              borderTopLeftRadius: 2.5,
              borderTopRightRadius: 2.5,
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: roofW, height: roofH, alignItems: 'center', justifyContent: 'flex-end' }}>
        <View
          style={{
            position: 'absolute',
            left: size * 0.04,
            top: roofH * 0.42,
            width: roofW * 0.54,
            height: stroke,
            borderRadius: stroke / 2,
            backgroundColor: color,
            transform: [{ rotate: '-35deg' }],
          }}
        />
        <View
          style={{
            position: 'absolute',
            right: size * 0.04,
            top: roofH * 0.42,
            width: roofW * 0.54,
            height: stroke,
            borderRadius: stroke / 2,
            backgroundColor: color,
            transform: [{ rotate: '35deg' }],
          }}
        />
      </View>
      <View
        style={{
          width: bodyW,
          height: bodyH,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          borderBottomLeftRadius: 3.5,
          borderBottomRightRadius: 3.5,
          alignItems: 'center',
          justifyContent: 'flex-end',
        }}>
        <View
          style={{
            width: size * 0.22,
            height: size * 0.22,
            borderTopWidth: stroke * 0.85,
            borderLeftWidth: stroke * 0.85,
            borderRightWidth: stroke * 0.85,
            borderColor: color,
            borderTopLeftRadius: 2,
            borderTopRightRadius: 2,
          }}
        />
      </View>
    </View>
  );
};

/** Instagram-style Explore 2x2 grid icon: solid filled when active, clean outline when inactive */
export const TabExploreIcon: React.FC<TabIconProps> = ({ size = 22, color, active }) => {
  const box = size * 0.38;
  const gap = Math.max(2.5, size * 0.12);
  const cellStyle = active
    ? { width: box, height: box, borderRadius: 2.8, backgroundColor: color }
    : { width: box, height: box, borderRadius: 2.8, borderWidth: 1.85, borderColor: color };

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', gap }}>
      <View style={{ flexDirection: 'row', gap }}>
        <View style={cellStyle} />
        <View style={cellStyle} />
      </View>
      <View style={{ flexDirection: 'row', gap }}>
        <View style={cellStyle} />
        <View style={cellStyle} />
      </View>
    </View>
  );
};

/** Crisp Play-Square / Video icon for the Videos tab in the Liquid Glass tab bar */
export const TabVideosIcon: React.FC<TabIconProps> = ({ size = 23, color, active, bgColor = '#000000' }) => {
  const outer = Math.round(size * 0.92);
  const radius = Math.round(size * 0.24);
  const triSize = Math.round(size * 0.26);
  const cutoutColor = active ? (color.toLowerCase() === '#ffffff' ? bgColor : '#FFFFFF') : color;
  return (
    <View
      style={{
        width: outer,
        height: outer * 0.86,
        borderRadius: radius,
        backgroundColor: active ? color : 'transparent',
        borderWidth: active ? 0 : 1.9,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <View
        style={{
          width: 0,
          height: 0,
          marginLeft: Math.round(size * 0.08),
          borderTopWidth: triSize * 0.78,
          borderBottomWidth: triSize * 0.78,
          borderLeftWidth: triSize * 1.25,
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
          borderLeftColor: cutoutColor,
        }}
      />
    </View>
  );
};

/** Stacked Library icon: solid filled when active, clean outline when inactive */
export const TabLibraryIcon: React.FC<TabIconProps> = ({ size = 22, color, active, bgColor = '#000000' }) => {
  const stroke = 1.85;
  const cardW = size * 0.84;
  const cardH = size * 0.56;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
      <View style={{ width: size * 0.52, height: stroke, borderRadius: 1, backgroundColor: color }} />
      <View style={{ width: size * 0.68, height: stroke, borderRadius: 1, backgroundColor: color }} />
      <View
        style={[
          {
            width: cardW,
            height: cardH,
            borderRadius: 3.5,
            alignItems: 'center',
            justifyContent: 'center',
          },
          active
            ? { backgroundColor: color }
            : { borderWidth: stroke, borderColor: color },
        ]}>
        <View
          style={{
            width: size * 0.28,
            height: 2,
            borderRadius: 1,
            backgroundColor: active ? bgColor : color,
          }}
        />
      </View>
    </View>
  );
};

/** Instagram-style Search magnifying glass: bold/filled ring when active, clean outline when inactive */
export const TabSearchIcon: React.FC<TabIconProps> = ({ size = 22, color, active }) => {
  const lens = size * 0.66;
  const stroke = active ? 2.6 : 1.9;
  const handleW = active ? 2.7 : 2.0;
  const handleH = size * 0.34;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: lens,
          height: lens,
          borderRadius: lens / 2,
          borderWidth: stroke,
          borderColor: color,
          transform: [{ translateX: -size * 0.08 }, { translateY: -size * 0.08 }],
        }}
      />
      <View
        style={{
          position: 'absolute',
          right: size * 0.14,
          bottom: size * 0.11,
          width: handleW,
          height: handleH,
          borderRadius: handleW / 2,
          backgroundColor: color,
          transform: [{ rotate: '-45deg' }],
        }}
      />
    </View>
  );
};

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


