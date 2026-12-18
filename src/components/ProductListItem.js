import React, { memo, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Image,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { formatRupiah } from '../data/mockData';

// Warna placeholder per kategori (digunakan saat gambar gagal dimuat)
const CATEGORY_PLACEHOLDER_COLORS = {
  Kopi: '#451a03',
  'Non-Kopi': '#1a3a2a',
  Makanan: '#1c1917',
  'Lain-lain': '#1e1b4b',
};

const CATEGORY_PLACEHOLDER_ICONS = {
  Kopi: 'cafe',
  'Non-Kopi': 'wine',
  Makanan: 'restaurant',
  'Lain-lain': 'ellipsis-horizontal',
};

const ProductImageComponent = ({ image, category, name }) => {
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);

  const handleImageLoad = useCallback(() => setImageLoaded(true), []);
  const handleImageError = useCallback(() => setImageError(true), []);
  const placeholderBg = CATEGORY_PLACEHOLDER_COLORS[category] ?? '#292524';
  const placeholderIcon = CATEGORY_PLACEHOLDER_ICONS[category] ?? 'fast-food';

  if (!image || imageError) {
    return (
      <View style={[styles.imagePlaceholder, { backgroundColor: placeholderBg }]}>
        <Ionicons
          name={placeholderIcon}
          size={20}
          color="rgba(255,255,255,0.5)"
        />
      </View>
    );
  }

  return (
    <>
      {!imageLoaded && (
        <View style={[styles.imagePlaceholder, { backgroundColor: placeholderBg }]}>
          <Ionicons
            name={placeholderIcon}
            size={20}
            color="rgba(255,255,255,0.4)"
          />
        </View>
      )}
      <Image
        source={{ uri: image }}
        style={[styles.itemImage, !imageLoaded && styles.imageHidden]}
        resizeMode="cover"
        {...(Platform.OS === 'android' ? { resizeMethod: 'resize' } : {})}
        onLoad={handleImageLoad}
        onError={handleImageError}
        accessibilityLabel={`Gambar ${name}`}
      />
    </>
  );
};

const ProductImage = memo(ProductImageComponent);

const ProductListItemComponent = ({
  item,
  quantity = 0,
  onAdd,
  onRemove,
}) => {
  const isAvailable = item.available !== false;
  const handleAdd = useCallback(() => onAdd(item.id), [onAdd, item.id]);
  const handleRemove = useCallback(() => onRemove(item.id), [onRemove, item.id]);

  return (
    <View
      style={[
        styles.container,
        !isAvailable && styles.containerDisabled,
      ]}
      accessibilityRole="text"
    >
      {/* 1. Foto Produk */}
      <View style={styles.imageWrapper}>
        <ProductImage
          key={item.image || 'no-image'}
          image={item.image}
          category={item.category}
          name={item.name}
        />

        {/* Overlay "Habis" di atas gambar */}
        {!isAvailable && (
          <View style={styles.imageOverlayHabis}>
            <Text style={styles.imageOverlayText}>Habis</Text>
          </View>
        )}
      </View>

      {/* 2. Nama & Harga Produk */}
      <View style={styles.infoCol}>
        <Text
          style={[styles.nameText, !isAvailable && styles.textDisabled]}
          numberOfLines={2}
        >
          {item.name}
        </Text>
        <Text
          style={[styles.priceText, !isAvailable && styles.textDisabled]}
        >
          {formatRupiah(item.price)}
        </Text>
      </View>

      {/* 3. Kontrol Jumlah Pesanan (+ dan -) */}
      <View style={styles.qtyContainer}>
        {isAvailable ? (
          <>
            <TouchableOpacity
              style={[
                styles.qtyBtn,
                quantity === 0 && styles.qtyBtnDisabled,
              ]}
              onPress={handleRemove}
              disabled={quantity === 0}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Kurangi ${item.name}`}
            >
              <Ionicons
                name="remove"
                size={16}
                color={quantity > 0 ? colors.textPrimary : colors.border}
              />
            </TouchableOpacity>

            <View style={styles.qtyCountWrapper}>
              <Text
                style={[
                  styles.qtyCountText,
                  quantity > 0 && styles.qtyCountTextActive,
                ]}
              >
                {quantity}
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.qtyBtn, styles.qtyBtnPlus]}
              onPress={handleAdd}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Tambah ${item.name}`}
            >
              <Ionicons name="add" size={16} color={colors.surface} />
            </TouchableOpacity>
          </>
        ) : (
          <View style={styles.habisPlaceholder}>
            <Text style={styles.habisPlaceholderText}>Tidak Tersedia</Text>
          </View>
        )}
      </View>
    </View>
  );
};

export const ProductListItem = memo(ProductListItemComponent);

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginHorizontal: 16,
    marginBottom: 10,
    elevation: 2,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },
  containerDisabled: {
    opacity: 0.5,
  },
  // ---- Gambar ----
  imageWrapper: {
    width: 68,
    height: 68,
    borderRadius: 14,
    overflow: 'hidden',
    marginRight: 12,
    flexShrink: 0,
    backgroundColor: '#292524',
  },
  itemImage: {
    width: 68,
    height: 68,
    borderRadius: 14,
  },
  imageHidden: {
    position: 'absolute',
    top: 0,
    left: 0,
    opacity: 0,
  },
  imagePlaceholder: {
    width: 68,
    height: 68,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageOverlayHabis: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  imageOverlayText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#fff',
    letterSpacing: 0.5,
  },
  // ---- Info ----
  infoCol: {
    flex: 1,
    paddingRight: 10,
    justifyContent: 'center',
  },
  nameText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
    lineHeight: 20,
    marginBottom: 4,
  },
  textDisabled: {
    color: colors.textMuted,
  },
  priceText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  // ---- Quantity ----
  qtyContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: 20,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
    flexShrink: 0,
  },
  qtyBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  qtyBtnDisabled: {
    backgroundColor: 'transparent',
  },
  qtyBtnPlus: {
    backgroundColor: colors.primary,
  },
  qtyCountWrapper: {
    minWidth: 24,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  qtyCountText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  qtyCountTextActive: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  habisPlaceholder: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  habisPlaceholderText: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '500',
  },
});
