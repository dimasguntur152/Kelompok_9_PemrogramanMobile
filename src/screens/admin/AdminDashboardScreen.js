import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { formatRupiah } from '../../data/mockData';
import {
  decideAdminPayment,
  fetchAdminOrders,
  fetchAdminPaymentProof,
  updateAdminOrder,
} from '../../services/orderService';
import { deleteAdminMenu, saveAdminMenu } from '../../services/adminService';

const SECTIONS = [
  { id: 'status', title: 'Status menu', icon: 'pulse-outline' },
  { id: 'menus', title: 'Kelola menu', icon: 'restaurant-outline' },
  { id: 'orders', title: 'Pesanan', icon: 'receipt-outline' },
];

const EMPTY_FORM = {
  name: '',
  category: '',
  price: '',
  description: '',
  label: '',
  image: '',
  status: 'active',
};

const parseOrderSequence = (order) => {
  const id = String(order?.id || order?.orderNumber || '').replace(/^#/, '');
  const match = id.match(/^TDJ-(\d+)$/i);
  return match ? Number(match[1]) : -1;
};

const compareOrdersNewestFirst = (a, b) => {
  const seqA = parseOrderSequence(a);
  const seqB = parseOrderSequence(b);
  if (seqA !== seqB) return seqB - seqA;
  const timeA = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
  const timeB = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (timeA !== timeB) return timeB - timeA;
  return String(b?.id || '').localeCompare(String(a?.id || ''));
};

const AdminDashboardScreen = () => {
  const { width } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(width);
  const isDesktop = containerWidth >= 850;
  const {
    menuData,
    menuError,
    loadMenus,
    logout,
    loadOrderMessages,
    sendChatMessage,
  } = useApp();
  const [activeSection, setActiveSection] = useState('status');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [menuTablePanelWidth, setMenuTablePanelWidth] = useState(0);
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState('');
  const [menuQuery, setMenuQuery] = useState('');
  const [orderQuery, setOrderQuery] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [paymentReviewOrder, setPaymentReviewOrder] = useState(null);
  const [paymentProofUri, setPaymentProofUri] = useState(null);
  const [paymentProofLoading, setPaymentProofLoading] = useState(false);
  const [paymentReviewError, setPaymentReviewError] = useState('');
  const [paymentDecisionLoading, setPaymentDecisionLoading] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [orderDetailsOrder, setOrderDetailsOrder] = useState(null);
  const isFetchingOrdersRef = useRef(false);
  const isFetchingChatRef = useRef(false);
  const hasLoadedMenusOnMountRef = useRef(false);

  useEffect(() => {
    if (hasLoadedMenusOnMountRef.current) return;
    hasLoadedMenusOnMountRef.current = true;
    if (menuData.length === 0) {
      loadMenus({ demoDelayMs: 0 });
    }
  }, [loadMenus, menuData.length]);

  useEffect(() => {
    if (activeSection !== 'orders') return undefined;
    let active = true;
    const refresh = async () => {
      if (isFetchingOrdersRef.current) return;
      isFetchingOrdersRef.current = true;
      try {
        const result = await fetchAdminOrders();
        if (active) {
          setOrders(result);
          setOrdersError('');
        }
      } catch (error) {
        if (active) setOrdersError(error.message || 'Daftar pesanan gagal dimuat.');
      } finally {
        isFetchingOrdersRef.current = false;
        if (active) setOrdersLoading(false);
      }
    };
    refresh();
    const intervalId = setInterval(refresh, 12000);
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') refresh();
    });
    return () => {
      active = false;
      clearInterval(intervalId);
      appStateSub.remove();
    };
  }, [activeSection]);

  useEffect(() => {
    if (!selectedOrder) return undefined;
    let active = true;
    const refresh = async () => {
      if (isFetchingChatRef.current) return;
      isFetchingChatRef.current = true;
      try {
        const result = await loadOrderMessages(selectedOrder.id);
        if (active) {
          setMessages(result);
          setChatError('');
        }
      } catch (error) {
        if (active) setChatError(error.message || 'Percakapan gagal dimuat.');
      } finally {
        isFetchingChatRef.current = false;
      }
    };
    refresh();
    const intervalId = setInterval(refresh, 6000);
    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [selectedOrder, loadOrderMessages]);

  const availableMenus = menuData.filter((menu) => menu.status !== 'habis');
  const soldOutMenus = menuData.filter((menu) => menu.status === 'habis');
  const filteredMenus = menuData.filter((menu) =>
    `${menu.name} ${menu.category}`.toLowerCase().includes(menuQuery.trim().toLowerCase())
  );
  const filteredOrders = orders
    .filter((order) =>
      `${order.orderNumber || order.id} ${order.customerName || ''} ${order.userEmail || ''}`
        .toLowerCase()
        .includes(orderQuery.trim().toLowerCase())
    )
    .sort(compareOrdersNewestFirst);

  const changeForm = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    if (formError) setFormError('');
  };

  const startNewMenu = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setFormOpen(true);
  };

  const startEditMenu = (menu) => {
    setEditingId(menu.id);
    setForm({
      name: menu.name || '',
      category: menu.category || '',
      price: String(menu.price || ''),
      description: menu.description || '',
      label: menu.label || '',
      image: menu.image || '',
      status: menu.status === 'habis' ? 'habis' : 'active',
    });
    setFormError('');
    setFormOpen(true);
  };

  const submitMenu = async () => {
    const price = Number(form.price);
    if (!form.name.trim() || !form.category.trim() || !Number.isInteger(price) || price <= 0) {
      setFormError('Nama, kategori, dan harga lebih dari nol wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      await saveAdminMenu({ ...form, price }, editingId);
      await loadMenus({ demoDelayMs: 0 });
      setFormOpen(false);
      setForm(EMPTY_FORM);
      setEditingId(null);
    } catch (error) {
      setFormError(error.message || 'Data menu gagal disimpan.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteMenu = async () => {
    if (!pendingDelete) return;
    setSaving(true);
    try {
      await deleteAdminMenu(pendingDelete.id);
      await loadMenus({ demoDelayMs: 0 });
      setPendingDelete(null);
    } catch (error) {
      setFormError(error.message || 'Menu gagal dihapus.');
      setPendingDelete(null);
    } finally {
      setSaving(false);
    }
  };

  const toggleMenuStatus = async (menu) => {
    try {
      await saveAdminMenu({ ...menu, status: menu.status === 'habis' ? 'active' : 'habis' }, menu.id);
      await loadMenus({ demoDelayMs: 0 });
    } catch (error) {
      Alert.alert('Status menu gagal diperbarui', error.message);
    }
  };

  const updateOrder = async (order, updates) => {
    try {
      const updated = await updateAdminOrder(order.id, updates);
      setOrders((previous) => previous.map((item) => item.id === order.id ? updated : item));
      if (selectedOrder?.id === order.id) setSelectedOrder(updated);
      if (orderDetailsOrder?.id === order.id) setOrderDetailsOrder(updated);
    } catch (error) {
      setOrdersError(error.message || 'Pesanan gagal diperbarui.');
    }
  };

  const refreshOrdersManually = async () => {
    setOrdersLoading(true);
    try {
      const result = await fetchAdminOrders();
      setOrders(result);
      setOrdersError('');
    } catch (error) {
      setOrdersError(error.message || 'Daftar pesanan gagal dimuat.');
    } finally {
      setOrdersLoading(false);
    }
  };

  const openPaymentReview = async (order) => {
    setPaymentReviewOrder(order);
    setPaymentProofUri(null);
    setPaymentReviewError('');
    setRejectionReason('');
    setPaymentProofLoading(true);
    try {
      const proof = await fetchAdminPaymentProof(order.id);
      setPaymentProofUri(proof);
    } catch (error) {
      setPaymentReviewError(error.message || 'Bukti pembayaran gagal dimuat.');
    } finally {
      setPaymentProofLoading(false);
    }
  };

  const handlePaymentDecision = async (decision) => {
    if (!paymentReviewOrder || paymentDecisionLoading) return;
    if (decision === 'reject' && rejectionReason.trim().length < 5) {
      setPaymentReviewError('Alasan penolakan minimal 5 karakter.');
      return;
    }

    setPaymentDecisionLoading(true);
    setPaymentReviewError('');
    try {
      const updated = await decideAdminPayment(
        paymentReviewOrder.id,
        decision,
        rejectionReason.trim()
      );
      setOrders((previous) => previous.map((order) => order.id === updated.id ? updated : order));
      setPaymentReviewOrder(null);
      setPaymentProofUri(null);
    } catch (error) {
      setPaymentReviewError(error.message || 'Keputusan pembayaran gagal disimpan.');
    } finally {
      setPaymentDecisionLoading(false);
    }
  };

  const handleSendChat = async () => {
    if (!selectedOrder || !chatText.trim()) return;
    setChatSending(true);
    try {
      await sendChatMessage(selectedOrder.id, chatText.trim());
      setChatText('');
      const refreshed = await loadOrderMessages(selectedOrder.id);
      setMessages(refreshed);
      setChatError('');
    } catch (error) {
      setChatError(error.message || 'Pesan gagal dikirim.');
    } finally {
      setChatSending(false);
    }
  };

  const renderNavItem = (item) => (
    <TouchableOpacity
      key={item.id}
      style={[styles.navItem, activeSection === item.id && styles.navItemActive]}
      onPress={() => {
        if (item.id === 'orders') setOrdersLoading(true);
        setActiveSection(item.id);
        setMobileMenuOpen(false);
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: activeSection === item.id }}
    >
      <Ionicons name={item.icon} size={18} color={activeSection === item.id ? COLORS.red : COLORS.muted} />
      <Text style={[styles.navLabel, activeSection === item.id && styles.navLabelActive]}>{item.title}</Text>
    </TouchableOpacity>
  );

  const renderStatusPanel = () => (
    <View>
      <View style={styles.pageHeading}>
        <View>
          <Text style={styles.eyebrow}>STATUS MENU</Text>
          <Text style={styles.pageTitle}>Kondisi Menu Saat Ini</Text>
          <Text style={styles.pageSubtitle}>Pantau menu tersedia dan yang sedang habis.</Text>
        </View>
      </View>
      {menuError ? <Text style={styles.errorText}>{menuError}</Text> : null}
      <View style={styles.statsRow}>
        <StatTile label="Jumlah menu" value={String(menuData.length)} detail="Menu terdaftar" icon="grid-outline" />
        <StatTile label="Menu tersedia" value={String(availableMenus.length)} detail="Siap dipesan" icon="checkmark-circle-outline" tone="green" />
        <StatTile label="Menu habis" value={String(soldOutMenus.length)} detail="Perlu diperbarui" icon="alert-circle-outline" tone="red" />
      </View>
      <View style={styles.statusSection}>
        <View style={styles.sectionTitleRow}>
          <View>
            <Text style={styles.panelTitle}>Ketersediaan per kategori</Text>
            <Text style={styles.panelSubtitle}>Ringkasan stok menu yang sedang ditampilkan ke customer.</Text>
          </View>
        </View>
        {Array.from(new Set(menuData.map((menu) => menu.category))).map((category) => {
          const categoryMenus = menuData.filter((menu) => menu.category === category);
          const inStock = categoryMenus.filter((menu) => menu.status !== 'habis').length;
          return (
            <View key={category} style={styles.categoryRow}>
              <View style={styles.categoryNameWrap}>
                <Text style={styles.categoryName}>{category}</Text>
                <Text style={styles.mutedSmall}>{categoryMenus.length} menu</Text>
              </View>
              <View style={styles.categoryTrack}>
                <View style={[styles.categoryFill, { width: `${categoryMenus.length ? inStock / categoryMenus.length * 100 : 0}%` }]} />
              </View>
              <Text style={styles.categoryCount}>{inStock}/{categoryMenus.length}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );

  const renderMenusPanel = () => (
    <View>
      <View style={styles.pageHeading}>
        <View style={styles.headingTextWrap}>
          <Text style={styles.eyebrow}>DATA PRODUK</Text>
          <Text style={styles.pageTitle}>Kelola Menu</Text>
          <Text style={styles.pageSubtitle}>Tambah, ubah, dan perbarui status menu.</Text>
        </View>
        <TouchableOpacity style={styles.primaryButton} onPress={startNewMenu}>
          <Ionicons name="add" size={18} color={COLORS.ink} />
          <Text style={styles.primaryButtonText}>Tambah menu</Text>
        </TouchableOpacity>
      </View>

      {formOpen && (
        <View style={styles.formPanel}>
          <View style={styles.sectionTitleRow}>
            <View>
              <Text style={styles.eyebrow}>{editingId ? 'UBAH PRODUK' : 'DATA PRODUK'}</Text>
              <Text style={styles.panelTitle}>{editingId ? 'Ubah menu' : 'Tambah menu'}</Text>
            </View>
            <TouchableOpacity style={styles.iconButton} onPress={() => setFormOpen(false)} accessibilityLabel="Tutup formulir">
              <Ionicons name="close" size={19} color={COLORS.muted} />
            </TouchableOpacity>
          </View>
          <View style={styles.formGrid}>
            <FormField label="Nama menu" value={form.name} onChangeText={(value) => changeForm('name', value)} placeholder="Contoh: Kopi Susu Mantap" />
            <FormField label="Kategori" value={form.category} onChangeText={(value) => changeForm('category', value)} placeholder="Contoh: Kopi" />
            <FormField label="Harga (Rp)" value={form.price} onChangeText={(value) => changeForm('price', value.replace(/[^\d]/g, ''))} placeholder="13000" keyboardType="numeric" />
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Status ketersediaan</Text>
              <View style={styles.segmentRow}>
                {['active', 'habis'].map((status) => (
                  <TouchableOpacity key={status} style={[styles.segmentButton, form.status === status && styles.segmentButtonActive]} onPress={() => changeForm('status', status)}>
                    <Text style={[styles.segmentText, form.status === status && styles.segmentTextActive]}>{status === 'active' ? 'Tersedia' : 'Habis'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            <FormField label="Label (opsional)" value={form.label} onChangeText={(value) => changeForm('label', value)} placeholder="Contoh: BEST SELLER" />
            <FormField label="URL gambar (opsional)" value={form.image} onChangeText={(value) => changeForm('image', value)} placeholder="https://..." autoCapitalize="none" />
            <View style={styles.fieldFull}>
              <Text style={styles.fieldLabel}>Deskripsi (opsional)</Text>
              <TextInput style={[styles.textInput, styles.multilineInput]} value={form.description} onChangeText={(value) => changeForm('description', value)} placeholder="Deskripsi singkat menu" placeholderTextColor={COLORS.muted} multiline />
            </View>
          </View>
          {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
          <View style={styles.formActions}>
            <TouchableOpacity style={styles.outlineButton} onPress={() => setFormOpen(false)}><Text style={styles.outlineButtonText}>Batal</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.primaryButton, saving && styles.disabledButton]} onPress={submitMenu} disabled={saving}>
              {saving ? <ActivityIndicator size="small" color={COLORS.ink} /> : <Text style={styles.primaryButtonText}>Simpan menu</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}

      <View
        style={styles.tablePanel}
        onLayout={(event) => {
          const nextWidth = event.nativeEvent.layout.width;
          setMenuTablePanelWidth((previousWidth) => previousWidth === nextWidth ? previousWidth : nextWidth);
        }}
      >
        <View style={styles.tablePanelHeader}>
          <View>
            <Text style={styles.panelTitle}>Daftar produk</Text>
            <Text style={styles.panelSubtitle}>{menuData.length} menu terdaftar</Text>
          </View>
          <SearchField value={menuQuery} onChangeText={setMenuQuery} placeholder="Cari menu" />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View style={[styles.menuTable, { width: Math.max(menuTablePanelWidth - 2, 760) }]}>
            <View style={styles.tableHeaderRow}>
              <Text style={[styles.tableHeading, styles.menuColumn]}>MENU</Text>
              <Text style={[styles.tableHeading, styles.categoryColumn]}>KATEGORI</Text>
              <Text style={[styles.tableHeading, styles.priceColumn]}>HARGA</Text>
              <Text style={[styles.tableHeading, styles.statusColumn]}>STATUS</Text>
              <Text style={[styles.tableHeading, styles.actionsColumn]}>AKSI</Text>
            </View>
            {filteredMenus.map((menu) => (
              <View key={menu.id} style={styles.menuTableRow}>
                <View style={[styles.menuColumn, styles.menuNameCell]}>
                  {menu.image ? <Image source={{ uri: menu.image }} style={styles.menuThumb} /> : <View style={styles.menuThumbPlaceholder}><Ionicons name="cafe-outline" size={18} color={COLORS.red} /></View>}
                  <Text style={styles.menuName} numberOfLines={1}>{menu.name}</Text>
                </View>
                <Text style={[styles.tableCell, styles.categoryColumn]} numberOfLines={1}>{menu.category}</Text>
                <Text style={[styles.tableCell, styles.priceColumn]}>{formatRupiah(menu.price)}</Text>
                <View style={[styles.statusColumn, styles.statusCell]}><StatusPill value={menu.status === 'habis' ? 'Habis' : 'Tersedia'} /></View>
                <View style={[styles.actionsColumn, styles.actionButtons]}>
                  <TouchableOpacity style={styles.smallAction} onPress={() => toggleMenuStatus(menu)} accessibilityLabel={`Ubah status ${menu.name}`}>
                    <Ionicons name="swap-horizontal" size={14} color={COLORS.ink} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.smallAction} onPress={() => startEditMenu(menu)} accessibilityLabel={`Ubah ${menu.name}`}>
                    <Ionicons name="create-outline" size={14} color={COLORS.ink} />
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.smallAction, styles.deleteAction]} onPress={() => setPendingDelete(menu)} accessibilityLabel={`Hapus ${menu.name}`}>
                    <Ionicons name="trash-outline" size={14} color={COLORS.red} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
            {filteredMenus.length === 0 && <Text style={styles.emptyText}>Menu tidak ditemukan.</Text>}
          </View>
        </ScrollView>
      </View>
    </View>
  );

  const renderOrdersPanel = () => (
    <View>
      <View style={styles.pageHeading}>
        <View>
          <Text style={styles.eyebrow}>OPERASIONAL</Text>
          <Text style={styles.pageTitle}>Kelola Pesanan</Text>
          <Text style={styles.pageSubtitle}>Periksa pembayaran, proses pesanan, dan hubungi customer.</Text>
        </View>
        <TouchableOpacity style={styles.iconButton} onPress={refreshOrdersManually} accessibilityLabel="Muat ulang pesanan">
          <Ionicons name="refresh" size={18} color={COLORS.ink} />
        </TouchableOpacity>
      </View>
      {ordersError ? <Text style={styles.errorText}>{ordersError}</Text> : null}
      <View style={styles.tablePanel}>
        <View style={styles.tablePanelHeader}>
          <View>
            <Text style={styles.panelTitle}>Daftar pesanan</Text>
            <Text style={styles.panelSubtitle}>{orders.length} pesanan · diperbarui otomatis</Text>
          </View>
          <SearchField value={orderQuery} onChangeText={setOrderQuery} placeholder="Cari nomor atau customer" />
        </View>
        {ordersLoading && orders.length === 0 ? (
          <View style={styles.loadingBox}><ActivityIndicator color={COLORS.red} /><Text style={styles.mutedSmall}>Memuat pesanan...</Text></View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={styles.orderTable}>
              <View style={styles.orderHeaderRow}>
                <Text style={[styles.tableHeading, styles.orderNoColumn]}>PESANAN</Text>
                <Text style={[styles.tableHeading, styles.customerColumn]}>CUSTOMER</Text>
                <Text style={[styles.tableHeading, styles.orderItemsColumn]}>RINGKASAN</Text>
                <Text style={[styles.tableHeading, styles.orderTotalColumn]}>TOTAL</Text>
                <Text style={[styles.tableHeading, styles.paymentProofColumn]}>BUKTI BAYAR</Text>
                <Text style={[styles.tableHeading, styles.paymentColumn]}>PEMBAYARAN</Text>
                <Text style={[styles.tableHeading, styles.orderStatusColumn]}>STATUS</Text>
                <Text style={[styles.tableHeading, styles.orderActionsColumn]}>AKSI</Text>
              </View>
              {filteredOrders.map((order) => (
                <View key={order.id} style={styles.orderRow}>
                  <View style={styles.orderNoColumn}>
                    <Text style={styles.menuName}>{order.orderNumber || `#${order.id}`}</Text>
                    <Text style={styles.mutedSmall}>{order.method || 'Ambil di Kedai'}</Text>
                  </View>
                  <View style={styles.customerColumn}>
                    <Text style={styles.tableCellStrong} numberOfLines={1}>{order.customerName || order.userEmail || 'Customer'}</Text>
                    <Text style={styles.mutedSmall} numberOfLines={1}>{order.userEmail || ''}</Text>
                  </View>
                  <View style={[styles.orderItemsColumn, styles.orderSummaryCell]}>
                    <Text style={styles.tableCell} numberOfLines={2}>{(order.items || []).map((item) => `${item.name} ×${item.quantity}`).join(', ') || 'Tidak ada item'}</Text>
                    <TouchableOpacity onPress={() => setOrderDetailsOrder(order)} accessibilityRole="button" accessibilityLabel={`Lihat detail pesanan ${order.orderNumber || order.id}`}>
                      <Text style={styles.orderDetailsLink}>Lihat detail</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={[styles.tableCellStrong, styles.orderTotalColumn]}>{formatRupiah(order.total || 0)}</Text>
                  <View style={[styles.paymentProofColumn, styles.statusCell]}>
                    {order.hasPaymentProof ? (
                      <TouchableOpacity style={styles.reviewButton} onPress={() => openPaymentReview(order)}>
                        <Text style={styles.reviewButtonText}>
                          {order.paymentStatus === 'Menunggu konfirmasi' ? 'Verifikasi' : 'Lihat bukti'}
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <Text style={styles.mutedSmall}>Belum diunggah</Text>
                    )}
                  </View>
                  <View style={[styles.paymentColumn, styles.statusCell]}>
                    <StatusPill
                      value={order.paymentStatus || 'Menunggu bukti'}
                      tone={order.paymentStatus === 'Lunas' ? 'green' : order.paymentStatus === 'Ditolak' ? 'red' : 'amber'}
                    />
                  </View>
                  <View style={[styles.orderStatusColumn, styles.statusCell]}><StatusPill value={order.status || 'Menunggu'} /></View>
                  <View style={[styles.orderActionsColumn, styles.orderActionStack]}>
                    <TouchableOpacity style={styles.chatAction} onPress={() => { setSelectedOrder(order); setMessages(order.chatMessages || []); setChatError(''); }}>
                      <Ionicons name="chatbubble-ellipses-outline" size={14} color={COLORS.ink} />
                      <Text style={styles.chatActionText}>Chat</Text>
                    </TouchableOpacity>
                    {order.status !== 'Selesai' && order.status !== 'Dibatalkan' && order.paymentStatus === 'Lunas' && (
                      <TouchableOpacity style={styles.completeOrderButton} onPress={() => updateOrder(order, { status: 'Selesai' })} accessibilityRole="button" accessibilityLabel={`Tandai pesanan ${order.orderNumber || order.id} selesai`}>
                        <Ionicons name="checkmark-done" size={12} color="#FFFFFF" />
                        <Text style={styles.completeOrderText}>Selesaikan</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))}
              {filteredOrders.length === 0 && (
                <Text style={styles.emptyText}>
                  {ordersError
                    ? 'Pesanan belum dapat dimuat karena gangguan koneksi ke server. Tekan tombol muat ulang.'
                    : 'Belum ada pesanan untuk ditampilkan.'}
                </Text>
              )}
            </View>
          </ScrollView>
        )}
      </View>
    </View>
  );

  const activeSectionTitle = SECTIONS.find((item) => item.id === activeSection)?.title || 'Panel Admin';

  return (
    <View
      style={styles.root}
      onLayout={(event) => {
        const nextWidth = event.nativeEvent.layout.width;
        setContainerWidth((previousWidth) => previousWidth === nextWidth ? previousWidth : nextWidth);
      }}
    >
      {isDesktop && (
        <View style={styles.sidebar}>
          <View style={styles.brandBlock}>
            <Image source={require('../../../assets/logo.png')} style={styles.logo} resizeMode="contain" />
            <View><Text style={styles.brandTitle}>Kedai Tong</Text><Text style={styles.brandCaption}>ADMIN PANEL</Text></View>
          </View>
          <View style={styles.sidebarDivider} />
          <View style={styles.navigation}>{SECTIONS.map(renderNavItem)}</View>
          <TouchableOpacity style={styles.logoutButton} onPress={logout}>
            <Ionicons name="log-out-outline" size={17} color={COLORS.red} />
            <Text style={styles.logoutText}>Keluar</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.main}>
        {!isDesktop && (
          <View style={styles.mobileBrand}>
            <Image source={require('../../../assets/logo.png')} style={styles.mobileLogo} resizeMode="contain" />
            <View style={styles.mobileBrandText}><Text style={styles.brandTitle}>Kedai Tong Djajakarta</Text><Text style={styles.brandCaption}>ADMIN PANEL</Text></View>
            <TouchableOpacity
              style={styles.mobileMenuToggle}
              onPress={() => setMobileMenuOpen((isOpen) => !isOpen)}
              accessibilityRole="button"
              accessibilityLabel={mobileMenuOpen ? 'Tutup navigasi' : 'Buka navigasi'}
              accessibilityState={{ expanded: mobileMenuOpen }}
            >
              <Ionicons name={mobileMenuOpen ? 'close' : 'menu'} size={21} color={COLORS.red} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.mobileLogout} onPress={logout} accessibilityLabel="Keluar"><Ionicons name="log-out-outline" size={19} color={COLORS.red} /></TouchableOpacity>
          </View>
        )}
        {isDesktop && (
          <View style={styles.topbar}>
            <View style={styles.topbarTitleWrap}>
              <Text style={styles.topbarTitle}>{activeSectionTitle}</Text>
            </View>
          </View>
        )}

        {!isDesktop && mobileMenuOpen && (
          <View style={styles.mobileNavigation}>
            {SECTIONS.map(renderNavItem)}
          </View>
        )}

        <ScrollView style={styles.contentScroll} contentContainerStyle={styles.contentInner} keyboardShouldPersistTaps="handled">
          {activeSection === 'status' && renderStatusPanel()}
          {activeSection === 'menus' && renderMenusPanel()}
          {activeSection === 'orders' && renderOrdersPanel()}
        </ScrollView>
      </View>

      <Modal visible={Boolean(orderDetailsOrder)} transparent animationType="slide" onRequestClose={() => setOrderDetailsOrder(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.orderDetailsModal}>
            <View style={styles.chatHeader}>
              <View style={styles.chatHeaderCopy}>
                <Text style={styles.panelTitle}>Detail Pesanan</Text>
                <Text style={styles.panelSubtitle}>{orderDetailsOrder?.orderNumber || orderDetailsOrder?.id}</Text>
              </View>
              <TouchableOpacity style={styles.iconButton} onPress={() => setOrderDetailsOrder(null)} accessibilityLabel="Tutup detail pesanan">
                <Ionicons name="close" size={19} color={COLORS.muted} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.orderDetailsContent}>
              <View style={styles.orderDetailsInfo}>
                <Text style={styles.tableCellStrong}>{orderDetailsOrder?.customerName || orderDetailsOrder?.userEmail || 'Customer'}</Text>
                <Text style={styles.mutedSmall}>{orderDetailsOrder?.method || 'Ambil di Kedai'}</Text>
                {orderDetailsOrder?.method === 'Diantar' && orderDetailsOrder?.location ? (
                  <Text style={styles.mutedSmall}>Lokasi: {orderDetailsOrder.location}</Text>
                ) : null}
                {orderDetailsOrder?.deliveryNotes ? (
                  <Text style={styles.mutedSmall}>Catatan: {orderDetailsOrder.deliveryNotes}</Text>
                ) : null}
              </View>
              {(orderDetailsOrder?.items || []).map((item, index) => (
                <View key={`${item.id || item.name}-${index}`} style={styles.orderDetailsItem}>
                  <View style={styles.orderDetailsItemCopy}>
                    <Text style={styles.tableCellStrong}>{item.name}</Text>
                    <Text style={styles.mutedSmall}>{item.quantity} × {formatRupiah(item.price || 0)}</Text>
                  </View>
                  <Text style={styles.tableCellStrong}>{formatRupiah(item.subtotal ?? item.price * item.quantity)}</Text>
                </View>
              ))}
              <View style={styles.orderDetailsTotal}>
                <Text style={styles.tableCellStrong}>Total pesanan</Text>
                <Text style={styles.tableCellStrong}>{formatRupiah(orderDetailsOrder?.total || 0)}</Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(paymentReviewOrder)} transparent animationType="slide" onRequestClose={() => setPaymentReviewOrder(null)}>
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView style={styles.paymentReviewModal} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView contentContainerStyle={styles.paymentReviewContent} keyboardShouldPersistTaps="handled">
              <View style={styles.chatHeader}>
                <View style={styles.chatHeaderCopy}>
                  <Text style={styles.panelTitle}>Verifikasi Pembayaran</Text>
                  <Text style={styles.panelSubtitle}>{paymentReviewOrder?.orderNumber} · {formatRupiah(paymentReviewOrder?.total || 0)}</Text>
                </View>
                <TouchableOpacity style={styles.iconButton} onPress={() => setPaymentReviewOrder(null)} accessibilityLabel="Tutup verifikasi">
                  <Ionicons name="close" size={19} color={COLORS.muted} />
                </TouchableOpacity>
              </View>
              {paymentProofLoading ? (
                <View style={styles.proofLoading}><ActivityIndicator color={COLORS.red} /><Text style={styles.mutedSmall}>Memuat bukti pembayaran...</Text></View>
              ) : paymentProofUri ? (
                <Image source={{ uri: paymentProofUri }} style={styles.paymentProofImage} resizeMode="contain" />
              ) : (
                <Text style={styles.errorText}>{paymentReviewError || 'Bukti pembayaran tidak tersedia.'}</Text>
              )}
              <Text style={styles.paymentReviewHint}>Cocokkan merchant, nominal, waktu, dan transaksi di rekening QRIS kedai.</Text>
              {paymentReviewOrder?.paymentStatus === 'Menunggu konfirmasi' ? (
                <>
                  <Text style={styles.fieldLabel}>Alasan penolakan (wajib saat menolak)</Text>
                  <TextInput
                    style={[styles.textInput, styles.multilineInput]}
                    value={rejectionReason}
                    onChangeText={(value) => {
                      setRejectionReason(value);
                      setPaymentReviewError('');
                    }}
                    placeholder="Contoh: Nominal tidak sesuai dengan total pesanan."
                    placeholderTextColor={COLORS.muted}
                    multiline
                    maxLength={500}
                  />
                </>
              ) : null}
              {paymentReviewError ? <Text style={styles.errorText}>{paymentReviewError}</Text> : null}
              {paymentReviewOrder?.paymentStatus === 'Menunggu konfirmasi' ? (
                <View style={styles.paymentDecisionActions}>
                  <TouchableOpacity
                    style={[styles.rejectPaymentButton, (paymentDecisionLoading || paymentProofLoading || !paymentProofUri) && styles.disabledButton]}
                    onPress={() => handlePaymentDecision('reject')}
                    disabled={paymentDecisionLoading || paymentProofLoading || !paymentProofUri}
                  >
                    <Text style={styles.rejectPaymentText}>Tolak</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.approvePaymentButton, (paymentDecisionLoading || paymentProofLoading || !paymentProofUri) && styles.disabledButton]}
                    onPress={() => handlePaymentDecision('approve')}
                    disabled={paymentDecisionLoading || paymentProofLoading || !paymentProofUri}
                  >
                    {paymentDecisionLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.approvePaymentText}>Konfirmasi Pembayaran</Text>}
                  </TouchableOpacity>
                </View>
              ) : null}
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal visible={Boolean(selectedOrder)} transparent animationType="slide" onRequestClose={() => setSelectedOrder(null)}>
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView style={styles.chatModal} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.chatHeader}>
              <View style={styles.chatHeaderIcon}><Ionicons name="storefront-outline" size={19} color={COLORS.red} /></View>
              <View style={styles.chatHeaderCopy}>
                <Text style={styles.panelTitle}>{selectedOrder?.customerName || selectedOrder?.userEmail || 'Customer'}</Text>
                <Text style={styles.panelSubtitle}>{selectedOrder?.orderNumber || selectedOrder?.id}</Text>
              </View>
              <TouchableOpacity style={styles.iconButton} onPress={() => setSelectedOrder(null)} accessibilityLabel="Tutup chat"><Ionicons name="close" size={19} color={COLORS.muted} /></TouchableOpacity>
            </View>
            <ScrollView style={styles.chatMessages} contentContainerStyle={styles.chatMessagesInner}>
              {messages.map((message) => {
                const isSeller = message.sender === 'seller';
                return (
                  <View key={message.id} style={[styles.messageRow, isSeller ? styles.messageRowRight : styles.messageRowLeft]}>
                    <View style={[styles.messageBubble, isSeller ? styles.messageBubbleSeller : styles.messageBubbleCustomer]}>
                      <Text style={[styles.messageSender, isSeller && styles.messageSenderSeller]}>{isSeller ? 'Kedai Tong' : 'Customer'}</Text>
                      <Text style={[styles.messageText, isSeller && styles.messageTextSeller]}>{message.text}</Text>
                      <Text style={[styles.messageTime, isSeller && styles.messageTimeSeller]}>{message.time || ''}</Text>
                    </View>
                  </View>
                );
              })}
              {messages.length === 0 && <Text style={styles.emptyText}>Belum ada pesan di percakapan ini.</Text>}
            </ScrollView>
            {chatError ? <Text style={styles.errorText}>{chatError}</Text> : null}
            <View style={styles.chatComposer}>
              <TextInput style={styles.chatInput} value={chatText} onChangeText={setChatText} placeholder="Tulis pesan untuk customer" placeholderTextColor={COLORS.muted} maxLength={1000} onSubmitEditing={handleSendChat} />
              <TouchableOpacity style={[styles.sendButton, (!chatText.trim() || chatSending) && styles.disabledButton]} onPress={handleSendChat} disabled={!chatText.trim() || chatSending} accessibilityLabel="Kirim pesan">
                {chatSending ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send" size={17} color="#fff" />}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal visible={Boolean(pendingDelete)} transparent animationType="fade" onRequestClose={() => setPendingDelete(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.confirmModal}>
            <Text style={styles.panelTitle}>Hapus menu?</Text>
            <Text style={styles.panelSubtitle}>“{pendingDelete?.name}” akan dihapus dari daftar menu customer.</Text>
            <View style={styles.formActions}>
              <TouchableOpacity style={styles.outlineButton} onPress={() => setPendingDelete(null)}><Text style={styles.outlineButtonText}>Batal</Text></TouchableOpacity>
              <TouchableOpacity style={styles.dangerButton} onPress={confirmDeleteMenu} disabled={saving}><Text style={styles.dangerButtonText}>{saving ? 'Menghapus...' : 'Hapus menu'}</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const StatTile = ({ label, value, detail, icon, tone }) => (
  <View style={styles.statTile}>
    <View style={styles.statLabelRow}><Text style={styles.statLabel}>{label}</Text><Ionicons name={icon} size={17} color={tone === 'green' ? COLORS.green : tone === 'red' ? COLORS.red : COLORS.muted} /></View>
    <Text style={[styles.statValue, tone === 'green' && styles.greenText, tone === 'red' && styles.redText]}>{value}</Text>
    <Text style={styles.statDetail}>{detail}</Text>
  </View>
);

const FormField = ({ label, ...inputProps }) => (
  <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput {...inputProps} style={styles.textInput} placeholderTextColor={COLORS.muted} />
  </View>
);

const SearchField = ({ value, onChangeText, placeholder }) => (
  <View style={styles.searchField}>
    <Ionicons name="search-outline" size={16} color={COLORS.muted} />
    <TextInput style={styles.searchInput} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={COLORS.muted} />
  </View>
);

const StatusPill = ({ value, tone }) => {
  const normalized = String(value).toLowerCase();
  const isGreen = tone === 'green' || ['tersedia', 'lunas', 'selesai'].includes(normalized);
  const isRed = tone === 'red' || ['habis', 'dibatalkan'].includes(normalized);
  return (
    <View style={[styles.statusPill, isGreen ? styles.statusPillGreen : isRed ? styles.statusPillRed : styles.statusPillAmber]}>
      <View style={[styles.statusDot, isGreen ? styles.statusDotGreen : isRed ? styles.statusDotRed : styles.statusDotAmber]} />
      <Text style={[styles.statusPillText, isGreen ? styles.greenText : isRed ? styles.redText : styles.amberText]} numberOfLines={1}>{value}</Text>
    </View>
  );
};

const COLORS = {
  ink: '#292721',
  muted: '#89867E',
  line: '#E8E6DF',
  canvas: '#F7F6F2',
  red: '#B3323E',
  green: '#27784E',
  amber: '#9B6B00',
  yellow: '#F7C928',
};

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: COLORS.canvas },
  sidebar: { width: 220, backgroundColor: '#FFFFFF', borderRightWidth: 1, borderRightColor: COLORS.line, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 14 },
  brandBlock: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 2 },
  logo: { width: 38, height: 38, borderRadius: 19 },
  brandTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  brandCaption: { color: COLORS.muted, fontSize: 9, fontWeight: '700', marginTop: 2 },
  sidebarDivider: { height: 1, backgroundColor: COLORS.line, marginTop: 18, marginBottom: 14 },
  navigation: { gap: 5 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 11, borderRadius: 7 },
  navItemActive: { backgroundColor: '#FFF0F0' },
  navLabel: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  navLabelActive: { color: COLORS.red, fontWeight: '800' },
  logoutButton: { marginTop: 'auto', flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 12, paddingHorizontal: 9 },
  logoutText: { color: COLORS.red, fontSize: 12, fontWeight: '700' },
  main: { flex: 1, minWidth: 0, backgroundColor: COLORS.canvas },
  mobileBrand: { minHeight: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line },
  mobileLogo: { width: 34, height: 34, borderRadius: 17 },
  mobileBrandText: { marginLeft: 9, flex: 1 },
  mobileLogout: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  topbar: { height: 62, paddingHorizontal: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: COLORS.line },
  topbarTitleWrap: { minWidth: 0, flex: 1 },
  topbarTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  mobileNavigation: { paddingHorizontal: 12, paddingVertical: 7, gap: 4, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: COLORS.line },
  mobileMenuToggle: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.line, borderRadius: 7 },
  contentScroll: { flex: 1 },
  contentInner: { paddingHorizontal: 30, paddingTop: 26, paddingBottom: 48, width: '100%', maxWidth: 1120, alignSelf: 'center' },
  pageHeading: { minHeight: 76, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 18 },
  headingTextWrap: { flex: 1 },
  eyebrow: { color: COLORS.red, fontSize: 9, fontWeight: '900', letterSpacing: 1.2, marginBottom: 6 },
  pageTitle: { color: COLORS.ink, fontSize: 25, fontWeight: '500' },
  pageSubtitle: { color: COLORS.muted, fontSize: 11, marginTop: 5 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statTile: { flex: 1, minWidth: 190, minHeight: 110, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D56B73', borderRadius: 9, padding: 14 },
  statLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '700' },
  statValue: { color: COLORS.ink, fontSize: 25, fontWeight: '700', marginTop: 8 },
  statDetail: { color: '#A8A49C', fontSize: 9, marginTop: 3 },
  greenText: { color: COLORS.green },
  redText: { color: COLORS.red },
  amberText: { color: COLORS.amber },
  statusSection: { marginTop: 22, padding: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.line, borderRadius: 8 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  panelTitle: { color: COLORS.ink, fontSize: 15, fontWeight: '700' },
  panelSubtitle: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  categoryRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: 1, borderBottomColor: '#F0EFEA' },
  categoryNameWrap: { width: 110 },
  categoryName: { color: COLORS.ink, fontSize: 11, fontWeight: '700' },
  mutedSmall: { color: COLORS.muted, fontSize: 9, marginTop: 3 },
  categoryTrack: { height: 6, flex: 1, backgroundColor: '#EFEDE7', borderRadius: 4, overflow: 'hidden' },
  categoryFill: { height: '100%', backgroundColor: COLORS.green, borderRadius: 4 },
  categoryCount: { width: 38, textAlign: 'right', color: COLORS.muted, fontSize: 10, fontWeight: '700' },
  primaryButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.yellow, paddingHorizontal: 13, borderRadius: 22 },
  primaryButtonText: { color: COLORS.ink, fontSize: 10, fontWeight: '800' },
  outlineButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.line, borderRadius: 20 },
  outlineButtonText: { color: COLORS.ink, fontSize: 10, fontWeight: '700' },
  formPanel: { padding: 17, marginBottom: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.line, borderRadius: 8 },
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 10, marginTop: 15 },
  field: { width: '48%', minWidth: 220, flexGrow: 1, gap: 5 },
  fieldFull: { width: '100%', gap: 5 },
  fieldLabel: { color: COLORS.ink, fontSize: 10, fontWeight: '700' },
  textInput: { minHeight: 39, borderWidth: 1, borderColor: COLORS.line, borderRadius: 7, paddingHorizontal: 11, paddingVertical: 8, color: COLORS.ink, fontSize: 11, backgroundColor: '#FFFFFF' },
  multilineInput: { minHeight: 64, textAlignVertical: 'top' },
  segmentRow: { flexDirection: 'row', minHeight: 39, padding: 3, borderWidth: 1, borderColor: COLORS.line, borderRadius: 7 },
  segmentButton: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 5 },
  segmentButtonActive: { backgroundColor: '#FFF0F0' },
  segmentText: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  segmentTextActive: { color: COLORS.red, fontWeight: '800' },
  formActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 14 },
  disabledButton: { opacity: 0.6 },
  tablePanel: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.line, borderRadius: 8, overflow: 'hidden' },
  tablePanelHeader: { minHeight: 67, paddingHorizontal: 15, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  searchField: { width: 230, maxWidth: '50%', minHeight: 35, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, borderWidth: 1, borderColor: COLORS.line, borderRadius: 6 },
  searchInput: { flex: 1, minWidth: 0, color: COLORS.ink, fontSize: 10, paddingVertical: 5 },
  menuTable: { width: '100%', minWidth: 760 },
  tableHeaderRow: { height: 34, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, backgroundColor: '#F8F7F4' },
  tableHeading: { color: COLORS.muted, fontSize: 8, fontWeight: '900' },
  menuTableRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: '#F1F0EC' },
  menuColumn: { flex: 1, minWidth: 280 },
  categoryColumn: { width: 110 },
  priceColumn: { width: 110 },
  statusColumn: { width: 125 },
  actionsColumn: { width: 115 },
  menuNameCell: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingRight: 10 },
  menuThumb: { width: 30, height: 34, borderRadius: 5, backgroundColor: '#F5F2EB' },
  menuThumbPlaceholder: { width: 30, height: 34, borderRadius: 5, backgroundColor: '#FFF2E5', alignItems: 'center', justifyContent: 'center' },
  menuName: { color: COLORS.ink, fontSize: 10, fontWeight: '700', flexShrink: 1 },
  tableCell: { color: COLORS.muted, fontSize: 10 },
  tableCellStrong: { color: COLORS.ink, fontSize: 10, fontWeight: '700' },
  statusCell: { alignItems: 'flex-start' },
  statusPill: { minHeight: 23, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, borderRadius: 14 },
  statusPillGreen: { backgroundColor: '#EAF5EE' },
  statusPillRed: { backgroundColor: '#FCEDEE' },
  statusPillAmber: { backgroundColor: '#FFF4D8' },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  statusDotGreen: { backgroundColor: COLORS.green },
  statusDotRed: { backgroundColor: COLORS.red },
  statusDotAmber: { backgroundColor: '#C08A00' },
  statusPillText: { fontSize: 8, fontWeight: '800', flexShrink: 1 },
  actionButtons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  smallAction: { width: 27, height: 27, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.line, borderRadius: 6 },
  deleteAction: { borderColor: '#F0D5D7' },
  orderTable: { width: '100%', minWidth: 920 },
  orderHeaderRow: { height: 38, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, backgroundColor: '#F8F7F4' },
  orderRow: { minHeight: 78, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: '#F1F0EC' },
  orderNoColumn: { width: 80 },
  customerColumn: { width: 120, paddingRight: 8 },
  orderItemsColumn: { flex: 1, minWidth: 155, paddingRight: 8 },
  orderSummaryCell: { justifyContent: 'center', alignItems: 'flex-start', paddingVertical: 8 },
  orderDetailsLink: { color: COLORS.red, fontSize: 9, fontWeight: '800', marginTop: 4 },
  orderTotalColumn: { width: 80 },
  paymentProofColumn: { width: 100, paddingRight: 6 },
  paymentColumn: { width: 120 },
  orderStatusColumn: { width: 105 },
  orderActionsColumn: { width: 140 },
  orderActionStack: { gap: 4, alignItems: 'flex-start', paddingVertical: 5 },
  chatAction: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderWidth: 1, borderColor: COLORS.line, borderRadius: 5 },
  chatActionText: { color: COLORS.ink, fontSize: 9, fontWeight: '700' },
  reviewButton: { paddingHorizontal: 8, paddingVertical: 6, backgroundColor: '#FFF4D8', borderRadius: 5 },
  reviewButtonText: { color: COLORS.amber, fontSize: 8, fontWeight: '800', textAlign: 'center' },
  paymentReviewModal: { width: '100%', maxWidth: 620, maxHeight: '92%', backgroundColor: '#fff', borderRadius: 12, overflow: 'hidden' },
  orderDetailsModal: { width: '100%', maxWidth: 520, maxHeight: '88%', backgroundColor: '#FFFFFF', borderRadius: 10, overflow: 'hidden' },
  orderDetailsContent: { paddingHorizontal: 16, paddingBottom: 16 },
  orderDetailsInfo: { gap: 4, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  orderDetailsItem: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: '#F1F0EC' },
  orderDetailsItemCopy: { flex: 1, gap: 3 },
  orderDetailsTotal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14 },
  paymentReviewContent: { padding: 18 },
  paymentProofImage: { width: '100%', height: 360, marginTop: 12, backgroundColor: COLORS.canvas, borderRadius: 8 },
  proofLoading: { height: 220, alignItems: 'center', justifyContent: 'center', gap: 8 },
  paymentReviewHint: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 10, marginBottom: 14 },
  paymentDecisionActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  rejectPaymentButton: { minHeight: 40, minWidth: 110, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#FCEDEE', borderRadius: 7 },
  rejectPaymentText: { color: COLORS.red, fontSize: 10, fontWeight: '800' },
  approvePaymentButton: { minHeight: 40, minWidth: 180, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, backgroundColor: COLORS.green, borderRadius: 7 },
  approvePaymentText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  completeOrderButton: { minHeight: 27, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, backgroundColor: COLORS.green, borderRadius: 5 },
  completeOrderText: { color: '#FFFFFF', fontSize: 8, fontWeight: '800' },
  emptyText: { color: COLORS.muted, textAlign: 'center', fontSize: 11, padding: 24 },
  loadingBox: { minHeight: 130, alignItems: 'center', justifyContent: 'center', gap: 8 },
  errorText: { color: COLORS.red, fontSize: 10, marginVertical: 8 },
  iconButton: { width: 35, height: 35, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.line, borderRadius: 7 },
  modalBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(27,25,20,0.48)' },
  chatModal: { width: '100%', maxWidth: 520, height: '80%', maxHeight: 680, backgroundColor: '#FFFFFF', borderRadius: 10, overflow: 'hidden' },
  chatHeader: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  chatHeaderIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#FFF0F0' },
  chatHeaderCopy: { flex: 1 },
  chatMessages: { flex: 1, backgroundColor: '#FAF9F6' },
  chatMessagesInner: { padding: 14, gap: 8 },
  messageRow: { flexDirection: 'row', marginBottom: 4 },
  messageRowRight: { justifyContent: 'flex-end' },
  messageRowLeft: { justifyContent: 'flex-start' },
  messageBubble: { maxWidth: '82%', paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10 },
  messageBubbleSeller: { backgroundColor: COLORS.red, borderBottomRightRadius: 2 },
  messageBubbleCustomer: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.line, borderBottomLeftRadius: 2 },
  messageSender: { color: COLORS.red, fontSize: 8, fontWeight: '800', marginBottom: 3 },
  messageSenderSeller: { color: '#FFE2E3' },
  messageText: { color: COLORS.ink, fontSize: 11, lineHeight: 16 },
  messageTextSeller: { color: '#FFFFFF' },
  messageTime: { color: COLORS.muted, fontSize: 8, textAlign: 'right', marginTop: 4 },
  messageTimeSeller: { color: '#F3C9CC' },
  chatComposer: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: COLORS.line },
  chatInput: { flex: 1, minHeight: 40, paddingHorizontal: 10, borderWidth: 1, borderColor: COLORS.line, borderRadius: 7, color: COLORS.ink, fontSize: 11 },
  sendButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: COLORS.red },
  confirmModal: { width: '100%', maxWidth: 370, padding: 18, backgroundColor: '#FFFFFF', borderRadius: 9 },
  dangerButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 18, backgroundColor: COLORS.red },
  dangerButtonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
});

export { AdminDashboardScreen };