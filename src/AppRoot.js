import React, { useMemo, useEffect, useCallback } from 'react';
import {
  View,
  StyleSheet,
  SafeAreaView,
  Platform,
  StatusBar,
  ActivityIndicator,
  Text,
  TouchableOpacity,
} from 'react-native';
import { useApp } from './context/AppContext';
import { Header } from './components/Header';
import { BottomTab } from './components/BottomTab';
import { ResponsiveWrapper } from './components/ResponsiveWrapper';
import { RenderProfiler, markScreenTransition } from './utils/performanceMonitor';

// Auth Screens
import { LoginScreen } from './screens/auth/LoginScreen';
import { RegisterScreen } from './screens/auth/RegisterScreen';

// Customer Screens
import { HomeScreen } from './screens/customer/HomeScreen';
import { MenuScreen } from './screens/customer/MenuScreen';
import { CartScreen } from './screens/customer/CartScreen';
import { CheckoutScreen } from './screens/customer/CheckoutScreen';
import { PaymentScreen } from './screens/customer/PaymentScreen';
import { PaymentWaitingScreen } from './screens/customer/PaymentWaitingScreen';
import { OrderSuccessScreen } from './screens/customer/OrderSuccessScreen';
import { OrderDetailScreen } from './screens/customer/OrderDetailScreen';
import { OrderChatScreen } from './screens/customer/OrderChatScreen';
import { OrderFinishedScreen } from './screens/customer/OrderFinishedScreen';
import { ActivityScreen } from './screens/customer/ActivityScreen';
import { ProfileScreen } from './screens/customer/ProfileScreen';
import { LocationScreen } from './screens/customer/LocationScreen';
import { NotificationScreen } from './screens/customer/NotificationScreen';
import { AdminDashboardScreen } from './screens/admin/AdminDashboardScreen';
import { Ionicons } from '@expo/vector-icons';

import { colors } from './theme/colors';

const getScreenConfig = (currentScreen, activeOrderNumber) => {
  switch (currentScreen) {
    case 'beranda':
      return {
        title: 'Tong Djajakarta',
        isHomeHeader: true,
        showHeader: true,
        showBottomTab: true,
        Component: HomeScreen,
      };
    case 'aktivitas':
      return {
        title: 'Aktivitas',
        subtitle: 'Riwayat Pesanan Kedai Tong Djajakarta',
        showBack: false,
        showHeader: true,
        showBottomTab: true,
        Component: ActivityScreen,
      };
    case 'profil':
      return {
        title: 'Profil',
        subtitle: 'Informasi Akun Civitas Kampus 3 UMM',
        showBack: false,
        showHeader: true,
        showBottomTab: true,
        Component: ProfileScreen,
      };
    case 'menu':
      return {
        title: 'Menu',
        subtitle: 'Pilihan menu Tong Djajakarta untuk aktivitasmu',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: MenuScreen,
      };
    case 'cart':
      return {
        title: 'Keranjang',
        subtitle: 'Periksa & atur jumlah menu pesanan',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: CartScreen,
      };
    case 'checkout':
      return {
        title: 'Checkout',
        subtitle: 'Pilih metode penerimaan & lokasi pengantaran',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: CheckoutScreen,
      };
    case 'payment':
      return {
        title: 'Pembayaran',
        subtitle: 'Selesaikan transaksi dengan scan QRIS resmi',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: PaymentScreen,
      };
    case 'payment_retry':
      return {
        title: 'Kirim Ulang Bukti',
        subtitle: 'Unggah bukti pembayaran yang sesuai',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: PaymentScreen,
      };
    case 'payment_waiting':
      return {
        title: 'Menunggu Konfirmasi',
        subtitle: activeOrderNumber || 'Verifikasi pembayaran oleh admin',
        showBack: false,
        showHeader: true,
        showBottomTab: false,
        Component: PaymentWaitingScreen,
      };
    case 'order_success':
      return {
        title: 'Pesanan Berhasil',
        showBack: false,
        showHeader: true,
        showBottomTab: false,
        Component: OrderSuccessScreen,
      };
    case 'order_detail':
      return {
        title: 'Detail Pesanan',
        subtitle: activeOrderNumber || '#TDJ-001',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: OrderDetailScreen,
      };
    case 'order_chat':
      return {
        title: `Chat Pesanan ${activeOrderNumber || '#TDJ-001'}`,
        subtitle: 'Komunikasi langsung dengan dapur kedai',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: OrderChatScreen,
      };
    case 'order_finished':
      return {
        title: 'Pesanan Selesai',
        showBack: false,
        showHeader: true,
        showBottomTab: false,
        Component: OrderFinishedScreen,
      };
    case 'lokasi_kedai':
      return {
        title: 'Peta Lokasi Kedai',
        subtitle: '',
        showBack: true,
        showHeader: true,
        showBottomTab: false,
        Component: LocationScreen,
      };
    case 'notifikasi':
      return {
        title: 'Push Notification',
        subtitle: 'Pendaftaran Token & Pengiriman Server',
        showBack: true,
        showHeader: true,
        showBottomTab: true,
        Component: NotificationScreen,
      };
    case 'admin_dashboard':
      return {
        title: 'Panel Admin',
        showHeader: false,
        showBottomTab: false,
        Component: AdminDashboardScreen,
      };
    default:
      return {
        title: 'Tong Djajakarta',
        isHomeHeader: true,
        showHeader: true,
        showBottomTab: true,
        Component: HomeScreen,
      };
  }
};

