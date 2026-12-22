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
  Image,
  PanResponder,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { KEDAI_OUTLET_LOCATION } from '../config/locationConfig';

// OpenStreetMap tile configuration (compliant with OSMF Tile Usage Policy)
const OSM_TILE_SIZE = 256;
const OSM_MIN_ZOOM = 11;
const OSM_MAX_ZOOM = 19;
const OSM_USER_AGENT =
  'KedaiTongDjajakarta/1.0 (+https://github.com/dimasguntur152/Kelompok_9_PemrogramanMobile)';

const latLngToWorldPixel = (latitude, longitude, zoom) => {
  const scale = OSM_TILE_SIZE * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, latitude));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((longitude + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
};

const worldPixelToLatLng = (x, y, zoom) => {
  const scale = OSM_TILE_SIZE * Math.pow(2, zoom);
  const longitude = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const latitude = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { latitude, longitude };
};

const deltaToZoom = (latitudeDelta, height = 400) => {
  if (!Number.isFinite(latitudeDelta) || latitudeDelta <= 0) return 17;
  const computed = Math.log2((360 * (Math.max(height, 200) / OSM_TILE_SIZE)) / latitudeDelta);
  return Math.max(OSM_MIN_ZOOM, Math.min(OSM_MAX_ZOOM, Math.round(computed)));
};

// Keep native iOS map available optionally; Android uses OpenStreetMap tiles (no API key required).
let MapView = null;
let Marker = null;
let Circle = null;
const useOsmNativeTiles = Platform.OS === 'android';

if (Platform.OS === 'ios') {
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
  const webContainerRef = useRef(null);
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const [webCenter, setWebCenter] = useState(null);
  const [webDragOffset, setWebDragOffset] = useState({ x: 0, y: 0 });
  const [isWebDragging, setIsWebDragging] = useState(false);
  const webRegionRef = useRef(null);
  const pointerPointsRef = useRef(new Map());
  const pinchDistanceRef = useRef(null);
  const dragStartRegionRef = useRef(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const wheelDeltaRef = useRef(0);

  const hasValidCoords =
    typeof userCoords?.latitude === 'number' && typeof userCoords?.longitude === 'number';

  const [centerTarget, setCenterTarget] = useState(null);
  const [regionDeltas, setRegionDeltas] = useState({
    latitudeDelta: KEDAI_OUTLET_LOCATION.defaultLatitudeDelta,
    longitudeDelta: KEDAI_OUTLET_LOCATION.defaultLongitudeDelta,
  });
  const [osmZoomOverride, setOsmZoomOverride] = useState(null);
  const [osmCenterOverride, setOsmCenterOverride] = useState(null);
  const [osmDragOffset, setOsmDragOffset] = useState({ x: 0, y: 0 });
  const osmDragStartRef = useRef(null);
  const osmViewRef = useRef({ center: null, zoom: 17, width: 0, height: 0 });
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
    const centeredRegion = webCenter ? { ...region, ...webCenter } : region;
    if (!mapSize.width || !mapSize.height) return centeredRegion;

    const latitudeScale = Math.cos((centeredRegion.latitude * Math.PI) / 180);
    const viewportAspect = mapSize.width / mapSize.height;
    const longitudeSpan = centeredRegion.longitudeDelta * latitudeScale;
    const regionAspect = longitudeSpan / centeredRegion.latitudeDelta;

    if (regionAspect > viewportAspect) {
      return {
        ...centeredRegion,
        latitudeDelta: longitudeSpan / viewportAspect,
      };
    }

    return {
      ...centeredRegion,
      longitudeDelta: (centeredRegion.latitudeDelta * viewportAspect) / latitudeScale,
    };
  }, [mapSize, region, webCenter]);

  const commitWebPan = useCallback(() => {
    const { x, y } = dragOffsetRef.current;
    const startRegion = dragStartRegionRef.current || webRegionRef.current;
    if (startRegion && mapSize.width > 0 && mapSize.height > 0 && (x !== 0 || y !== 0)) {
      setWebCenter({
        latitude: startRegion.latitude + (y * 2 * startRegion.latitudeDelta) / mapSize.height,
        longitude: startRegion.longitude - (x * 2 * startRegion.longitudeDelta) / mapSize.width,
      });
    }
    dragOffsetRef.current = { x: 0, y: 0 };
    setWebDragOffset({ x: 0, y: 0 });
    setIsWebDragging(false);
  }, [mapSize]);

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
      setWebCenter(null);
      setOsmCenterOverride(null);
      setOsmZoomOverride(18);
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
    setWebCenter(null);
    setOsmCenterOverride(null);
    setOsmZoomOverride(18);
    setRegionDeltas({
      latitudeDelta: 0.003,
      longitudeDelta: 0.003,
    });
  }, []);

  // Zoom controls
  const handleZoom = useCallback((zoomIn = true) => {
    if (useOsmNativeTiles) {
      setOsmZoomOverride((prev) => {
        const base = prev ?? osmViewRef.current.zoom ?? 17;
        return Math.max(OSM_MIN_ZOOM, Math.min(OSM_MAX_ZOOM, base + (zoomIn ? 1 : -1)));
      });
      return;
    }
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

  const osmCenter = useMemo(
    () =>
      osmCenterOverride || {
        latitude: region.latitude,
        longitude: region.longitude,
      },
    [osmCenterOverride, region.latitude, region.longitude]
  );
  const osmZoom = osmZoomOverride ?? deltaToZoom(region.latitudeDelta, mapSize.height || 400);

  useEffect(() => {
    osmViewRef.current = {
      center: osmCenter,
      zoom: osmZoom,
      width: mapSize.width,
      height: mapSize.height,
    };
  }, [osmCenter, osmZoom, mapSize.width, mapSize.height]);

  const osmPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => {
          const { center, zoom } = osmViewRef.current;
          osmDragStartRef.current = center ? latLngToWorldPixel(center.latitude, center.longitude, zoom) : null;
        },
        onPanResponderMove: (_evt, gesture) => {
          setOsmDragOffset({ x: gesture.dx, y: gesture.dy });
        },
        onPanResponderRelease: (_evt, gesture) => {
          const startPx = osmDragStartRef.current;
          const { zoom } = osmViewRef.current;
          if (startPx && (Math.abs(gesture.dx) > 1 || Math.abs(gesture.dy) > 1)) {
            const nextCenter = worldPixelToLatLng(startPx.x - gesture.dx, startPx.y - gesture.dy, zoom);
            setOsmCenterOverride(nextCenter);
          }
          osmDragStartRef.current = null;
          setOsmDragOffset({ x: 0, y: 0 });
        },
        onPanResponderTerminate: () => {
          osmDragStartRef.current = null;
          setOsmDragOffset({ x: 0, y: 0 });
        },
      }),
    []
  );

  const handleZoomRef = useRef(handleZoom);
  const commitWebPanRef = useRef(commitWebPan);
  useEffect(() => {
    webRegionRef.current = webRegion;
    handleZoomRef.current = handleZoom;
    commitWebPanRef.current = commitWebPan;
  }, [webRegion, handleZoom, commitWebPan]);

  const handleWebWheel = useCallback((event) => {
    if (typeof event.preventDefault === 'function') event.preventDefault();
  }, []);

  const handleWebTouchMove = useCallback((event) => {
    const touches = event.nativeEvent?.touches;
    if (touches?.length === 2 && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const mapElement = webContainerRef.current;
    if (!mapElement?.addEventListener) return undefined;

    const handleWheel = (event) => {
      const deltaY = typeof event.deltaY === 'number'
        ? event.deltaY
        : typeof event.wheelDelta === 'number'
          ? -event.wheelDelta
          : 0;
      if (!Number.isFinite(deltaY) || deltaY === 0) return;

      if (event.cancelable) event.preventDefault();
      const deltaMultiplier = event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? mapElement.clientHeight || 1
          : 1;
      wheelDeltaRef.current += deltaY * deltaMultiplier;
      if (Math.abs(wheelDeltaRef.current) < 32) return;

      handleZoomRef.current(wheelDeltaRef.current < 0);
      wheelDeltaRef.current = 0;
    };

    const handlePointerDown = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.target?.closest?.('button,[role="button"]')) return;
      if (event.cancelable) event.preventDefault();
      mapElement.setPointerCapture?.(event.pointerId);

      const pointers = pointerPointsRef.current;
      if (pointers.size === 0) {
        dragStartRegionRef.current = webRegionRef.current;
        dragOffsetRef.current = { x: 0, y: 0 };
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.size === 2) {
        if (dragOffsetRef.current.x !== 0 || dragOffsetRef.current.y !== 0) {
          commitWebPanRef.current();
          dragStartRegionRef.current = webRegionRef.current;
        }
        const [first, second] = Array.from(pointers.values());
        pinchDistanceRef.current = Math.hypot(first.x - second.x, first.y - second.y);
      }
    };

    const handlePointerMove = (event) => {
      const pointers = pointerPointsRef.current;
      const previousPoint = pointers.get(event.pointerId);
      if (!previousPoint) return;
      if (event.cancelable) event.preventDefault();

      const nextPoint = { x: event.clientX, y: event.clientY };
      pointers.set(event.pointerId, nextPoint);
      if (pointers.size === 1) {
        const offset = {
          x: dragOffsetRef.current.x + nextPoint.x - previousPoint.x,
          y: dragOffsetRef.current.y + nextPoint.y - previousPoint.y,
        };
        dragOffsetRef.current = offset;
        setWebDragOffset(offset);
        if (Math.abs(offset.x) + Math.abs(offset.y) > 3) setIsWebDragging(true);
        return;
      }

      if (pointers.size === 2) {
        const [first, second] = Array.from(pointers.values());
        const nextDistance = Math.hypot(first.x - second.x, first.y - second.y);
        const previousDistance = pinchDistanceRef.current;
        if (previousDistance !== null && Math.abs(nextDistance - previousDistance) >= 12) {
          handleZoomRef.current(nextDistance > previousDistance);
          pinchDistanceRef.current = nextDistance;
        }
      }
    };

    const handlePointerUp = (event) => {
      const pointers = pointerPointsRef.current;
      if (!pointers.has(event.pointerId)) return;
      pointers.delete(event.pointerId);

      if (pointers.size === 0) {
        commitWebPanRef.current();
        pinchDistanceRef.current = null;
        return;
      }
      if (pointers.size === 1) {
        dragStartRegionRef.current = webRegionRef.current;
        dragOffsetRef.current = { x: 0, y: 0 };
        setWebDragOffset({ x: 0, y: 0 });
        setIsWebDragging(false);
        pinchDistanceRef.current = null;
        return;
      }

      const [first, second] = Array.from(pointers.values());
      pinchDistanceRef.current = Math.hypot(first.x - second.x, first.y - second.y);
    };

    const handlePointerCancel = (event) => {
      handlePointerUp(event);
    };

    mapElement.addEventListener('wheel', handleWheel, { passive: false });
    mapElement.addEventListener('pointerdown', handlePointerDown, { passive: false });
    mapElement.addEventListener('pointermove', handlePointerMove, { passive: false });
    mapElement.addEventListener('pointerup', handlePointerUp);
    mapElement.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      mapElement.removeEventListener('wheel', handleWheel);
      mapElement.removeEventListener('pointerdown', handlePointerDown);
      mapElement.removeEventListener('pointermove', handlePointerMove);
      mapElement.removeEventListener('pointerup', handlePointerUp);
      mapElement.removeEventListener('pointercancel', handlePointerCancel);
    };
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
        ref={webContainerRef}
        style={[
          styles.mapContainer,
          styles.webMapInteraction,
          isWebDragging && styles.webMapDragging,
          containerStyle,
        ]}
        onWheel={handleWebWheel}
        onTouchMove={handleWebTouchMove}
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

        <View
          style={[
            styles.webMapSurface,
            { transform: [{ translateX: webDragOffset.x }, { translateY: webDragOffset.y }] },
          ]}
        >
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
        </View>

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
  // RENDER OPENSTREETMAP SLIPPY TILES (Android - No API Key)
  // ========================================================
  if (useOsmNativeTiles || (!MapView && Platform.OS !== 'web')) {
    const viewW = mapSize.width;
    const viewH = mapSize.height;
    const centerWorld = latLngToWorldPixel(osmCenter.latitude, osmCenter.longitude, osmZoom);
    const maxTileIndex = Math.pow(2, osmZoom) - 1;
    const tiles = [];

    if (viewW > 0 && viewH > 0) {
      const minTileX = Math.floor((centerWorld.x - viewW / 2) / OSM_TILE_SIZE) - 1;
      const maxTileX = Math.floor((centerWorld.x + viewW / 2) / OSM_TILE_SIZE) + 1;
      const minTileY = Math.floor((centerWorld.y - viewH / 2) / OSM_TILE_SIZE) - 1;
      const maxTileY = Math.floor((centerWorld.y + viewH / 2) / OSM_TILE_SIZE) + 1;

      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty > maxTileIndex) continue;
        for (let tx = minTileX; tx <= maxTileX; tx++) {
          const wrappedX = ((tx % (maxTileIndex + 1)) + (maxTileIndex + 1)) % (maxTileIndex + 1);
          const left = tx * OSM_TILE_SIZE - centerWorld.x + viewW / 2;
          const top = ty * OSM_TILE_SIZE - centerWorld.y + viewH / 2;
          tiles.push({
            key: `${osmZoom}-${tx}-${ty}`,
            uri: `https://tile.openstreetmap.org/${osmZoom}/${wrappedX}/${ty}.png`,
            left,
            top,
          });
        }
      }
    }

    const projectToScreen = (lat, lng) => {
      const pt = latLngToWorldPixel(lat, lng, osmZoom);
      return {
        x: pt.x - centerWorld.x + viewW / 2,
        y: pt.y - centerWorld.y + viewH / 2,
      };
    };

    const outletPx = projectToScreen(KEDAI_OUTLET_LOCATION.latitude, KEDAI_OUTLET_LOCATION.longitude);
    const userPx = hasValidCoords ? projectToScreen(userCoords.latitude, userCoords.longitude) : null;
    const metersPerPixel =
      (156543.03392 * Math.cos((KEDAI_OUTLET_LOCATION.latitude * Math.PI) / 180)) /
      Math.pow(2, osmZoom);
    const geofencePxRadius = KEDAI_OUTLET_LOCATION.geofenceRadius / Math.max(metersPerPixel, 0.01);

    return (
      <View
        style={[styles.mapContainer, containerStyle]}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setMapSize((previous) =>
            previous.width === width && previous.height === height ? previous : { width, height }
          );
        }}
        {...osmPanResponder.panHandlers}
      >
        <View
          style={[
            styles.osmSurface,
            { transform: [{ translateX: osmDragOffset.x }, { translateY: osmDragOffset.y }] },
          ]}
        >
          {tiles.map((tile) => (
            <Image
              key={tile.key}
              source={{
                uri: tile.uri,
                headers: { 'User-Agent': OSM_USER_AGENT },
                cache: 'default',
              }}
              style={[styles.osmTile, { left: tile.left, top: tile.top }]}
              fadeDuration={0}
            />
          ))}

          {viewW > 0 && showGeofence ? (
            <View
              pointerEvents="none"
              style={[
                styles.osmGeofenceCircle,
                {
                  width: geofencePxRadius * 2,
                  height: geofencePxRadius * 2,
                  borderRadius: geofencePxRadius,
                  left: outletPx.x - geofencePxRadius,
                  top: outletPx.y - geofencePxRadius,
                  borderColor: isInsideGeofence ? colors.statusSuccess : colors.primary,
                  backgroundColor: isInsideGeofence
                    ? 'rgba(46, 125, 50, 0.2)'
                    : 'rgba(90, 46, 31, 0.15)',
                },
              ]}
            />
          ) : null}

          {viewW > 0 ? (
            <View
              pointerEvents="none"
              style={[styles.osmOutletPinPos, { left: outletPx.x - 16, top: outletPx.y - 38 }]}
              accessibilityLabel="Lokasi Kedai Tong Djajakarta"
            >
              <View style={styles.outletMarkerWrapper}>
                <View style={styles.outletMarkerPin}>
                  <Ionicons name="cafe" size={16} color={colors.textInverse} />
                </View>
                <View style={styles.outletMarkerArrow} />
              </View>
            </View>
          ) : null}

          {viewW > 0 && userPx ? (
            <View
              pointerEvents="none"
              style={[styles.osmUserPinPos, { left: userPx.x - 18, top: userPx.y - 18 }]}
              accessibilityLabel="Lokasi customer"
            >
              <View style={styles.userMarkerWrapper}>
                <View style={styles.userMarkerPulse} />
                <View style={styles.userMarkerDot}>
                  <Ionicons name="person" size={12} color={colors.textInverse} />
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {isLoading && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Memperbarui posisi GPS...</Text>
          </View>
        )}

        <View style={styles.osmAttribution} pointerEvents="none">
          <Text style={styles.osmAttributionText}>© OpenStreetMap contributors</Text>
        </View>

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
  }

  // ========================================================
  // RENDER NATIVE MAP (iOS via react-native-maps)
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
  osmSurface: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#E9E4DC',
  },
  osmTile: {
    position: 'absolute',
    width: OSM_TILE_SIZE,
    height: OSM_TILE_SIZE,
  },
  osmGeofenceCircle: {
    position: 'absolute',
    borderWidth: 2,
  },
  osmOutletPinPos: {
    position: 'absolute',
    zIndex: 4,
  },
  osmUserPinPos: {
    position: 'absolute',
    zIndex: 5,
  },
  osmAttribution: {
    position: 'absolute',
    left: 10,
    top: 10,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.86)',
    zIndex: 6,
  },
  osmAttributionText: {
    fontSize: 9,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  webIframe: {
    width: '100%',
    height: '100%',
    borderWidth: 0,
    pointerEvents: 'none',
  },
  webMapSurface: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  webMapInteraction: {
    touchAction: 'none',
    cursor: 'grab',
  },
  webMapDragging: {
    cursor: 'grabbing',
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
