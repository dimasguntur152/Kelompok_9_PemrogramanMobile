import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { authenticatedFetch } from './apiClient';
import { setItem } from './secureStoreService';

// =========================================================================
// WEEK 11: PUSH NOTIFICATION SERVICE (Kedai Tong Djajakarta)
// =========================================================================

export const NOTIFICATION_STORAGE_KEY = 'expo_push_token';
export const DEVICE_REGISTERED_KEY = 'device_registered_status';

/**
 * Konfigurasi Notification Presentation Handler
 * Mengatur tampilan notifikasi saat aplikasi berada di foreground
 */
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (_err) {
  // Handled gracefully in unsupported environments
}

/**
 * Inisialisasi Notification Channel untuk platform Android
 */
export const setupNotificationChannels = async () => {
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Kedai Tong Djajakarta',
        description: 'Notifikasi promo, status pesanan, dan pengumuman Kedai Tong Djajakarta Kampus 3 UMM.',
        importance: AndroidImportance?.MAX ?? 5,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#7A431D',
        sound: 'default',
        enableLights: true,
        enableVibrate: true,
      });

      await Notifications.setNotificationChannelAsync('orders', {
        name: 'Status Pesanan Kedai Tong',
        description: 'Pemberitahuan pembaruan status pesanan kopi dan makanan.',
        importance: AndroidImportance?.HIGH ?? 4,
        vibrationPattern: [0, 200, 100, 200],
        lightColor: '#D4A373',
      });
    } catch (_channelErr) {
      // Handled gracefully
    }
  }
};

/**
 * Task 01 - Permission Handling:
 * Memeriksa dan meminta izin notifikasi runtime kepada pengguna.
 * Jika izin sudah pernah ditolak atau granted, tidak akan meminta berulang kali.
 * @returns {Promise<{granted: boolean, status: string, canAskAgain: boolean}>}
 */
export const requestNotificationPermission = async () => {
  try {
    const existing = await Notifications.getPermissionsAsync();
    
    // 1. Jika sudah diberikan sebelumnya, langsung kembalikan granted
    if (existing.status === 'granted') {
      return {
        granted: true,
        status: 'granted',
        canAskAgain: true,
      };
    }

    // 2. Jika sudah pernah ditolak atau sistem melarang meminta kembali, jangan ganggu pengguna lagi
    if (existing.status === 'denied' || existing.canAskAgain === false) {
      return {
        granted: false,
        status: existing.status,
        canAskAgain: false,
      };
    }

    // 3. Hanya minta izin jika status masih undetermined (pertama kali)
    const requested = await Notifications.requestPermissionsAsync();
    return {
      granted: requested.status === 'granted',
      status: requested.status,
      canAskAgain: requested.canAskAgain !== false,
    };
  } catch (_err) {
    return {
      granted: false,
      status: 'error',
      canAskAgain: false,
      error: 'Tidak dapat mengakses sistem izin notifikasi perangkat.',
    };
  }
};

/**
 * Task 01 - Push Token Retrieval & Device Registration:
 * Memperoleh Expo Push Token dan mendaftarkannya ke Backend Kedai Tong Djajakarta
 * @param {object} currentUser - Informasi user aktif yang sedang login (opsional)
 * @returns {Promise<{success: boolean, pushToken?: string, device?: object, error?: string, isSimulated?: boolean}>}
 */
