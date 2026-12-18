import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { KedaiMapView } from '../../components/KedaiMapView';
import { KEDAI_OUTLET_LOCATION } from '../../config/locationConfig';
import { getCurrentLocation } from '../../services/locationService';
import { colors } from '../../theme/colors';

export const LocationScreen = () => {
  const [coords, setCoords] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [locationError, setLocationError] = useState(null);
  const isMountedRef = useRef(false);

  const fetchLocation = useCallback(async () => {
    if (isMountedRef.current) {
      setIsLoading(true);
      setLocationError(null);
    }

    try {
      const result = await getCurrentLocation();
      if (!isMountedRef.current) return;

      if (
        result.success &&
        result.coords &&
        Number.isFinite(result.coords.latitude) &&
        Number.isFinite(result.coords.longitude)
      ) {
        setCoords(result.coords);
      } else {
        setLocationError(result.error || 'Lokasi customer tidak dapat dibaca.');
      }
    } catch (_error) {
      if (isMountedRef.current) {
        setLocationError('Terjadi kendala saat membaca lokasi. Silakan coba lagi.');
      }
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    let isActive = true;
    Promise.resolve().then(() => {
      if (isActive) fetchLocation();
    });

    return () => {
      isActive = false;
      isMountedRef.current = false;
    };
  }, [fetchLocation]);

  const hasCustomerLocation = Boolean(coords);

  return (
    <View style={styles.screen}>
      <KedaiMapView
        userCoords={coords}
        controlsMode="minimal"
        showFloatingInfo={false}
        showGeofence={false}
        containerStyle={styles.map}
      />

      <View style={styles.locationPanel}>
        <View style={styles.panelHeader}>
          <Text style={styles.panelTitle}>Lokasi dan Koordinat</Text>
          <TouchableOpacity
            style={styles.refreshButton}
            onPress={fetchLocation}
            disabled={isLoading}
            accessibilityRole="button"
            accessibilityLabel="Perbarui lokasi customer"
          >
            {isLoading ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="refresh" size={19} color={colors.primary} />
            )}
          </TouchableOpacity>
        </View>

        {locationError ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Ionicons name="alert-circle-outline" size={18} color={colors.primary} />
            <Text style={styles.errorText}>{locationError}</Text>
          </View>
        ) : null}

        <View style={styles.locationRow}>
          <View style={[styles.markerIcon, styles.customerMarker]}>
            <Ionicons name="person" size={17} color="#FFFFFF" />
          </View>
          <View style={styles.locationDetails}>
            <Text style={styles.locationTitle}>Lokasi Customer</Text>
            {hasCustomerLocation ? (
              <>
                <Text style={styles.coordinateText}>
                  Latitude: {coords.latitude.toFixed(6)}
                </Text>
                <Text style={styles.coordinateText}>
                  Longitude: {coords.longitude.toFixed(6)}
                </Text>
                {coords.accuracy !== undefined ? (
                  <Text style={styles.coordinateText}>Akurasi: ±{coords.accuracy} m</Text>
                ) : null}
              </>
            ) : (
              <View style={styles.loadingRow}>
                {isLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                <Text style={styles.locationHint}>
                  {isLoading ? 'Membaca lokasi perangkat...' : 'Lokasi belum tersedia'}
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.locationRow}>
          <View style={[styles.markerIcon, styles.outletMarker]}>
            <Ionicons name="cafe" size={17} color="#FFFFFF" />
          </View>
          <View style={styles.locationDetails}>
            <Text style={styles.locationTitle}>Kedai Tong Djajakarta</Text>
            <Text style={styles.locationHint}>{KEDAI_OUTLET_LOCATION.shortAddress}</Text>
            <Text style={styles.coordinateText}>
              Latitude: {KEDAI_OUTLET_LOCATION.latitude.toFixed(6)}
            </Text>
            <Text style={styles.coordinateText}>
              Longitude: {KEDAI_OUTLET_LOCATION.longitude.toFixed(6)}
            </Text>
          </View>
        </View>

        {!hasCustomerLocation && !isLoading ? (
          <TouchableOpacity
            style={styles.retryButton}
            onPress={fetchLocation}
            accessibilityRole="button"
            accessibilityLabel="Coba baca lokasi customer lagi"
          >
            <Ionicons name="locate-outline" size={17} color={colors.textInverse} />
            <Text style={styles.retryButtonText}>Coba Baca Lokasi Lagi</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    position: 'relative',
  },
  map: {
    flex: 1,
    height: '100%',
    borderRadius: 0,
    borderWidth: 0,
    shadowOpacity: 0,
    elevation: 0,
  },
  locationPanel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 620,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 18,
    backgroundColor: '#FFF7EC',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderLight,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 12,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  panelTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  refreshButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    marginBottom: 10,
    borderRadius: 10,
    backgroundColor: '#FAF0E4',
    borderWidth: 1,
    borderColor: colors.border,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.primary,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  markerIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  customerMarker: {
    backgroundColor: '#2563EB',
  },
  outletMarker: {
    backgroundColor: colors.primary,
  },
  locationDetails: {
    flex: 1,
  },
  locationTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  coordinateText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  locationHint: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  divider: {
    height: 1,
    marginVertical: 11,
    backgroundColor: colors.border,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 42,
    marginTop: 12,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  retryButtonText: {
    color: colors.textInverse,
    fontSize: 13,
    fontWeight: '700',
  },
});
