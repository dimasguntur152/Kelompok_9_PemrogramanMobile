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
  const [latestInAppNotification, setLatestInAppNotification] = useState(null);
  const lastHandledNotifIdRef = useRef(null);

  // Navigation State
  const [currentScreen, setCurrentScreen] = useState('login');
  const [activeTab, setActiveTab] = useState('beranda'); // 'beranda' | 'aktivitas' | 'profil'
  const [screenStack, setScreenStack] = useState(['login']);

  // Category Filter State (Active Category for Menu)
  const [selectedCategory, setSelectedCategory] = useState('Semua');

  // Menu State (dari REST API JSON Server)
  // PERTEMUAN 6: Task 1 (API Error), Task 2 (Loading & Retry), Task 3 (Offline)
  const [menuData, setMenuData] = useState([]);
  const [menuLoading, setMenuLoading] = useState(false);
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

  useEffect(() => {
    if (!isProfileHydrated) return;

    AsyncStorage.setItem('kedai:userProfile', JSON.stringify(userProfile)).catch((error) => {
      console.warn('Gagal menyimpan profil:', error);
    });
  }, [isProfileHydrated, userProfile]);

  const syncUserProfile = (user) => {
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
  };

  const updateName = (name) => {
    const normalizedName = name.trim();
    if (!normalizedName) return false;

    setUserProfile((previous) => ({ ...previous, name: normalizedName }));
    setCurrentUser((previous) => previous ? { ...previous, name: normalizedName } : previous);
    return true;
  };

  // Memuat foto profil aktif dari endpoint MySQL (GET /profile/photo)
  const loadProfilePhoto = async () => {
    try {
      const res = await fetchProfilePhoto();
      if (res && res.success && res.uri) {
        setProfilePhoto(res.uri);
        setUserProfile((previous) => ({ ...previous, photo: res.uri }));
      } else {
        setProfilePhoto(null);
        setUserProfile((previous) => ({ ...previous, photo: null }));
      }
    } catch {
      setProfilePhoto(null);
      setUserProfile((previous) => ({ ...previous, photo: null }));
    }
  };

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
          setAuthState('AUTHENTICATED');
          setCurrentUser(session.user);
          syncUserProfile(session.user);
          loadProfilePhoto().catch(() => {});
          registerDevicePushToken(session.user).catch(() => {});
          setCurrentScreen('beranda');
          setActiveTab('beranda');
          setScreenStack(['beranda']);
        } else {
          setAuthState('UNAUTHENTICATED');
          setCurrentUser(null);
          setCurrentScreen('login');
          setScreenStack(['login']);
        }
      } catch (error) {
        if (!isMounted) return;
        setIsProfileHydrated(true);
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
  }, []);

  // -----------------------------------------------------------------------
  // PERTEMUAN 6: TASK 1 (API ERROR), TASK 2 (LOADING/RETRY), TASK 3 (OFFLINE)
  // Alur: REQUEST -> LOADING -> SUCCESS / ERROR -> RETRY (Coba Lagi)
  // -----------------------------------------------------------------------
  const loadMenus = async (options = {}) => {
    // 1. Sebelum request: siapkan state dengan benar (reset error, nyalakan loading)
    setMenuLoading(true);
    setMenuError(null);
    setMenuErrorDetails(null);

    try {
      // 2. Kirim request API ke /menus
      const result = await fetchMenus(options);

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
    } catch (err) {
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
      setMenuLoading(false);
    }
  };

  useEffect(() => {
    loadMenus();
  }, []);

  // Navigation helpers with Security Guards
  const navigateTo = useCallback((screen, params = {}) => {
    if (params.orderId) {
      setActiveOrderId(params.orderId);
    }
    if (params.category) {
      setSelectedCategory(params.category);
    }

    // Security Guard: unauthenticated users cannot access main application screens
    if (authState !== 'AUTHENTICATED' && !['login', 'register'].includes(screen)) {
      setCurrentScreen('login');
      setScreenStack(['login']);
      return;
    }

    // Security Guard: authenticated users should not return to auth screens
    if (authState === 'AUTHENTICATED' && ['login', 'register'].includes(screen)) {
      setCurrentScreen('beranda');
      setActiveTab('beranda');
      setScreenStack(['beranda']);
      return;
    }

    if (['beranda', 'aktivitas', 'profil'].includes(screen)) {
      setActiveTab(screen);
      setScreenStack([screen]);
    } else {
      setScreenStack((prev) => [...prev, screen]);
    }
    setCurrentScreen(screen);
  }, [authState]);

  // Task 01: Registrasi perangkat untuk Push Notification
  const registerDevicePushToken = useCallback(async (userToRegister = null) => {
    try {
      const targetUser = userToRegister || currentUser;
      const result = await registerForPushNotifications(targetUser);
      if (result.success && result.pushToken) {
        setPushToken(result.pushToken);
        setIsPushRegistered(true);
      }
      return result;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }, [currentUser]);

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
  useEffect(() => {
    const cleanup = setupNotificationListeners(
      (notification) => {
        setLatestInAppNotification({
          title: notification?.request?.content?.title,
          body: notification?.request?.content?.body,
          data: notification?.request?.content?.data,
          receivedAt: new Date().toISOString(),
        });
      },
      (response) => {
        const data = response?.notification?.request?.content?.data || {};
        handleNotificationNavigation(data);
      }
    );

    // Periksa Cold-Start (aplikasi dibuka dari penekanan notifikasi saat sebelumnya ditutup)
    checkColdStartNotificationResponse().then((lastResponse) => {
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
      if (cleanup) cleanup();
    };
  }, [handleNotificationNavigation]);

  const goBack = () => {
    // If not authenticated, navigation history is strictly confined to login/register
    if (authState !== 'AUTHENTICATED') {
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
      setCurrentScreen('beranda');
      setActiveTab('beranda');
      setScreenStack(['beranda']);
    }
  };

  // Switch tab directly (only accessible when authenticated)
  const switchTab = (tabName) => {
    if (authState !== 'AUTHENTICATED') {
      setCurrentScreen('login');
      setScreenStack(['login']);
      return;
    }
    setActiveTab(tabName);
    setCurrentScreen(tabName);
    setScreenStack([tabName]);
  };

  // Authentication Actions
  const login = async (identifier, password) => {
    const result = await authenticateUser(identifier, password);
    if (result.success) {
      setAuthState('AUTHENTICATED');
      setCurrentUser(result.session.user);
      syncUserProfile(result.session.user);
      loadProfilePhoto().catch(() => {});
      registerDevicePushToken(result.session.user).catch(() => {});
      setSessionClearedMessage(null);
      setCurrentScreen('beranda');
      setActiveTab('beranda');
      setScreenStack(['beranda']);
      return { success: true };
    }
    return { success: false, error: result.error };
  };

  const register = async (userData) => {
    return await registerUser(userData);
  };

  const logout = async () => {
    await clearActiveSession();
    setAuthState('UNAUTHENTICATED');
    setCurrentUser(null);
    setProfilePhoto(null);
    setPushToken(null);
    setIsPushRegistered(false);
    setSessionClearedMessage(
      'SESSION CLEARED: Sesi Anda telah dihapus secara aman dari Secure Storage.'
    );
    setCurrentScreen('login');
    setScreenStack(['login']);
    setActiveTab('beranda');
    return true;
  };

  const dismissSessionClearedMessage = () => {
    setSessionClearedMessage(null);
  };

  const dismissInAppNotification = () => {
    setLatestInAppNotification(null);
  };

  // Cart Operations
  const addToCart = (productId) => {
    // Cari item di menuData (dari API). Fallback ke available=true jika item tidak ditemukan
    const item = menuData.find((m) => m.id === productId);
    if (item && !item.available) return;

    setCart((prev) => ({
      ...prev,
      [productId]: (prev[productId] || 0) + 1,
    }));
  };

  const removeFromCart = (productId) => {
    setCart((prev) => {
      const currentQty = prev[productId] || 0;
      if (currentQty <= 1) {
        const next = { ...prev };
        delete next[productId];
        return next;
      }
      return {
        ...prev,
        [productId]: currentQty - 1,
      };
    });
  };

  const clearCart = () => {
    setCart({});
  };

  // Computed Cart Items — gunakan menuData dari API
  const cartItems = useMemo(() => {
    return Object.keys(cart).map((id) => {
      const product = menuData.find((p) => p.id === id);
      const qty = cart[id];
      return {
        ...product,
        quantity: qty,
        subtotal: (product?.price || 0) * qty,
      };
    });
  }, [cart, menuData]);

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
  const createOrder = () => {
    const newOrderNum = orders.length + 1;
    const formattedId = `TDJ-00${newOrderNum}`;
    const newOrder = {
      id: formattedId,
      orderNumber: `#${formattedId}`,
      userId: currentUser?.id || null,
      userEmail: currentUser?.email || null,
      date: 'Baru saja',
      status: 'Menunggu',
      method: deliveryMethod === 'diantar' ? 'Diantar' : 'Ambil di Kedai',
      location:
        deliveryMethod === 'diantar'
          ? deliveryLocation.trim()
          : 'GKB 2 Basement, Kampus 3 UMM',
      deliveryNotes: deliveryNotes.trim(),
      deliveryFee: currentDeliveryFee,
      items: [...cartItems],
      subtotal: cartSubtotal,
      total: cartGrandTotal,
      chatMessages: [
        {
          id: 'welcome_1',
          sender: 'seller',
          text: `Halo Tong Family! Pesanan #${formattedId} telah diterima dan sedang menunggu konfirmasi dapur kami di GKB 2 Basement.`,
          time: 'Baru saja',
        },
      ],
    };

    setOrders((prev) => [newOrder, ...prev]);
    setActiveOrderId(formattedId);
    clearCart();
    return newOrder;
  };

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

  const advanceOrderStatus = (orderId) => {
    setOrders((prev) =>
      prev.map((ord) => {
        if (ord.id === orderId) {
          const nextStatus = getNextStatus(ord.status, ord.method);

          // Pemicu otomatis push notification: HANYA saat status berubah menjadi 'Selesai'
          if (nextStatus === 'Selesai' && ord.status !== 'Selesai') {
            updateOrderStatusOnServer(orderId, 'Selesai', {
              ...ord,
              status: 'Selesai',
              userId: ord.userId || currentUser?.id || null,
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
  };

  const setOrderStatusDirect = async (orderId, newStatus) => {
    let updatedOrder = null;
    setOrders((prev) =>
      prev.map((ord) => {
        if (ord.id === orderId) {
          updatedOrder = { ...ord, status: newStatus };
          return updatedOrder;
        }
        return ord;
      })
    );

    // Pemicu otomatis push notification: HANYA saat status berubah menjadi 'Selesai'
    if (newStatus === 'Selesai') {
      try {
        const orderToSync = updatedOrder || orders.find((o) => o.id === orderId) || activeOrder;
        await updateOrderStatusOnServer(orderId, 'Selesai', {
          ...orderToSync,
          status: 'Selesai',
          userId: orderToSync?.userId || currentUser?.id || null,
        });
      } catch (_err) {
        // Handled gracefully
      }
    }
  };

  // Chat message sending
  const sendChatMessage = (orderId, messageText) => {
    if (!messageText.trim()) return;
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const newMsg = {
      id: 'msg_' + Date.now(),
      sender: 'customer',
      text: messageText.trim(),
      time: timeStr,
    };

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
  };

  return (
    <AppContext.Provider
      value={{
        currentScreen,
        activeTab,
        navigateTo,
        goBack,
        switchTab,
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
        setActiveOrderId,
        activeOrder,
        createOrder,
        advanceOrderStatus,
        setOrderStatusDirect,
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
        latestInAppNotification,
        dismissInAppNotification,
        registerDevicePushToken,
        handleNotificationNavigation,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