export const registerForPushNotifications = async (currentUser = null) => {
  try {
    // 1. Setup channel Android terlebih dahulu
    await setupNotificationChannels();

    // 2. Periksa izin notifikasi
    const permission = await requestNotificationPermission();
    if (!permission.granted) {
      return {
        success: false,
        error: 'Izin notifikasi tidak diberikan oleh pengguna. Aktifkan izin notifikasi di pengaturan perangkat.',
        permissionStatus: permission.status,
      };
    }

    // 3. Dapatkan Expo Push Token
    let pushToken = null;
    let isSimulated = false;

    try {
      let projectId = undefined;
      try {
        const Constants = require('expo-constants').default || require('expo-constants');
        projectId =
          Constants?.expoConfig?.extra?.eas?.projectId ||
          Constants?.easConfig?.projectId;
      } catch (_constErr) {
        // Abaikan jika expo-constants tidak ada
      }

      // Pastikan Project ID EAS Kedai Tong Djajakarta selalu tersedia
      if (!projectId) {
        projectId = 'c85d4a98-64d0-498e-adda-09cf588cbd24';
      }

      const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
      pushToken = tokenResult?.data;
    } catch (_tokenErr) {
      console.warn('[PushToken Error]:', _tokenErr?.message || _tokenErr);
      // Jika di web atau simulator tanpa dukungan APNs/FCM:
      // Sediakan token fallback berformat ExponentPushToken agar alur backend,
      // penyimpanan database db.json, pengujian payload, dan navigasi deep-linking tetap dapat diuji.
      const pseudoId = Date.now().toString(36).toUpperCase();
      pushToken = `ExponentPushToken[Simulated-TDJ-${Platform.OS}-${pseudoId}]`;
      isSimulated = true;
    }

    if (!pushToken) {
      return {
        success: false,
        error: 'Gagal memperoleh push token dari perangkat.',
      };
    }

    // 4. Simpan token di Secure Storage lokal
    await setItem(NOTIFICATION_STORAGE_KEY, pushToken);

    // 5. Task 01 Bagian 5: Kirim Expo Push Token ke Backend Kedai Tong Djajakarta
    const deviceId =
      Device.osBuildId ||
      Device.modelName ||
      `${Platform.OS}-${Device.deviceName || 'device'}`;
    const deviceName = Device.deviceName || Device.modelName || `Perangkat ${Platform.OS}`;

    const registrationPayload = {
      pushToken,
      deviceId,
      platform: Platform.OS,
      deviceName,
      userId: currentUser?.id || null,
      userEmail: currentUser?.email || null,
    };

    const res = await authenticatedFetch('/api/notifications/register-device', {
      method: 'POST',
      body: JSON.stringify(registrationPayload),
    });
    const serverResponse = await res.json();
    if (!res.ok || !serverResponse?.success) {
      return {
        success: false,
        pushToken,
        isSimulated,
        error: serverResponse?.error || 'Perangkat gagal didaftarkan ke server notifikasi.',
      };
    }
    await setItem(DEVICE_REGISTERED_KEY, 'true');

    return {
      success: true,
      pushToken,
      isSimulated,
      device: serverResponse?.device || registrationPayload,
      message: serverResponse?.message || 'Token perangkat berhasil diperoleh.',
    };
  } catch (err) {
    return {
      success: false,
      error: err.message || 'Terjadi kesalahan saat mendaftarkan perangkat.',
    };
  }
};

/**
 * Task 02 - Send Push Notification dari Backend Kedai Tong Djajakarta
 * @param {object} params
 * @param {string} params.title - Judul notifikasi
 * @param {string} params.body - Isi pesan notifikasi
 * @param {object} params.data - Custom payload data (deep linking)
 * @param {string} [params.targetPushToken] - Target spesifik token (opsional)
 * @param {number} [params.targetUserId] - Target user ID (opsional)
 * @returns {Promise<{success: boolean, result?: object, error?: string}>}
 */
