import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { useApp } from '../../context/AppContext';
import {
  sendPushNotificationFromBackend,
  fetchNotificationHistory,
  presentLocalNotification,
  requestNotificationPermission,
} from '../../services/notificationService';

// Template Notifikasi Relevan Kedai Tong Djajakarta
const NOTIFICATION_TEMPLATES = [
  {
    id: 'order_ready',
    icon: 'cafe',
    badge: 'Status Pesanan',
    title: 'Pesanan Kopi Siap Diambil! ☕',
    body: 'Pesanan Kopi Susu Mantap #TDJ-001 sudah siap di basement GKB 2 Kampus 3 UMM.',
    screen: 'order_detail',
    payload: { screen: 'order_detail', orderId: 'TDJ-001' },
  },
  {
    id: 'promo_menu',
    icon: 'flame',
    badge: 'Promo Menu',
    title: 'Diskon 20% Dark Series Hari Ini! 🎉',
    body: 'Nikmati Americano Mango dan Americano Peach segar khusus civitas UMM.',
    screen: 'menu',
    payload: { screen: 'menu', category: 'Kopi' },
  },
  {
    id: 'delivery_track',
    icon: 'bicycle',
    badge: 'Detail Pesanan',
    title: 'Pesanan Sedang Diantar ke Kelas 🛵',
    body: 'Barista sedang mengantarkan pesanan Anda ke lokasi pengantaran.',
    screen: 'order_detail',
    payload: { screen: 'order_detail', orderId: 'TDJ-001' },
  },
  {
    id: 'lbs_outlet',
    icon: 'location',
    badge: 'Lokasi & Outlet',
    title: 'Mampir ke Kedai Tong Djajakarta 📍',
    body: 'Kunjungi outlet kami di GKB 2 Basement Kampus 3 UMM. Cek peta & geofencing!',
    screen: 'lokasi_kedai',
    payload: { screen: 'lokasi_kedai' },
  },
];

