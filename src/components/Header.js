import React, { memo, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Image,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';

const HeaderComponent = ({
  title,
  subtitle,
  showBack = false,
  isHomeHeader = false,
  rightAction,
  goBack,
  navigateTo,
}) => {
  const handleOpenLocation = useCallback(() => {
    if (navigateTo) navigateTo('lokasi_kedai');
  }, [navigateTo]);

  if (isHomeHeader) {
    return (
      <View style={styles.homeHeader}>
        <View style={styles.homeLeft}>
          <Image
            source={require('../../assets/logo.png')}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="Logo Kedai Tong Djajakarta"
          />
          <TouchableOpacity
            style={styles.homeTitleContainer}
            onPress={handleOpenLocation}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Buka Peta & Lokasi Kedai"
          >
            <Text style={styles.brandTitleText}>Kedai Tong Djajakarta</Text>
            <View style={styles.headerLocationRow}>
              <Ionicons
                name="location-sharp"
                size={11}
                color={colors.primary}
                style={{ marginRight: 3 }}
              />
              <Text style={styles.brandSubtitleText}>
                Kampus 3 UMM • GKB 2 Basement
              </Text>
              <Ionicons
                name="chevron-forward"
                size={11}
                color={colors.primaryLight}
                style={{ marginLeft: 2 }}
              />
            </View>
          </TouchableOpacity>
        </View>

        <View style={styles.homeRightRow}>
          <TouchableOpacity
            style={styles.badgeContainer}
            onPress={handleOpenLocation}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Buka Lokasi Kedai"
          >
            <View style={styles.badgeDot} />
            <Text style={styles.badgeText}>Kedai Buka</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.leftSection}>
        {showBack ? (
          <TouchableOpacity
            style={styles.backButton}
            onPress={goBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Kembali ke halaman sebelumnya"
          >
            <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 8 }} />
        )}
        <View style={styles.titleWrapper}>
          <Text style={styles.titleText} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitleText} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      {rightAction ? (
        <View style={styles.rightSection}>{rightAction}</View>
      ) : null}
    </View>
  );
};

export const Header = memo(HeaderComponent);

const styles = StyleSheet.create({
  homeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 12 : 14,
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  homeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 12,
  },
  homeTitleContainer: {
    justifyContent: 'center',
  },
  greetingText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.accent,
    letterSpacing: 0.3,
  },
  brandTitleText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: -0.2,
  },
  brandSubtitleText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
    marginTop: 1,
  },
  headerLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  homeRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  badgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.statusSuccessBg,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C8E6C9',
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.statusSuccess,
    marginRight: 5,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.statusSuccess,
  },

  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  leftSection: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundAlt,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 10,
  },
  titleWrapper: {
    flex: 1,
  },
  titleText: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  subtitleText: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  rightSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
