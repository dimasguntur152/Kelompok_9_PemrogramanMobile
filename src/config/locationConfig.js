// ============================================================
// locationConfig.js - Kedai Tong Djajakarta LBS Configuration
// Konfigurasi Terpusat Titik Koordinat & Geofencing Outlet
// ============================================================

export const KEDAI_OUTLET_LOCATION = {
  name: 'Kedai Tong Djajakarta',
  outletName: 'Kedai Tong Djajakarta - GKB 2 Basement',
  building: 'GKB 2 Basement',
  campus: 'Kampus 3 UMM (Universitas Muhammadiyah Malang)',
  address: 'Jl. Raya Tlogomas No. 246, Babatan, Tegalgondo, Kec. Lowokwaru, Kota Malang, Jawa Timur 65144',
  shortAddress: 'GKB 2 Basement, Kampus 3 UMM, Malang',

  // Koordinat Terverifikasi Outlet GKB 2 Kampus 3 UMM
  latitude: -7.921132,
  longitude: 112.599245,

  // Radius area Geofencing dalam satuan meter (100 meter mencakup area GKB 2 dan sekitarnya)
  geofenceRadius: 100,

  // Default Zoom level / Delta untuk kamera peta
  defaultLatitudeDelta: 0.005,
  defaultLongitudeDelta: 0.005,

  // Pesan Notifikasi Geofencing
  welcomeMessage: 'Selamat datang di area Kedai Tong Djajakarta!',
  exitMessage: 'Anda telah meninggalkan area outlet Kedai Tong Djajakarta.',
};

/**
 * Menghitung jarak antara dua koordinat GPS menggunakan formula Haversine
 * @param {number} lat1 - Latitude titik 1
 * @param {number} lon1 - Longitude titik 1
 * @param {number} lat2 - Latitude titik 2
 * @param {number} lon2 - Longitude titik 2
 * @returns {number} Jarak dalam satuan meter
 */
export const calculateHaversineDistance = (lat1, lon1, lat2, lon2) => {
  if (
    lat1 === undefined || lat1 === null ||
    lon1 === undefined || lon1 === null ||
    lat2 === undefined || lat2 === null ||
    lon2 === undefined || lon2 === null
  ) {
    return null;
  }

  const toRad = (value) => (value * Math.PI) / 180;
  const R = 6371000; // Radius bumi dalam satuan meter

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c;

  return Math.round(distance * 10) / 10; // Pembulatan 1 desimal
};

/**
 * Format jarak dalam meter menjadi string yang mudah dibaca (m atau km)
 * @param {number} meters - Jarak dalam meter
 * @returns {string} String jarak terformat (contoh: "45 m" atau "1.2 km")
 */
export const formatDistance = (meters) => {
  if (meters === null || meters === undefined || isNaN(meters)) {
    return '-';
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
};

/**
 * Evaluasi status geofencing berdasarkan posisi pengguna terhadap outlet
 * @param {number} userLat - Latitude pengguna
 * @param {number} userLon - Longitude pengguna
 * @param {number} customRadius - Radius geofence opsional (default dari KEDAI_OUTLET_LOCATION.geofenceRadius)
 * @returns {object} Status geofence { isInside, distanceMeters, formattedDistance, radiusMeters }
 */
export const evaluateGeofenceStatus = (
  userLat,
  userLon,
  customRadius = KEDAI_OUTLET_LOCATION.geofenceRadius
) => {
  if (!userLat || !userLon) {
    return {
      isInside: false,
      distanceMeters: null,
      formattedDistance: '-',
      radiusMeters: customRadius,
    };
  }

  const distanceMeters = calculateHaversineDistance(
    userLat,
    userLon,
    KEDAI_OUTLET_LOCATION.latitude,
    KEDAI_OUTLET_LOCATION.longitude
  );

  const isInside = distanceMeters !== null && distanceMeters <= customRadius;

  return {
    isInside,
    distanceMeters,
    formattedDistance: formatDistance(distanceMeters),
    radiusMeters: customRadius,
  };
};

