// ============================================================
// KedaiMapView.js - Komponen Peta Interaktif Kedai Tong Djajakarta
// Task 02: Display Location on Map, Camera Position & Markers
// ============================================================

import React, { memo, useRef, useEffect, useState, useCallback, useMemo } from 'react';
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

const KedaiMapViewComponent = ({
  userCoords,
  isInsideGeofence = false,
  onRecenterUser,
  isLoading = false,
  containerStyle,
  controlsMode = 'full',
  showFloatingInfo = true,
  showGeofence = true,
}) => {
  const mapRef = useRef(null);
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const touchDistanceRef = useRef(null);
  const wheelDeltaRef = useRef(0);

  const hasValidCoords =
    typeof userCoords?.latitude === 'number' && typeof userCoords?.longitude === 'number';

  const [centerTarget, setCenterTarget] = useState(null);
  const [regionDeltas, setRegionDeltas] = useState({
    latitudeDelta: KEDAI_OUTLET_LOCATION.defaultLatitudeDelta,
    longitudeDelta: KEDAI_OUTLET_LOCATION.defaultLongitudeDelta,
  });
  const showZoomControls = controlsMode !== 'minimal' || Platform.OS === 'web';

  const region = useMemo(() => {
    if (centerTarget === 'user' && hasValidCoords) {
      return {
        latitude: userCoords.latitude,
        longitude: userCoords.longitude,
        ...regionDeltas,
      };
    }
    if (centerTarget === 'outlet') {
      return {
        latitude: KEDAI_OUTLET_LOCATION.latitude,
        longitude: KEDAI_OUTLET_LOCATION.longitude,
        ...regionDeltas,
      };
    }
    if (hasValidCoords) {
      return {
        latitude: (userCoords.latitude + KEDAI_OUTLET_LOCATION.latitude) / 2,
        longitude: (userCoords.longitude + KEDAI_OUTLET_LOCATION.longitude) / 2,
        latitudeDelta: centerTarget === 'both'
          ? regionDeltas.latitudeDelta
          : Math.max(regionDeltas.latitudeDelta, Math.abs(userCoords.latitude - KEDAI_OUTLET_LOCATION.latitude) * 1.8 + 0.004),
        longitudeDelta: centerTarget === 'both'
          ? regionDeltas.longitudeDelta
          : Math.max(regionDeltas.longitudeDelta, Math.abs(userCoords.longitude - KEDAI_OUTLET_LOCATION.longitude) * 1.8 + 0.004),
      };
    }
    return {
      latitude: KEDAI_OUTLET_LOCATION.latitude,
      longitude: KEDAI_OUTLET_LOCATION.longitude,
      ...regionDeltas,
    };
  }, [centerTarget, hasValidCoords, regionDeltas, userCoords]);

  const webRegion = useMemo(() => {
    if (!mapSize.width || !mapSize.height) return region;

    const latitudeScale = Math.cos((region.latitude * Math.PI) / 180);
    const viewportAspect = mapSize.width / mapSize.height;
    const longitudeSpan = region.longitudeDelta * latitudeScale;
    const regionAspect = longitudeSpan / region.latitudeDelta;

    if (regionAspect > viewportAspect) {
      return {
        ...region,
        latitudeDelta: longitudeSpan / viewportAspect,
      };
    }

    return {
      ...region,
      longitudeDelta: (region.latitudeDelta * viewportAspect) / latitudeScale,
    };
  }, [mapSize, region]);

  // Keep the native map camera in sync with the derived region without duplicating prop state.
  useEffect(() => {
    if (mapRef.current?.animateToRegion) {
      mapRef.current.animateToRegion(region, 800);
    }
  }, [region]);

  // Arahkan kamera ke lokasi pengguna
  const centerToUser = useCallback(() => {
    if (typeof userCoords?.latitude === 'number' && typeof userCoords?.longitude === 'number') {
      setCenterTarget('user');
      setRegionDeltas({
        latitudeDelta: 0.003,
        longitudeDelta: 0.003,
      });
      if (onRecenterUser) onRecenterUser();
    }
  }, [userCoords, onRecenterUser]);

  // Arahkan kamera ke outlet Kedai Tong Djajakarta
  const centerToOutlet = useCallback(() => {
    setCenterTarget('outlet');
    setRegionDeltas({
      latitudeDelta: 0.003,
      longitudeDelta: 0.003,
    });
  }, []);

  // Zoom controls
  const handleZoom = useCallback((zoomIn = true) => {
    const factor = zoomIn ? 0.5 : 2;
    setCenterTarget((previousTarget) => previousTarget || 'both');
    setRegionDeltas((previousDeltas) => ({
      latitudeDelta: Math.min(10, Math.max(0.001, (centerTarget === null && hasValidCoords
        ? region.latitudeDelta
        : previousDeltas.latitudeDelta) * factor)),
      longitudeDelta: Math.min(10, Math.max(0.001, (centerTarget === null && hasValidCoords
        ? region.longitudeDelta
        : previousDeltas.longitudeDelta) * factor)),
    }));
  }, [centerTarget, hasValidCoords, region]);

  const handleWebWheel = useCallback((event) => {
    const nativeEvent = event.nativeEvent || event;
    if (typeof nativeEvent.deltaY !== 'number' || nativeEvent.deltaY === 0) return;

    if (typeof event.preventDefault === 'function') event.preventDefault();
    wheelDeltaRef.current += nativeEvent.deltaY;
    if (Math.abs(wheelDeltaRef.current) < 80) return;

    handleZoom(wheelDeltaRef.current < 0);
    wheelDeltaRef.current = 0;
  }, [handleZoom]);

  const handleWebTouchStart = useCallback((event) => {
    const touches = event.nativeEvent && event.nativeEvent.touches;
    if (touches && touches.length === 2) {
      const [first, second] = touches;
      touchDistanceRef.current = Math.hypot(
        first.pageX - second.pageX,
        first.pageY - second.pageY
      );
    }
  }, []);

  const handleWebTouchMove = useCallback((event) => {
    const touches = event.nativeEvent && event.nativeEvent.touches;
    if (!touches || touches.length !== 2) return;

    if (typeof event.preventDefault === 'function') event.preventDefault();
    const [first, second] = touches;
    const nextDistance = Math.hypot(
      first.pageX - second.pageX,
      first.pageY - second.pageY
    );
    const previousDistance = touchDistanceRef.current;

    if (previousDistance !== null && Math.abs(nextDistance - previousDistance) >= 24) {
      handleZoom(nextDistance > previousDistance);
      touchDistanceRef.current = nextDistance;
    }
  }, [handleZoom]);

  const handleWebTouchEnd = useCallback(() => {
    touchDistanceRef.current = null;
  }, []);

  const markerPosition = useCallback((latitude, longitude) => ({
    left: mapSize.width * ((longitude - (webRegion.longitude - webRegion.longitudeDelta)) / (webRegion.longitudeDelta * 2)) - 12,
    top: mapSize.height * (((webRegion.latitude + webRegion.latitudeDelta) - latitude) / (webRegion.latitudeDelta * 2)) - 28,
  }), [mapSize, webRegion]);

  // ========================================================
  // RENDER WEB / FALLBACK INTERACTIVE MAP
  // ========================================================
  if (Platform.OS === 'web' || !MapView) {
    const centerLat = webRegion.latitude;
    const centerLon = webRegion.longitude;
    // URL peta interaktif OpenStreetMap untuk web
    const osmUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${centerLon - webRegion.longitudeDelta},${centerLat - webRegion.latitudeDelta},${centerLon + webRegion.longitudeDelta},${centerLat + webRegion.latitudeDelta}&layer=mapnik`;

    return (
      <View
        style={[styles.mapContainer, styles.webMapInteraction, containerStyle]}
        onWheel={handleWebWheel}
        onTouchStart={handleWebTouchStart}
        onTouchMove={handleWebTouchMove}
        onTouchEnd={handleWebTouchEnd}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setMapSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
        }}
      >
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

        {mapSize.width > 0 && hasValidCoords ? (
          <View
            style={[styles.webMapMarker, markerPosition(userCoords.latitude, userCoords.longitude)]}
            accessibilityLabel="Lokasi customer"
          >
            <Ionicons name="person" size={14} color="#2563EB" />
          </View>
        ) : null}
        {mapSize.width > 0 ? (
          <View
            style={[styles.webMapMarker, styles.webOutletMarker, markerPosition(KEDAI_OUTLET_LOCATION.latitude, KEDAI_OUTLET_LOCATION.longitude)]}
            accessibilityLabel="Lokasi Kedai Tong Djajakarta"
          >
            <Ionicons name="cafe" size={14} color={colors.primary} />
          </View>
        ) : null}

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

          {showZoomControls ? (
            <>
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
            </>
          ) : null}
        </View>

        {/* Floating Location Card Info */}
        {showFloatingInfo ? (
          <View style={styles.floatingInfoCard}>
            <View style={styles.floatingInfoDot} />
            <View style={{ flex: 1 }}>
              <Text style={styles.floatingInfoTitle}>
                {userCoords ? 'Lokasi Customer' : 'Lokasi Kedai Tong'}
              </Text>
              <Text style={styles.floatingInfoCoords}>
                {userCoords
                  ? `${userCoords.latitude.toFixed(6)}, ${userCoords.longitude.toFixed(6)}`
                  : `${KEDAI_OUTLET_LOCATION.latitude.toFixed(6)}, ${KEDAI_OUTLET_LOCATION.longitude.toFixed(6)}`}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
    );
  }

  // ========================================================
  // RENDER NATIVE MAP (iOS & Android via react-native-maps)
  // ========================================================
  return (
    <View style={[styles.mapContainer, containerStyle]}>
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
        {Circle && showGeofence && (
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

        {showZoomControls ? (
          <>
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
          </>
        ) : null}
      </View>

      {/* Floating Badge Status Lokasi */}
      {showFloatingInfo ? (
        <View style={styles.floatingInfoCard}>
          <View
            style={[
              styles.floatingInfoDot,
              userCoords && { backgroundColor: colors.statusSuccess },
            ]}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.floatingInfoTitle}>
              {userCoords ? 'Lokasi Customer' : 'Lokasi Kedai Tong'}
            </Text>
            <Text style={styles.floatingInfoCoords}>
              {userCoords
                ? `Lat: ${userCoords.latitude.toFixed(4)}, Lng: ${userCoords.longitude.toFixed(4)}`
                : `Lat: ${KEDAI_OUTLET_LOCATION.latitude.toFixed(4)}, Lng: ${KEDAI_OUTLET_LOCATION.longitude.toFixed(4)}`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
};

export const KedaiMapView = memo(KedaiMapViewComponent);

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
    pointerEvents: 'none',
  },
  webMapInteraction: {
    touchAction: 'none',
  },
  webMapMarker: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: '#2563EB',
    zIndex: 4,
  },
  webOutletMarker: {
    borderColor: colors.primary,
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
