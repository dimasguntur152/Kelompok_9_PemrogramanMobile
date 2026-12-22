import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { getItem } from './secureStoreService';
import { getBaseUrl } from './menuService';

/**
 * Profile Photo Service for Kedai Tong Djajakarta
 * 
 * Bertanggung jawab untuk:
 * 1. Mengunggah foto profil ke endpoint POST /profile/photo (MySQL LONGBLOB)
 * 2. Mengambil foto profil binary dari endpoint GET /profile/photo (MySQL)
 * 3. Mengonversi binary stream menjadi Data URL yang dapat dirender secara konsisten di React Native Web & Mobile
 */

/**
 * Mengambil foto profil aktif pengguna dari MySQL (GET /profile/photo)
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ success: boolean, notFound?: boolean, unauthorized?: boolean, aborted?: boolean, uri?: string, message?: string }>}
 */
export const fetchProfilePhoto = async (options = {}) => {
  try {
    const token = await getItem('access_token');
    if (!token) {
      return { success: false, unauthorized: true, message: 'Sesi telah berakhir. Silakan login kembali.' };
    }

    const response = await fetch(`${getBaseUrl()}/profile/photo`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      ...(options?.signal ? { signal: options.signal } : {}),
    });

    if (response.status === 200) {
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      const blob = await response.blob();

      // Konversi binary blob ke Data URL (data:image/jpeg;base64,...)
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          reader.onloadend = null;
          reader.onerror = null;
          resolve(reader.result);
        };
        reader.onerror = (err) => {
          reader.onloadend = null;
          reader.onerror = null;
          reject(err);
        };
        reader.readAsDataURL(blob);
      });

      return {
        success: true,
        uri: dataUrl,
        contentType,
      };
    }

    if (response.status === 404) {
      // User belum memiliki foto di database MySQL -> gunakan avatar default
      return {
        success: false,
        notFound: true,
        message: 'Foto profil belum tersedia',
      };
    }

    if (response.status === 401) {
      return {
        success: false,
        unauthorized: true,
        message: 'Sesi telah berakhir. Silakan login kembali.',
      };
    }

    return {
      success: false,
      message: 'Gagal mengambil foto profil dari server',
    };
  } catch (error) {
    if (error?.name === 'AbortError') {
      return {
        success: false,
        aborted: true,
        message: 'Pengambilan foto profil dibatalkan.',
      };
    }
    return {
      success: false,
      isNetworkError: true,
      message: 'Periksa koneksi dan pastikan backend API sedang berjalan.',
    };
  }
};

/**
 * Mengunggah foto hasil kamera ke backend MySQL (POST /profile/photo)
 * @param {string | Blob | object} photoSource - URI lokal foto kamera, Blob, atau object { uri }
 * @returns {Promise<{ success: boolean, message: string, title?: string, unauthorized?: boolean, status?: number, isNetworkError?: boolean }>}
 */
export const uploadProfilePhoto = async (photoSource) => {
  try {
    const token = await getItem('access_token');
    if (!token) {
      return {
        success: false,
        unauthorized: true,
        title: 'Sesi Telah Berakhir',
        message: 'Sesi telah berakhir. Silakan login kembali.',
        status: 401,
      };
    }

    const formData = new FormData();
    const sourceUri = typeof photoSource === 'string' ? photoSource : (photoSource?.uri || photoSource);
    const mimeType =
      typeof photoSource === 'object' && photoSource?.mimeType === 'image/png'
        ? 'image/png'
        : typeof sourceUri === 'string' && /\.png(\?|$)/i.test(sourceUri)
          ? 'image/png'
          : 'image/jpeg';
    const fileName = mimeType === 'image/png' ? 'profile_photo.png' : 'profile_photo.jpg';

    if (Platform.OS === 'web') {
      if (photoSource instanceof Blob) {
        formData.append('photo', photoSource, fileName);
      } else if (typeof sourceUri === 'string') {
        const res = await fetch(sourceUri);
        const blob = await res.blob();
        const uploadBlob = blob.type === mimeType ? blob : blob.slice(0, blob.size, mimeType);
        formData.append('photo', uploadBlob, fileName);
      }
    } else {
      // React Native 0.88 / Expo SDK 58: gunakan File / Blob dari expo-file-system
      // karena objek literal { uri, name, type } melempar "Unsupported FormDataPart implementation".
      const localUri = typeof sourceUri === 'string' ? sourceUri : sourceUri?.uri;
      if (!localUri) {
        return {
          success: false,
          title: 'Foto Tidak Dapat Dibaca',
          message: 'File foto profil tidak ditemukan. Silakan ambil ulang foto.',
        };
      }
      const file = new File(localUri);
      const uploadFile = file.type === mimeType
        ? file
        : new Blob([await file.bytes()], { type: mimeType });
      formData.append('photo', uploadFile, fileName);
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, 45000) : null;

    let response;
    try {
      response = await fetch(`${getBaseUrl()}/profile/photo`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    let data = {};
    try {
      data = await response.json();
    } catch {
      // Non-JSON response
    }

    if (response.ok && data.success) {
      return {
        success: true,
        title: 'Foto Profil Berhasil Disimpan',
        message: data.message || 'Foto profil berhasil disimpan',
      };
    }

    // HTTP 401
    if (response.status === 401) {
      return {
        success: false,
        unauthorized: true,
        title: 'Sesi Telah Berakhir',
        message: 'Sesi telah berakhir. Silakan login kembali.',
        status: 401,
      };
    }

    // HTTP 404
    if (response.status === 404) {
      return {
        success: false,
        title: 'Endpoint Tidak Ditemukan',
        message: 'Endpoint penyimpanan foto tidak ditemukan.',
        status: 404,
      };
    }

    // HTTP 5xx Server Error
    if (response.status >= 500) {
      return {
        success: false,
        isServerError: true,
        title: 'Gagal menyimpan foto',
        message: 'Server sedang mengalami masalah. Silakan coba lagi.',
        status: response.status,
      };
    }

    // HTTP 4xx Client Error
    return {
      success: false,
      title: 'Gagal Menyimpan Foto',
      message: data.message || data.error || 'Permintaan tidak dapat diproses. Silakan periksa kembali foto yang dipilih.',
      status: response.status,
    };
  } catch (_error) {
    // Network Error saat upload / Backend API mati
    return {
      success: false,
      isNetworkError: true,
      title: 'Foto Berhasil Diambil',
      message: 'Foto belum dapat disimpan ke server. Pastikan backend API sedang berjalan lalu coba lagi.',
    };
  }
};
