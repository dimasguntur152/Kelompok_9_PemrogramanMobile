import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  FlatList,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { colors } from '../../theme/colors';
import { formatRupiah } from '../../data/mockData';
import { ProductListItem } from '../../components/ProductListItem';

// Banner order: brand, team, then bestseller.
const BANNERS = [
  {
    id: 'banner_brand',
    image: require('../../../assets/home-banner-brand.png'),
    accessibilityLabel: 'Banner Kedai Tong Djajakarta UMM',
  },
  {
    id: 'banner_team',
    image: require('../../../assets/home-banner-team.png'),
    accessibilityLabel: 'Promosi Tim Kedai Tong Djajakarta',
  },
  {
    id: 'banner_bestseller',
    image: require('../../../assets/home-banner-bestseller.png'),
    accessibilityLabel: 'Promosi Menu Best Seller Kopi Susu Mantap dan Matcha',
  },
];

const MENU_CATEGORIES = [
  { id: 'Semua', name: 'Semua', icon: 'grid-outline' },
  { id: 'Kopi', name: 'Kopi', icon: 'cafe-outline' },
  { id: 'Non-Kopi', name: 'Non-Kopi', icon: 'color-filter-outline' },
  { id: 'Makanan', name: 'Makanan', icon: 'restaurant-outline' },
  { id: 'Lain-lain', name: 'Lain-lain', icon: 'ellipsis-horizontal-circle-outline' },
];

const menuNameCollator =
  typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
    ? new Intl.Collator('id', { sensitivity: 'base', numeric: true })
    : null;

const keyExtractor = (item) => String(item.id);

