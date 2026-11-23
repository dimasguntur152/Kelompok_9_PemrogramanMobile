// ============================================================
// locationService.js - Kedai Tong Djajakarta Location Service
// Modul API Location, Permission, Reverse Geocoding & Watcher
// ============================================================

import * as Location from 'expo-location';

/**
 * Meminta izin akses lokasi foreground kepada pengguna
 * @returns {Promise<{granted: boolean, canAskAgain: boolean, status: string, error?: string}>}
 */
export const requestLocationPermission = async () => {
  try {
    const { status, canAskAgain } =
      await Location.requestForegroundPermissionsAsync();

    return {
      granted: status === 'granted',
      canAskAgain: canAskAgain !== false,
      status,
    };
  } catch (_error) {
    return {
      granted: false,
      canAskAgain: false,
      status: 'error',
      error: 'Tidak dapat meminta izin lokasi. Pastikan layanan lokasi perangkat aktif.',
    };
  }
};

/**
 * Memeriksa status izin lokasi saat ini tanpa menampilkan dialog izin baru
 * @returns {Promise<{granted: boolean, status: string}>}
 */
export const checkLocationPermission = async () => {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return {
      granted: status === 'granted',
      status,
    };
  } catch (_error) {
    return {
      granted: false,
      status: 'error',
    };
  }
};

/**
 * Mengambil koordinat lokasi pengguna saat ini (Task 01)
 * @returns {Promise<{success: boolean, coords?: {latitude: number, longitude: number, accuracy: number}, error?: string}>}
 */
export const getCurrentLocation = async () => {
  try {
    // 1. Periksa apakah layanan lokasi perangkat aktif
    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      return {
        success: false,
        error: 'Layanan lokasi (GPS) pada perangkat Anda dinonaktifkan. Silakan aktifkan GPS.',
      };
    }

    // 2. Periksa / minta izin lokasi
    let permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      permission = await Location.requestForegroundPermissionsAsync();
    }

    if (permission.status !== 'granted') {
      return {
        success: false,
        error: 'Izin akses lokasi ditolak. Berikan izin lokasi untuk menggunakan fitur ini.',
      };
    }

    // 3. Ambil posisi aktual GPS dengan akurasi teroptimasi (Balanced untuk efisiensi baterai)
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    if (!position || !position.coords) {
      return {
        success: false,
        error: 'Gagal mendeteksi koordinat GPS perangkat. Coba beberapa saat lagi.',
      };
    }

    const { latitude, longitude, accuracy } = position.coords;

    return {
      success: true,
      coords: {
        latitude: parseFloat(latitude.toFixed(6)),
        longitude: parseFloat(longitude.toFixed(6)),
        accuracy: Math.round((accuracy || 0) * 10) / 10,
        timestamp: position.timestamp,
      },
    };
  } catch (_error) {
    return {
      success: false,
      error: 'Gagal memperoleh lokasi perangkat. Periksa koneksi GPS dan coba lagi.',
    };
  }
};

/**
 * Mengubah koordinat GPS menjadi alamat yang dapat dibaca (Task 03 - Reverse Geocoding)
 * @param {number} latitude
 * @param {number} longitude
 * @returns {Promise<{success: boolean, address?: string, details?: object, error?: string}>}
 */
export const reverseGeocodeCoordinates = async (latitude, longitude) => {
  if (
    latitude === undefined || latitude === null ||
    longitude === undefined || longitude === null
  ) {
    return {
      success: false,
      error: 'Koordinat tidak valid untuk reverse geocoding.',
    };
  }

  try {
    const results = await Location.reverseGeocodeAsync({
      latitude,
      longitude,
    });

    if (!results || results.length === 0) {
      return {
        success: false,
        error: 'Alamat tidak ditemukan untuk koordinat ini.',
      };
    }

    const item = results[0];

    // Susun alamat dalam format Indonesia yang bersih dan rapi
    const addressParts = [];

    // 1. Nama jalan / gedung / nomor
    const street = item.street || item.name;
    const streetNumber = item.streetNumber;
    if (street) {
      addressParts.push(streetNumber ? `${street} No. ${streetNumber}` : street);
    }

    // 2. Kelurahan / Desa / District
    if (item.district) {
      addressParts.push(item.district);
    }

    // 3. Kecamatan / Subregion
    if (item.subregion && item.subregion !== item.district) {
      addressParts.push(item.subregion);
    }

    // 4. Kota / Kabupaten
    if (item.city) {
      addressParts.push(item.city);
    }

    // 5. Provinsi
    if (item.region && item.region !== item.city) {
      addressParts.push(item.region);
    }

    // 6. Kode Pos
    if (item.postalCode) {
      addressParts.push(item.postalCode);
    }

    const fullAddress = addressParts.length > 0
      ? addressParts.join(', ')
      : `${item.city || item.region || 'Malang'}, Indonesia`;

    return {
      success: true,
      address: fullAddress,
      details: item,
    };
  } catch (_error) {
    return {
      success: false,
      error: 'Gagal mendapatkan alamat dari koordinat (koneksi geocoding terkendala).',
    };
  }
};

/**
 * Memulai pemantauan lokasi secara live dengan parameter optimasi baterai (Section E)
 * @param {function} onLocationUpdate - Callback dipanggil saat lokasi berubah
 * @param {function} onError - Callback dipanggil saat terjadi error
 * @returns {Promise<Location.LocationSubscription | null>}
 */
export const startLocationWatcher = async (onLocationUpdate, onError) => {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      if (onError) onError('Izin lokasi belum diberikan.');
      return null;
    }

    // Location Optimization:
    // - Accuracy Balanced (menghemat daya dibanding High/BestForNavigation)
    // - timeInterval: 5000 ms (pembaruan setiap 5 detik)
    // - distanceInterval: 10 meter (hanya memicu pembaruan jika pengguna bergerak minimal 10 meter)
    const subscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 5000,
        distanceInterval: 10,
      },
      (position) => {
        if (position && position.coords && onLocationUpdate) {
          const { latitude, longitude, accuracy } = position.coords;
          onLocationUpdate({
            latitude: parseFloat(latitude.toFixed(6)),
            longitude: parseFloat(longitude.toFixed(6)),
            accuracy: Math.round((accuracy || 0) * 10) / 10,
            timestamp: position.timestamp,
          });
        }
      }
    );

    return subscription;
  } catch (_error) {
    if (onError) onError('Gagal memulai pemantauan lokasi live.');
    return null;
  }
};