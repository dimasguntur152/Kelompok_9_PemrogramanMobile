const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const {
  dbPool,
  getOrder,
  listAdminOrders,
  listOrders,
  mapDevice,
  mapMenu,
  mapNotification,
  mapOrderMessage,
  mapUser,
} = require('./mysqlRepository');

const asJson = (value) => (value === undefined || value === null ? null : JSON.stringify(value));
const asDate = (value) => (value ? new Date(value) : new Date());
const publicOrder = (order) => {
  const { paymentProofFile, clientRequestId, ...safeOrder } = order;
  return { ...safeOrder, hasPaymentProof: Boolean(paymentProofFile) };
};
const canAccessOrder = (req, order) =>
  req.user?.role === 'admin' || String(order?.userId) === String(req.user?.sub);

module.exports = (router, config) => {
  const {
    ADMIN_EMAIL,
    DEMO_EMAIL,
    DEMO_PASSWORD_HASH,
    DEMO_PASSWORD_RAW,
    JWT_SECRET,
    PAYMENT_PROOF_EXTENSIONS,
    PAYMENT_PROOF_MIME_TYPES,
    PAYMENT_PROOFS_DIR,
    handleMenuImageFile,
    handlePaymentProofUpload,
    handlePhotoUpload,
    isExpoPushToken,
    requireAdmin,
    revokedTokens,
    sendExpoPushNotification,
    verifyToken,
  } = config;

  router.get(['/health', '/api/health'], async (_req, res) => {
    try {
      await dbPool.query('SELECT 1');
      return res.status(200).json({
        success: true,
        status: 'ok',
        store: 'mysql',
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error('[MySQL] Healthcheck gagal:', error.message);
      return res.status(503).json({
        success: false,
        status: 'error',
        error: 'Koneksi database MySQL tidak tersedia.',
      });
    }
  });

  const saveNotification = async ({
    title,
    body,
    data = {},
    status,
    targetCount = 0,
    expoResult = null,
    targetUserId = null,
    orderId = null,
  }) => {
    const [result] = await dbPool.query(
      `INSERT INTO notifications (
        target_user_id, order_id, title, body, data, status, target_count, expo_result, sent_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        targetUserId === null ? null : String(targetUserId),
        orderId === null ? null : String(orderId),
        title,
        body,
        asJson(data),
        status,
        targetCount,
        asJson(expoResult),
        status === 'sent' || status === 'failed' ? new Date() : null,
      ]
    );
    const [rows] = await dbPool.query('SELECT * FROM notifications WHERE id = ?', [result.insertId]);
    return mapNotification(rows[0]);
  };

  const sendAndLogNotification = async (input) => {
    const pushResult = input.tokens.length
      ? await sendExpoPushNotification({
        tokens: input.tokens,
        title: input.title,
        body: input.body,
        data: input.data || {},
      })
      : { success: false, error: 'Tidak ditemukan token perangkat aktif.' };
    const notification = await saveNotification({
      title: input.title,
      body: input.body,
      data: input.data || {},
      status: pushResult.success ? 'sent' : 'failed',
      targetCount: input.tokens.length,
      expoResult: pushResult,
      targetUserId: input.targetUserId,
      orderId: input.orderId,
    });
    return { pushResult, notification };
  };

  let blobTablesReadyPromise = null;
  const ensureBlobTables = async () => {
    if (!blobTablesReadyPromise) {
      blobTablesReadyPromise = (async () => {
        await dbPool.query(`
          CREATE TABLE IF NOT EXISTS payment_proofs (
            file_name VARCHAR(255) NOT NULL,
            order_id VARCHAR(32) NOT NULL,
            mime_type VARCHAR(64) NOT NULL,
            image_data LONGBLOB NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (file_name),
            KEY idx_payment_proofs_order_id (order_id),
            CONSTRAINT fk_payment_proofs_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE ON UPDATE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        await dbPool.query(`
          CREATE TABLE IF NOT EXISTS menu_images (
            file_name VARCHAR(255) NOT NULL,
            mime_type VARCHAR(64) NOT NULL,
            image_data LONGBLOB NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (file_name)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
      })().catch((error) => {
        blobTablesReadyPromise = null;
        throw error;
      });
    }
    return blobTablesReadyPromise;
  };

  const getOrderPaymentProof = async (orderId) => {
    const order = await getOrder(orderId);
    if (!order) return { error: 'Pesanan tidak ditemukan.' };
    if (!order.paymentProofFile) return { error: 'Bukti pembayaran belum tersedia.' };
    const fileName = path.basename(order.paymentProofFile);
    if (fileName !== order.paymentProofFile) {
      return { error: 'Format bukti pembayaran tidak valid.' };
    }
    const contentType = PAYMENT_PROOF_MIME_TYPES[path.extname(fileName)];
    if (!contentType) return { error: 'Format bukti pembayaran tidak valid.' };
    const filePath = path.join(PAYMENT_PROOFS_DIR, fileName);
    if (fs.existsSync(filePath)) {
      return { filePath, contentType };
    }
    await ensureBlobTables();
    const [rows] = await dbPool.query(
      'SELECT image_data, mime_type FROM payment_proofs WHERE file_name = ? OR order_id = ? LIMIT 1',
      [fileName, order.id]
    );
    if (rows.length && rows[0].image_data) {
      return {
        buffer: rows[0].image_data,
        contentType: rows[0].mime_type || contentType,
      };
    }
    return { error: 'File bukti pembayaran tidak ditemukan.' };
  };

  const findOrderId = async (identifier) => {
    const [rows] = await dbPool.query(
      'SELECT id FROM orders WHERE id = ? OR order_number = ? LIMIT 1',
      [String(identifier), String(identifier).startsWith('#') ? String(identifier) : `#${identifier}`]
    );
    return rows[0]?.id || null;
  };

  const insertOrder = async (connection, order) => {
    await connection.query(
      `INSERT INTO orders (
        id, order_number, user_id, client_request_id, customer_name, customer_email,
        status, payment_status, method, location, delivery_notes, subtotal,
        delivery_fee, total, payment_proof_file, payment_proof_submitted_at,
        payment_verified_at, payment_rejected_at, payment_rejection_reason,
        completion_notified, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        order.id,
        order.orderNumber,
        order.userId,
        order.clientRequestId,
        order.customerName || null,
        order.userEmail || null,
        order.status,
        order.paymentStatus,
        order.method,
        order.location || null,
        order.deliveryNotes || null,
        order.subtotal,
        order.deliveryFee,
        order.total,
        order.paymentProofFile,
        order.paymentProofSubmittedAt ? asDate(order.paymentProofSubmittedAt) : null,
        order.paymentVerifiedAt ? asDate(order.paymentVerifiedAt) : null,
        order.paymentRejectedAt ? asDate(order.paymentRejectedAt) : null,
        order.paymentRejectionReason,
        order.completionNotified ? 1 : 0,
        asDate(order.createdAt),
        asDate(order.updatedAt),
      ]
    );

    for (const item of order.items) {
      await connection.query(
        `INSERT INTO order_items (order_id, menu_id, menu_name, unit_price, quantity, line_total)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          order.id,
          item.id === undefined || item.id === null ? null : String(item.id),
          String(item.name || 'Menu'),
          Number(item.price) || 0,
          Math.max(1, Math.trunc(Number(item.quantity) || 1)),
          Number(item.subtotal) || (Number(item.price) || 0) * (Number(item.quantity) || 1),
        ]
      );
    }
  };

  const sendNewOrderNotification = async (order) => {
    try {
      const [rows] = await dbPool.query(
        `SELECT DISTINCT d.push_token
         FROM devices d
         INNER JOIN users u
           ON u.id = d.user_id OR LOWER(u.email) = LOWER(d.user_email)
         WHERE u.role = 'admin' AND d.status = 'active'`,
      );
      const tokens = [...new Set(rows.map((row) => row.push_token).filter(isExpoPushToken))];
      if (!tokens.length) {
        console.warn('[NewOrderNotification] Tidak ada perangkat admin aktif yang terdaftar.');
        return;
      }
      const result = await sendExpoPushNotification({
        tokens,
        title: 'Pesanan Baru Masuk',
        body: `${order.orderNumber} dari ${order.customerName || order.userEmail || 'customer'} menunggu diproses.`,
        data: { type: 'new_order', screen: 'admin_dashboard', orderId: order.id },
      });
      if (!result.success) {
        console.error('[NewOrderNotification] Push ke perangkat admin gagal:', result.error || result.errors);
      }
    } catch (error) {
      console.error('[NewOrderNotification] Push ke perangkat admin gagal:', error.message);
    }
  };

  const createCustomerOrder = async (req, res) => {
    let orderInput = req.body || {};
    if (typeof req.body?.order === 'string') {
      try {
        orderInput = JSON.parse(req.body.order);
      } catch {
        return res.status(400).json({ success: false, error: 'Data pesanan tidak valid.' });
      }
    }
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Bukti pembayaran wajib diunggah.' });
    }

    const requestId = typeof orderInput.requestId === 'string' ? orderInput.requestId.trim() : '';
    if (requestId && !/^[a-zA-Z0-9_-]{8,128}$/.test(requestId)) {
      return res.status(400).json({ success: false, error: 'ID permintaan pesanan tidak valid.' });
    }
    let requestedItems = orderInput.items;
    if (typeof requestedItems === 'string') {
      try {
        requestedItems = JSON.parse(requestedItems);
      } catch {
        return res.status(400).json({ success: false, error: 'Item pesanan tidak valid.' });
      }
    }
    if (!Array.isArray(requestedItems) || requestedItems.length === 0 || requestedItems.length > 30) {
      return res.status(400).json({ success: false, error: 'Item pesanan tidak valid.' });
    }

    await ensureBlobTables();
    const connection = await dbPool.getConnection();
    let proofFilePath = null;
    let lockAcquired = false;
    let orderCommitted = false;
    try {
      await connection.beginTransaction();
      if (requestId) {
        const [previousRows] = await connection.query(
          'SELECT id, user_id FROM orders WHERE client_request_id = ? LIMIT 1 FOR UPDATE',
          [requestId]
        );
        if (previousRows.length) {
          await connection.rollback();
          if (String(previousRows[0].user_id) !== String(req.user.sub)) {
            return res.status(409).json({ success: false, error: 'ID permintaan pesanan sudah digunakan.' });
          }
          const previousOrder = await getOrder(previousRows[0].id);
          return res.status(200).json({ success: true, data: publicOrder(previousOrder) });
        }
      }

      const validatedItems = [];
      for (const requestedItem of requestedItems) {
        const [menuRows] = await connection.query(
          'SELECT id, name, price, status FROM menus WHERE id = ? LIMIT 1 FOR UPDATE',
          [String(requestedItem.id)]
        );
        const menu = menuRows[0];
        const quantity = Number(requestedItem.quantity);
        if (!menu || menu.status === 'habis' || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
          await connection.rollback();
          return res.status(400).json({ success: false, error: 'Menu atau jumlah pesanan tidak valid.' });
        }
        const price = Number(menu.price);
        validatedItems.push({
          id: String(menu.id),
          name: menu.name,
          price,
          quantity,
          subtotal: price * quantity,
        });
      }

      const method = orderInput.method === 'Diantar' ? 'Diantar' : 'Ambil di Kedai';
      const location = method === 'Diantar'
        ? String(orderInput.location || '').trim().slice(0, 240)
        : 'GKB 2 Basement, Kampus 3 UMM';
      if (method === 'Diantar' && !location) {
        await connection.rollback();
        return res.status(400).json({ success: false, error: 'Lokasi pengantaran wajib diisi.' });
      }

      const [lockRows] = await connection.query(
        'SELECT GET_LOCK(?, 10) AS acquired',
        ['kedai_tong_order_sequence']
      );
      if (Number(lockRows[0]?.acquired) !== 1) {
        const error = new Error('Nomor pesanan sedang digunakan. Silakan coba kembali.');
        error.code = 'ORDER_SEQUENCE_LOCK_TIMEOUT';
        throw error;
      }
      lockAcquired = true;

      const [existingIds] = await connection.query(
        `SELECT id FROM orders WHERE id REGEXP '^TDJ-[0-9]+$'`
      );
      const highestSequence = existingIds.reduce((highest, row) => {
        const match = String(row.id).match(/^TDJ-(\d+)$/);
        return Math.max(highest, match ? Number(match[1]) : 0);
      }, 0);
      const id = `TDJ-${String(highestSequence + 1).padStart(3, '0')}`;
      const now = new Date();
      const subtotal = validatedItems.reduce((sum, item) => sum + item.subtotal, 0);
      const deliveryFee = method === 'Diantar' ? 3000 : 0;
      const extension = PAYMENT_PROOF_EXTENSIONS[req.file.mimetype.toLowerCase()];
      const proofFileName = `${crypto.randomBytes(16).toString('hex')}${extension}`;
      proofFilePath = path.join(PAYMENT_PROOFS_DIR, proofFileName);
      fs.writeFileSync(proofFilePath, req.file.buffer, { flag: 'wx' });

      const newOrder = {
        id,
        orderNumber: `#${id}`,
        userId: String(req.user.sub),
        clientRequestId: requestId || null,
        customerName: req.user.name || '',
        userEmail: req.user.email || '',
        date: 'Baru saja',
        status: 'Menunggu Konfirmasi Admin',
        paymentStatus: 'Menunggu konfirmasi',
        method,
        location,
        deliveryNotes: String(orderInput.deliveryNotes || '').trim().slice(0, 500),
        deliveryFee,
        subtotal,
        total: subtotal + deliveryFee,
        paymentProofFile: proofFileName,
        paymentProofSubmittedAt: now,
        chatMessages: [],
        createdAt: now,
        updatedAt: now,
        items: validatedItems,
      };
      await insertOrder(connection, newOrder);
      await connection.query(
        `INSERT INTO payment_proofs (file_name, order_id, mime_type, image_data)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           order_id = VALUES(order_id), mime_type = VALUES(mime_type),
           image_data = VALUES(image_data), updated_at = CURRENT_TIMESTAMP`,
        [proofFileName, id, req.file.mimetype.toLowerCase(), req.file.buffer]
      );
      await connection.commit();
      orderCommitted = true;
      try {
        await connection.query('SELECT RELEASE_LOCK(?)', ['kedai_tong_order_sequence']);
      } catch (error) {
        console.error('[MySQL] Gagal melepas lock nomor pesanan:', error.message);
      }
      lockAcquired = false;

      void sendNewOrderNotification(newOrder);
      return res.status(201).json({ success: true, data: publicOrder(newOrder) });
    } catch (error) {
      if (!orderCommitted) await connection.rollback();
      if (!orderCommitted && proofFilePath && fs.existsSync(proofFilePath)) {
        fs.unlinkSync(proofFilePath);
      }
      if (error.code === 'ER_DUP_ENTRY' && requestId) {
        const [previousRows] = await dbPool.query(
          'SELECT id, user_id FROM orders WHERE client_request_id = ? LIMIT 1',
          [requestId]
        );
        if (previousRows.length && String(previousRows[0].user_id) === String(req.user.sub)) {
          const previousOrder = await getOrder(previousRows[0].id);
          return res.status(200).json({ success: true, data: publicOrder(previousOrder) });
        }
        return res.status(409).json({ success: false, error: 'ID permintaan pesanan sudah digunakan.' });
      }
      if (error.code === 'ORDER_SEQUENCE_LOCK_TIMEOUT') {
        return res.status(503).json({ success: false, error: error.message });
      }
      console.error('[MySQL] Gagal menyimpan pesanan:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal menyimpan pesanan.' });
    } finally {
      if (lockAcquired) {
        try {
          await connection.query('SELECT RELEASE_LOCK(?)', ['kedai_tong_order_sequence']);
        } catch (error) {
          console.error('[MySQL] Gagal melepas lock nomor pesanan:', error.message);
        }
      }
      connection.release();
    }
  };

  const updateOrderStatus = async (req, res) => {
    const orderIdentifier = req.params.id;
    const targetStatus = req.body?.status;
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Hanya administrator yang dapat mengubah status pesanan.' });
    }
    const validStatuses = ['Menunggu', 'Diproses', 'Sedang Diantar', 'Siap Diambil', 'Selesai', 'Dibatalkan'];
    if (!validStatuses.includes(targetStatus)) {
      return res.status(400).json({ success: false, error: 'Status pesanan tidak valid.' });
    }

    const orderId = await findOrderId(orderIdentifier);
    if (!orderId) {
      return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
    }

    const connection = await dbPool.getConnection();
    let order;
    let shouldNotify = false;
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
      }
      const currentStatus = rows[0].status;
      const alreadyNotified = Boolean(rows[0].completion_notified);
      if (targetStatus !== 'Dibatalkan' && rows[0].payment_status !== 'Lunas') {
        await connection.rollback();
        return res.status(409).json({
          success: false,
          error: 'Pembayaran harus diverifikasi sebelum pesanan diproses.',
        });
      }
      shouldNotify = targetStatus === 'Selesai' && currentStatus !== 'Selesai' && !alreadyNotified;
      const completionNotified = targetStatus === 'Selesai'
        ? (alreadyNotified || shouldNotify)
        : false;
      await connection.query(
        'UPDATE orders SET status = ?, completion_notified = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [targetStatus, completionNotified ? 1 : 0, orderId]
      );
      await connection.commit();
      order = await getOrder(orderId);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    let notificationSent = false;
    let notification = null;
    if (shouldNotify) {
      try {
        const [deviceRows] = await dbPool.query(
          `SELECT DISTINCT push_token FROM devices
           WHERE user_id = ? AND status = 'active'`,
          [order.userId]
        );
        const tokens = [...new Set(deviceRows.map((row) => row.push_token).filter(isExpoPushToken))];
        const orderNumber = (order.orderNumber || order.id).replace(/^#/, '');
        const title = 'Pesanan Selesai! 🎉';
        const body = `Pesanan #${orderNumber} telah selesai. Terima kasih sudah memesan di Kedai Tong Djajakarta! Silakan cek detail pesananmu.`;
        const result = await sendAndLogNotification({
          tokens,
          title,
          body,
          data: { screen: 'order_detail', orderId: order.id, orderNumber: `#${orderNumber}` },
          targetUserId: order.userId,
          orderId: order.id,
        });
        notificationSent = result.pushResult.success;
        notification = result.notification;
      } catch (error) {
        console.error('[OrderStatus] Notifikasi penyelesaian gagal:', error.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: `Status pesanan ${order.orderNumber} berhasil diperbarui menjadi ${targetStatus}.`,
      order: publicOrder(order),
      notificationSent,
      notification,
    });
  };

  const registerDevice = async (req, res) => {
    const { pushToken, deviceId, platform, deviceName, userId, userEmail } = req.body || {};
    if (!pushToken || typeof pushToken !== 'string' || !pushToken.trim()) {
      return res.status(400).json({ success: false, error: 'Push token wajib disertakan untuk registrasi perangkat.' });
    }

    const cleanToken = pushToken.trim();
    const authHeader = req.headers.authorization || req.headers.Authorization;
    let user = null;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.substring(7).trim(), JWT_SECRET);
        const [users] = await dbPool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [String(decoded.sub)]);
        user = users[0] ? mapUser(users[0]) : null;
      } catch {
        user = null;
      }
    }
    if (!user && userId !== undefined && userId !== null) {
      const [users] = await dbPool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [String(userId)]);
      user = users[0] ? mapUser(users[0]) : null;
    }
    if (!user && userEmail) {
      const [users] = await dbPool.query('SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [String(userEmail)]);
      user = users[0] ? mapUser(users[0]) : null;
    }

    const cleanDeviceId = String(deviceId || cleanToken).trim();
    const now = new Date();
    const [existingRows] = await dbPool.query(
      'SELECT id, user_id, user_email FROM devices WHERE push_token = ? OR device_id = ? ORDER BY (push_token = ?) DESC LIMIT 1',
      [cleanToken, cleanDeviceId, cleanToken]
    );
    if (existingRows.length) {
      const currentDevice = existingRows[0];
      await dbPool.query(
        `UPDATE devices
         SET user_id = ?, user_email = ?, push_token = ?, device_id = ?, platform = ?,
             device_name = ?, status = 'active', updated_at = ?
         WHERE id = ?`,
        [
          user?.id || currentDevice.user_id,
          user?.email || currentDevice.user_email,
          cleanToken,
          cleanDeviceId,
          platform || 'mobile',
          deviceName || 'Perangkat Pengguna',
          now,
          existingRows[0].id,
        ]
      );
      const [rows] = await dbPool.query('SELECT * FROM devices WHERE id = ?', [existingRows[0].id]);
      return res.status(200).json({
        success: true,
        message: 'Perangkat dan Expo Push Token berhasil didaftarkan.',
        device: mapDevice(rows[0]),
      });
    }

    const [result] = await dbPool.query(
      `INSERT INTO devices (user_id, user_email, push_token, device_id, platform, device_name, status)
       VALUES (?, ?, ?, ?, ?, ?, 'active')`,
      [
        user?.id || null,
        user?.email || null,
        cleanToken,
        cleanDeviceId,
        platform || 'mobile',
        deviceName || 'Perangkat Pengguna',
      ]
    );
    const [rows] = await dbPool.query('SELECT * FROM devices WHERE id = ?', [result.insertId]);
    return res.status(200).json({
      success: true,
      message: 'Perangkat dan Expo Push Token berhasil didaftarkan.',
      device: mapDevice(rows[0]),
    });
  };

  router.post(['/register', '/auth/register', '/api/register'], async (req, res) => {
    try {
      const { name, email, password } = req.body || {};
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ success: false, error: 'Nama lengkap wajib diisi.' });
      }
      if (typeof email !== 'string' || !email.trim()) {
        return res.status(400).json({ success: false, error: 'Email wajib diisi.' });
      }
      if (typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({ success: false, error: 'Password minimal harus 6 karakter.' });
      }
      const normalizedEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ success: false, error: 'Format email tidak valid.' });
      }
      if (normalizedEmail === ADMIN_EMAIL) {
        return res.status(403).json({ success: false, error: 'Email tersebut dikhususkan untuk administrator.' });
      }
      const [duplicates] = await dbPool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
      if (duplicates.length) {
        return res.status(400).json({
          success: false,
          error: 'Email sudah terdaftar. Silakan gunakan email lain atau masuk.',
        });
      }
      const id = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const passwordHash = await bcrypt.hash(password, 10);
      await dbPool.query(
        'INSERT INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, ?, ?)',
        [id, name.trim(), normalizedEmail, 'Civitas Akademika • Kampus 3 UMM', passwordHash]
      );
      const [rows] = await dbPool.query('SELECT * FROM users WHERE id = ?', [id]);
      const user = mapUser(rows[0]);
      return res.status(201).json({
        success: true,
        message: 'Registrasi akun Kedai Tong Djajakarta berhasil.',
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        return res.status(400).json({ success: false, error: 'Email sudah terdaftar. Silakan masuk.' });
      }
      console.error('[MySQL] Registrasi gagal:', error.message);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan pada server saat registrasi.' });
    }
  });

  router.post(['/login', '/auth/login', '/api/login'], async (req, res) => {
    try {
      const { email, identifier, password } = req.body || {};
      const loginIdentifier = String(email || identifier || '').trim().toLowerCase();
      if (!loginIdentifier || typeof password !== 'string' || !password) {
        return res.status(400).json({ success: false, error: 'Email/username dan password wajib diisi.' });
      }
      const [rows] = await dbPool.query(
        'SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(name) = ? LIMIT 1',
        [loginIdentifier, loginIdentifier]
      );
      const user = rows[0] ? mapUser(rows[0]) : null;
      if (!user) return res.status(401).json({ success: false, error: 'Email atau password salah.' });

      let isMatch = false;
      if (user.email.toLowerCase() === ADMIN_EMAIL && user.role === 'admin') {
        isMatch = await bcrypt.compare(password, user.passwordHash || '');
      }
      if (!isMatch && user.email.toLowerCase() === DEMO_EMAIL) {
        isMatch = password === DEMO_PASSWORD_HASH || password === DEMO_PASSWORD_RAW;
      }
      if (!isMatch && user.passwordHash) {
        isMatch = await bcrypt.compare(password, user.passwordHash);
      }
      if (!isMatch) return res.status(401).json({ success: false, error: 'Email atau password salah.' });

      const tokenPayload = {
        sub: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      };
      const accessToken = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '1h' });
      return res.status(200).json({
        success: true,
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 3600,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      });
    } catch (error) {
      console.error('[MySQL] Login gagal:', error.message);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan pada server saat memproses login.' });
    }
  });

  router.get(['/profile', '/auth/profile', '/auth/me'], verifyToken, async (req, res) => {
    try {
      const [rows] = await dbPool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [String(req.user.sub)]);
      if (!rows.length) return res.status(404).json({ success: false, error: 'Data pengguna tidak ditemukan.' });
      const user = mapUser(rows[0]);
      return res.status(200).json({
        success: true,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      });
    } catch (error) {
      console.error('[MySQL] Gagal mengambil profil:', error.message);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan server saat mengambil profil.' });
    }
  });

  router.post(['/logout', '/auth/logout'], verifyToken, (req, res) => {
    if (req.token) revokedTokens.add(req.token);
    return res.status(200).json({
      success: true,
      message: 'Logout berhasil. Token telah dicabut (revoked) di server.',
    });
  });

  router.post('/profile/photo', verifyToken, handlePhotoUpload, async (req, res) => {
    try {
      const userId = String(req.user.sub);
      const cleanMimeType = req.file.mimetype?.toLowerCase() === 'image/png' ? 'image/png' : 'image/jpeg';
      await dbPool.query(
        `INSERT INTO profile_photos (user_id, image_data, mime_type)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE image_data = VALUES(image_data),
           mime_type = VALUES(mime_type), updated_at = CURRENT_TIMESTAMP`,
        [userId, req.file.buffer, cleanMimeType]
      );
      return res.status(200).json({ success: true, message: 'Foto profil berhasil disimpan' });
    } catch (error) {
      console.error('[MySQL] Gagal menyimpan foto profil:', error.message);
      return res.status(500).json({ success: false, message: 'Gagal menyimpan foto profil' });
    }
  });

  router.get('/profile/photo', verifyToken, async (req, res) => {
    try {
      const [rows] = await dbPool.query(
        'SELECT image_data, mime_type FROM profile_photos WHERE user_id = ? LIMIT 1',
        [String(req.user.sub)]
      );
      if (!rows.length || !rows[0].image_data) {
        return res.status(404).json({ success: false, message: 'Foto profil belum tersedia' });
      }
      res.setHeader('Content-Type', rows[0].mime_type || 'image/jpeg');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.status(200).send(rows[0].image_data);
    } catch (error) {
      console.error('[MySQL] Gagal mengambil foto profil:', error.message);
      return res.status(500).json({ success: false, message: 'Gagal mengambil foto profil' });
    }
  });

  router.get('/menus', async (req, res) => {
    const simulateError = Number.parseInt(req.query.simulate_error, 10);
    if ([400, 401, 403, 404].includes(simulateError)) {
      const messages = {
        400: 'Permintaan tidak dapat diproses. Silakan coba lagi.',
        401: 'Sesi Anda tidak valid. Silakan login kembali.',
        403: 'Akses ke data menu ditolak. Silakan coba lagi.',
        404: 'Data menu tidak ditemukan.',
      };
      return res.status(simulateError).json({ success: false, error: messages[simulateError] });
    }
    if (simulateError >= 500 && simulateError < 600) {
      return res.status(simulateError).json({ success: false, error: 'Terjadi masalah pada server. Silakan coba lagi.' });
    }
    try {
      const [rows] = await dbPool.query('SELECT * FROM menus ORDER BY name');
      return res.status(200).json(rows.map(mapMenu));
    } catch (error) {
      console.error('[MySQL] Gagal mengambil menu:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil data menu.' });
    }
  });

  router.get('/menus/:id', async (req, res) => {
    try {
      const [rows] = await dbPool.query('SELECT * FROM menus WHERE id = ? LIMIT 1', [req.params.id]);
      if (!rows.length) return res.status(404).json({ success: false, error: 'Menu tidak ditemukan.' });
      return res.status(200).json(mapMenu(rows[0]));
    } catch (error) {
      console.error('[MySQL] Gagal mengambil menu:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil data menu.' });
    }
  });

  const saveMenu = async (req, res, isNew) => {
    try {
      const input = req.body || {};
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const category = typeof input.category === 'string' ? input.category.trim() : '';
      const price = Number(input.price);
      if (!name || !category || !Number.isFinite(price) || price < 0) {
        return res.status(400).json({ success: false, error: 'Nama, kategori, dan harga menu wajib diisi dengan benar.' });
      }
      const id = isNew ? `menu_${crypto.randomUUID()}` : String(req.params.id);
      if (isNew) {
        await dbPool.query(
          `INSERT INTO menus (id, name, description, price, image, category, label, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            name,
            typeof input.description === 'string' ? input.description.trim() : '',
            price,
            input.image || null,
            category,
            input.label || null,
            input.status === 'habis' ? 'habis' : 'active',
          ]
        );
      } else {
        const [existing] = await dbPool.query('SELECT * FROM menus WHERE id = ? LIMIT 1', [id]);
        if (!existing.length) return res.status(404).json({ success: false, error: 'Menu tidak ditemukan.' });
        const current = mapMenu(existing[0]);
        await dbPool.query(
          `UPDATE menus
           SET name = ?, description = ?, price = ?, image = ?, category = ?, label = ?, status = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [
            name,
            input.description === undefined ? current.description : String(input.description || '').trim(),
            price,
            input.image === undefined ? current.image : (input.image || null),
            category,
            input.label === undefined ? current.label : (input.label || null),
            input.status === undefined ? current.status : (input.status === 'habis' ? 'habis' : 'active'),
            id,
          ]
        );
      }
      const [rows] = await dbPool.query('SELECT * FROM menus WHERE id = ?', [id]);
      return res.status(isNew ? 201 : 200).json({ success: true, data: mapMenu(rows[0]) });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ success: false, error: 'ID menu sudah digunakan.' });
      }
      console.error('[MySQL] Gagal menyimpan menu:', error.message);
      return res.status(500).json({ success: false, error: 'Data menu gagal disimpan.' });
    }
  };

  router.post('/menus', verifyToken, requireAdmin, (req, res) => saveMenu(req, res, true));
  router.patch('/menus/:id', verifyToken, requireAdmin, (req, res) => saveMenu(req, res, false));
  router.put('/menus/:id', verifyToken, requireAdmin, (req, res) => saveMenu(req, res, false));
  router.delete('/menus/:id', verifyToken, requireAdmin, async (req, res) => {
    try {
      const [result] = await dbPool.query('DELETE FROM menus WHERE id = ?', [req.params.id]);
      if (!result.affectedRows) return res.status(404).json({ success: false, error: 'Menu tidak ditemukan.' });
      return res.status(200).json({ success: true, data: { id: String(req.params.id) } });
    } catch (error) {
      console.error('[MySQL] Gagal menghapus menu:', error.message);
      return res.status(500).json({ success: false, error: 'Menu gagal dihapus.' });
    }
  });

  router.post('/api/upload-foto', verifyToken, requireAdmin, handleMenuImageFile, async (req, res) => {
    const menuName = String(req.body?.menuName || '').trim();
    if (!menuName) {
      fs.unlink(req.file.path, () => { });
      return res.status(400).json({ success: false, message: 'Nama menu wajib diisi.' });
    }
    const imageUrl = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
    try {
      await ensureBlobTables();
      const [result] = await dbPool.query('UPDATE menus SET image = ? WHERE name = ?', [imageUrl, menuName]);
      if (!result.affectedRows) {
        fs.unlink(req.file.path, () => { });
        return res.status(404).json({ success: false, message: 'Menu tidak ditemukan di database.' });
      }
      const imageBuffer = fs.readFileSync(req.file.path);
      await dbPool.query(
        `INSERT INTO menu_images (file_name, mime_type, image_data)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE mime_type = VALUES(mime_type), image_data = VALUES(image_data)`,
        [req.file.filename, req.file.mimetype?.toLowerCase() || 'image/jpeg', imageBuffer]
      );
      return res.status(200).json({
        success: true,
        filename: req.file.filename,
        imageUrl,
        menuName,
      });
    } catch (error) {
      fs.unlink(req.file.path, () => { });
      console.error('[MySQL] Gagal menyimpan gambar menu:', error.message);
      return res.status(500).json({ success: false, message: 'Gagal menyimpan gambar menu.' });
    }
  });

  router.get('/uploads/:filename', async (req, res) => {
    try {
      const fileName = path.basename(String(req.params.filename || ''));
      if (!fileName || fileName !== req.params.filename) {
        return res.status(400).json({ success: false, error: 'Nama file tidak valid.' });
      }
      await ensureBlobTables();
      const [rows] = await dbPool.query(
        'SELECT image_data, mime_type FROM menu_images WHERE file_name = ? LIMIT 1',
        [fileName]
      );
      if (!rows.length || !rows[0].image_data) {
        return res.status(404).json({ success: false, error: 'Gambar menu tidak ditemukan.' });
      }
      res.setHeader('Content-Type', rows[0].mime_type || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(rows[0].image_data);
    } catch (error) {
      console.error('[MySQL] Gagal memuat gambar menu:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal memuat gambar menu.' });
    }
  });

  router.get('/orders', verifyToken, async (req, res) => {
    try {
      const orders = await listOrders(req.user.sub);
      return res.status(200).json({ success: true, data: orders.map(publicOrder) });
    } catch (error) {
      console.error('[MySQL] Gagal mengambil pesanan:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil data pesanan.' });
    }
  });

  router.get('/orders/:id', verifyToken, async (req, res) => {
    try {
      const order = await getOrder(req.params.id);
      if (!order || !canAccessOrder(req, order)) {
        return res.status(order ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
      }
      return res.status(200).json({ success: true, data: publicOrder(order) });
    } catch (error) {
      console.error('[MySQL] Gagal mengambil detail pesanan:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil detail pesanan.' });
    }
  });

  router.get('/api/admin/orders', verifyToken, requireAdmin, async (_req, res) => {
    try {
      const orders = await listAdminOrders();
      return res.status(200).json({ success: true, data: orders.map(publicOrder) });
    } catch (error) {
      console.error('[MySQL] Gagal mengambil pesanan admin:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil daftar pesanan.' });
    }
  });

  router.get('/api/admin/orders/:id/payment-proof', verifyToken, requireAdmin, async (req, res) => {
    try {
      const proof = await getOrderPaymentProof(req.params.id);
      if (proof.error) return res.status(404).json({ success: false, error: proof.error });
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (proof.buffer) {
        return res.type(proof.contentType).send(proof.buffer);
      }
      return res.type(proof.contentType).sendFile(proof.filePath);
    } catch (error) {
      console.error('[MySQL] Bukti pembayaran gagal dimuat:', error.message);
      return res.status(500).json({ success: false, error: 'Bukti pembayaran gagal dimuat.' });
    }
  });

  router.patch('/api/admin/orders/:id', verifyToken, requireAdmin, async (req, res) => {
    try {
      const order = await getOrder(req.params.id);
      if (!order) return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
      const { status, paymentStatus } = req.body || {};
      const validStatuses = ['Menunggu', 'Diproses', 'Sedang Diantar', 'Siap Diambil', 'Selesai', 'Dibatalkan'];
      if (status !== undefined && !validStatuses.includes(status)) {
        return res.status(400).json({ success: false, error: 'Status pesanan tidak valid.' });
      }
      if (paymentStatus !== undefined) {
        return res.status(400).json({
          success: false,
          error: 'Status pembayaran hanya dapat diubah melalui proses verifikasi bukti.',
        });
      }
      if (status && status !== 'Dibatalkan' && order.paymentStatus !== 'Lunas') {
        return res.status(409).json({ success: false, error: 'Pembayaran harus diverifikasi sebelum pesanan diproses.' });
      }
      await dbPool.query(
        'UPDATE orders SET status = COALESCE(?, status), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [status || null, order.id]
      );
      const updated = await getOrder(order.id);
      return res.status(200).json({ success: true, data: publicOrder(updated) });
    } catch (error) {
      console.error('[MySQL] Gagal memperbarui pesanan admin:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal memperbarui pesanan.' });
    }
  });

  router.patch('/api/admin/orders/:id/payment-decision', verifyToken, requireAdmin, async (req, res) => {
    const decision = req.body?.decision;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ success: false, error: 'Keputusan pembayaran tidak valid.' });
    }
    if (decision === 'reject' && (reason.length < 5 || reason.length > 500)) {
      return res.status(400).json({ success: false, error: 'Alasan penolakan wajib diisi (5–500 karakter).' });
    }
    const connection = await dbPool.getConnection();
    let order;
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
      }
      const current = rows[0];
      if (!current.payment_proof_file || current.payment_status !== 'Menunggu konfirmasi') {
        await connection.rollback();
        return res.status(409).json({ success: false, error: 'Pesanan belum memiliki bukti yang menunggu verifikasi.' });
      }
      const now = new Date();
      if (decision === 'approve') {
        await connection.query(
          `UPDATE orders
           SET payment_status = 'Lunas', status = 'Menunggu', payment_verified_at = ?,
               payment_rejected_at = NULL, payment_rejection_reason = NULL, updated_at = ?
           WHERE id = ?`,
          [now, now, current.id]
        );
      } else {
        await connection.query(
          `UPDATE orders
           SET payment_status = 'Ditolak', status = 'Pembayaran Ditolak',
               payment_rejected_at = ?, payment_rejection_reason = ?, updated_at = ?
           WHERE id = ?`,
          [now, reason, now, current.id]
        );
      }
      await connection.commit();
      order = await getOrder(current.id);
    } catch (error) {
      await connection.rollback();
      console.error('[MySQL] Keputusan pembayaran gagal:', error.message);
      return res.status(500).json({ success: false, error: 'Keputusan pembayaran gagal disimpan.' });
    } finally {
      connection.release();
    }

    try {
      const [deviceRows] = await dbPool.query(
        `SELECT DISTINCT push_token FROM devices
         WHERE user_id = ? AND status = 'active'`,
        [order.userId]
      );
      const tokens = [...new Set(deviceRows.map((row) => row.push_token).filter(isExpoPushToken))];
      if (tokens.length) {
        const isApproved = decision === 'approve';
        await sendAndLogNotification({
          tokens,
          title: isApproved ? 'Pembayaran Dikonfirmasi' : 'Bukti Pembayaran Ditolak',
          body: isApproved
            ? `Pembayaran pesanan ${order.orderNumber} telah dikonfirmasi.`
            : `Bukti pembayaran pesanan ${order.orderNumber} ditolak: ${reason}`,
          data: { screen: 'order_detail', orderId: order.id },
          targetUserId: order.userId,
          orderId: order.id,
        });
      }
    } catch (error) {
      console.error('[PaymentDecision] Notifikasi pembayaran gagal dikirim:', error.message);
    }
    return res.status(200).json({ success: true, data: publicOrder(order) });
  });

  router.post('/orders/:id/payment-proof', verifyToken, handlePaymentProofUpload, async (req, res) => {
    await ensureBlobTables();
    const connection = await dbPool.getConnection();
    let newFilePath = null;
    let oldFileName = null;
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
      if (!rows.length || String(rows[0].user_id) !== String(req.user.sub)) {
        await connection.rollback();
        return res.status(rows.length ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
      }
      const current = rows[0];
      if (current.payment_status !== 'Ditolak') {
        await connection.rollback();
        return res.status(409).json({ success: false, error: 'Bukti hanya dapat dikirim ulang setelah ditolak admin.' });
      }
      const extension = PAYMENT_PROOF_EXTENSIONS[req.file.mimetype.toLowerCase()];
      const fileName = `${crypto.randomBytes(16).toString('hex')}${extension}`;
      newFilePath = path.join(PAYMENT_PROOFS_DIR, fileName);
      fs.writeFileSync(newFilePath, req.file.buffer, { flag: 'wx' });
      oldFileName = current.payment_proof_file;
      const now = new Date();
      await connection.query(
        `UPDATE orders SET payment_proof_file = ?, payment_proof_submitted_at = ?,
           payment_status = 'Menunggu konfirmasi', status = 'Menunggu Konfirmasi Admin',
           payment_rejection_reason = NULL, updated_at = ?
         WHERE id = ?`,
        [fileName, now, now, current.id]
      );
      if (oldFileName) {
        await connection.query('DELETE FROM payment_proofs WHERE file_name = ?', [oldFileName]);
      }
      await connection.query(
        `INSERT INTO payment_proofs (file_name, order_id, mime_type, image_data)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           order_id = VALUES(order_id), mime_type = VALUES(mime_type),
           image_data = VALUES(image_data), updated_at = CURRENT_TIMESTAMP`,
        [fileName, current.id, req.file.mimetype.toLowerCase(), req.file.buffer]
      );
      await connection.commit();
      const updated = await getOrder(current.id);
      if (oldFileName && path.basename(oldFileName) === oldFileName) {
        const oldPath = path.join(PAYMENT_PROOFS_DIR, oldFileName);
        if (fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch (error) {
            console.error('[PaymentProof] Bukti lama gagal dibersihkan:', error.message);
          }
        }
      }
      return res.status(200).json({ success: true, data: publicOrder(updated) });
    } catch (error) {
      await connection.rollback();
      if (newFilePath && fs.existsSync(newFilePath)) fs.unlinkSync(newFilePath);
      console.error('[MySQL] Bukti pembayaran gagal disimpan:', error.message);
      return res.status(500).json({ success: false, error: 'Bukti pembayaran gagal disimpan.' });
    } finally {
      connection.release();
    }
  });

  router.get('/orders/:id/messages', verifyToken, async (req, res) => {
    try {
      const order = await getOrder(req.params.id);
      if (!order || !canAccessOrder(req, order)) {
        return res.status(order ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
      }
      return res.status(200).json({ success: true, data: order.chatMessages || [] });
    } catch (error) {
      console.error('[MySQL] Gagal mengambil pesan:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil pesan.' });
    }
  });

  router.post('/orders/:id/messages', verifyToken, async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 1000) {
      return res.status(400).json({ success: false, error: 'Pesan wajib diisi dan maksimal 1000 karakter.' });
    }
    try {
      const order = await getOrder(req.params.id);
      if (!order || !canAccessOrder(req, order)) {
        return res.status(order ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
      }
      const id = `msg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await dbPool.query(
        `INSERT INTO order_messages (id, order_id, sender_user_id, sender_role, message)
         VALUES (?, ?, ?, ?, ?)`,
        [id, order.id, String(req.user.sub), req.user.role === 'admin' ? 'seller' : 'customer', text]
      );
      const [rows] = await dbPool.query('SELECT * FROM order_messages WHERE id = ?', [id]);
      return res.status(201).json({ success: true, data: mapOrderMessage(rows[0]) });
    } catch (error) {
      console.error('[MySQL] Gagal mengirim pesan:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengirim pesan.' });
    }
  });

  router.post('/orders', verifyToken, handlePaymentProofUpload, (req, res) => {
    createCustomerOrder(req, res).catch((error) => {
      console.error('[MySQL] Gagal menyimpan pesanan:', error.message);
      if (!res.headersSent) res.status(500).json({ success: false, error: 'Gagal menyimpan pesanan.' });
    });
  });

  router.patch(['/api/orders/:id/status', '/orders/:id/status'], verifyToken, (req, res) => {
    updateOrderStatus(req, res).catch((error) => {
      console.error('[MySQL] Gagal memperbarui status pesanan:', error.message);
      if (!res.headersSent) res.status(500).json({ success: false, error: 'Gagal memperbarui status pesanan.' });
    });
  });
  router.post(['/api/orders/:id/status', '/orders/:id/status'], verifyToken, (req, res) => {
    updateOrderStatus(req, res).catch((error) => {
      console.error('[MySQL] Gagal memperbarui status pesanan:', error.message);
      if (!res.headersSent) res.status(500).json({ success: false, error: 'Gagal memperbarui status pesanan.' });
    });
  });

  router.post(['/api/notifications/register-device', '/notifications/register-device'], (req, res) => {
    registerDevice(req, res).catch((error) => {
      console.error('[MySQL] Registrasi perangkat gagal:', error.message);
      if (!res.headersSent) res.status(500).json({ success: false, error: 'Terjadi kesalahan server saat mendaftarkan perangkat.' });
    });
  });

  router.get(['/api/notifications/devices', '/notifications/devices'], async (_req, res) => {
    try {
      const [rows] = await dbPool.query('SELECT * FROM devices ORDER BY created_at DESC');
      return res.status(200).json({ success: true, data: rows.map(mapDevice) });
    } catch (error) {
      console.error('[MySQL] Gagal mengambil perangkat:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil data perangkat terdaftar.' });
    }
  });

  router.post(['/api/notifications/send', '/notifications/send'], async (req, res) => {
    try {
      const { targetUserId, targetPushToken, title, body, data } = req.body || {};
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ success: false, error: 'Judul notifikasi (title) wajib diisi.' });
      }
      if (typeof body !== 'string' || !body.trim()) {
        return res.status(400).json({ success: false, error: 'Isi pesan notifikasi (body) wajib diisi.' });
      }

      let tokens = [];
      if (typeof targetPushToken === 'string' && targetPushToken.trim()) {
        tokens = [targetPushToken.trim()];
      } else if (targetUserId) {
        const [rows] = await dbPool.query(
          `SELECT push_token FROM devices WHERE user_id = ? AND status = 'active'`,
          [String(targetUserId)]
        );
        tokens = rows.map((row) => row.push_token);
      } else {
        const [rows] = await dbPool.query(
          `SELECT push_token FROM devices WHERE status = 'active'`
        );
        tokens = rows.map((row) => row.push_token);
      }
      tokens = [...new Set(tokens.filter(isExpoPushToken))];
      if (!tokens.length) {
        return res.status(404).json({
          success: false,
          error: 'Tidak ditemukan token perangkat aktif untuk target pengiriman.',
        });
      }

      const result = await sendAndLogNotification({
        tokens,
        title: title.trim(),
        body: body.trim(),
        data: data || {},
        targetUserId: targetUserId || null,
      });
      if (Array.isArray(result.pushResult.data)) {
        for (const [index, ticket] of result.pushResult.data.entries()) {
          if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
            await dbPool.query(
              'UPDATE devices SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE push_token = ?',
              ['inactive', tokens[index]]
            );
          }
        }
      }
      return res.status(200).json({
        success: true,
        message: 'Permintaan pengiriman notifikasi berhasil diproses.',
        count: tokens.length,
        tickets: result.pushResult.data,
        notification: result.notification,
      });
    } catch (error) {
      console.error('[MySQL] Gagal mengirim notifikasi:', error.message);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan pada server saat mengirim notifikasi.' });
    }
  });

  router.get(['/api/notifications/history', '/notifications/history'], async (_req, res) => {
    try {
      const [rows] = await dbPool.query('SELECT * FROM notifications ORDER BY created_at DESC, id DESC');
      return res.status(200).json({ success: true, data: rows.map(mapNotification) });
    } catch (error) {
      console.error('[MySQL] Gagal mengambil riwayat notifikasi:', error.message);
      return res.status(500).json({ success: false, error: 'Gagal mengambil riwayat notifikasi.' });
    }
  });
};
