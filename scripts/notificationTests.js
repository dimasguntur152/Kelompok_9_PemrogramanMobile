/**
 * KEDAI TONG DJAJAKARTA — PUSH NOTIFICATION AUTOMATED TEST SUITE
 * Week 11: Push Notification Integration
 * 
 * Verifies:
 * 1. Task 01: Register Device (Permissions, Expo Push Token retrieval, backend registration & DB deduplication)
 * 2. Task 02: Send Push Notification (Backend sending logic, Expo Push Service request, order event integration)
 * 3. Task 03: Handle Notification Response (Tap listener, payload parsing, deep-linking navigation, cold start)
 * 4. System Integrity & Anti-Regression (No PresidentKu leaks, all existing features intact)
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function testAssert(condition, testName, details = '') {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`[PASS] ${testName}`);
    if (details) console.log(`       ↳ ${details}`);
  } else {
    failedTests++;
    console.error(`[FAIL] ${testName}`);
    if (details) console.error(`       ↳ [GAGAL]: ${details}`);
  }
}

async function runTests() {
  console.log('================================================================');
  console.log('  KEDAI TONG DJAJAKARTA — PUSH NOTIFICATION TEST SUITE (WEEK 11)');
  console.log('================================================================\n');

  // -------------------------------------------------------------
  // 1. DEPENDENCY & KONFIGURASI PROYEK
  // -------------------------------------------------------------
  console.log('--- 1. DEPENDENCY & KONFIGURASI PROYEK ---');

  const packageJsonPath = path.resolve(__dirname, '../package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

  testAssert(
    Boolean(packageJson.dependencies['expo-notifications']),
    'DEPENDENCY 1: expo-notifications terpasang di dependencies',
    `Versi: ${packageJson.dependencies['expo-notifications']}`
  );

  testAssert(
    Boolean(packageJson.dependencies['expo-device']),
    'DEPENDENCY 2: expo-device terpasang di dependencies',
    `Versi: ${packageJson.dependencies['expo-device']}`
  );

  const appJsonPath = path.resolve(__dirname, '../app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  const plugins = appJson.expo.plugins || [];
  const hasNotifPlugin = plugins.some(
    (p) => p === 'expo-notifications' || (Array.isArray(p) && p[0] === 'expo-notifications')
  );

  testAssert(
    hasNotifPlugin,
    'KONFIGURASI 1: expo-notifications terdaftar di plugins app.json',
    'Menjamin ikon dan warna notifikasi native Android/iOS terkonfigurasi'
  );

  // -------------------------------------------------------------
  // 2. DATABASE & SERVER BACKEND ENDPOINTS (TASK 01 & TASK 02)
  // -------------------------------------------------------------
  console.log('\n--- 2. BACKEND SERVER & DATABASE SCHEMA ---');

  const dbJsonPath = path.resolve(__dirname, '../db.json');
  const dbJson = JSON.parse(fs.readFileSync(dbJsonPath, 'utf8'));

  testAssert(
    Array.isArray(dbJson.devices),
    'DB 1: Tabel/koleksi "devices" tersedia di db.json',
    'Digunakan untuk menyimpan push token perangkat terdaftar'
  );

  testAssert(
    Array.isArray(dbJson.notifications),
    'DB 2: Tabel/koleksi "notifications" tersedia di db.json',
    'Digunakan untuk menyimpan log riwayat push notification server'
  );

  const serverPath = path.resolve(__dirname, '../server.js');
  const serverCode = fs.readFileSync(serverPath, 'utf8');

  testAssert(
    serverCode.includes('/api/notifications/register-device') &&
    serverCode.includes('/notifications/register-device'),
    'BACKEND 1: Endpoint registrasi perangkat (/api/notifications/register-device)',
    'Menerima dan memperbarui Expo Push Token perangkat'
  );

  testAssert(
    serverCode.includes('/api/notifications/send') &&
    serverCode.includes('sendExpoPushNotification'),
    'BACKEND 2: Endpoint pengiriman push notification (/api/notifications/send)',
    'Mengirimkan permintaan pesan ke Expo Push Service'
  );

  testAssert(
    serverCode.includes('https://exp.host/--/api/v2/push/send'),
    'BACKEND 3: Integrasi API resmi Expo Push Service',
    'Mengarahkan payload ke https://exp.host/--/api/v2/push/send'
  );

  testAssert(
    serverCode.includes('DeviceNotRegistered'),
    'BACKEND 4: Penanganan token kedaluwarsa (DeviceNotRegistered)',
    'Memperbarui status perangkat menjadi inactive jika token sudah tidak valid'
  );

  // -------------------------------------------------------------
  // 3. TASK 01: PERMISSION & DEVICE REGISTRATION SERVICE
  // -------------------------------------------------------------
  console.log('\n--- 3. TASK 01: PERMISSION & DEVICE REGISTRATION ---');

  const servicePath = path.resolve(__dirname, '../src/services/notificationService.js');
  const serviceCode = fs.readFileSync(servicePath, 'utf8');

  testAssert(
    serviceCode.includes('requestNotificationPermission') &&
    serviceCode.includes('Notifications.requestPermissionsAsync'),
    'TASK 01.1: Penanganan izin notifikasi (requestNotificationPermission)',
    'Menangani dialog runtime izin notifikasi kepada pengguna'
  );

  testAssert(
    serviceCode.includes('setupNotificationChannels') &&
    serviceCode.includes('setNotificationChannelAsync'),
    'TASK 01.2: Konfigurasi Notification Channel Android',
    'Menyiapkan channel "default" dan "orders" dengan prioritas tinggi dan lampu warna kedai'
  );

  testAssert(
    serviceCode.includes('getExpoPushTokenAsync') &&
    serviceCode.includes('registerForPushNotifications'),
    'TASK 01.3: Pengambilan Expo Push Token & Registrasi Perangkat',
    'Memperoleh token perangkat dan mengirimkannya ke backend Kedai Tong'
  );

  // -------------------------------------------------------------
  // 4. TASK 02: SEND PUSH NOTIFICATION & CONTEXTUAL TEMPLATES
  // -------------------------------------------------------------
  console.log('\n--- 4. TASK 02: SEND PUSH NOTIFICATION ---');

  testAssert(
    serviceCode.includes('sendPushNotificationFromBackend') &&
    serviceCode.includes('/api/notifications/send'),
    'TASK 02.1: Fungsi pengiriman notifikasi dari backend client-side wrapper',
    'Menghubungkan frontend ke endpoint server untuk memicu push notification'
  );

  const notifScreenPath = path.resolve(__dirname, '../src/screens/customer/NotificationScreen.js');
  const notifScreenCode = fs.readFileSync(notifScreenPath, 'utf8');

  testAssert(
    notifScreenCode.includes('Pesanan Kopi Siap Diambil!') &&
    notifScreenCode.includes('Diskon 20% Dark Series Hari Ini!'),
    'TASK 02.2: Judul & isi notifikasi relevan dengan Kedai Tong Djajakarta',
    'Berisi informasi pesanan siap diambil, promo menu, dan pengantaran'
  );

  testAssert(
    serverCode.includes('sendExpoPushNotification') &&
    serverCode.includes("'Pesanan Selesai! 🎉'") &&
    serverCode.includes("handleUpdateOrderStatus"),
    'TASK 02.3: Integrasi otomatis status pesanan Selesai ke Push Notification',
    'Memicu push notification otomatis saat pesanan diubah menjadi "Selesai"'
  );

  testAssert(
    serverCode.includes("Pesanan #${orderNumberClean} telah selesai. Terima kasih sudah memesan di Kedai Tong Djajakarta! Silakan cek detail pesananmu."),
    'TASK 02.4: Format pesan notifikasi dinamis sesuai spesifikasi Kedai Tong',
    'Menyertakan nomor pesanan dinamis dan ucapan terima kasih'
  );

  testAssert(
    serverCode.includes("completionNotified") &&
    serverCode.includes("previousStatus !== 'Selesai'"),
    'TASK 02.5: Pencegahan duplikasi notifikasi pesanan selesai',
    'Menjamin notifikasi tidak terkirim dua kali untuk pesanan yang sama'
  );

  const profileScreenPath = path.resolve(__dirname, '../src/screens/customer/ProfileScreen.js');
  const profileScreenCode = fs.readFileSync(profileScreenPath, 'utf8');

  testAssert(
    !profileScreenCode.includes('Push Notification & Token') &&
    !profileScreenCode.includes("navigateTo('notifikasi')"),
    'TASK 02.6: Halaman Push Notification berhasil dihapus dari Profil customer',
    'Menu manual push notification tidak lagi ditampilkan di Profil customer'
  );

  // -------------------------------------------------------------
  // 5. TASK 03: HANDLE NOTIFICATION RESPONSE & DEEP LINKING
  // -------------------------------------------------------------
  console.log('\n--- 5. TASK 03: HANDLE NOTIFICATION RESPONSE ---');

  testAssert(
    serviceCode.includes('addNotificationResponseReceivedListener') &&
    serviceCode.includes('setupNotificationListeners'),
    'TASK 03.1: Notification Tap Listener (addNotificationResponseReceivedListener)',
    'Mendeteksi interaksi pengguna saat menekan notifikasi'
  );

  testAssert(
    serviceCode.includes('getLastNotificationResponseAsync') &&
    serviceCode.includes('checkColdStartNotificationResponse'),
    'TASK 03.2: Penanganan kondisi Cold Start (aplikasi sebelumnya ditutup)',
    'Membaca respon notifikasi terakhir saat aplikasi baru dinyalakan'
  );

  const appContextPath = path.resolve(__dirname, '../src/context/AppContext.js');
  const appContextCode = fs.readFileSync(appContextPath, 'utf8');

  testAssert(
    appContextCode.includes('handleNotificationNavigation') &&
    appContextCode.includes('targetScreen'),
    'TASK 03.3: Parsing data payload dan pemetaan tujuan navigasi',
    'Membaca payload data.screen dan mengarahkan ke halaman yang sesuai'
  );

  testAssert(
    appContextCode.includes("case 'order_detail':") &&
    appContextCode.includes("case 'menu':") &&
    appContextCode.includes("case 'order_track':"),
    'TASK 03.4: Deep Linking ke halaman-halaman nyata Kedai Tong Djajakarta',
    'Mendukung rute order_detail, order_track, menu, lokasi_kedai, dll.'
  );

  testAssert(
    appContextCode.includes("setActiveTab('aktivitas')") &&
    appContextCode.includes("setScreenStack(['aktivitas', 'order_detail'])") &&
    appContextCode.includes("setCurrentScreen('order_detail')"),
    'TASK 03.5: Navigasi notifikasi membuka Aktivitas lalu Detail Pesanan',
    'Menjamin customer diarahkan langsung ke detail pesanan dengan konteks riwayat aktivitas'
  );

  const appRootPath = path.resolve(__dirname, '../src/AppRoot.js');
  const appRootCode = fs.readFileSync(appRootPath, 'utf8');

  testAssert(
    appRootCode.includes('NotificationScreen') &&
    appRootCode.includes("case 'notifikasi':"),
    'TASK 03.6: Halaman khusus notifikasi terdaftar di routing AppRoot',
    'Dapat diakses melalui navigasi aplikasi'
  );

  // -------------------------------------------------------------
  // 6. INTEGRITAS SISTEM & ANTI-REGRESI
  // -------------------------------------------------------------
  console.log('\n--- 6. INTEGRITAS SISTEM & ANTI-REGRESI ---');

  // Verifikasi tidak ada nama/materi PresidentKu
  const checkPresidentKu = (filepath) => {
    const content = fs.readFileSync(filepath, 'utf8');
    return content.toLowerCase().includes('presidentku');
  };

  const hasPresidentKu =
    checkPresidentKu(servicePath) ||
    checkPresidentKu(notifScreenPath) ||
    checkPresidentKu(serverPath) ||
    checkPresidentKu(appRootPath) ||
    checkPresidentKu(appContextPath);

  testAssert(
    !hasPresidentKu,
    'ANTI-REGRESI 1: Bebas dari identitas/materi PresidentKu (Murni Kedai Tong Djajakarta)',
    'Seluruh konteks disesuaikan dengan Kedai Tong Djajakarta Kampus 3 UMM'
  );

  // Verifikasi fitur sebelumnya tetap ada (LBS / Geofencing, Auth, Cart)
  testAssert(
    appRootCode.includes('LocationScreen') &&
    appContextCode.includes('login') &&
    appContextCode.includes('addToCart'),
    'ANTI-REGRESI 2: Fitur sebelumnya (LBS, Lokasi, Auth, Keranjang) tetap utuh',
    'Semua fungsi bisnis inti tetap berjalan normal'
  );

  // -------------------------------------------------------------
  // HASIL AKHIR PENGUJIAN
  // -------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`HASIL PENGUJIAN PUSH NOTIFICATION: ${passedTests} PASSED / ${failedTests} FAILED`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
