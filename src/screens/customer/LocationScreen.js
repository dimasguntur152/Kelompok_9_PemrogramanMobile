// ============================================================
// LocationScreen.js - Kedai Tong Djajakarta Location Screen
// Implementasi Terintegrasi LBS:
// Task 01: GPS Location & Permission
// Task 02: Display Location on Map & Markers
// Task 03: Reverse Geocoding & Geofencing Outlet
// ============================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import {
  KEDAI_OUTLET_LOCATION,
  evaluateGeofenceStatus,
} from '../../config/locationConfig';
import {
  getCurrentLocation,
  reverseGeocodeCoordinates,
  startLocationWatcher,
  requestLocationPermission,
} from '../../services/locationService';
import { KedaiMapView } from '../../components/KedaiMapView';

export const LocationScreen = () => {
  // -------------------------------------------------------------
  // STATE DEFINITIONS
  // -------------------------------------------------------------
  // Task 01 States: GPS, Permission & Coordinates
  const [coords, setCoords] = useState(null); // { latitude, longitude, accuracy, timestamp }
  const [isLoadingLocation, setIsLoadingLocation] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState('undetermined'); // 'granted' | 'denied' | 'undetermined'
  const [locationError, setLocationError] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);

  // Task 03 Part A: Reverse Geocoding State
  const [address, setAddress] = useState(null);
  const [isLoadingAddress, setIsLoadingAddress] = useState(false);
  const [addressError, setAddressError] = useState(null);

  // Task 03 Part B: Geofencing State
  const [geofenceState, setGeofenceState] = useState({
    isInside: false,
    distanceMeters: null,
    formattedDistance: '-',
    radiusMeters: KEDAI_OUTLET_LOCATION.geofenceRadius,
  });
  const [geofenceBanner, setGeofenceBanner] = useState(null); // { type: 'enter'|'exit', title, message }

  // Location Optimization State: Live Tracking Watcher
  const [isLiveTracking, setIsLiveTracking] = useState(false);
  const watcherRef = useRef(null);
  const previousGeofenceStatusRef = useRef(null);
  const isMountedRef = useRef(true);
  const isStartingWatcherRef = useRef(false);

  // -------------------------------------------------------------
  // HELPER: EVALUASI & FEEDBACK GEOFENCING
  // -------------------------------------------------------------
  const handleGeofenceUpdate = useCallback((lat, lon) => {
    const newStatus = evaluateGeofenceStatus(lat, lon);
    setGeofenceState(newStatus);

    const prevInside = previousGeofenceStatusRef.current;

    // Deteksi Enter Event: berpindah dari luar (atau awal) ke dalam radius outlet
    if (newStatus.isInside && prevInside === false) {
      setGeofenceBanner({
        type: 'enter',
        title: 'Area Outlet Terdeteksi!',
        message: KEDAI_OUTLET_LOCATION.welcomeMessage,
      });
    }
    // Deteksi Exit Event: berpindah dari dalam ke luar radius
    else if (!newStatus.isInside && prevInside === true) {
      setGeofenceBanner({
        type: 'exit',
        title: 'Meninggalkan Area Outlet',
        message: KEDAI_OUTLET_LOCATION.exitMessage,
      });
    }

    // Simpan status terkini untuk komparasi event selanjutnya
    previousGeofenceStatusRef.current = newStatus.isInside;
  }, []);

  // -------------------------------------------------------------
  // TASK 03 PART A: FUNGSI REVERSE GEOCODING
  // -------------------------------------------------------------
  const handleReverseGeocode = useCallback(async (latitude, longitude) => {
    if (latitude === undefined || latitude === null || longitude === undefined || longitude === null) {
      return;
    }

    setIsLoadingAddress(true);
    setAddressError(null);

    try {
      const geoResult = await reverseGeocodeCoordinates(latitude, longitude);
      if (!isMountedRef.current) return;
      if (geoResult.success && geoResult.address) {
        setAddress(geoResult.address);
      } else {
        setAddressError(geoResult.error || 'Alamat tidak dapat diterjemahkan.');
        setAddress(null);
      }
    } catch (_err) {
      if (!isMountedRef.current) return;
      setAddressError('Koneksi reverse geocoding terganggu.');
    } finally {
      if (isMountedRef.current) {
        setIsLoadingAddress(false);
      }
    }
  }, []);

  // -------------------------------------------------------------
  // TASK 01: FUNGSI AMBIL LOKASI (GET CURRENT LOCATION)
  // -------------------------------------------------------------
  const fetchLocation = useCallback(async () => {
    try {
      const result = await getCurrentLocation();
      if (!isMountedRef.current) return;

      if (result.success && result.coords) {
        setCoords(result.coords);
        setPermissionStatus('granted');
        setStatusMessage({
          type: 'success',
          text: 'Koordinat GPS berhasil diperoleh dari perangkat!',
        });

        // Evaluasi Geofencing Outlet (Task 03B)
        handleGeofenceUpdate(result.coords.latitude, result.coords.longitude);

        // Jalankan Reverse Geocoding secara otomatis (Task 03A)
        handleReverseGeocode(result.coords.latitude, result.coords.longitude);
      } else {
        setLocationError(result.error || 'Gagal memperoleh lokasi perangkat.');
        if (result.error && result.error.includes('Izin')) {
          setPermissionStatus('denied');
        }
      }
    } catch (_err) {
      if (!isMountedRef.current) return;
      setLocationError('Terjadi kendala saat membaca sensor GPS perangkat.');
    } finally {
      if (isMountedRef.current) {
        setIsLoadingLocation(false);
      }
    }
  }, [handleGeofenceUpdate, handleReverseGeocode]);

  const handleFetchLocation = useCallback(() => {
    setIsLoadingLocation(true);
    setLocationError(null);
    setStatusMessage(null);
    return fetchLocation();
  }, [fetchLocation]);

  // -------------------------------------------------------------
  // OPTIMISASI: TOGGLE LIVE TRACKING (WATCH POSITION)
  // -------------------------------------------------------------
  const toggleLiveTracking = useCallback(async () => {
    if (isLiveTracking) {
      // Hentikan watcher
      if (watcherRef.current) {
        watcherRef.current.remove();
        watcherRef.current = null;
      }
      setIsLiveTracking(false);
      setStatusMessage({
        type: 'info',
        text: 'Pemantauan lokasi otomatis dinonaktifkan.',
      });
      return;
    }

    if (isStartingWatcherRef.current) return;
    isStartingWatcherRef.current = true;

    try {
      // Mulai watcher dengan parameter optimasi baterai (5 detik & min 10 meter)
      const watcher = await startLocationWatcher(
        (newCoords) => {
          if (!isMountedRef.current) return;
          setCoords(newCoords);
          handleGeofenceUpdate(newCoords.latitude, newCoords.longitude);
        },
        (errorMsg) => {
          if (!isMountedRef.current) return;
          setLocationError(errorMsg);
          setIsLiveTracking(false);
        }
      );

      // Jika komponen sudah unmount sebelum Promise selesai, hentikan watcher segera agar tidak bocor
      if (!isMountedRef.current) {
        if (watcher && watcher.remove) {
          watcher.remove();
        }
        return;
      }

      if (watcher) {
        if (watcherRef.current && watcherRef.current.remove) {
          watcherRef.current.remove();
        }
        watcherRef.current = watcher;
        setIsLiveTracking(true);
        setStatusMessage({
          type: 'success',
          text: 'Pemantauan otomatis aktif (pembaruan pergerakan min. 10 meter).',
        });
      }
    } finally {
      isStartingWatcherRef.current = false;
    }
  }, [isLiveTracking, handleGeofenceUpdate]);

  const handleRecenterUser = useCallback(() => {
    setStatusMessage({
      type: 'info',
      text: 'Peta dipusatkan kembali ke koordinat pengguna.',
    });
  }, []);

  // -------------------------------------------------------------
  // LIFECYCLE: LOAD LOKASI PERTAMA KALI & CLEANUP WATCHER
  // -------------------------------------------------------------
  useEffect(() => {
    isMountedRef.current = true;
    let isActive = true;
    // Ambil lokasi saat halaman pertama kali dibuka
    Promise.resolve().then(() => {
      if (isActive) fetchLocation();
    });

    // SECTION E - LOCATION OPTIMIZATION:
    // Pastikan subscription dihentikan ketika halaman ditutup/dilepas
    return () => {
      isActive = false;
      isMountedRef.current = false;
      if (watcherRef.current) {
        watcherRef.current.remove();
        watcherRef.current = null;
      }
    };
  }, [fetchLocation]);

  // -------------------------------------------------------------
  // SIMULASI GEOFENCING (UNTUK DEMO PENGUJIAN DOSEN)
  // -------------------------------------------------------------
  const simulatePosition = (isAtOutlet = true) => {
    let simulatedCoords;
    if (isAtOutlet) {
      // Titik di dalam radius 100m Kedai Tong Djajakarta GKB 2
      simulatedCoords = {
        latitude: KEDAI_OUTLET_LOCATION.latitude + 0.0001,
        longitude: KEDAI_OUTLET_LOCATION.longitude + 0.0001,
        accuracy: 3.5,
        timestamp: Date.now(),
      };
    } else {
      // Titik di luar radius (misal Alun-Alun Kota Malang ~6 km dari Kampus 3 UMM)
      simulatedCoords = {
        latitude: -7.9826,
        longitude: 112.6308,
        accuracy: 8.0,
        timestamp: Date.now(),
      };
    }

    setCoords(simulatedCoords);
    handleGeofenceUpdate(simulatedCoords.latitude, simulatedCoords.longitude);
    handleReverseGeocode(simulatedCoords.latitude, simulatedCoords.longitude);
    setStatusMessage({
      type: 'info',
      text: isAtOutlet
        ? 'Simulasi: Posisi diatur ke area Kedai Tong Djajakarta (GKB 2).'
        : 'Simulasi: Posisi diatur ke luar area outlet (>100 m).',
    });
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
    >
      {/* ======================================================== */}
      {/* HEADER BANNER PENJELASAN LBS                             */}
      {/* ======================================================== */}
      <View style={styles.heroCard}>
        <View style={styles.heroIconBadge}>
          <Ionicons name="location" size={24} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.heroTitle}>Location-Based Services</Text>
          <Text style={styles.heroSubtitle}>
            Pantau posisi GPS, peta outlet, dan notifikasi Geofencing area Kedai Tong Djajakarta.
          </Text>
        </View>
      </View>

      {/* ======================================================== */}
      {/* NOTIFIKASI GEOFENCING EVENT (TASK 03 PART B FEEDBACK)    */}
      {/* ======================================================== */}
      {geofenceBanner && (
        <View
          style={[
            styles.geofenceAlertBox,
            geofenceBanner.type === 'enter'
              ? styles.geofenceAlertEnter
              : styles.geofenceAlertExit,
          ]}
          accessibilityRole="alert"
        >
          <View style={styles.alertIconWrapper}>
            <Ionicons
              name={
                geofenceBanner.type === 'enter'
                  ? 'checkmark-circle'
                  : 'information-circle'
              }
              size={24}
              color={
                geofenceBanner.type === 'enter'
                  ? colors.statusSuccess
                  : colors.accentDark
              }
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.alertTitle,
                {
                  color:
                    geofenceBanner.type === 'enter'
                      ? colors.statusSuccess
                      : colors.accentDark,
                },
              ]}
            >
              {geofenceBanner.title}
            </Text>
            <Text style={styles.alertMessage}>{geofenceBanner.message}</Text>
          </View>
          <TouchableOpacity
            onPress={() => setGeofenceBanner(null)}
            style={styles.alertCloseBtn}
            accessibilityLabel="Tutup notifikasi"
          >
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      )}

      {/* FEEDBACK STATUS / ERROR BANNER */}
      {statusMessage && (
        <View style={styles.statusBanner}>
          <Ionicons
            name="checkmark-circle-outline"
            size={18}
            color={colors.statusSuccess}
          />
          <Text style={styles.statusBannerText}>{statusMessage.text}</Text>
        </View>
      )}

      {locationError && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.primary} />
          <Text style={styles.errorBannerText}>{locationError}</Text>
        </View>
      )}

      {/* ======================================================== */}
      {/* CARD 1: TASK 01 - INFORMASI LOKASI GPS & PERMISSION      */}
      {/* ======================================================== */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardIconBox}>
            <Ionicons name="navigate-outline" size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Lokasi Saat Ini</Text>
            <Text style={styles.cardSubtitle}>
              Hasil pembacaan GPS sensor perangkat pengguna
            </Text>
          </View>
        </View>

        {/* Tabel Data Koordinat Aktual (Latitude, Longitude, Accuracy) */}
        <View style={styles.coordsTable}>
          <View style={styles.coordRow}>
            <View style={styles.coordLabelCol}>
              <Ionicons
                name="locate-outline"
                size={16}
                color={colors.primaryLight}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.coordLabel}>Latitude</Text>
            </View>
            <Text style={styles.coordValue}>
              {coords?.latitude !== undefined ? coords.latitude.toFixed(6) : '-'}
            </Text>
          </View>

          <View style={styles.coordRow}>
            <View style={styles.coordLabelCol}>
              <Ionicons
                name="compass-outline"
                size={16}
                color={colors.primaryLight}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.coordLabel}>Longitude</Text>
            </View>
            <Text style={styles.coordValue}>
              {coords?.longitude !== undefined ? coords.longitude.toFixed(6) : '-'}
            </Text>
          </View>

          <View style={[styles.coordRow, { borderBottomWidth: 0 }]}>
            <View style={styles.coordLabelCol}>
              <Ionicons
                name="radio-outline"
                size={16}
                color={colors.primaryLight}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.coordLabel}>Accuracy</Text>
            </View>
            <View style={styles.accuracyPill}>
              <Text style={styles.accuracyValue}>
                {coords?.accuracy !== undefined ? `±${coords.accuracy} m` : '-'}
              </Text>
            </View>
          </View>
        </View>

        {/* Tombol Ambil Lokasi (Task 01 Action) */}
        <TouchableOpacity
          style={[styles.primaryButton, isLoadingLocation && styles.buttonDisabled]}
          onPress={handleFetchLocation}
          disabled={isLoadingLocation}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Ambil Lokasi Terbaru"
        >
          {isLoadingLocation ? (
            <>
              <ActivityIndicator size="small" color={colors.textInverse} />
              <Text style={styles.primaryButtonText}>Membaca GPS...</Text>
            </>
          ) : (
            <>
              <Ionicons
                name="locate"
                size={18}
                color={colors.textInverse}
                style={{ marginRight: 8 }}
              />
              <Text style={styles.primaryButtonText}>Ambil Lokasi</Text>
            </>
          )}
        </TouchableOpacity>

        {/* Permission Denied Guide */}
        {permissionStatus === 'denied' && (
          <View style={styles.permissionWarningBox}>
            <Ionicons
              name="warning-outline"
              size={18}
              color={colors.accentDark}
              style={{ marginRight: 6 }}
            />
            <Text style={styles.permissionWarningText}>
              Izin lokasi belum aktif. Tekan tombol di bawah untuk meminta izin kembali.
            </Text>
            <TouchableOpacity
              style={styles.requestPermissionBtn}
              onPress={async () => {
                await requestLocationPermission();
                handleFetchLocation();
              }}
            >
              <Text style={styles.requestPermissionBtnText}>Minta Izin</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* ======================================================== */}
      {/* CARD 2: TASK 02 - DISPLAY LOCATION ON MAP                */}
      {/* ======================================================== */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardIconBox}>
            <Ionicons name="map-outline" size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Peta Lokasi & Geofence</Text>
            <Text style={styles.cardSubtitle}>
              Visualisasi posisi pengguna dan radius outlet kedai
            </Text>
          </View>
        </View>

        {/* Komponen Peta Interaktif */}
        <KedaiMapView
          userCoords={coords}
          isInsideGeofence={geofenceState.isInside}
          onRecenterUser={handleRecenterUser}
          isLoading={isLoadingLocation}
        />

        {/* Legenda Marker Peta */}
        <View style={styles.mapLegendRow}>
          <View style={styles.legendItem}>
            <View style={styles.legendDotUser} />
            <Text style={styles.legendText}>Lokasi Saya (Marker GPS)</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={styles.legendDotOutlet} />
            <Text style={styles.legendText}>Outlet Kedai (GKB 2)</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={styles.legendCircleArea} />
            <Text style={styles.legendText}>Radius 100m</Text>
          </View>
        </View>
      </View>

      {/* ======================================================== */}
      {/* CARD 3: TASK 03 PART A - REVERSE GEOCODING               */}
      {/* ======================================================== */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardIconBox}>
            <Ionicons name="business-outline" size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Alamat Saat Ini</Text>
            <Text style={styles.cardSubtitle}>
              Hasil konversi koordinat GPS ke alamat (Reverse Geocoding)
            </Text>
          </View>
        </View>

        <View style={styles.addressBox}>
          {isLoadingAddress ? (
            <View style={styles.addressLoadingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.addressLoadingText}>
                Menerjemahkan koordinat ke nama jalan & kota...
              </Text>
            </View>
          ) : address ? (
            <View style={styles.addressContent}>
              <Ionicons
                name="pin"
                size={20}
                color={colors.primary}
                style={{ marginRight: 8, marginTop: 2 }}
              />
              <Text style={styles.addressText}>{address}</Text>
            </View>
          ) : addressError ? (
            <View style={styles.addressErrorRow}>
              <Ionicons
                name="alert-circle-outline"
                size={18}
                color={colors.textMuted}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.addressErrorText}>{addressError}</Text>
            </View>
          ) : (
            <Text style={styles.addressPlaceholder}>
              Tekan &quot;Ambil Lokasi&quot; untuk memuat alamat aktual.
            </Text>
          )}
        </View>
      </View>

      {/* ======================================================== */}
      {/* CARD 4: TASK 03 PART B - GEOFENCING OUTLET               */}
      {/* ======================================================== */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardIconBox}>
            <Ionicons name="shield-checkmark-outline" size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Status Geofencing Outlet</Text>
            <Text style={styles.cardSubtitle}>
              Radius acuan: {KEDAI_OUTLET_LOCATION.geofenceRadius} meter dari GKB 2 Basement
            </Text>
          </View>
        </View>

        {/* Status Box: Di Dalam atau Di Luar Area */}
        <View
          style={[
            styles.geofenceStatusCard,
            geofenceState.isInside
              ? styles.geofenceStatusInside
              : styles.geofenceStatusOutside,
          ]}
        >
          <View style={styles.geofenceStatusTop}>
            <Ionicons
              name={geofenceState.isInside ? 'checkmark-circle' : 'walk-outline'}
              size={22}
              color={
                geofenceState.isInside
                  ? colors.statusSuccess
                  : colors.primary
              }
              style={{ marginRight: 8 }}
            />
            <Text
              style={[
                styles.geofenceStatusTitle,
                {
                  color: geofenceState.isInside
                    ? colors.statusSuccess
                    : colors.primary,
                },
              ]}
            >
              {geofenceState.isInside
                ? 'Di Dalam Area Kedai Tong'
                : 'Di Luar Area Kedai Tong'}
            </Text>
          </View>

          <View style={styles.geofenceDetailsList}>
            <View style={styles.geofenceDetailRow}>
              <Text style={styles.geofenceDetailLabel}>Titik Pusat Acuan:</Text>
              <Text style={styles.geofenceDetailVal}>
                {KEDAI_OUTLET_LOCATION.building}
              </Text>
            </View>

            <View style={styles.geofenceDetailRow}>
              <Text style={styles.geofenceDetailLabel}>Jarak ke Outlet:</Text>
              <Text style={styles.geofenceDetailValHighlight}>
                {geofenceState.formattedDistance}
              </Text>
            </View>

            <View style={styles.geofenceDetailRow}>
              <Text style={styles.geofenceDetailLabel}>Radius Geofence:</Text>
              <Text style={styles.geofenceDetailVal}>
                {KEDAI_OUTLET_LOCATION.geofenceRadius} meter
              </Text>
            </View>
          </View>
        </View>

        {/* Live Location Watcher Control (Optimasi Penggunaan GPS) */}
        <View style={styles.watcherRow}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={styles.watcherTitle}>Pemantauan Live Otomatis</Text>
            <Text style={styles.watcherDesc}>
              Update koordinat saat berpindah minimal 10 meter (hemat daya).
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.watcherToggleBtn,
              isLiveTracking && styles.watcherToggleBtnActive,
            ]}
            onPress={toggleLiveTracking}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Toggle pemantauan lokasi live"
          >
            <Ionicons
              name={isLiveTracking ? 'pulse' : 'play-outline'}
              size={16}
              color={isLiveTracking ? colors.surface : colors.primary}
              style={{ marginRight: 4 }}
            />
            <Text
              style={[
                styles.watcherToggleText,
                isLiveTracking && styles.watcherToggleTextActive,
              ]}
            >
              {isLiveTracking ? 'Aktif' : 'Mulai'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Tombol Simulasi Posisi untuk Validasi Tugas Dosen */}
        <View style={styles.demoSection}>
          <Text style={styles.demoSectionTitle}>
            Uji Simulasi Geofencing (Pengujian Cepat):
          </Text>
          <View style={styles.demoBtnRow}>
            <TouchableOpacity
              style={styles.demoBtnInside}
              onPress={() => simulatePosition(true)}
              activeOpacity={0.8}
            >
              <Ionicons
                name="enter-outline"
                size={16}
                color={colors.statusSuccess}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.demoBtnInsideText}>Simulasi Masuk Area</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.demoBtnOutside}
              onPress={() => simulatePosition(false)}
              activeOpacity={0.8}
            >
              <Ionicons
                name="exit-outline"
                size={16}
                color={colors.primary}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.demoBtnOutsideText}>Simulasi Luar Area</Text>
            </TouchableOpacity>
          </View>
        </View>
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
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 32,
  },
  // Hero Header
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    elevation: 2,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },
  heroIconBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  heroTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  heroSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
  // Geofence Notification Alert
  geofenceAlertBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1.5,
    elevation: 3,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
  },
  geofenceAlertEnter: {
    backgroundColor: '#EAF4EB',
    borderColor: '#A5D6A7',
  },
  geofenceAlertExit: {
    backgroundColor: '#FAF0E4',
    borderColor: '#E5D6C5',
  },
  alertIconWrapper: {
    marginRight: 10,
    marginTop: 1,
  },
  alertTitle: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  alertMessage: {
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 18,
    marginTop: 2,
  },
  alertCloseBtn: {
    padding: 4,
    marginLeft: 6,
  },
  // Status and Error Banners
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.statusSuccessBg,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#C8E6C9',
    gap: 8,
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.statusSuccess,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF0E4',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  // Cards
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    elevation: 2,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  cardIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  cardSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  // Coords Table
  coordsTable: {
    backgroundColor: colors.backgroundAlt,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: 14,
  },
  coordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  coordLabelCol: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  coordLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  coordValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  accuracyPill: {
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  accuracyValue: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  // Buttons
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    height: 48,
    borderRadius: 12,
    elevation: 2,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 5,
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  primaryButtonText: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  permissionWarningBox: {
    marginTop: 12,
    padding: 10,
    backgroundColor: '#FAF0E4',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  permissionWarningText: {
    flex: 1,
    fontSize: 11,
    color: colors.textPrimary,
  },
  requestPermissionBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  requestPermissionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textInverse,
  },
  // Map Legend
  mapLegendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    gap: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDotUser: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#2563EB',
    marginRight: 6,
  },
  legendDotOutlet: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
    marginRight: 6,
  },
  legendCircleArea: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.primary,
    backgroundColor: 'rgba(90, 46, 31, 0.2)',
    marginRight: 6,
  },
  legendText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  // Reverse Geocoding Address Box
  addressBox: {
    backgroundColor: colors.backgroundAlt,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  addressLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addressLoadingText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  addressContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  addressText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  addressErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addressErrorText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  addressPlaceholder: {
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  // Geofencing Status Card
  geofenceStatusCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    marginBottom: 14,
  },
  geofenceStatusInside: {
    backgroundColor: '#EAF4EB',
    borderColor: '#A5D6A7',
  },
  geofenceStatusOutside: {
    backgroundColor: '#FAF0E4',
    borderColor: '#E5D6C5',
  },
  geofenceStatusTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  geofenceStatusTitle: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  geofenceDetailsList: {
    gap: 6,
  },
  geofenceDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  geofenceDetailLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  geofenceDetailVal: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  geofenceDetailValHighlight: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  // Watcher Optimization Row
  watcherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.backgroundAlt,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: 14,
  },
  watcherTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  watcherDesc: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
    marginTop: 2,
  },
  watcherToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  watcherToggleBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  watcherToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  watcherToggleTextActive: {
    color: colors.textInverse,
  },
  // Demo Simulation Section
  demoSection: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  demoSectionTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: 8,
  },
  demoBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  demoBtnInside: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EAF4EB',
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C8E6C9',
  },
  demoBtnInsideText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.statusSuccess,
  },
  demoBtnOutside: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAF0E4',
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  demoBtnOutsideText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
});