export const HomeScreen = () => {
  const {
    menuData,
    menuLoading,
    menuError,
    loadMenus,
    cart,
    addToCart,
    removeFromCart,
    cartTotalCount,
    cartSubtotal,
    navigateTo,
    selectedCategory,
    setSelectedCategory,
    homeMenuScrollRequested,
    clearHomeMenuScrollRequest,
  } = useApp();
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [carouselWidth, setCarouselWidth] = useState(360);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuSectionOffset, setMenuSectionOffset] = useState(null);
  const flatListRef = useRef(null);

  const cardWidth = Math.max(carouselWidth - 32, 1);
  const bannerHeight = Math.round(cardWidth * (9 / 16));

  const sortedMenuData = useMemo(
    () => menuData.slice().sort((a, b) => {
      const nameA = (a.name || '').trim();
      const nameB = (b.name || '').trim();
      return menuNameCollator
        ? menuNameCollator.compare(nameA, nameB)
        : nameA.localeCompare(nameB, 'id', { sensitivity: 'base', numeric: true });
    }),
    [menuData]
  );

  const filteredMenu = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sortedMenuData.filter((item) => (
      (selectedCategory === 'Semua' || item.category === selectedCategory) &&
      (!query || (item.name || '').toLowerCase().includes(query))
    ));
  }, [searchQuery, selectedCategory, sortedMenuData]);

  const handleLayout = useCallback((e) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0) {
      setCarouselWidth((prev) => (prev === w ? prev : w));
    }
  }, []);

  const handleCarouselScroll = useCallback(
    (e) => {
      const offsetX = e.nativeEvent.contentOffset.x;
      const index = Math.round(offsetX / carouselWidth);
      if (index >= 0 && index < BANNERS.length) {
        setCarouselIndex((previousIndex) =>
          previousIndex === index ? previousIndex : index
        );
      }
    },
    [carouselWidth]
  );

  const handleClearSearch = useCallback(() => setSearchQuery(''), []);
  const handleViewCart = useCallback(() => navigateTo('cart'), [navigateTo]);
  const handleRefreshMenus = useCallback(() => loadMenus(), [loadMenus]);

  const renderMenuItem = useCallback(
    ({ item }) => (
      <ProductListItem
        item={item}
        quantity={cart[item.id] || 0}
        onAdd={addToCart}
        onRemove={removeFromCart}
      />
    ),
    [cart, addToCart, removeFromCart]
  );

  const handleMenuSectionLayout = useCallback((event) => {
    const offset = Math.max(0, Math.round(event.nativeEvent.layout.y));
    setMenuSectionOffset((previousOffset) =>
      previousOffset === offset ? previousOffset : offset
    );
  }, []);

  useEffect(() => {
    if (!homeMenuScrollRequested || menuSectionOffset === null || menuLoading) {
      return undefined;
    }

    const frameId = requestAnimationFrame(() => {
      if (flatListRef.current) {
        flatListRef.current.scrollToOffset({
          offset: menuSectionOffset,
          animated: true,
        });
        clearHomeMenuScrollRequest();
      }
    });

    return () => cancelAnimationFrame(frameId);
  }, [
    homeMenuScrollRequested,
    menuSectionOffset,
    menuLoading,
    clearHomeMenuScrollRequest,
  ]);

  return (
    <View style={styles.container}>
      <FlatList
        ref={flatListRef}
        data={filteredMenu}
        keyExtractor={keyExtractor}
        renderItem={renderMenuItem}
        extraData={cart}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        contentContainerStyle={[
          styles.listContent,
          cartTotalCount > 0 && styles.listContentWithCart,
        ]}
        ListHeaderComponent={
          <View onLayout={handleLayout}>
            <View style={styles.carouselSection}>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                snapToInterval={carouselWidth}
                snapToAlignment="start"
                decelerationRate="fast"
                onScroll={handleCarouselScroll}
                scrollEventThrottle={32}
              >
                {BANNERS.map((banner) => (
                  <View
                    key={banner.id}
                    style={[styles.bannerPage, { width: carouselWidth }]}
                  >
                    <View
                      style={[
                        styles.bannerCard,
                        { width: cardWidth, height: bannerHeight },
                      ]}
                    >
                      <Image
                        source={banner.image}
                        style={[
                          styles.bannerImage,
                          banner.id === 'banner_brand' && styles.bannerImageZoomed,
                        ]}
                        resizeMode="cover"
                        accessibilityLabel={banner.accessibilityLabel}
                      />
                    </View>
                  </View>
                ))}
              </ScrollView>

              <View style={styles.dotsRow}>
                {BANNERS.map((banner, idx) => (
                  <View
                    key={banner.id}
                    style={[
                      styles.dot,
                      carouselIndex === idx && styles.dotActive,
                    ]}
                  />
                ))}
              </View>
            </View>

            <View
              style={styles.menuSection}
              onLayout={handleMenuSectionLayout}
            >
              <View style={styles.menuHeaderRow}>
                <View style={styles.sectionTitleLeft}>
                  <View style={styles.sectionAccentBar} />
                  <Text style={styles.sectionTitle}>Daftar Menu</Text>
                </View>
              </View>

              <View style={styles.searchWrapper}>
                <View style={styles.searchBox}>
                  <Ionicons
                    name="search-outline"
                    size={19}
                    color={colors.textMuted}
                    style={styles.searchIcon}
                  />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Cari makanan atau minuman..."
                    placeholderTextColor={colors.textMuted}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    autoCapitalize="none"
                    accessibilityLabel="Pencarian menu"
                  />
                  {searchQuery.length > 0 && (
                    <TouchableOpacity
                      onPress={handleClearSearch}
                      style={styles.clearButton}
                      accessibilityRole="button"
                      accessibilityLabel="Hapus kata kunci pencarian"
                    >
                      <Ionicons
                        name="close-circle"
                        size={19}
                        color={colors.textMuted}
                      />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoriesContent}
              >
                {MENU_CATEGORIES.map((category) => {
                  const isActive = selectedCategory === category.id;
                  return (
                    <TouchableOpacity
                      key={category.id}
                      style={[
                        styles.categoryChip,
                        isActive && styles.categoryChipActive,
                      ]}
                      onPress={() => setSelectedCategory(category.id)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive }}
                      accessibilityLabel={`Kategori ${category.name}`}
                    >
                      <Ionicons
                        name={category.icon}
                        size={16}
                        color={isActive ? colors.surface : colors.primary}
                      />
                      <Text
                        style={[
                          styles.categoryText,
                          isActive && styles.categoryTextActive,
                        ]}
                      >
                        {category.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        }
        ListEmptyComponent={
          menuLoading && menuData.length === 0 ? (
            <View style={styles.emptyState}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.emptySubtitle}>Memuat menu...</Text>
            </View>
          ) : menuError && menuData.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconBox}>
                <Ionicons name="cloud-offline-outline" size={30} color={colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>Menu belum dapat dimuat</Text>
              <Text style={styles.emptySubtitle}>{menuError}</Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={handleRefreshMenus}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Coba lagi memuat menu"
              >
                <Ionicons name="refresh-outline" size={16} color={colors.surface} />
                <Text style={styles.retryButtonText}>Coba Lagi</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconBox}>
                <Ionicons name="search-outline" size={30} color={colors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>
                {menuData.length === 0 ? 'Belum ada menu tersedia' : 'Menu tidak ditemukan'}
              </Text>
              <Text style={styles.emptySubtitle}>
                {menuData.length === 0
                  ? 'Pilihan menu akan tampil di sini.'
                  : 'Coba kata kunci atau kategori yang lain.'}
              </Text>
            </View>
          )
        }
        refreshing={menuLoading && menuData.length > 0}
        onRefresh={handleRefreshMenus}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      />

      {cartTotalCount > 0 && (
        <View style={styles.floatingCartContainer}>
          <View style={styles.cartInfoSection}>
            <Text style={styles.cartSummaryText}>
              {cartTotalCount} item • {formatRupiah(cartSubtotal)}
            </Text>
            <Text style={styles.cartSubNote}>Belum termasuk ongkir</Text>
          </View>
          <TouchableOpacity
            style={styles.viewCartButton}
            onPress={handleViewCart}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Lihat Keranjang"
          >
            <Text style={styles.viewCartText}>Lihat Keranjang</Text>
            <Ionicons name="cart" size={16} color={colors.surface} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    paddingBottom: 24,
  },
  listContentWithCart: {
    paddingBottom: 104,
  },
  // Carousel Styles
  carouselSection: {
    paddingTop: 12,
    paddingBottom: 12,
    overflow: 'hidden',
  },
  bannerPage: {
    alignItems: 'center',
    flexShrink: 0,
  },
  bannerImageZoomed: {
    transform: [{ scale: 1.08 }],
  },
  bannerCard: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    elevation: 3,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D7C7B7',
  },
  dotActive: {
    width: 18,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  menuSection: {
    marginTop: 14,
    paddingBottom: 8,
  },
  menuHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  sectionTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  sectionAccentBar: {
    width: 4,
    height: 18,
    borderRadius: 2,
    backgroundColor: colors.primary,
    marginRight: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  searchWrapper: {
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    paddingHorizontal: 13,
    height: 46,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchIcon: {
    marginRight: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
    paddingVertical: 0,
  },
  clearButton: {
    padding: 5,
  },
  categoriesContent: {
    paddingHorizontal: 16,
    gap: 8,
    paddingBottom: 4,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  categoryTextActive: {
    color: colors.surface,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingTop: 32,
    paddingBottom: 40,
  },
  emptyIconBox: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 8,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 8,
    marginTop: 16,
  },
  retryButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.surface,
  },
  floatingCartContainer: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: colors.primaryDark,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 6,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  cartInfoSection: {
    flex: 1,
  },
  cartSummaryText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.surface,
  },
  cartSubNote: {
    fontSize: 11,
    color: '#E5D6C5',
    marginTop: 2,
  },
  viewCartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  viewCartText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.surface,
    marginRight: 6,
  },
});
