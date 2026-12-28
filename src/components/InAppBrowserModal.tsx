import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NativeBrowser } from '../services/native';
import { useAppTheme } from '../theme/ThemeContext';

interface LaunchBarProps {
  isRTL: boolean;
  accent: string;
  borderColor: string;
  loginRequired?: boolean;
  onDismissLoginPrompt?: () => void;
}

/**
 * Isolated In-App Browser launch controls & 1-tap YouTube sign-in prompt.
 * Opens the native full-screen WKWebView (IDBrowserModule) with persistent cookies,
 * WKDownload interception, and built-in Media Sniffer.
 */
export const InAppBrowserModal: React.FC<LaunchBarProps> = ({
  isRTL,
  accent,
  borderColor,
  loginRequired,
  onDismissLoginPrompt,
}) => {
  const { colors, isDark } = useAppTheme();
  const openYouTubeBrowser = () => {
    onDismissLoginPrompt?.();
    NativeBrowser.openBrowser('https://m.youtube.com');
  };

  const openGoogleBrowser = () => {
    onDismissLoginPrompt?.();
    NativeBrowser.openBrowser('https://www.google.com');
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.row, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={openYouTubeBrowser}
          style={[styles.browserBtn, { backgroundColor: accent }]}>
          <Text style={styles.browserBtnTxt}>
            {isRTL ? '🌐 المتصفح (YouTube & تنزيل مباشر)' : '🌐 In-App Browser (YouTube & Direct DL)'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={openGoogleBrowser}
          style={[styles.googleBtn, { backgroundColor: colors.card, borderColor }]}>
          <Text style={[styles.googleBtnTxt, { color: colors.text }]}>{isRTL ? 'Google' : 'Google'}</Text>
        </TouchableOpacity>
      </View>

      {loginRequired ? (
        <View style={styles.loginCard}>
          <Text style={[styles.loginMsg, { color: isDark ? '#FFE082' : '#854D0E', textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL
              ? 'يطلب YouTube تسجيل الدخول مرة واحدة لتأكيد أنك لست روبوتاً. سجّل دخولك داخل المتصفح وستعمل جميع التنزيلات تلقائياً.'
              : 'YouTube requires a one-time sign-in to confirm you are not a bot. Sign in once in the In-App Browser and future fetches will work automatically.'}
          </Text>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={openYouTubeBrowser}
            style={styles.loginBtn}>
            <Text style={styles.loginBtnTxt}>
              {isRTL ? '🔐 تسجيل الدخول في المتصفح' : '🔐 Sign In in Browser'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    marginTop: 10,
    gap: 8,
  },
  row: {
    alignItems: 'center',
    gap: 8,
  },
  browserBtn: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  browserBtnTxt: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  googleBtn: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleBtnTxt: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  loginCard: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 179, 0, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 179, 0, 0.35)',
    gap: 8,
  },
  loginMsg: {
    color: '#FFE082',
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  loginBtn: {
    backgroundColor: '#FF9F0A',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 11,
    alignItems: 'center',
  },
  loginBtnTxt: {
    color: '#111111',
    fontSize: 13.5,
    fontWeight: '800',
  },
});