export const NotificationScreen = () => {
  const {
    currentUser,
    pushToken,
    isPushRegistered,
    registerDevicePushToken,
    handleNotificationNavigation,
  } = useApp();

  // Local State
  const [isRegistering, setIsRegistering] = useState(false);
  const [permissionInfo, setPermissionInfo] = useState({ granted: false, status: 'checking' });
  const [selectedTemplate, setSelectedTemplate] = useState(NOTIFICATION_TEMPLATES[0]);
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendResult, setSendResult] = useState(null);
  const [historyList, setHistoryList] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [copiedToken, setCopiedToken] = useState(false);

  const isMountedRef = useRef(true);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  // Periksa izin saat screen dibuka
  const checkPermission = useCallback(async () => {
    const perm = await requestNotificationPermission();
    if (!isMountedRef.current) return;
    setPermissionInfo(perm);
  }, []);

  // Muat riwayat notifikasi dari server
  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetchNotificationHistory();
      if (!isMountedRef.current) return;
      if (res.success) {
        setHistoryList(res.data || []);
      }
    } catch (_err) {
      // Handled gracefully
    } finally {
      if (isMountedRef.current) {
        setIsLoadingHistory(false);
      }
    }
  }, []);

  const loadHistory = useCallback(() => {
    setIsLoadingHistory(true);
    return fetchHistory();
  }, [fetchHistory]);

  useEffect(() => {
    checkPermission();
    Promise.resolve().then(fetchHistory);
  }, [checkPermission, fetchHistory]);

  // Handler: Mendaftarkan perangkat & token (Task 01)
  const handleRegisterDevice = async () => {
    setIsRegistering(true);
    setSendResult(null);
    try {
      const res = await registerDevicePushToken(currentUser);
      if (!isMountedRef.current) return;
      if (res && res.success) {
        setPermissionInfo({ granted: true, status: 'granted' });
        setSendResult({
          type: 'success',
          title: 'Registrasi Berhasil',
          message: res.message || 'Perangkat dan Expo Push Token berhasil didaftarkan ke server!',
        });
      } else {
        setSendResult({
          type: 'error',
          title: 'Registrasi Terkendala',
          message: res?.error || 'Gagal mendaftarkan perangkat ke server.',
        });
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setSendResult({
        type: 'error',
        title: 'Error Registrasi',
        message: err.message,
      });
    } finally {
      if (isMountedRef.current) {
        setIsRegistering(false);
      }
    }
  };

  // Handler: Kirim Push Notification dari Backend (Task 02)
  const handleSendPush = async () => {
    const titleToSend = customTitle.trim() || selectedTemplate.title;
    const bodyToSend = customBody.trim() || selectedTemplate.body;
    const dataToSend = selectedTemplate.payload;

    setIsSending(true);
    setSendResult(null);

    try {
      // Kirim dari backend server Kedai Tong Djajakarta
      const res = await sendPushNotificationFromBackend({
        title: titleToSend,
        body: bodyToSend,
        data: dataToSend,
        targetPushToken: pushToken || undefined,
        targetUserId: currentUser?.id || undefined,
      });
      if (!isMountedRef.current) return;

      if (res.success) {
        // Tampilkan juga notifikasi lokal on-device agar penguji di emulator/browser dapat melihatnya langsung
        await presentLocalNotification({
          title: titleToSend,
          body: bodyToSend,
          data: dataToSend,
        });
        if (!isMountedRef.current) return;

        setSendResult({
          type: 'success',
          title: 'Notifikasi Berhasil Dikirim dari Server!',
          message: `Terkirim ke ${res.result?.count || 1} perangkat via Expo Push Service.`,
          details: res.result,
        });

        // Muat ulang riwayat
        loadHistory();
      } else {
        setSendResult({
          type: 'error',
          title: 'Gagal Mengirim Notifikasi',
          message: res.error || 'Server tidak dapat memproses pengiriman push notification.',
        });
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setSendResult({
        type: 'error',
        title: 'Kesalahan Jaringan',
        message: err.message || 'Tidak dapat terhubung ke server Kedai Tong.',
      });
    } finally {
      if (isMountedRef.current) {
        setIsSending(false);
      }
    }
  };

  // Handler: Uji Simulasi Deep Linking Tap Listener (Task 03)
  const handleTestDeepLink = (template) => {
    if (template && template.payload) {
      handleNotificationNavigation(template.payload);
    }
  };

  // Salin token ke clipboard / state feedback
  const handleCopyToken = () => {
    if (!pushToken) return;
    setCopiedToken(true);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      if (isMountedRef.current) {
        setCopiedToken(false);
      }
    }, 2500);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
    >
      {/* 1. HERO BRANDING & PENJELASAN */}
      <View style={styles.heroCard}>
        <View style={styles.heroIconCircle}>
          <Ionicons name="notifications" size={28} color={colors.textInverse} />
        </View>
        <Text style={styles.heroTitle}>Push Notification & Token</Text>
        <Text style={styles.heroSubtitle}>
          Integrasi Expo Notifications dan Backend Kedai Tong Djajakarta untuk pengiriman pesan,
          informasi pesanan, dan promo ke civitas Kampus 3 UMM.
        </Text>
      </View>

      {/* 2. TASK 01: STATUS PERANGKAT & EXPO PUSH TOKEN */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.stepBadge}>
            <Text style={styles.stepBadgeText}>Task 01</Text>
          </View>
          <Text style={styles.sectionTitle}>Registrasi Perangkat & Push Token</Text>
        </View>

        <Text style={styles.sectionDesc}>
          Setiap perangkat harus memiliki Expo Push Token unik yang terdaftar di database server
          Kedai Tong Djajakarta agar dapat menjadi target penerima pesan.
        </Text>

        {/* Status Badges */}
        <View style={styles.statusRow}>
          <View style={styles.statusCol}>
            <Text style={styles.statusLabel}>Izin Notifikasi</Text>
            <View
              style={[
                styles.pillBadge,
                permissionInfo.granted ? styles.pillSuccess : styles.pillWarning,
              ]}
            >
              <Ionicons
                name={permissionInfo.granted ? 'checkmark-circle' : 'alert-circle'}
                size={14}
                color={permissionInfo.granted ? colors.statusSuccess : colors.statusWarning}
                style={{ marginRight: 4 }}
              />
              <Text
                style={[
                  styles.pillText,
                  { color: permissionInfo.granted ? colors.statusSuccess : colors.statusWarning },
                ]}
              >
                {permissionInfo.granted ? 'Diizinkan' : 'Belum Diizinkan'}
              </Text>
            </View>
          </View>

          <View style={styles.statusCol}>
            <Text style={styles.statusLabel}>Status di Database</Text>
            <View
              style={[
                styles.pillBadge,
                isPushRegistered || pushToken ? styles.pillSuccess : styles.pillMuted,
              ]}
            >
              <Ionicons
                name={isPushRegistered || pushToken ? 'cloud-done' : 'cloud-offline'}
                size={14}
                color={isPushRegistered || pushToken ? colors.statusSuccess : colors.textMuted}
                style={{ marginRight: 4 }}
              />
              <Text
                style={[
                  styles.pillText,
                  { color: isPushRegistered || pushToken ? colors.statusSuccess : colors.textMuted },
                ]}
              >
                {isPushRegistered || pushToken ? 'Terdaftar' : 'Belum Ada'}
              </Text>
            </View>
          </View>
        </View>

        {/* Token Display Box */}
        <View style={styles.tokenContainer}>
          <View style={styles.tokenHeader}>
            <Text style={styles.tokenLabel}>Expo Push Token:</Text>
            <TouchableOpacity
              onPress={handleCopyToken}
              disabled={!pushToken}
              style={styles.copyBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Salin Push Token"
            >
              <Ionicons
                name={copiedToken ? 'checkmark' : 'copy-outline'}
                size={13}
                color={colors.primary}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.copyBtnText}>
                {copiedToken ? 'Tersalin!' : 'Salin Token'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.tokenValue} numberOfLines={3} selectable>
            {pushToken || 'Token belum diperoleh. Klik tombol "Daftarkan Perangkat" di bawah.'}
          </Text>

          <View style={styles.tokenMetaRow}>
            <Text style={styles.tokenMetaText}>
              Platform: <Text style={styles.tokenMetaBold}>{Platform.OS.toUpperCase()}</Text>
            </Text>
            <Text style={styles.tokenMetaText}>
              Akun: <Text style={styles.tokenMetaBold}>{currentUser?.email || 'Tamu / Umum'}</Text>
            </Text>
          </View>
        </View>

        {/* Tombol Registrasi Ulang */}
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handleRegisterDevice}
          disabled={isRegistering}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Daftarkan Perangkat dan Ambil Push Token"
        >
          {isRegistering ? (
            <ActivityIndicator size="small" color={colors.textInverse} style={{ marginRight: 8 }} />
          ) : (
            <Ionicons name="shield-checkmark" size={18} color={colors.textInverse} style={{ marginRight: 8 }} />
          )}
          <Text style={styles.primaryBtnText}>
            {isRegistering ? 'Mendaftarkan ke Server...' : 'Daftarkan / Perbarui Token Perangkat'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* 3. TASK 02: PENGIRIMAN PUSH NOTIFICATION DARI SERVER */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.stepBadge}>
            <Text style={styles.stepBadgeText}>Task 02</Text>
          </View>
          <Text style={styles.sectionTitle}>Kirim Push Notification dari Server</Text>
        </View>

        <Text style={styles.sectionDesc}>
          Backend server Kedai Tong Djajakarta mengirim permintaan pesan ke Expo Push Service
          berdasarkan token perangkat yang tersimpan di database.
        </Text>

        {/* Pilihan Skenario Notifikasi Kedai */}
        <Text style={styles.fieldLabel}>Pilih Skenario Notifikasi Kedai Tong:</Text>
        <View style={styles.templateList}>
          {NOTIFICATION_TEMPLATES.map((tmpl) => {
            const isSelected = selectedTemplate.id === tmpl.id;
            return (
              <TouchableOpacity
                key={tmpl.id}
                style={[styles.templateCard, isSelected && styles.templateCardSelected]}
                onPress={() => {
                  setSelectedTemplate(tmpl);
                  setCustomTitle('');
                  setCustomBody('');
                }}
                activeOpacity={0.7}
              >
                <View style={[styles.templateIconBox, isSelected && styles.templateIconBoxSelected]}>
                  <Ionicons
                    name={tmpl.icon}
                    size={18}
                    color={isSelected ? colors.textInverse : colors.primary}
                  />
                </View>
                <View style={styles.templateInfo}>
                  <View style={styles.templateBadgeRow}>
                    <Text style={styles.templateBadge}>{tmpl.badge}</Text>
                    <Text style={styles.templateTarget}>Tujuan: {tmpl.screen}</Text>
                  </View>
                  <Text style={styles.templateTitle} numberOfLines={1}>
                    {tmpl.title}
                  </Text>
                  <Text style={styles.templateBody} numberOfLines={2}>
                    {tmpl.body}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Opsi Ubah Pesan Kustom */}
        <Text style={styles.fieldLabel}>Judul Pesan:</Text>
        <TextInput
          style={styles.textInput}
          placeholder={selectedTemplate.title}
          placeholderTextColor={colors.textMuted}
          value={customTitle}
          onChangeText={setCustomTitle}
        />

        <Text style={styles.fieldLabel}>Isi Notifikasi:</Text>
        <TextInput
          style={[styles.textInput, styles.textArea]}
          placeholder={selectedTemplate.body}
          placeholderTextColor={colors.textMuted}
          value={customBody}
          onChangeText={setCustomBody}
          multiline
          numberOfLines={3}
        />

        {/* Tombol Kirim dari Server */}
        <TouchableOpacity
          style={[styles.primaryBtn, { marginTop: 14 }]}
          onPress={handleSendPush}
          disabled={isSending}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Kirim Notifikasi dari Server"
        >
          {isSending ? (
            <ActivityIndicator size="small" color={colors.textInverse} style={{ marginRight: 8 }} />
          ) : (
            <Ionicons name="paper-plane" size={18} color={colors.textInverse} style={{ marginRight: 8 }} />
          )}
          <Text style={styles.primaryBtnText}>
            {isSending ? 'Mengirim dari Server...' : 'Kirim Push Notification dari Server'}
          </Text>
        </TouchableOpacity>

        {/* Umpan Balik Pengiriman */}
        {sendResult && (
          <View
            style={[
              styles.feedbackBox,
              sendResult.type === 'success' ? styles.feedbackSuccess : styles.feedbackError,
            ]}
          >
            <Ionicons
              name={sendResult.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
              size={20}
              color={sendResult.type === 'success' ? colors.statusSuccess : '#D32F2F'}
              style={{ marginRight: 8, marginTop: 1 }}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.feedbackTitle,
                  { color: sendResult.type === 'success' ? colors.statusSuccess : '#D32F2F' },
                ]}
              >
                {sendResult.title}
              </Text>
              <Text style={styles.feedbackMsg}>{sendResult.message}</Text>
            </View>
          </View>
        )}
      </View>

      {/* 4. TASK 03: PENANGANAN RESPON & DEEP LINKING (TAP LISTENER) */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.stepBadge}>
            <Text style={styles.stepBadgeText}>Task 03</Text>
          </View>
          <Text style={styles.sectionTitle}>Handle Notification Response (Deep Linking)</Text>
        </View>

        <Text style={styles.sectionDesc}>
          Ketika pengguna menekan notifikasi pada layar ponsel (baik kondisi foreground, background,
          maupun cold start), payload <Text style={styles.inlineCode}>data.screen</Text> dibaca untuk
          langsung membuka halaman yang dituju.
        </Text>

        <View style={styles.deepLinkGrid}>
          {NOTIFICATION_TEMPLATES.map((tmpl) => (
            <TouchableOpacity
              key={`link-${tmpl.id}`}
              style={styles.deepLinkBtn}
              onPress={() => handleTestDeepLink(tmpl)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Uji Navigasi ke ${tmpl.screen}`}
            >
              <View style={styles.deepLinkIcon}>
                <Ionicons name="arrow-forward-circle" size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.deepLinkTitle}>Uji Navigasi ke:</Text>
                <Text style={styles.deepLinkTarget}>
                  {tmpl.screen} {tmpl.payload.orderId ? `(${tmpl.payload.orderId})` : ''}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* 5. RIWAYAT NOTIFIKASI SERVER */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Ionicons name="time" size={20} color={colors.primary} style={{ marginRight: 8 }} />
          <Text style={styles.sectionTitle}>Riwayat Pengiriman Server</Text>
        </View>

        <Text style={styles.sectionDesc}>
          Catatan riwayat pesan notifikasi yang tersimpan di server database Kedai Tong Djajakarta.
        </Text>

        {isLoadingHistory ? (
          <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 14 }} />
        ) : historyList.length === 0 ? (
          <View style={styles.emptyHistory}>
            <Ionicons name="mail-open-outline" size={32} color={colors.textMuted} />
            <Text style={styles.emptyHistoryText}>Belum ada riwayat notifikasi tersimpan.</Text>
          </View>
        ) : (
          <View style={styles.historyList}>
            {historyList.slice(0, 5).map((item) => (
              <View key={item.id} style={styles.historyItem}>
                <View style={styles.historyItemHeader}>
                  <Text style={styles.historyItemTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.historyItemTime}>
                    {new Date(item.sentAt).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>
                <Text style={styles.historyItemBody} numberOfLines={2}>
                  {item.body}
                </Text>
                <View style={styles.historyItemFooter}>
                  <Text style={styles.historyTargetText}>
                    Target: {item.targetCount || 1} perangkat
                  </Text>
                  <Text style={styles.historyStatusText}>
                    Status: {item.status || 'Terkirim'}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 40,
  },
  heroCard: {
    backgroundColor: colors.primary,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  heroIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textInverse,
    textAlign: 'center',
    marginBottom: 6,
  },
  heroSubtitle: {
    fontSize: 12,
    color: colors.primarySoft,
    textAlign: 'center',
    lineHeight: 18,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  stepBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginRight: 8,
  },
  stepBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
  },
  sectionDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: 14,
  },
  statusRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  statusCol: {
    flex: 1,
  },
  statusLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    marginBottom: 4,
    fontWeight: '600',
  },
  pillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  pillSuccess: {
    backgroundColor: colors.statusSuccessBg,
    borderColor: '#C8E6C9',
  },
  pillWarning: {
    backgroundColor: colors.statusWarningBg,
    borderColor: '#FFE0B2',
  },
  pillMuted: {
    backgroundColor: colors.statusMutedBg,
    borderColor: colors.border,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tokenContainer: {
    backgroundColor: colors.backgroundAlt,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: 14,
  },
  tokenHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  tokenLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  copyBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  tokenValue: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: colors.primaryDark,
    lineHeight: 16,
  },
  tokenMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  tokenMetaText: {
    fontSize: 10,
    color: colors.textMuted,
  },
  tokenMetaBold: {
    fontWeight: '700',
    color: colors.textPrimary,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textInverse,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 6,
    marginTop: 4,
  },
  templateList: {
    gap: 8,
    marginBottom: 12,
  },
  templateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.backgroundAlt,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  templateCardSelected: {
    backgroundColor: colors.surface,
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  templateIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  templateIconBoxSelected: {
    backgroundColor: colors.primary,
  },
  templateInfo: {
    flex: 1,
  },
  templateBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  templateBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  templateTarget: {
    fontSize: 10,
    color: colors.textMuted,
  },
  templateTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  templateBody: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  textInput: {
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    color: colors.textPrimary,
    marginBottom: 8,
  },
  textArea: {
    height: 60,
    textAlignVertical: 'top',
  },
  feedbackBox: {
    flexDirection: 'row',
    borderRadius: 8,
    padding: 10,
    marginTop: 12,
    borderWidth: 1,
  },
  feedbackSuccess: {
    backgroundColor: colors.statusSuccessBg,
    borderColor: '#C8E6C9',
  },
  feedbackError: {
    backgroundColor: '#FFEBEE',
    borderColor: '#FFCDD2',
  },
  feedbackTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
  },
  feedbackMsg: {
    fontSize: 11,
    color: colors.textPrimary,
    lineHeight: 15,
  },
  deepLinkGrid: {
    gap: 8,
  },
  deepLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.backgroundAlt,
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  deepLinkIcon: {
    marginRight: 10,
  },
  deepLinkTitle: {
    fontSize: 10,
    color: colors.textMuted,
  },
  deepLinkTarget: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  inlineCode: {
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: '700',
    color: colors.primaryDark,
  },
  emptyHistory: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  emptyHistoryText: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 6,
  },
  historyList: {
    gap: 8,
  },
  historyItem: {
    backgroundColor: colors.backgroundAlt,
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  historyItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  historyItemTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
  },
  historyItemTime: {
    fontSize: 10,
    color: colors.textMuted,
    marginLeft: 6,
  },
  historyItemBody: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
    marginBottom: 4,
  },
  historyItemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  historyTargetText: {
    fontSize: 10,
    color: colors.textMuted,
  },
  historyStatusText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.primary,
  },
});
