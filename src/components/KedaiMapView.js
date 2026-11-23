// ============================================================
// KedaiMapView.js - Komponen Peta Interaktif Kedai Tong Djajakarta
// Task 02: Display Location on Map, Camera Position & Markers
// ============================================================

import React, { useRef, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { KEDAI_OUTLET_LOCATION } from '../config/locationConfig';

// Import kondisional react-native-maps untuk dukungan cross-platform (Native & Web)
let MapView = null;
let Marker = null;
let Circle = null;

if (Platform.OS !== 'web') {
  try {
    const MapsModule = require('react-native-maps');
    MapView = MapsModule.default || MapsModule.MapView;
    Marker = MapsModule.Marker;
    Circle = MapsModule.Circle;
  } catch (_err) {
    // Handled gracefully in render
  }
}

export const KedaiMapView = ({
  userCoords,
  isInsideGeofence = false,
  onRecenterUser,
  isLoading = false,
}) => {
  const mapRef = useRef(null);

  // Region peta aktif
  const [region, setRegion] = useState({
    latitude: userCoords?.latitude || KEDAI_OUTLET_LOCATION.latitude,
    longitude: userCoords?.longitude || KEDAI_OUTLET_LOCATION.longitude,
    latitudeDelta: KEDAI_OUTLET_LOCATION.defaultLatitudeDelta,
    longitudeDelta: KEDAI_OUTLET_LOCATION.defaultLongitudeDelta,
  });

  // Saat koordinat pengguna berubah, arahkan posisi kamera ke lokasi pengguna
  useEffect(() => {
    if (userCoords?.latitude && userCoords?.longitude) {
      const nextRegion = {
        latitude: userCoords.latitude,
        longitude: userCoords.longitude,
        latitudeDelta: KEDAI_OUTLET_LOCATION.defaultLatitudeDelta,
        longitudeDelta: KEDAI_OUTLET_LOCATION.defaultLongitudeDelta,
      };
      setRegion(nextRegion);

      if (mapRef.current?.animateToRegion) {
        mapRef.current.animateToRegion(nextRegion, 800);
      }
    }
  }, [userCoords?.latitude, userCoords?.longitude]);

  // Arahkan kamera ke lokasi pengguna
  const centerToUser = () => {
    if (userCoords?.latitude && userCoords?.longitude) {
      const target = {
        latitude: userCoords.latitude,
        longitude: userCoords.longitude,
        latitudeDelta: 0.003,
        longitudeDelta: 0.003,
      };
      setRegion(target);
      if (mapRef.current?.animateToRegion) {
        mapRef.current.animateToRegion(target, 600);
      }
      if (onRecenterUser) onRecenterUser();
    }
  };

  // Arahkan kamera ke outlet Kedai Tong Djajakarta
  const centerToOutlet = () => {
    const target = {
      latitude: KEDAI_OUTLET_LOCATION.latitude,
      longitude: KEDAI_OUTLET_LOCATION.longitude,
      latitudeDelta: 0.003,
      longitudeDelta: 0.003,
    };
    setRegion(target);
    if (mapRef.current?.animateToRegion) {
      mapRef.current.animateToRegion(target, 600);
    }
  };

  // Zoom controls
  const handleZoom = (zoomIn = true) => {
    const factor = zoomIn ? 0.5 : 2;
    const nextRegion = {
      ...region,
      latitudeDelta: Math.max(0.001, region.latitudeDelta * factor),
      longitudeDelta: Math.max(0.001, region.longitudeDelta * factor),
    };
    setRegion(nextRegion);
    if (mapRef.current?.animateToRegion) {
      mapRef.current.animateToRegion(nextRegion, 400);
    }
  };

  // ========================================================
  // RENDER WEB / FALLBACK INTERACTIVE MAP
  // ========================================================
  if (Platform.OS === 'web' || !MapView) {
    const centerLat = region.latitude;
    const centerLon = region.longitude;
    // URL peta interaktif OpenStreetMap untuk web
    const osmUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${centerLon - region.longitudeDelta},${centerLat - region.latitudeDelta},${centerLon + region.longitudeDelta},${centerLat + region.latitudeDelta}&layer=mapnik&marker=${centerLat},${centerLon}`;

    return (
      <View style={styles.mapContainer}>
        {isLoading && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Memperbarui posisi peta...</Text>
          </View>
        )}

        <iframe
          title="Peta Kedai Tong Djajakarta"
          src={osmUrl}
          style={styles.webIframe}
          loading="lazy"
        />

        {/* Floating Controls Overlay */}
        <View style={styles.controlsOverlay}>
          <TouchableOpacity
            style={styles.controlBtn}
            onPress={centerToUser}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Pusatkan peta ke lokasi saya"
          >
            <Ionicons name="locate" size={20} color={colors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.controlBtn}
            onPress={centerToOutlet}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Pusatkan peta ke outlet Kedai Tong"
          >
            <Ionicons name="cafe" size={20} color={colors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.controlBtn}
            onPress={() => handleZoom(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Perbesar peta"
          >
            <Ionicons name="add" size={20} color={colors.textPrimary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.controlBtn}
            onPress={() => handleZoom(false)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Perkecil peta"
          >
            <Ionicons name="remove" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        {/* Floating Location Card Info */}
        <View style={styles.floatingInfoCard}>
          <View style={styles.floatingInfoDot} />
          <View style={{ flex: 1 }}>
            <Text style={styles.floatingInfoTitle}>
              {userCoords ? 'Lokasi Saya Terdeteksi' : 'Titik Outlet Kedai Tong'}
            </Text>
            <Text style={styles.floatingInfoCoords}>
              {region.latitude.toFixed(6)}, {region.longitude.toFixed(6)}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  // ========================================================
  // RENDER NATIVE MAP (iOS & Android via react-native-maps)
  // ========================================================
  return (
    <View style={styles.mapContainer}>
      <MapView
        ref={mapRef}
        style={styles.nativeMap}
        initialRegion={region}
        showsUserLocation={false}
        showsMyLocationButton={false}
        showsCompass={true}
        loadingEnabled={true}
      >
        {/* 1. Marker Outlet Kedai Tong Djajakarta */}
        {Marker && (
          <Marker
            coordinate={{
              latitude: KEDAI_OUTLET_LOCATION.latitude,
              longitude: KEDAI_OUTLET_LOCATION.longitude,
            }}
            title={KEDAI_OUTLET_LOCATION.outletName}
            description={KEDAI_OUTLET_LOCATION.shortAddress}
          >
            <View style={styles.outletMarkerWrapper}>
              <View style={styles.outletMarkerPin}>
                <Ionicons name="cafe" size={16} color={colors.textInverse} />
              </View>
              <View style={styles.outletMarkerArrow} />
            </View>
          </Marker>
        )}

        {/* 2. Geofence Circle Area Outlet (100 Meter) */}
        {Circle && (
          <Circle
            center={{
              latitude: KEDAI_OUTLET_LOCATION.latitude,
              longitude: KEDAI_OUTLET_LOCATION.longitude,
            }}
            radius={KEDAI_OUTLET_LOCATION.geofenceRadius}
            fillColor={
              isInsideGeofence
                ? 'rgba(46, 125, 50, 0.2)' // Hijau saat user di dalam
                : 'rgba(90, 46, 31, 0.15)' // Coffee brown saat di luar
            }
            strokeColor={
              isInsideGeofence
                ? colors.statusSuccess
                : colors.primary
            }
            strokeWidth={2}
          />
        )}

        {/* 3. Marker Lokasi Pengguna (Task 02) */}
        {Marker && userCoords && (
          <Marker
            coordinate={{
              latitude: userCoords.latitude,
              longitude: userCoords.longitude,
            }}
            title="Lokasi Saya"
            description={`Akurasi: ±${userCoords.accuracy || 0} m`}
          >
            <View style={styles.userMarkerWrapper}>
              <View style={styles.userMarkerPulse} />
              <View style={styles.userMarkerDot}>
                <Ionicons name="person" size={12} color={colors.textInverse} />
              </View>
            </View>
          </Marker>
        )}
      </MapView>

      {/* Loading Overlay */}
      {isLoading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Memperbarui posisi GPS...</Text>
        </View>
      )}

      {/* Floating Action Buttons */}
      <View style={styles.controlsOverlay}>
        <TouchableOpacity
          style={styles.controlBtn}
          onPress={centerToUser}
          disabled={!userCoords}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Pusatkan peta ke lokasi saya"
        >
          <Ionicons
            name="locate"
            size={20}
            color={userCoords ? colors.primary : colors.textMuted}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.controlBtn}
          onPress={centerToOutlet}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Pusatkan peta ke outlet Kedai Tong"
        >
          <Ionicons name="cafe" size={20} color={colors.primary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.controlBtn}
          onPress={() => handleZoom(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Perbesar peta"
        >
          <Ionicons name="add" size={20} color={colors.textPrimary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.controlBtn}
          onPress={() => handleZoom(false)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Perkecil peta"
        >
          <Ionicons name="remove" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      {/* Floating Badge Status Lokasi */}
      <View style={styles.floatingInfoCard}>
        <View
          style={[
            styles.floatingInfoDot,
            userCoords && { backgroundColor: colors.statusSuccess },
          ]}
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.floatingInfoTitle}>
            {userCoords ? 'Lokasi Saya (GPS Aktif)' : 'Titik Outlet Kedai Tong'}
          </Text>
          <Text style={styles.floatingInfoCoords}>
            Lat: {region.latitude.toFixed(4)}, Lng: {region.longitude.toFixed(4)}
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  mapContainer: {
    width: '100%',
    height: 280,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.backgroundAlt,
    borderWidth: 1,
    borderColor: colors.borderLight,
    position: 'relative',
    elevation: 3,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  nativeMap: {
    width: '100%',
    height: '100%',
  },
  webIframe: {
    width: '100%',
    height: '100%',
    borderWidth: 0,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 253, 249, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  // Floating Controls (Re-center, Focus Outlet, Zoom)
  controlsOverlay: {
    position: 'absolute',
    right: 12,
    top: 12,
    gap: 8,
    zIndex: 5,
  },
  controlBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderLight,
    elevation: 4,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  // Floating Info Card
  floatingInfoCard: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    maxWidth: 240,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 253, 249, 0.94)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    elevation: 4,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    zIndex: 5,
  },
  floatingInfoDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
    marginRight: 8,
  },
  floatingInfoTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  floatingInfoCoords: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '500',
    marginTop: 1,
  },
  // Outlet Marker Custom Pin
  outletMarkerWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  outletMarkerPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
    elevation: 3,
  },
  outletMarkerArrow: {
    width: 0,
    height: 0,
    backgroundColor: 'transparent',
    borderStyle: 'solid',
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: colors.primary,
    marginTop: -2,
  },
  // User Marker Custom Pin
  userMarkerWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
  },
  userMarkerPulse: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(59, 130, 246, 0.25)',
  },
  userMarkerDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
    elevation: 3,
  },
});
