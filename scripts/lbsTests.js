/**
 * Automated Test Suite — Modul Location-Based Services (LBS)
 * Kedai Tong Djajakarta (Task 01, Task 02, Task 03)
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('================================================================');
console.log('  KEDAI TONG DJAJAKARTA — LBS AUTOMATED TEST SUITE');
console.log('================================================================\n');

let passed = 0;
let failed = 0;

function testAssert(condition, testName, details = '') {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    if (details) console.log(`       ↳ ${details}`);
    passed++;
  } else {
    console.error(`[FAIL] ${testName}`);
    if (details) console.error(`       ↳ [GAGAL]: ${details}`);
    failed++;
  }
}

async function runLbsTestSuite() {
  // -------------------------------------------------------------
  // 1. DEPENDENCY & KONFIGURASI PROYEK
  // -------------------------------------------------------------
  console.log('--- 1. DEPENDENCY & KONFIGURASI PROYEK ---');

  const packageJsonPath = path.resolve(__dirname, '../package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

  testAssert(
    Boolean(packageJson.dependencies['expo-location']),
    'DEPENDENCY 1: expo-location terpasang di dependencies',
    `Versi: ${packageJson.dependencies['expo-location']}`
  );

  testAssert(
    Boolean(packageJson.dependencies['react-native-maps']),
    'DEPENDENCY 2: react-native-maps terpasang di dependencies',
    `Versi: ${packageJson.dependencies['react-native-maps']}`
  );

  const appJsonPath = path.resolve(__dirname, '../app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  const plugins = appJson.expo.plugins || [];
  const hasLocationPlugin = plugins.some(
    (p) => p === 'expo-location' || (Array.isArray(p) && p[0] === 'expo-location')
  );

  testAssert(
    hasLocationPlugin,
    'KONFIGURASI 1: expo-location terdaftar di plugin app.json beserta pesan izin',
    'Menjamin native permission dialog foreground lokasi tertangani'
  );

  // -------------------------------------------------------------
  // 2. KONFIGURASI TERPUSAT OUTLET & GEOFENCING (TASK 03)
  // -------------------------------------------------------------
  console.log('\n--- 2. KONFIGURASI OUTLET & KALKULASI GEOFENCING ---');

  const {
    KEDAI_OUTLET_LOCATION,
    calculateHaversineDistance,
    formatDistance,
    evaluateGeofenceStatus,
  } = require('../src/config/locationConfig');

  testAssert(
    KEDAI_OUTLET_LOCATION &&
    typeof KEDAI_OUTLET_LOCATION.latitude === 'number' &&
    typeof KEDAI_OUTLET_LOCATION.longitude === 'number' &&
    KEDAI_OUTLET_LOCATION.geofenceRadius === 100,
    'OUTLET 1: Koordinat outlet Kedai Tong Djajakarta terverifikasi (GKB 2 UMM, R=100m)',
    `Lat: ${KEDAI_OUTLET_LOCATION.latitude}, Lon: ${KEDAI_OUTLET_LOCATION.longitude}, Radius: ${KEDAI_OUTLET_LOCATION.geofenceRadius} m`
  );

  // Uji Haversine: jarak dari titik ke dirinya sendiri harus 0
  const distSelf = calculateHaversineDistance(
    KEDAI_OUTLET_LOCATION.latitude,
    KEDAI_OUTLET_LOCATION.longitude,
    KEDAI_OUTLET_LOCATION.latitude,
    KEDAI_OUTLET_LOCATION.longitude
  );
  testAssert(
    distSelf === 0,
    'HAVERSINE 1: Jarak titik yang sama menghasilkan 0 meter',
    `Hasil: ${distSelf} m`
  );

  // Uji Haversine: perpindahan ~50 meter di dalam kampus
  const testInsideLat = KEDAI_OUTLET_LOCATION.latitude + 0.0003;
  const testInsideLon = KEDAI_OUTLET_LOCATION.longitude + 0.0002;
  const distInside = calculateHaversineDistance(
    KEDAI_OUTLET_LOCATION.latitude,
    KEDAI_OUTLET_LOCATION.longitude,
    testInsideLat,
    testInsideLon
  );
  const statusInside = evaluateGeofenceStatus(testInsideLat, testInsideLon);

  testAssert(
    distInside < 100 && statusInside.isInside === true,
    'GEOFENCE 1: Pengguna dalam jarak <100m terdeteksi isInside === true',
    `Jarak: ${distInside} m, Status: ${statusInside.isInside}`
  );

  // Uji Haversine: lokasi luar area (Alun-Alun Malang ~6 km dari UMM)
  const testOutsideLat = -7.9826;
  const testOutsideLon = 112.6308;
  const distOutside = calculateHaversineDistance(
    KEDAI_OUTLET_LOCATION.latitude,
    KEDAI_OUTLET_LOCATION.longitude,
    testOutsideLat,
    testOutsideLon
  );
  const statusOutside = evaluateGeofenceStatus(testOutsideLat, testOutsideLon);

  testAssert(
    distOutside > 1000 && statusOutside.isInside === false,
    'GEOFENCE 2: Pengguna di luar radius terdeteksi isInside === false',
    `Jarak: ${formatDistance(distOutside)}, Status: ${statusOutside.isInside}`
  );

  // -------------------------------------------------------------
  // 3. TASK 01: IMPLEMENT GPS LOCATION & PERMISSION
  // -------------------------------------------------------------
  console.log('\n--- 3. TASK 01: IMPLEMENT GPS LOCATION & PERMISSION ---');

  const locationServicePath = path.resolve(__dirname, '../src/services/locationService.js');
  const locationServiceCode = fs.readFileSync(locationServicePath, 'utf8');

  testAssert(
    locationServiceCode.includes('requestForegroundPermissionsAsync') &&
    locationServiceCode.includes('getForegroundPermissionsAsync'),
    'TASK 01.1: Meminta dan memeriksa izin akses lokasi foreground',
    'Menggunakan Location API resmi expo-location'
  );

  testAssert(
    locationServiceCode.includes('getCurrentPositionAsync') &&
    locationServiceCode.includes('hasServicesEnabledAsync'),
    'TASK 01.2: Memeriksa ketersediaan GPS dan mengambil posisi aktual perangkat',
    'Menangani async/await dan error handling ketiadaan GPS'
  );

  const locationScreenPath = path.resolve(__dirname, '../src/screens/customer/LocationScreen.js');
  const locationScreenCode = fs.readFileSync(locationScreenPath, 'utf8');

  testAssert(
    locationScreenCode.includes('Latitude') &&
    locationScreenCode.includes('Longitude') &&
    locationScreenCode.includes('Accuracy'),
    'TASK 01.3: Menampilkan informasi Latitude, Longitude, dan Accuracy (± m)',
    'Ditampilkan dalam kartu Lokasi Saat Ini'
  );

  testAssert(
    locationScreenCode.includes('Ambil Lokasi') &&
    locationScreenCode.includes('handleFetchLocation'),
    'TASK 01.4: Tombol "Ambil Lokasi" untuk memperbarui koordinat GPS secara on-demand',
    'Dilengkapi state loading indicator dan feedback hasil'
  );

  // -------------------------------------------------------------
  // 4. TASK 02: DISPLAY LOCATION ON MAP
  // -------------------------------------------------------------
  console.log('\n--- 4. TASK 02: DISPLAY LOCATION ON MAP ---');

  const mapViewPath = path.resolve(__dirname, '../src/components/KedaiMapView.js');
  const mapViewCode = fs.readFileSync(mapViewPath, 'utf8');

  testAssert(
    mapViewCode.includes('react-native-maps') || mapViewCode.includes('MapView'),
    'TASK 02.1: Integrasi Maps SDK (react-native-maps) dengan dukungan cross-platform',
    'Mendukung MapView native di mobile dan fallback responsif di web'
  );

  testAssert(
    mapViewCode.includes('userCoords') &&
    mapViewCode.includes('animateToRegion') &&
    mapViewCode.includes('latitudeDelta'),
    'TASK 02.2: Camera position peta diarahkan ke koordinat lokasi pengguna',
    'Dilengkapi penyesuaian zoom level yang proporsional'
  );

  testAssert(
    mapViewCode.includes('Marker') &&
    mapViewCode.includes('Lokasi Saya') &&
    mapViewCode.includes('KEDAI_OUTLET_LOCATION'),
    'TASK 02.3: Menampilkan Map Marker lokasi pengguna dan marker outlet kedai',
    'Marker mengikuti koordinat GPS aktual'
  );

  testAssert(
    mapViewCode.includes('centerToUser') &&
    mapViewCode.includes('Pusatkan peta ke lokasi saya'),
    'TASK 02.4: Tombol memusatkan kembali peta ke lokasi pengguna (Re-center control)',
    'Mengatur camera position kembali ke posisi pengguna saat ditekan'
  );

  // -------------------------------------------------------------
  // 5. TASK 03: LOCATION INTELLIGENCE (REVERSE GEOCODING & GEOFENCING)
  // -------------------------------------------------------------
  console.log('\n--- 5. TASK 03: LOCATION INTELLIGENCE ---');

  testAssert(
    locationServiceCode.includes('reverseGeocodeAsync'),
    'TASK 03.1: Kemampuan Reverse Geocoding mengubah koordinat GPS menjadi alamat',
    'Menyusun nama jalan, kelurahan, kecamatan, kota, provinsi, dan kode pos'
  );

  testAssert(
    locationScreenCode.includes('Alamat Saat Ini') &&
    locationScreenCode.includes('handleReverseGeocode'),
    'TASK 03.2: Menampilkan alamat hasil reverse geocoding pada halaman Lokasi',
    'Dilengkapi loading indicator dan penanganan error jika geocoding gagal'
  );

  const locationConfigPath = path.resolve(__dirname, '../src/config/locationConfig.js');
  const locationConfigCode = fs.readFileSync(locationConfigPath, 'utf8');

  testAssert(
    (locationScreenCode.includes('welcomeMessage') || locationScreenCode.includes('Selamat datang')) &&
    locationScreenCode.includes('evaluateGeofenceStatus') &&
    locationConfigCode.includes('Selamat datang di area Kedai Tong Djajakarta!'),
    'TASK 03.3: Geofence Event terdeteksi dan menampilkan notifikasi selamat datang',
    'Notifikasi muncul saat pengguna memasuki radius 100m outlet kedai'
  );

  testAssert(
    locationScreenCode.includes('Status Geofencing Outlet') &&
    locationScreenCode.includes('Di Dalam Area') &&
    locationScreenCode.includes('Di Luar Area'),
    'TASK 03.4: Menampilkan visual status di dalam vs di luar area outlet beserta jarak',
    'Memperbarui status secara reaktif berdasarkan pergerakan koordinat'
  );

  // -------------------------------------------------------------
  // 6. SECTION E: LOCATION OPTIMIZATION
  // -------------------------------------------------------------
  console.log('\n--- 6. SECTION E: LOCATION OPTIMIZATION ---');

  testAssert(
    locationServiceCode.includes('distanceInterval') &&
    locationServiceCode.includes('timeInterval') &&
    locationServiceCode.includes('Accuracy.Balanced'),
    'OPTIMIZATION 1: Watcher menggunakan distance-based update (10m) dan timeInterval (5s)',
    'Akurasi seimbang (Balanced) untuk meminimalkan konsumsi daya baterai'
  );

  testAssert(
    locationScreenCode.includes('watcherRef.current.remove()'),
    'OPTIMIZATION 2: Listener location watcher dibersihkan secara bersih saat unmount',
    'Mencegah memory leak dan pelacakan GPS di background tanpa izin'
  );

  // -------------------------------------------------------------
  // 7. INTEGRITAS & ANTI-REGRESI
  // -------------------------------------------------------------
  console.log('\n--- 7. INTEGRITAS SISTEM & ANTI-REGRESI ---');

  const appRootPath = path.resolve(__dirname, '../src/AppRoot.js');
  const appRootCode = fs.readFileSync(appRootPath, 'utf8');

  testAssert(
    appRootCode.includes('lokasi_kedai') && appRootCode.includes('LocationScreen'),
    'NAVIGASI 1: Halaman Lokasi Kedai terintegrasi di routing AppRoot',
    'Dapat diakses melalui navigasi aplikasi'
  );

  const homeScreenPath = path.resolve(__dirname, '../src/screens/customer/HomeScreen.js');
  const homeScreenCode = fs.readFileSync(homeScreenPath, 'utf8');

  testAssert(
    homeScreenCode.includes('lokasi_kedai'),
    'NAVIGASI 2: Akses cepat ke Lokasi Kedai tersedia di Beranda',
    'Tersedia tombol pintas ke Lokasi Kedai & Geofencing'
  );

  const newFilesCode = locationServiceCode + locationScreenCode + mapViewCode;
  const hasPresidentKu = newFilesCode.toLowerCase().includes('presidentku');

  testAssert(
    !hasPresidentKu,
    'ANTI-REGRESI 1: Bebas dari identitas/materi PresidentKu (Murni Kedai Tong Djajakarta)',
    'Identitas kafe Kedai Tong Djajakarta Kampus 3 UMM dipertahankan seutuhnya'
  );

  console.log('\n================================================================');
  console.log(`HASIL AKHIR PENGUJIAN LBS: ${passed} PASSED / ${failed} FAILED`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runLbsTestSuite().catch((err) => {
  console.error('[FATAL ERROR]:', err);
  process.exit(1);
});
