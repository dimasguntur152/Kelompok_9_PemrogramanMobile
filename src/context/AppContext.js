import React, { createContext, useContext, useState, useMemo, useEffect, useRef, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { INITIAL_ORDERS, KEDAI_INFO } from '../data/mockData';
import { fetchMenus } from '../services/menuService';
import {
  getActiveSession,
  clearActiveSession,
  authenticateUser,
  registerUser,
} from '../services/authService';
import { fetchProfilePhoto } from '../services/profilePhotoService';
import {
  registerForPushNotifications,
  setupNotificationListeners,
  checkColdStartNotificationResponse,
  updateOrderStatusOnServer,
} from '../services/notificationService';
import { measureAsync } from '../utils/performanceMonitor';
import {
  createCustomerOrder,
  fetchCustomerOrders,
  fetchOrderMessages,
  sendOrderMessage,
} from '../services/orderService';

const AppContext = createContext();

export const AppProvider = ({ children }) => {
  // Authentication & Security State
  // authState: 'CHECKING' | 'AUTHENTICATED' | 'UNAUTHENTICATED'
  const [authState, setAuthState] = useState('CHECKING');
  const [currentUser, setCurrentUser] = useState(null);
  const [profilePhoto, setProfilePhoto] = useState(null);
  const [userProfile, setUserProfile] = useState({ name: '', email: '', photo: null });
  const [isProfileHydrated, setIsProfileHydrated] = useState(false);
  const [sessionClearedMessage, setSessionClearedMessage] = useState(null);

  // Push Notification State (Week 11)
  const [pushToken, setPushToken] = useState(null);
  const [isPushRegistered, setIsPushRegistered] = useState(false);
  const lastHandledNotifIdRef = useRef(null);

  // Navigation State
  const [currentScreen, setCurrentScreen] = useState('login');
  const [activeTab, setActiveTab] = useState('beranda'); // 'beranda' | 'aktivitas' | 'profil'
  const [screenStack, setScreenStack] = useState(['login']);
  const [homeMenuScrollRequested, setHomeMenuScrollRequested] = useState(false);

  // Category Filter State (Active Category for Menu)
  const [selectedCategory, setSelectedCategory] = useState('Semua');

  // Menu State (dari REST API JSON Server)
  // PERTEMUAN 6: Task 1 (API Error), Task 2 (Loading & Retry), Task 3 (Offline)
  const [menuData, setMenuData] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState(null);
  const [menuErrorDetails, setMenuErrorDetails] = useState(null);

  // Cart State: { [productId]: quantity }
  const [cart, setCart] = useState({});

  // Checkout State
  const [deliveryMethod, setDeliveryMethod] = useState(null); // 'diantar' | 'pickup' | null
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  // Orders State
  const [orders, setOrders] = useState(INITIAL_ORDERS);
  const [activeOrderId, setActiveOrderId] = useState('TDJ-001');
  const [orderFinishedReturnTo, setOrderFinishedReturnTo] = useState('beranda');

  // Lifecycle & stability refs untuk mencegah memory leak dan stale-closure re-renders
  const isMountedRef = useRef(true);
  const authStateRef = useRef(authState);
  const currentUserRef = useRef(currentUser);
  const ordersRef = useRef(orders);
  const menuRequestIdRef = useRef(0);
  const profilePhotoAbortRef = useRef(null);
  const profilePhotoRequestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (profilePhotoAbortRef.current) {
        profilePhotoAbortRef.current.abort();
        profilePhotoAbortRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    authStateRef.current = authState;
    currentUserRef.current = currentUser;
    ordersRef.current = orders;
  }, [authState, currentUser, orders]);

  useEffect(() => {
    if (!isProfileHydrated) return;

    AsyncStorage.setItem('kedai:userProfile', JSON.stringify(userProfile)).catch((error) => {
      console.warn('Gagal menyimpan profil:', error);
    });
  }, [isProfileHydrated, userProfile]);

  const syncUserProfile = useCallback((user) => {
    if (!user) {
      setUserProfile({ name: '', email: '', photo: null });
      return;
    }

    setUserProfile((previous) => {
      const isSameUser = previous.email?.toLowerCase() === user.email?.toLowerCase();
      return {
        name: isSameUser && previous.name ? previous.name : user.name || '',
        email: user.email || '',
        photo: isSameUser ? previous.photo : null,
      };
    });
  }, []);

  const loadCustomerOrders = useCallback(async () => {
    try {
      const customerOrders = await fetchCustomerOrders();
      if (!isMountedRef.current) return customerOrders;
      setOrders(customerOrders);
      if (customerOrders.length > 0) {
        setActiveOrderId(customerOrders[0].id);
      }
      return customerOrders;
    } catch (_error) {
      return null;
    }
  }, []);

  const refreshCustomerOrders = useCallback(async () => {
    const customerOrders = await fetchCustomerOrders();
    if (isMountedRef.current) setOrders(customerOrders);
    return customerOrders;
  }, []);

  const syncCustomerOrder = useCallback((order) => {
    setOrders((previous) => {
      const alreadyExists = previous.some((item) => item.id === order.id);
      return alreadyExists
        ? previous.map((item) => item.id === order.id ? order : item)
        : [order, ...previous];
    });
    setActiveOrderId(order.id);
  }, []);

  const updateName = useCallback((name) => {
    const normalizedName = name.trim();
    if (!normalizedName) return false;

    setUserProfile((previous) =>
      previous.name === normalizedName ? previous : { ...previous, name: normalizedName }
    );
    setCurrentUser((previous) =>
      previous && previous.name !== normalizedName
        ? { ...previous, name: normalizedName }
        : previous
    );
    return true;
  }, []);

  // Memuat foto profil aktif dari endpoint MySQL (GET /profile/photo)
  const loadProfilePhoto = useCallback(async () => {
    if (profilePhotoAbortRef.current) {
      profilePhotoAbortRef.current.abort();
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    profilePhotoAbortRef.current = controller;
    const requestId = ++profilePhotoRequestIdRef.current;

    try {
      const res = await fetchProfilePhoto(controller ? { signal: controller.signal } : {});
      if (
        !isMountedRef.current ||
        requestId !== profilePhotoRequestIdRef.current ||
        authStateRef.current === 'UNAUTHENTICATED' ||
        res?.aborted
      ) {
        return;
      }

      if (res && res.success && res.uri) {
        setProfilePhoto((prev) => (prev === res.uri ? prev : res.uri));
        setUserProfile((previous) =>
          previous.photo === res.uri ? previous : { ...previous, photo: res.uri }
        );
      } else {
        setProfilePhoto((prev) => (prev === null ? prev : null));
        setUserProfile((previous) =>
          previous.photo === null ? previous : { ...previous, photo: null }
        );
      }
    } catch {
      if (!isMountedRef.current || requestId !== profilePhotoRequestIdRef.current) {
        return;
      }
      setProfilePhoto((prev) => (prev === null ? prev : null));
      setUserProfile((previous) =>
        previous.photo === null ? previous : { ...previous, photo: null }
      );
    } finally {
      if (profilePhotoAbortRef.current === controller) {
        profilePhotoAbortRef.current = null;
      }
    }
  }, []);

  // Task 01: Registrasi perangkat untuk Push Notification
  const registerDevicePushToken = useCallback(async (userToRegister = null) => {
    try {
      const targetUser = userToRegister || currentUserRef.current;
      const result = await registerForPushNotifications(targetUser);
      if (!isMountedRef.current || authStateRef.current === 'UNAUTHENTICATED') {
        return result;
      }
      if (!result.success) {
        console.warn('[PushNotification] Registrasi perangkat gagal:', result.error);
        return result;
      }
      if (result.success && result.pushToken) {
        setPushToken(result.pushToken);
        setIsPushRegistered(true);
      }
      return result;
    } catch (err) {
      console.warn('[PushNotification] Registrasi perangkat gagal:', err.message);
      return { success: false, error: err.message };
    }
  }, []);

  // Verify and restore session from Secure Storage on app start/reload
  useEffect(() => {
    let isMounted = true;
    const initializeSession = async () => {
      try {
        const [storedProfile, session] = await Promise.all([
          AsyncStorage.getItem('kedai:userProfile'),
          getActiveSession(),
        ]);
        if (!isMounted) return;

        if (storedProfile) {
          try {
            const parsedProfile = JSON.parse(storedProfile);
            setUserProfile({
              name: typeof parsedProfile.name === 'string' ? parsedProfile.name : '',
              email: typeof parsedProfile.email === 'string' ? parsedProfile.email : '',
              photo: typeof parsedProfile.photo === 'string' ? parsedProfile.photo : null,
            });
          } catch (error) {
            console.warn('Gagal memuat profil tersimpan:', error);
          }
        }
        setIsProfileHydrated(true);

        if (session && session.user && session.token) {
          authStateRef.current = 'AUTHENTICATED';
          setAuthState('AUTHENTICATED');
          setCurrentUser(session.user);
          syncUserProfile(session.user);
          const isAdmin = session.user.role === 'admin';
          registerDevicePushToken(session.user).catch((error) => {
            console.warn('[PushNotification] Registrasi perangkat gagal:', error.message);
          });
          if (!isAdmin) {
            loadProfilePhoto().catch(() => {});
            loadCustomerOrders().catch(() => {});
          }
          const landingScreen = isAdmin ? 'admin_dashboard' : 'beranda';
          setCurrentScreen(landingScreen);
          setActiveTab('beranda');
          setScreenStack([landingScreen]);
        } else {
          authStateRef.current = 'UNAUTHENTICATED';
          setAuthState('UNAUTHENTICATED');
          setCurrentUser(null);
          setCurrentScreen('login');
          setScreenStack(['login']);
        }
      } catch (_error) {
        if (!isMounted) return;
        setIsProfileHydrated(true);
        authStateRef.current = 'UNAUTHENTICATED';
        setAuthState('UNAUTHENTICATED');
        setCurrentUser(null);
        setCurrentScreen('login');
        setScreenStack(['login']);
      }
    };

    initializeSession();
    return () => {
      isMounted = false;
    };
  }, [loadCustomerOrders, loadProfilePhoto, registerDevicePushToken, syncUserProfile]);

  // -----------------------------------------------------------------------
  // PERTEMUAN 6: TASK 1 (API ERROR), TASK 2 (LOADING/RETRY), TASK 3 (OFFLINE)
  // Alur: REQUEST -> LOADING -> SUCCESS / ERROR -> RETRY (Coba Lagi)
  // -----------------------------------------------------------------------
  const fetchMenuData = useCallback(async (requestId, options = {}) => {
    try {
      // 2. Kirim request API ke /menus
      const result = await measureAsync('API:fetchMenus', () => fetchMenus(options));
      if (!isMountedRef.current || requestId !== menuRequestIdRef.current) return;

      // 3. Jika HTTP 2xx: parsing JSON, mapping berhasil, simpan & tampilkan data menu
      if (result.data !== null && !result.error) {
        setMenuData(result.data);
        setMenuError(null);
        setMenuErrorDetails(null);
      } else {
        // 4. Jika response 4xx, 5xx, atau network/offline error:
        // ATURAN: "Data tidak boleh ditampilkan ketika request gagal."
        setMenuData([]);
        setMenuError(result.error || 'Terjadi kesalahan saat memuat menu. Silakan coba lagi.');
        setMenuErrorDetails({
          status: result.status,
          errorType: result.errorType,
          isOffline: result.isOffline || false,
        });
      }
    } catch (_err) {
      if (!isMountedRef.current || requestId !== menuRequestIdRef.current) return;
      // Tangani exception tak terduga agar aplikasi tidak crash
      setMenuData([]);
      setMenuError('Terjadi kesalahan saat memuat menu. Silakan coba lagi.');
      setMenuErrorDetails({
        status: null,
        errorType: 'UNKNOWN',
        isOffline: false,
      });
    } finally {
      // 5. Matikan loading indicator setelah proses selesai
      if (isMountedRef.current && requestId === menuRequestIdRef.current) {
        setMenuLoading(false);
      }
    }
  }, []);

  const loadMenus = useCallback(async (options = {}) => {
    const requestId = ++menuRequestIdRef.current;
    setMenuLoading(true);
    setMenuError(null);
    setMenuErrorDetails(null);
    await fetchMenuData(requestId, options);
  }, [fetchMenuData]);

  useEffect(() => {
    const requestId = ++menuRequestIdRef.current;
    fetchMenuData(requestId);
  }, [fetchMenuData]);

  const clearHomeMenuScrollRequest = useCallback(() => {
    setHomeMenuScrollRequested(false);
  }, []);

  // Navigation helpers with Security Guards
  const navigateTo = useCallback((screen, params = {}) => {
    if (params.orderId) {
      setActiveOrderId(params.orderId);
    }
    if (params.category) {
      setSelectedCategory(params.category);
    }
    if (screen !== 'beranda') {
      setHomeMenuScrollRequested(false);
    }

    const currentAuth = authStateRef.current;
    const isAdmin = currentUserRef.current?.role === 'admin';
    const adminScreens = ['admin_dashboard'];

    // Security Guard: unauthenticated users cannot access main application screens
    if (currentAuth !== 'AUTHENTICATED' && !['login', 'register'].includes(screen)) {
      setHomeMenuScrollRequested(false);
      setCurrentScreen('login');
      setScreenStack(['login']);
      return;
    }

    if (screen === 'admin_dashboard' && !isAdmin) {
      setHomeMenuScrollRequested(false);
      setCurrentScreen('beranda');
      setActiveTab('beranda');
      setScreenStack(['beranda']);
      return;
    }

    if (isAdmin && !adminScreens.includes(screen) && !['login', 'register'].includes(screen)) {
      setHomeMenuScrollRequested(false);
      setCurrentScreen('admin_dashboard');
      setScreenStack(['admin_dashboard']);
      return;
    }

    // Security Guard: authenticated users should not return to auth screens
    if (currentAuth === 'AUTHENTICATED' && ['login', 'register'].includes(screen)) {
      const landingScreen = isAdmin ? 'admin_dashboard' : 'beranda';
      setCurrentScreen(landingScreen);
      setActiveTab('beranda');
      setScreenStack([landingScreen]);
      return;
    }

    setHomeMenuScrollRequested(
      screen === 'beranda' && params.scrollToMenu === true
    );

    if (['beranda', 'aktivitas', 'profil'].includes(screen)) {
      setActiveTab(screen);
      setScreenStack([screen]);
    } else {
      setScreenStack((prev) => [...prev, screen]);
    }
    setCurrentScreen(screen);
  }, []);

  // Task 03: Penanganan Respons dan Deep Linking Payload
  const handleNotificationNavigation = useCallback((payload = {}) => {
    if (!payload || typeof payload !== 'object') return;

    const targetScreen = payload.screen || 'beranda';

    switch (targetScreen) {
      case 'menu':
        navigateTo('menu', { category: payload.category || 'Semua' });
        break;
      case 'order_detail':
      case 'order_track':
      case 'order_chat':
      case 'order_finished':
        if (payload.orderId) {
          setActiveOrderId(payload.orderId);
        }
        // Navigasi ketika notifikasi ditekan (Task 03):
        // 1. Aplikasi membuka halaman Aktivitas / riwayat pemesanan sebagai konteks dasar
        // 2. Arahkan customer langsung ke halaman Detail Pesanan sesuai orderId nyata
        setOrderFinishedReturnTo('aktivitas');
        setActiveTab('aktivitas');
        setScreenStack(['aktivitas', 'order_detail']);
        setCurrentScreen('order_detail');
        break;
      case 'cart':
        navigateTo('cart');
        break;
      case 'aktivitas':
        setActiveTab('aktivitas');
        setScreenStack(['aktivitas']);
        setCurrentScreen('aktivitas');
        break;
      case 'lokasi_kedai':
        navigateTo('lokasi_kedai');
        break;
      case 'profil':
        navigateTo('profil');
        break;
      case 'notifikasi':
        setActiveTab('aktivitas');
        setScreenStack(['aktivitas']);
        setCurrentScreen('aktivitas');
        break;
      default:
        navigateTo('beranda');
        break;
    }
  }, [navigateTo]);

  // Listener Notifikasi (Foreground, Background, dan Tap Response)
  // Didaftarkan sekali saat mount agar subscription native tidak berulang saat authState berubah
  useEffect(() => {
    let isActive = true;
    const cleanup = setupNotificationListeners(
      null,
      (response) => {
        if (!isActive) return;
        const data = response?.notification?.request?.content?.data || {};
        handleNotificationNavigation(data);
      }
    );

    // Periksa Cold-Start (aplikasi dibuka dari penekanan notifikasi saat sebelumnya ditutup)
    checkColdStartNotificationResponse().then((lastResponse) => {
      if (!isActive) return;
      if (lastResponse && lastResponse.notification) {
        const notifId = lastResponse.notification.request.identifier;
        if (lastHandledNotifIdRef.current !== notifId) {
          lastHandledNotifIdRef.current = notifId;
          const data = lastResponse.notification.request.content.data || {};
          handleNotificationNavigation(data);
        }
      }
    });

    return () => {
      isActive = false;
      if (cleanup) cleanup();
    };
  }, [handleNotificationNavigation]);

  const goBack = useCallback(() => {
    setHomeMenuScrollRequested(false);

    // If not authenticated, navigation history is strictly confined to login/register
    if (authStateRef.current !== 'AUTHENTICATED') {
      setCurrentScreen('login');
      setScreenStack(['login']);
      return;
    }

    if (screenStack.length > 1) {
      const nextStack = [...screenStack];
      nextStack.pop();
      const prevScreen = nextStack[nextStack.length - 1];

      // Prevent navigating back to login/register while authenticated
      if (['login', 'register'].includes(prevScreen)) {
        setCurrentScreen('beranda');
        setActiveTab('beranda');
        setScreenStack(['beranda']);
        return;
      }

      setScreenStack(nextStack);
      setCurrentScreen(prevScreen);
      if (['beranda', 'aktivitas', 'profil'].includes(prevScreen)) {
        setActiveTab(prevScreen);
      }
    } else {
      const landingScreen = currentUserRef.current?.role === 'admin' ? 'admin_dashboard' : 'beranda';
      setCurrentScreen(landingScreen);
      setActiveTab('beranda');
      setScreenStack([landingScreen]);
    }
  }, [screenStack]);

  // Switch tab directly (only accessible when authenticated)
  const switchTab = useCallback((tabName) => {
    setHomeMenuScrollRequested(false);

    if (authStateRef.current !== 'AUTHENTICATED') {
      setCurrentScreen('login');
      setScreenStack(['login']);
      return;
    }
    if (currentUserRef.current?.role === 'admin') {
      setCurrentScreen('admin_dashboard');
      setScreenStack(['admin_dashboard']);
      return;
    }
    setActiveTab(tabName);
    setCurrentScreen(tabName);
    setScreenStack([tabName]);
  }, []);

  // Authentication Actions
  const login = useCallback(async (identifier, password) => {
    const result = await authenticateUser(identifier, password);
    if (!isMountedRef.current) {
      return result;
    }
    if (result.success) {
      authStateRef.current = 'AUTHENTICATED';
      setAuthState('AUTHENTICATED');
      setCurrentUser(result.session.user);
      syncUserProfile(result.session.user);
      const isAdmin = result.session.user.role === 'admin';
      registerDevicePushToken(result.session.user).catch((error) => {
        console.warn('[PushNotification] Registrasi perangkat gagal:', error.message);
      });
      if (!isAdmin) {
        loadProfilePhoto().catch(() => {});
        loadCustomerOrders().catch(() => {});
      }
      setSessionClearedMessage(null);
      const landingScreen = isAdmin ? 'admin_dashboard' : 'beranda';
      setCurrentScreen(landingScreen);
      setActiveTab('beranda');
      setScreenStack([landingScreen]);
      return { success: true };
    }
    return { success: false, error: result.error };
  }, [loadCustomerOrders, loadProfilePhoto, registerDevicePushToken, syncUserProfile]);

  const register = useCallback(async (userData) => {
    return await registerUser(userData);
  }, []);

  const logout = useCallback(async () => {
    if (profilePhotoAbortRef.current) {
      profilePhotoAbortRef.current.abort();
      profilePhotoAbortRef.current = null;
    }
    profilePhotoRequestIdRef.current += 1;

    await clearActiveSession();
    if (!isMountedRef.current) return true;

    authStateRef.current = 'UNAUTHENTICATED';
    setAuthState('UNAUTHENTICATED');
    setCurrentUser(null);
    setProfilePhoto(null);
    // Kosongkan foto base64 dari memori & AsyncStorage saat logout sambil menjaga nama/email terakhir
    setUserProfile((previous) =>
      previous.photo === null ? previous : { ...previous, photo: null }
    );
    setPushToken(null);
    setIsPushRegistered(false);
    setSessionClearedMessage(
      'SESSION CLEARED: Sesi Anda telah dihapus secara aman dari Secure Storage.'
    );
    setCurrentScreen('login');
    setScreenStack(['login']);
    setActiveTab('beranda');
    return true;
  }, []);

  const dismissSessionClearedMessage = useCallback(() => {
    setSessionClearedMessage(null);
  }, []);

  // Indeks Map menu berdasarkan ID untuk lookup O(1) saat operasi cart & perhitungan item
  const menuByIdMap = useMemo(() => {
    const map = new Map();
    for (let i = 0; i < menuData.length; i++) {
      map.set(menuData[i].id, menuData[i]);
    }
    return map;
  }, [menuData]);

  // Cart Operations
  const addToCart = useCallback((productId) => {
    // Cari item di menuData (dari API) dengan lookup O(1). Fallback ke available=true jika item tidak ditemukan
    const item = menuByIdMap.get(productId);
    if (item && !item.available) return;

    setCart((prev) => ({
      ...prev,
      [productId]: (prev[productId] || 0) + 1,
    }));
  }, [menuByIdMap]);

  const removeFromCart = useCallback((productId) => {
    setCart((prev) => {
      const currentQty = prev[productId] || 0;
      if (currentQty <= 0) return prev;
      if (currentQty === 1) {
        const next = { ...prev };
        delete next[productId];
        return next;
      }
      return {
        ...prev,
        [productId]: currentQty - 1,
      };
    });
  }, []);

  const clearCart = useCallback(() => {
    setCart((prev) => (Object.keys(prev).length === 0 ? prev : {}));
  }, []);

  // Computed Cart Items — gunakan menuByIdMap untuk menghindari O(N*M) lookup
  const cartItems = useMemo(() => {
    return Object.keys(cart).map((id) => {
      const product = menuByIdMap.get(id);
      const qty = cart[id];
      return {
        ...product,
        quantity: qty,
        subtotal: (product?.price || 0) * qty,
      };
    });
  }, [cart, menuByIdMap]);

  const cartTotalCount = useMemo(() => {
    return Object.values(cart).reduce((sum, qty) => sum + qty, 0);
  }, [cart]);

  const cartSubtotal = useMemo(() => {
    return cartItems.reduce((sum, item) => sum + item.subtotal, 0);
  }, [cartItems]);

  const currentDeliveryFee = useMemo(() => {
    if (deliveryMethod === 'diantar') {
      return KEDAI_INFO.defaultDeliveryFee;
    }
    return 0; // Pickup is Rp0
  }, [deliveryMethod]);

  const cartGrandTotal = useMemo(() => {
    return cartSubtotal + currentDeliveryFee;
  }, [cartSubtotal, currentDeliveryFee]);

  // Active Order getter
  const activeOrder = useMemo(() => {
    return orders.find((o) => o.id === activeOrderId) || orders[0];
  }, [orders, activeOrderId]);

  // Create New Order after payment confirmation
  const createOrder = useCallback(async (proofUri, requestId) => {
    const newOrder = await createCustomerOrder({
      requestId,
      method: deliveryMethod === 'diantar' ? 'Diantar' : 'Ambil di Kedai',
      location: deliveryMethod === 'diantar' ? deliveryLocation.trim() : '',
      deliveryNotes: deliveryNotes.trim(),
      items: cartItems.map((item) => ({ id: item.id, quantity: item.quantity })),
    }, proofUri);
    setOrders((prev) => [newOrder, ...prev]);
    setActiveOrderId(newOrder.id);
    setOrderFinishedReturnTo('beranda');
    clearCart();
    return newOrder;
  }, [
    deliveryMethod,
    deliveryLocation,
    deliveryNotes,
    cartItems,
    clearCart,
  ]);

  // Status simulation:
  // For Delivery: Menunggu -> Diproses -> Sedang Diantar -> Selesai
  // For Pickup: Menunggu -> Diproses -> Siap Diambil -> Selesai
  const getNextStatus = (currentStatus, method) => {
    const isDelivery = method === 'Diantar';
    if (isDelivery) {
      if (currentStatus === 'Menunggu') return 'Diproses';
      if (currentStatus === 'Diproses') return 'Sedang Diantar';
      if (currentStatus === 'Sedang Diantar') return 'Selesai';
      return 'Selesai';
    } else {
      if (currentStatus === 'Menunggu') return 'Diproses';
      if (currentStatus === 'Diproses') return 'Siap Diambil';
      if (currentStatus === 'Siap Diambil') return 'Selesai';
      return 'Selesai';
    }
  };

  const advanceOrderStatus = useCallback((orderId) => {
    setOrders((prev) =>
      prev.map((ord) => {
        if (ord.id === orderId) {
          const nextStatus = getNextStatus(ord.status, ord.method);

          // Pemicu otomatis push notification: HANYA saat status berubah menjadi 'Selesai'
          if (nextStatus === 'Selesai' && ord.status !== 'Selesai') {
            updateOrderStatusOnServer(orderId, 'Selesai', {
              ...ord,
              status: 'Selesai',
              userId: ord.userId || currentUserRef.current?.id || null,
            }).catch(() => {});
          }

          return {
            ...ord,
            status: nextStatus,
          };
        }
        return ord;
      })
    );
  }, []);

  const setOrderStatusDirect = useCallback(async (orderId, newStatus) => {
    if (!orderId) return;
    const existingOrder = ordersRef.current.find((o) => o.id === orderId) || null;
    const updatedOrder = existingOrder ? { ...existingOrder, status: newStatus } : null;

    setOrders((prev) =>
      prev.map((ord) => (ord.id === orderId ? { ...ord, status: newStatus } : ord))
    );

    // Pemicu otomatis push notification: HANYA saat status berubah menjadi 'Selesai'
    if (newStatus === 'Selesai') {
      try {
        const orderToSync = updatedOrder || ordersRef.current[0];
        await updateOrderStatusOnServer(orderId, 'Selesai', {
          ...orderToSync,
          status: 'Selesai',
          userId: orderToSync?.userId || currentUserRef.current?.id || null,
        });
      } catch (_err) {
        // Handled gracefully
      }
    }
  }, []);

  // Chat message sending
  const loadOrderMessages = useCallback(async (orderId) => {
    const messages = await fetchOrderMessages(orderId);
    setOrders((prev) => prev.map((order) =>
      order.id === orderId ? { ...order, chatMessages: messages } : order
    ));
    return messages;
  }, []);

  const sendChatMessage = useCallback(async (orderId, messageText) => {
    if (!messageText || !messageText.trim()) return null;
    const newMsg = await sendOrderMessage(orderId, messageText.trim());
    setOrders((prev) =>
      prev.map((ord) => {
        if (ord.id === orderId) {
          return {
            ...ord,
            chatMessages: [...(ord.chatMessages || []), newMsg],
          };
        }
        return ord;
      })
    );
    return newMsg;
  }, []);

  const contextValue = useMemo(
    () => ({
      currentScreen,
      activeTab,
      navigateTo,
      goBack,
      switchTab,
      homeMenuScrollRequested,
      clearHomeMenuScrollRequest,
      // Menu state dari REST API
      menuData,
      menuLoading,
      menuError,
      menuErrorDetails,
      loadMenus,
      cart,
      cartItems,
      cartTotalCount,
      cartSubtotal,
      currentDeliveryFee,
      cartGrandTotal,
      addToCart,
      removeFromCart,
      clearCart,
      deliveryMethod,
      setDeliveryMethod,
      deliveryLocation,
      setDeliveryLocation,
      deliveryNotes,
      setDeliveryNotes,
      orders,
      activeOrderId,
      orderFinishedReturnTo,
      setOrderFinishedReturnTo,
      setActiveOrderId,
      activeOrder,
      createOrder,
      advanceOrderStatus,
      setOrderStatusDirect,
      sendChatMessage,
      loadOrderMessages,
      refreshCustomerOrders,
      syncCustomerOrder,
      selectedCategory,
      setSelectedCategory,
      // Auth & Security state & methods
      authState,
      currentUser,
      userProfile,
      updateName,
      profilePhoto,
      setProfilePhoto,
      loadProfilePhoto,
      sessionClearedMessage,
      dismissSessionClearedMessage,
      login,
      register,
      logout,
      // Push Notification state & methods (Week 11)
      pushToken,
      isPushRegistered,
      registerDevicePushToken,
      handleNotificationNavigation,
    }),
    [
      currentScreen,
      activeTab,
      navigateTo,
      goBack,
      switchTab,
      homeMenuScrollRequested,
      clearHomeMenuScrollRequest,
      menuData,
      menuLoading,
      menuError,
      menuErrorDetails,
      loadMenus,
      cart,
      cartItems,
      cartTotalCount,
      cartSubtotal,
      currentDeliveryFee,
      cartGrandTotal,
      addToCart,
      removeFromCart,
      clearCart,
      deliveryMethod,
      deliveryLocation,
      deliveryNotes,
      orders,
      activeOrderId,
      orderFinishedReturnTo,
      activeOrder,
      createOrder,
      advanceOrderStatus,
      setOrderStatusDirect,
      sendChatMessage,
      loadOrderMessages,
      refreshCustomerOrders,
      syncCustomerOrder,
      selectedCategory,
      authState,
      currentUser,
      userProfile,
      updateName,
      profilePhoto,
      loadProfilePhoto,
      sessionClearedMessage,
      dismissSessionClearedMessage,
      login,
      register,
      logout,
      pushToken,
      isPushRegistered,
      registerDevicePushToken,
      handleNotificationNavigation,
    ]
  );

  return <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>;
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