export const AppRoot = () => {
  const {
    currentScreen,
    activeTab,
    activeOrder,
    authState,
    currentUser,
    userProfile,
    latestInAppNotification,
    dismissInAppNotification,
    handleNotificationNavigation,
    refreshCustomerOrders,
    goBack,
    navigateTo,
    switchTab,
  } = useApp();

  useEffect(() => {
    markScreenTransition(currentScreen);
  }, [currentScreen]);

  useEffect(() => {
    if (
      currentUser?.role === 'admin' ||
      !['order_detail', 'order_chat'].includes(currentScreen) ||
      !activeOrder?.id
    ) return undefined;

    let active = true;
    let isChecking = false;
    const checkOrderStatus = async () => {
      if (isChecking) return;
      isChecking = true;
      try {
        const latestOrders = await refreshCustomerOrders();
        const latestOrder = latestOrders?.find((order) => order.id === activeOrder.id);
        if (active && latestOrder?.status === 'Selesai') {
          navigateTo('order_finished');
        }
      } catch (_error) {
        // Keep the current screen available when status refresh is temporarily offline.
      } finally {
        isChecking = false;
      }
    };

    checkOrderStatus();
    const intervalId = setInterval(checkOrderStatus, 4000);
    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [activeOrder?.id, currentScreen, currentUser?.role, navigateTo, refreshCustomerOrders]);

  const activeOrderNumber = activeOrder?.orderNumber;
  const screenConfig = useMemo(
    () => getScreenConfig(currentScreen, activeOrderNumber),
    [currentScreen, activeOrderNumber]
  );

  const handleBannerPress = useCallback(() => {
    const data = latestInAppNotification?.data;
    dismissInAppNotification();
    if (data) handleNotificationNavigation(data);
  }, [latestInAppNotification, dismissInAppNotification, handleNotificationNavigation]);

  // 1. Session Verification State
  if (authState === 'CHECKING') {
    return (
      <ResponsiveWrapper>
        <SafeAreaView style={[styles.safeArea, styles.loadingCenter]}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>
            Memverifikasi Sesi Kedai Tong Djajakarta...
          </Text>
        </SafeAreaView>
      </ResponsiveWrapper>
    );
  }

  // 2. Unauthenticated State (Screen gatekeeping: only Login & Register allowed)
  if (authState === 'UNAUTHENTICATED') {
    const isRegister = currentScreen === 'register';
    const AuthComponent = isRegister ? RegisterScreen : LoginScreen;

    return (
      <ResponsiveWrapper>
        <SafeAreaView style={styles.safeArea}>
          <StatusBar
            barStyle="dark-content"
            backgroundColor={colors.surface}
          />
          <View style={styles.screenContainer}>
            <View style={styles.contentArea}>
              <RenderProfiler id={`Auth:${isRegister ? 'register' : 'login'}`}>
                <AuthComponent />
              </RenderProfiler>
            </View>
          </View>
        </SafeAreaView>
      </ResponsiveWrapper>
    );
  }

  // 3. Authenticated State: Full Access to Kedai Tong Djajakarta
  const {
    title,
    subtitle,
    showBack,
    isHomeHeader,
    showHeader,
    showBottomTab,
    Component,
  } = screenConfig;

  return (
    <ResponsiveWrapper isAdmin={currentUser?.role === 'admin'}>
      <SafeAreaView style={styles.safeArea}>
        <StatusBar
          barStyle={Platform.OS === 'ios' ? 'dark-content' : 'dark-content'}
          backgroundColor={colors.surface}
        />

        <View style={styles.screenContainer}>
          {showHeader && (
            <Header
              title={title}
              subtitle={subtitle}
              showBack={showBack}
              isHomeHeader={isHomeHeader}
              userName={userProfile?.name}
              goBack={goBack}
              navigateTo={navigateTo}
            />
          )}

          {latestInAppNotification && (
            <TouchableOpacity
              style={styles.inAppBanner}
              activeOpacity={0.9}
              onPress={handleBannerPress}
              accessibilityRole="button"
              accessibilityLabel="Buka halaman dari notifikasi"
            >
              <View style={styles.inAppBannerIconBox}>
                <Ionicons name="notifications" size={16} color={colors.textInverse} />
              </View>
              <View style={styles.inAppBannerContent}>
                <Text style={styles.inAppBannerTitle} numberOfLines={1}>
                  {latestInAppNotification.title || 'Kedai Tong Djajakarta'}
                </Text>
                <Text style={styles.inAppBannerBody} numberOfLines={2}>
                  {latestInAppNotification.body || 'Pemberitahuan baru telah tiba.'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.inAppBannerClose}
                onPress={dismissInAppNotification}
                accessibilityRole="button"
                accessibilityLabel="Tutup notifikasi"
              >
                <Ionicons name="close" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            </TouchableOpacity>
          )}

          <View style={styles.contentArea}>
            <RenderProfiler id={`Screen:${currentScreen}`}>
              <Component />
            </RenderProfiler>
          </View>

          {showBottomTab && <BottomTab activeTab={activeTab} switchTab={switchTab} />}
        </View>
      </SafeAreaView>
    </ResponsiveWrapper>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  screenContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentArea: {
    flex: 1,
  },
  loadingCenter: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 14,
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  inAppBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 4,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  inAppBannerIconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  inAppBannerContent: {
    flex: 1,
  },
  inAppBannerTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  inAppBannerBody: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  inAppBannerClose: {
    padding: 6,
    marginLeft: 6,
  },
});