export const sendPushNotificationFromBackend = async ({
  title,
  body,
  data = {},
  targetPushToken = null,
  targetUserId = null,
}) => {
  try {
    const payload = {
      title,
      body,
      data,
      targetPushToken,
      targetUserId,
    };

    const response = await authenticatedFetch('/api/notifications/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const result = await response.json();

    if (!response.ok) {
      return {
        success: false,
        error: result?.error || 'Gagal mengirim push notification dari server.',
      };
    }

    return {
      success: true,
      result,
    };
  } catch (err) {
    return {
      success: false,
      error: err.message || 'Koneksi ke backend server gagal.',
    };
  }
};

/**
 * Kirim notifikasi lokal langsung (on-device local notification)
 * Berguna untuk simulasi responsif instan dan pengujian in-app
 */
export const presentLocalNotification = async ({ title, body, data = {} }) => {
  try {
    await setupNotificationChannels();
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: 'default',
        badge: 1,
      },
      trigger: null, // trigger null = langsung tampil seketika
    });
    return { success: true, id };
  } catch (err) {
    return { success: false, error: err.message };
  }
};

/**
 * Mengambil daftar perangkat yang terdaftar di Backend
 */
export const fetchRegisteredDevices = async () => {
  try {
    const res = await authenticatedFetch('/api/notifications/devices');
    if (!res.ok) throw new Error('Gagal mengambil data perangkat.');
    const json = await res.json();
    return { success: true, data: json.data || [] };
  } catch (err) {
    return { success: false, error: err.message, data: [] };
  }
};

/**
 * Mengambil riwayat pengiriman notifikasi dari Backend
 */
export const fetchNotificationHistory = async () => {
  try {
    const res = await authenticatedFetch('/api/notifications/history');
    if (!res.ok) throw new Error('Gagal mengambil riwayat notifikasi.');
    const json = await res.json();
    return { success: true, data: json.data || [] };
  } catch (err) {
    return { success: false, error: err.message, data: [] };
  }
};

/**
 * Task 03 - Notification Response Listeners:
 * Menambahkan listener untuk mendeteksi ketika pengguna menekan notifikasi
 * @param {function} onNotificationReceived - Dipanggil saat notifikasi diterima
 * @param {function} onNotificationResponse - Dipanggil saat notifikasi ditekan (Tap event)
 * @returns {function} Cleanup function untuk menghapus listener saat unmount
 */
export const setupNotificationListeners = (onNotificationReceived, onNotificationResponse) => {
  let receivedSub = null;
  let responseSub = null;

  try {
    if (onNotificationReceived) {
      receivedSub = Notifications.addNotificationReceivedListener((notification) => {
        onNotificationReceived(notification);
      });
    }

    if (onNotificationResponse) {
      responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
        onNotificationResponse(response);
      });
    }
  } catch (_err) {
    // Handled gracefully in environments where native listeners are not supported
  }

  // Cleanup function
  return () => {
    if (receivedSub && receivedSub.remove) {
      receivedSub.remove();
    }
    if (responseSub && responseSub.remove) {
      responseSub.remove();
    }
  };
};

/**
 * Task 03 - Cold Start Handler:
 * Memeriksa apakah aplikasi dibuka dari penekanan notifikasi saat aplikasi sebelumnya ditutup
 * @returns {Promise<Notifications.NotificationResponse | null>}
 */
export const checkColdStartNotificationResponse = async () => {
  try {
    const lastResponse = await Notifications.getLastNotificationResponseAsync();
    return lastResponse;
  } catch (_err) {
    return null;
  }
};

/**
 * Memperbarui status pesanan di server backend Kedai Tong Djajakarta.
 * Ketika status berubah menjadi 'Selesai', backend secara otomatis mengirimkan
 * Push Notification kepada customer pemilik pesanan menggunakan Expo Push Token terdaftar.
 * 
 * @param {string} orderId - ID pesanan (misal: 'TDJ-001')
 * @param {string} newStatus - Status baru (misal: 'Selesai')
 * @param {object} orderData - Data objek pesanan lengkap (opsional, untuk sinkronisasi)
 * @returns {Promise<{success: boolean, notificationSent?: boolean, order?: object}>}
 */
export const updateOrderStatusOnServer = async (orderId, newStatus, orderData = null) => {
  try {
    const res = await authenticatedFetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: newStatus,
        orderData,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      return data;
    }
    return { success: false };
  } catch (_err) {
    return { success: false };
  }
};
