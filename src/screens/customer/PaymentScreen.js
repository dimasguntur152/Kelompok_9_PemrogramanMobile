import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { colors } from '../../theme/colors';
import { formatRupiah } from '../../data/mockData';
import { pickImageAssetFromGallery } from '../../utils/imagePicker';
import { resubmitPaymentProof } from '../../services/orderService';

const QRIS_SOURCE_WIDTH = 672;
const QRIS_SOURCE_HEIGHT = 1454;
const QRIS_CROP_TOP = 420;
const QRIS_CROP_HEIGHT = 860;

export const PaymentScreen = () => {
  const {
    currentScreen,
    cartItems,
    cartGrandTotal,
    deliveryMethod,
    currentDeliveryFee,
    cartSubtotal,
    activeOrder,
    createOrder,
    syncCustomerOrder,
    navigateTo,
  } = useApp();
  const { width } = useWindowDimensions();
  const isRetry = currentScreen === 'payment_retry';
  const [proofAsset, setProofAsset] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const requestId = useRef(null);
  const scrollViewRef = useRef(null);
  const uploadSectionOffset = useRef(0);

  const items = isRetry ? (activeOrder?.items || []) : cartItems;
  const subtotal = isRetry ? Number(activeOrder?.subtotal || 0) : cartSubtotal;
  const deliveryFee = isRetry ? Number(activeOrder?.deliveryFee || 0) : currentDeliveryFee;
  const total = isRetry ? Number(activeOrder?.total || 0) : cartGrandTotal;
  const maxContentWidth = Math.min(Math.max(width - 24, 280), 760);
  const qrisImageWidth = Math.min(Math.max(width - 88, 1), 330);
  const qrisScale = qrisImageWidth / QRIS_SOURCE_WIDTH;
  const qrisImageHeight = QRIS_SOURCE_HEIGHT * qrisScale;
  const qrisCropHeight = QRIS_CROP_HEIGHT * qrisScale;
  const qrisCropOffset = QRIS_CROP_TOP * qrisScale;

  const handleSelectProof = async () => {
    const imageAsset = await pickImageAssetFromGallery({ allowsEditing: false });
    if (imageAsset) {
      setProofAsset(imageAsset);
      setPaymentError('');
    }
  };

  const handleSubmitProof = async () => {
    if (isSubmitting) return;
    if (!proofAsset) {
      setPaymentError('Pilih screenshot atau foto bukti pembayaran terlebih dahulu.');
      scrollViewRef.current?.scrollTo({ y: uploadSectionOffset.current, animated: true });
      return;
    }
    if (isRetry && !activeOrder?.id) {
      setPaymentError('Pesanan untuk pembayaran ulang tidak ditemukan.');
      return;
    }
    if (!isRetry && items.length === 0) {
      setPaymentError('Keranjang kosong. Silakan pilih menu terlebih dahulu.');
      return;
    }

    setIsSubmitting(true);
    setPaymentError('');
    try {
      const order = isRetry
        ? await resubmitPaymentProof(activeOrder.id, proofAsset)
        : await createOrder(
          proofAsset,
          requestId.current || (requestId.current = `order-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`)
        );
      if (isRetry) syncCustomerOrder(order);
      navigateTo('payment_waiting', { orderId: order.id });
    } catch (error) {
      const message = error.message || '';
      setPaymentError(
        /network request failed|failed to fetch/i.test(message)
          ? 'Tidak dapat terhubung ke server. Periksa koneksi internet lalu coba lagi.'
          : /unsupported formdatapart implementation/i.test(message)
            ? 'Bukti pembayaran tidak dapat diproses. Pilih ulang foto lalu coba lagi.'
            : message || 'Bukti pembayaran gagal dikirim. Silakan coba lagi.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollViewRef}
        style={styles.scrollArea}
        contentContainerStyle={[styles.scrollContent, { maxWidth: maxContentWidth }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.totalBanner}>
          <Text style={styles.totalBannerLabel}>Total Pembayaran</Text>
          <Text style={styles.totalBannerAmount}>{formatRupiah(total)}</Text>
          <Text style={styles.qrisOnlyText}>Pembayaran melalui QRIS</Text>
        </View>

        <View style={styles.qrisCard}>
          <Text style={styles.merchantName}>KEDAI TONG DJAJAKARTA</Text>
          <Text style={styles.merchantLocation}>GKB 2 Basement • Kampus 3 UMM</Text>
          <View
            style={[
              styles.qrisImageViewport,
              { width: qrisImageWidth, height: qrisCropHeight },
            ]}
          >
            <Image
              source={require('../../../assets/qris-kedai.png')}
              style={[
                styles.qrisImage,
                {
                  width: qrisImageWidth,
                  height: qrisImageHeight,
                  top: -qrisCropOffset,
                },
              ]}
              resizeMode="contain"
              accessibilityLabel="QRIS resmi Kedai Tong Djajakarta"
            />
          </View>
          <Text style={styles.qrFooterText}>
            Pastikan nama merchant dan nominal sesuai sebelum menyelesaikan pembayaran.
          </Text>
        </View>

        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>Ringkasan Pesanan</Text>
          {items.map((item) => (
            <View key={item.id} style={styles.summaryItemRow}>
              <Text style={styles.summaryItemName} numberOfLines={2}>
                {item.name} × {item.quantity}
              </Text>
              <Text style={styles.summaryItemPrice}>
                {formatRupiah(item.subtotal ?? item.price * item.quantity)}
              </Text>
            </View>
          ))}
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItemRow}>
            <Text style={styles.summarySubLabel}>Subtotal</Text>
            <Text style={styles.summarySubVal}>{formatRupiah(subtotal)}</Text>
          </View>
          <View style={styles.summaryItemRow}>
            <Text style={styles.summarySubLabel}>Biaya pengantaran</Text>
            <Text style={styles.summarySubVal}>{formatRupiah(deliveryFee)}</Text>
          </View>
          <View style={styles.summaryItemRow}>
            <Text style={styles.summaryTotalLabel}>Total</Text>
            <Text style={styles.summaryTotalVal}>{formatRupiah(total)}</Text>
          </View>
          <Text style={styles.methodText}>
            {isRetry
              ? `Metode penerimaan: ${activeOrder?.method || '-'}`
              : `Metode penerimaan: ${deliveryMethod === 'diantar' ? 'Diantar' : 'Ambil di Kedai'}`}
          </Text>
        </View>

        <View style={styles.instructionsCard}>
          <Text style={styles.instructionsTitle}>Cara Pembayaran</Text>
          <Text style={styles.instructionText}>1. Pindai QRIS dengan aplikasi bank atau e-wallet.</Text>
          <Text style={styles.instructionText}>2. Pastikan merchant Kedai Tong Djajakarta dan bayar tepat {formatRupiah(total)}.</Text>
          <Text style={styles.instructionText}>3. Setelah berhasil, unggah bukti pembayaran di bawah.</Text>
        </View>

        <View
          style={styles.uploadCard}
          onLayout={(event) => {
            uploadSectionOffset.current = event.nativeEvent.layout.y;
          }}
        >
          <Text style={styles.summaryTitle}>Bukti Pembayaran</Text>
          <Text style={styles.uploadHint}>
            Unggah screenshot atau foto transaksi. Format JPG, PNG, WEBP, GIF, BMP, TIFF, HEIC/HEIF, atau AVIF. Maksimal 5 MB.
          </Text>
          {proofAsset ? (
            <Image source={{ uri: proofAsset.uri }} style={styles.proofPreview} resizeMode="contain" />
          ) : null}
          <TouchableOpacity
            style={styles.selectProofButton}
            onPress={handleSelectProof}
            accessibilityRole="button"
          >
            <Ionicons name="image-outline" size={18} color={colors.primary} />
            <Text style={styles.selectProofText}>{proofAsset ? 'Ganti Bukti Pembayaran' : 'Pilih Screenshot / Foto'}</Text>
          </TouchableOpacity>
        </View>
        {paymentError ? <Text style={styles.errorText}>{paymentError}</Text> : null}
      </ScrollView>

      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={[styles.paidBtn, isSubmitting && styles.disabledButton]}
          onPress={handleSubmitProof}
          disabled={isSubmitting}
          accessibilityRole="button"
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color={colors.surface} />
          ) : (
            <>
              <Ionicons name="send-outline" size={18} color={colors.surface} />
              <Text style={styles.paidBtnText}>Kirim Bukti Pembayaran</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollArea: { flex: 1 },
  scrollContent: { width: '100%', alignSelf: 'center', padding: 14, paddingBottom: 24 },
  totalBanner: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: 14,
    padding: 18,
    marginBottom: 14,
  },
  totalBannerLabel: { color: '#E5D6C5', fontSize: 13, fontWeight: '600' },
  totalBannerAmount: { color: colors.surface, fontSize: 26, fontWeight: '800', marginTop: 4 },
  qrisOnlyText: { color: colors.surface, fontSize: 12, marginTop: 7 },
  qrisCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: 16,
    marginBottom: 14,
  },
  merchantName: { color: colors.textPrimary, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  merchantLocation: { color: colors.textMuted, fontSize: 12, marginTop: 3, textAlign: 'center' },
  qrisImageViewport: {
    maxWidth: '100%',
    overflow: 'hidden',
    borderRadius: 8,
    marginVertical: 12,
  },
  qrisImage: { position: 'absolute', left: 0 },
  qrFooterText: { color: colors.textMuted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: 16,
    marginBottom: 14,
  },
  summaryTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 11 },
  summaryItemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 8 },
  summaryItemName: { flex: 1, color: colors.textPrimary, fontSize: 13 },
  summaryItemPrice: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  summaryDivider: { height: 1, backgroundColor: colors.borderLight, marginVertical: 7 },
  summarySubLabel: { color: colors.textSecondary, fontSize: 13 },
  summarySubVal: { color: colors.textSecondary, fontSize: 13 },
  summaryTotalLabel: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  summaryTotalVal: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  methodText: { color: colors.textMuted, fontSize: 12, marginTop: 8 },
  instructionsCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: 16,
    marginBottom: 14,
    gap: 8,
  },
  instructionsTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 2 },
  instructionText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  uploadCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: 16,
    marginBottom: 12,
  },
  uploadHint: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginBottom: 12 },
  proofPreview: { width: '100%', height: 230, backgroundColor: colors.backgroundAlt, borderRadius: 8, marginBottom: 12 },
  selectProofButton: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  selectProofText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  errorText: { color: '#B3323E', fontSize: 12, textAlign: 'center', marginBottom: 10 },
  bottomBar: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, padding: 12 },
  paidBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 10,
  },
  paidBtnText: { color: colors.surface, fontSize: 14, fontWeight: '700' },
  disabledButton: { opacity: 0.65 },
});
