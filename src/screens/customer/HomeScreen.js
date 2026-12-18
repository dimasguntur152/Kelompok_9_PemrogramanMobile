import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { colors } from '../../theme/colors';
import { KEDAI_INFO } from '../../data/mockData';

// 1. Tepat 2 Papan Iklan (Banners) — didefinisikan statis agar tidak dialokasikan ulang setiap render
const BANNERS = [
  {
    id: 'banner_team',
    image: require('../../../assets/banner-team.jpg'),
    accessibilityLabel: 'Promosi Tim Kelompok Kedai Tong Djajakarta',
  },
  {
    id: 'banner_bestseller',
    image: require('../../../assets/banner-bestseller.jpg'),
    accessibilityLabel: 'Promosi Menu Best Seller Kopi Susu Mantap dan Matcha',
  },
];

// 2. Categories Data with clean simple icons
const CATEGORIES_LIST = [
  { id: 'Semua', name: 'Semua', icon: 'grid-outline' },
  { id: 'Kopi', name: 'Kopi', icon: 'cafe-outline' },
  { id: 'Non-Kopi', name: 'Non-Kopi', icon: 'color-filter-outline' },
  { id: 'Makanan', name: 'Makanan', icon: 'restaurant-outline' },
  { id: 'Lain-lain', name: 'Lain-lain', icon: 'ellipsis-horizontal-circle-outline' },
];

const STORY_EXCERPT = KEDAI_INFO.storyContent.split('\n\n')[0];

