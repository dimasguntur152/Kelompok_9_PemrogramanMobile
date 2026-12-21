import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { formatRupiah } from '../../data/mockData';
import { colors } from '../../theme/colors';

export const PaymentWaitingScreen = () => {
  const { activeOrder, refreshCustomerOrders, navigateTo } = useApp();
  const [refreshError, setRefreshError] = useState('');
  const successHandled = useRef(false);
  const isRefreshingRef = useRef(false);

  useEffect(() => {
    if (!activeOrder?.id || activeOrder.paymentStatus === 'Ditolak' || activeOrder.paymentStatus === 'Lunas') {
      return undefined;
    }
    let active = true;
    const refresh = async () => {
      if (isRefreshingRef.current) return;
      isRefreshingRef.current = true;
      try {
        const orders = await refreshCustomerOrders();
        if (!active) return;
        setRefreshError('');
        const currentOrder = orders.find((order) => order.id === activeOrder.id);
        if (currentOrder?.paymentStatus === 'Lunas' && !successHandled.current) {
          successHandled.current = true;
          navigateTo('order_success', { orderId: currentOrder.id });
        }
      } catch (error) {
        if (active) setRefreshError(error.message || 'Status pembayaran gagal diperbarui.');
      } finally {
        isRefreshingRef.current = false;
      }
    };

    refresh();
    const intervalId = setInterval(refresh, 8000);
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') refresh();
    });
    return () => {
      active = false;
      clearInterval(intervalId);
      appStateSub.remove();
    };
  }, [activeOrder?.id, activeOrder?.paymentStatus, navigateTo, refreshCustomerOrders]);

  if (!activeOrder) {
    return (
      <View style={styles.center}>
        <Text style={styles.bodyText}>Data pesanan tidak ditemukan.</Text>
      </View>
    );
  }

  const wasRejected = activeOrder.paymentStatus === 'Ditolak';

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={[styles.iconCircle, wasRejected && styles.rejectedIcon]}>
          <Ionicons
            name={wasRejected ? 'close' : 'time-outline'}
            size={32}
            color={wasRejected ? '#B3323E' : colors.primary}
          />
        </View>
        <Text style={styles.title}>
          {wasRejected ? 'Bukti pembayaran perlu diperbaiki' : 'Menunggu Konfirmasi Admin'}
        </Text>
        <Text style={styles.bodyText}>
          {wasRejected
            ? 'Admin belum dapat mencocokkan pembayaran. Periksa alasan berikut, lalu kirim ulang bukti yang benar.'
            : 'Bukti pembayaran Anda sudah terkirim. Admin sedang mencocokkan nominal dan transaksi QRIS. Pesanan baru dinyatakan berhasil setelah pembayaran diverifikasi.'}
        </Text>

        {wasRejected ? (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonLabel}>Alasan penolakan</Text>
            <Text style={styles.reasonText}>
              {activeOrder.paymentRejectionReason || 'Silakan unggah bukti pembayaran yang sesuai.'}
            </Text>
          </View>
        ) : (
          <View style={styles.waitingRow}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.waitingText}>Memeriksa status secara otomatis...</Text>
          </View>
        )}

        <View style={styles.orderInfo}>
          <Text style={styles.orderNumber}>{activeOrder.orderNumber}</Text>
          <Text style={styles.total}>{formatRupiah(activeOrder.total || 0)}</Text>
        </View>

        {refreshError ? <Text style={styles.errorText}>{refreshError}</Text> : null}
        {wasRejected ? (
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => navigateTo('payment_retry', { orderId: activeOrder.id })}
            accessibilityRole="button"
          >
            <Text style={styles.retryButtonText}>Kirim Ulang Bukti Pembayaran</Text>
            <Ionicons name="arrow-forward" size={17} color={colors.surface} />
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 18,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    alignItems: 'center',
    padding: 24,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  rejectedIcon: { backgroundColor: '#FCEDEE' },
  title: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 9,
  },
  bodyText: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  waitingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 18,
  },
  waitingText: { color: colors.textMuted, fontSize: 12 },
  reasonBox: {
    width: '100%',
    marginTop: 18,
    padding: 13,
    borderRadius: 10,
    backgroundColor: '#FFF4D8',
  },
  reasonLabel: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  reasonText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 4 },
  orderInfo: {
    width: '100%',
    marginTop: 22,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  orderNumber: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  total: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  errorText: { color: colors.primary, fontSize: 12, marginTop: 14, textAlign: 'center' },
  retryButton: {
    width: '100%',
    minHeight: 48,
    marginTop: 20,
    borderRadius: 10,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  retryButtonText: { color: colors.surface, fontSize: 14, fontWeight: '700' },
});