export const HomeScreen = () => {
  const { navigateTo, userProfile } = useApp();
  const [showStoryModal, setShowStoryModal] = useState(false);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [carouselWidth, setCarouselWidth] = useState(360);
  const handleCategoryPress = useCallback(
    (categoryName) => {
      navigateTo('menu', { category: categoryName });
    },
    [navigateTo]
  );

  const handleOpenLokasi = useCallback(() => {
    navigateTo('lokasi_kedai');
  }, [navigateTo]);

  const cardWidth = Math.max(carouselWidth - 32, 280);
  // Rasio gambar 385 x 257 (1.498) agar foto presisi dan tidak terpotong sembarangan
  const bannerHeight = Math.round(cardWidth * (257 / 385));

  const handleLayout = useCallback((e) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0) {
      setCarouselWidth((prev) => (prev === w ? prev : w));
    }
  }, []);

  const handleCarouselScroll = useCallback(
    (e) => {
      const offsetX = e.nativeEvent.contentOffset.x;
      const index = Math.round(offsetX / (cardWidth + 12));
      if (index >= 0 && index < BANNERS.length) {
        setCarouselIndex((previousIndex) =>
          previousIndex === index ? previousIndex : index
        );
      }
    },
    [cardWidth]
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
      onLayout={handleLayout}
    >
      <Text style={styles.welcomeText}>
        Halo, {userProfile?.name || 'Tong Family'}
      </Text>

      {/* ================================================== */}
      {/* 1. HERO / BANNER CAROUSEL (TEPAT 2 PAPAN IKLAN)    */}
      {/* ================================================== */}
      <View style={styles.carouselSection}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          snapToInterval={cardWidth + 12}
          decelerationRate="fast"
          contentContainerStyle={styles.carouselScrollContent}
          onScroll={handleCarouselScroll}
          scrollEventThrottle={32}
        >
          {BANNERS.map((banner) => (
            <View
              key={banner.id}
              style={[styles.bannerCard, { width: cardWidth, height: bannerHeight }]}
            >
              <Image
                source={banner.image}
                style={styles.bannerImage}
                resizeMode="cover"
                accessibilityLabel={banner.accessibilityLabel}
              />
            </View>
          ))}
        </ScrollView>

        {/* Carousel Pagination Dots (Tepat 2 Titik) */}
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

      {/* ================================================== */}
      {/* 2. CATEGORIES                                      */}
      {/* ================================================== */}
      <View style={styles.sectionWrapper}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.sectionTitleLeft}>
            <View style={styles.sectionAccentBar} />
            <Text style={styles.sectionTitle}>Categories</Text>
          </View>
          <TouchableOpacity
            onPress={() => handleCategoryPress('Semua')}
            activeOpacity={0.7}
            style={styles.seeAllBtn}
            accessibilityRole="button"
            accessibilityLabel="Lihat Semua Kategori"
          >
            <Text style={styles.seeAllText}>Lihat Semua</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoriesScrollContent}
        >
          {CATEGORIES_LIST.map((cat) => (
            <TouchableOpacity
              key={cat.id}
              style={styles.categoryCard}
              onPress={() => handleCategoryPress(cat.name)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Kategori ${cat.name}`}
            >
              <View style={styles.categoryIconCircle}>
                <Ionicons name={cat.icon} size={22} color={colors.primary} />
              </View>
              <Text style={styles.categoryNameText} numberOfLines={1}>
                {cat.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* ================================================== */}
      {/* 3. CERITA PEMILIK / TENTANG KEDAI                  */}
      {/* ================================================== */}
      <View style={styles.storyCardSection}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.sectionTitleLeft}>
            <View style={styles.sectionAccentBar} />
            <Text style={styles.storySectionTitle}>Tentang Kedai</Text>
          </View>
        </View>

        {/* Business Banner Image */}
        <View style={styles.storyBannerWrapper}>
          <Image
            source={require('../../../assets/banner.png')}
            style={styles.storyBannerImage}
            resizeMode="cover"
            accessibilityLabel="Banner Kedai Tong Djajakarta UMM"
          />
          <View style={styles.storyBannerOverlay}>
            <View style={styles.founderTag}>
              <Ionicons
                name="school-outline"
                size={12}
                color={colors.surface}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.founderTagText}>
                Dirintis oleh Naufal Atha • Mahasiswa UMM
              </Text>
            </View>
          </View>
        </View>

        {/* Story Text */}
        <Text style={styles.storyParagraph}>
          {STORY_EXCERPT}
        </Text>

        {/* P2MW Badge Box */}
        <View style={styles.p2mwPill}>
          <Ionicons
            name="ribbon-outline"
            size={18}
            color={colors.primary}
            style={{ marginRight: 8 }}
          />
          <Text style={styles.p2mwPillText}>
            Lolos Pendanaan P2MW Bidang F&B UMM
          </Text>
        </View>

        {/* Story Actions & Location Details */}
        <View style={styles.storyFooterRow}>
          <TouchableOpacity
            style={styles.readMoreBtn}
            onPress={() => setShowStoryModal(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Baca selengkapnya kisah kedai"
          >
            <Text style={styles.readMoreText}>Baca Selengkapnya</Text>
            <Ionicons
              name="arrow-forward-circle"
              size={18}
              color={colors.primary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.storyLocationMini}
            onPress={handleOpenLokasi}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Buka Peta & Lokasi Kedai"
          >
            <Ionicons
              name="location-sharp"
              size={14}
              color={colors.primary}
              style={{ marginRight: 3 }}
            />
            <Text style={styles.storyLocationText}>GKB 2 Basement</Text>
            <Ionicons
              name="chevron-forward"
              size={12}
              color={colors.primaryLight}
              style={{ marginLeft: 2 }}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* ================================================== */}
      {/* 4. LOKASI OUTLET & GEOFENCING QUICK CARD           */}
      {/* ================================================== */}
      <TouchableOpacity
        style={styles.locationBannerCard}
        onPress={handleOpenLokasi}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Buka Peta Lokasi Kedai & Geofencing"
      >
        <View style={styles.locationBannerLeft}>
          <View style={styles.locationBannerIconBox}>
            <Ionicons name="map" size={22} color={colors.textInverse} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.locationBannerTitle}>Lokasi Kedai & Peta LBS</Text>
            <Text style={styles.locationBannerSubtitle}>
              Pantau koordinat GPS, peta outlet GKB 2 & Geofencing
            </Text>
          </View>
        </View>
        <Ionicons name="arrow-forward-circle" size={24} color={colors.primary} />
      </TouchableOpacity>

      {/* Modal Detail Informasi Cerita Owner */}
      <Modal
        visible={showStoryModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowStoryModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Tentang Kedai</Text>
              <TouchableOpacity
                onPress={() => setShowStoryModal(false)}
                style={styles.closeBtn}
                accessibilityLabel="Tutup cerita"
              >
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalBannerWrapper}>
                <Image
                  source={require('../../../assets/banner.png')}
                  style={styles.modalBannerImage}
                  resizeMode="cover"
                  accessibilityLabel="Banner UMM PMW Kedai Tong Djajakarta"
                />
              </View>

              <Text style={styles.fullStoryText}>
                {KEDAI_INFO.storyContent}
              </Text>

              <View style={styles.p2mwBadgeBox}>
                <Ionicons
                  name="ribbon-outline"
                  size={20}
                  color={colors.primary}
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.p2mwBadgeText}>
                  Usaha Mahasiswa Lolos Pendanaan P2MW UMM
                </Text>
              </View>

              <View style={styles.locationModalBox}>
                <Ionicons
                  name="location-sharp"
                  size={18}
                  color={colors.primary}
                  style={{ marginRight: 8, marginTop: 1 }}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.locationModalKedai}>
                    Kedai Tong Djajakarta
                  </Text>
                  <Text style={styles.locationModalDetail}>
                    GKB 2 Basement, Kampus 3 UMM
                  </Text>
                  <Text style={styles.locationModalNote}>
                    Layanan antar khusus area Kampus 3 UMM
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.modalCloseActionBtn}
                onPress={() => setShowStoryModal(false)}
                activeOpacity={0.85}
              >
                <Text style={styles.modalCloseActionText}>Tutup</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentContainer: {
    paddingBottom: 24,
  },
  welcomeText: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '700',
    marginHorizontal: 16,
    marginTop: 12,
  },

  // Carousel Styles
  carouselSection: {
    paddingTop: 12,
    paddingBottom: 12,
  },
  carouselScrollContent: {
    paddingHorizontal: 16,
    gap: 12,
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

  // Section Headers
  sectionWrapper: {
    marginTop: 14,
  },
  sectionHeaderRow: {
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
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingLeft: 8,
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
    marginRight: 2,
  },

  // Categories Styles
  categoriesScrollContent: {
    paddingHorizontal: 16,
    gap: 10,
  },
  categoryCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    minWidth: 78,
    elevation: 1,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  categoryIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  categoryNameText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
  },

  // Owner Story Styles
  storyCardSection: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 20,
    borderWidth: 1,
    borderColor: colors.borderLight,
    elevation: 2,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
  },
  storySectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.2,
    flex: 1,
  },
  storyBannerWrapper: {
    width: '100%',
    height: 120,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 12,
    backgroundColor: colors.primaryDark,
  },
  storyBannerImage: {
    width: '100%',
    height: '100%',
  },
  storyBannerOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(28, 25, 23, 0.75)',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  founderTag: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  founderTagText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  storyParagraph: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.textSecondary,
    marginBottom: 12,
  },
  p2mwPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  p2mwPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    flex: 1,
  },
  storyFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 4,
  },
  readMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  readMoreText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
    marginRight: 4,
  },
  storyLocationMini: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  storyLocationText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },

  // Location Quick Banner Card
  locationBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
    elevation: 2,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
  },
  locationBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  locationBannerIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  locationBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  locationBannerSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 16,
    marginTop: 2,
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 20,
    elevation: 8,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    paddingBottom: 10,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    flex: 1,
    paddingRight: 10,
  },
  closeBtn: {
    padding: 4,
  },
  modalBannerWrapper: {
    width: '100%',
    height: 120,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 14,
    backgroundColor: colors.primaryDark,
  },
  modalBannerImage: {
    width: '100%',
    height: '100%',
  },
  fullStoryText: {
    fontSize: 13,
    lineHeight: 21,
    color: colors.textSecondary,
    marginBottom: 16,
  },
  p2mwBadgeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  p2mwBadgeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  locationModalBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.background,
    padding: 12,
    borderRadius: 10,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    marginBottom: 16,
  },
  locationModalKedai: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  locationModalDetail: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  locationModalNote: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
    fontStyle: 'italic',
  },
  modalCloseActionBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseActionText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.surface,
  },
});
