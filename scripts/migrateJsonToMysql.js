/* global __dirname */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dbPool = require('../src/config/db');

const sourcePath = path.join(__dirname, '..', 'db.json');
const dryRun = process.argv.includes('--dry-run');
const targetTables = [
  'users',
  'menus',
  'orders',
  'order_items',
  'order_messages',
  'devices',
  'notifications',
];

const toDate = (value, fallback = new Date()) => {
  const date = value ? new Date(value) : fallback;
  return Number.isNaN(date.getTime()) ? fallback : date;
};

const toJson = (value) => (value === undefined || value === null ? null : JSON.stringify(value));

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const createLegacyMessageId = (orderId, messageId, index) => {
  const identity = `${orderId}:${messageId || 'message'}:${index}`;
  const digest = crypto.createHash('sha256').update(identity).digest('hex').slice(0, 56);
  return `legacy_${digest}`;
};

const duplicateValues = (values) => {
  const seen = new Set();
  const duplicates = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
};

const assertUnique = (name, values) => {
  const duplicates = duplicateValues(values);
  if (duplicates.length) {
    throw new Error(`${name} memiliki nilai duplikat; migrasi dibatalkan.`);
  }
};

const migrate = async () => {
  const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  const users = Array.isArray(source.users) ? source.users : [];
  const menus = Array.isArray(source.menus) ? source.menus : [];
  const orders = Array.isArray(source.orders) ? source.orders : [];
  const devices = Array.isArray(source.devices) ? source.devices : [];
  const notifications = Array.isArray(source.notifications) ? source.notifications : [];
  const userIds = new Set(users.map((user) => String(user.id)));
  const userByEmail = new Map(users.map((user) => [String(user.email || '').trim().toLowerCase(), user]));
  const menuIds = new Set(menus.map((menu) => String(menu.id)));
  const orderIds = new Set(orders.map((order) => String(order.id)));

  if (users.some((user) => user.id === undefined || !user.email || !user.passwordHash)) {
    throw new Error('Data akun tidak lengkap; migrasi dibatalkan.');
  }
  if (menus.some((menu) => menu.id === undefined || !menu.name)) {
    throw new Error('Data menu tidak lengkap; migrasi dibatalkan.');
  }
  if (orders.some((order) => order.id === undefined || !userIds.has(String(order.userId)))) {
    throw new Error('Ada pesanan dengan ID atau pemilik yang tidak valid; migrasi dibatalkan.');
  }

  assertUnique('ID akun', users.map((user) => String(user.id)));
  assertUnique('Email akun', users.map((user) => String(user.email).trim().toLowerCase()));
  assertUnique('ID menu', menus.map((menu) => String(menu.id)));
  assertUnique('ID pesanan', orders.map((order) => String(order.id)));
  assertUnique(
    'ID request pesanan',
    orders.filter((order) => order.clientRequestId).map((order) => String(order.clientRequestId))
  );

  const targetCounts = await Promise.all(
    targetTables.map(async (table) => {
      const [rows] = await dbPool.query(`SELECT COUNT(*) AS total FROM \`${table}\``);
      return { table, total: Number(rows[0].total) };
    })
  );
  const occupiedTables = targetCounts.filter((entry) => entry.total > 0);
  if (occupiedTables.length) {
    throw new Error(
      `Tabel tujuan tidak kosong (${occupiedTables.map((entry) => entry.table).join(', ')}); ` +
      'tidak ada data yang diubah. Periksa isi tabel sebelum menjalankan migrasi.'
    );
  }

  const [photoDuplicates] = await dbPool.query(
    'SELECT user_id FROM profile_photos GROUP BY user_id HAVING COUNT(*) > 1'
  );
  if (photoDuplicates.length) {
    throw new Error(
      'Ada beberapa foto profil untuk user_id yang sama. Rapikan duplikasi sebelum migrasi; data foto tidak diubah.'
    );
  }

  const [photoRows] = await dbPool.query(
    'SELECT user_id FROM profile_photos ORDER BY id'
  );
  const orphanPhotoCount = photoRows.filter((photo) => !userIds.has(String(photo.user_id))).length;

  if (dryRun) {
    console.log(
      `Dry run: ${users.length} akun, ${menus.length} menu, ${orders.length} pesanan, ` +
      `${devices.length} perangkat, ${notifications.length} notifikasi siap dimigrasikan.`
    );
    console.log(`Foto profil akan dipertahankan; ${orphanPhotoCount} baris tidak cocok dengan akun aktif.`);
    console.log('Tidak ada perubahan yang dilakukan.');
    return;
  }

  const [photoColumns] = await dbPool.query('DESCRIBE profile_photos');
  const userIdColumn = photoColumns.find((column) => column.Field === 'user_id');
  if (!userIdColumn) throw new Error('Kolom profile_photos.user_id tidak ditemukan.');
  if (!/^varchar\(/i.test(userIdColumn.Type)) {
    await dbPool.query('ALTER TABLE profile_photos MODIFY user_id VARCHAR(64) NOT NULL');
  }

  const [photoIndexes] = await dbPool.query('SHOW INDEX FROM profile_photos');
  const hasUniqueUserId = photoIndexes.some(
    (index) => index.Column_name === 'user_id' && Number(index.Non_unique) === 0
  );
  if (!hasUniqueUserId) {
    await dbPool.query(
      'ALTER TABLE profile_photos ADD UNIQUE KEY uq_profile_photos_user_id (user_id)'
    );
  }

  const connection = await dbPool.getConnection();
  try {
    await connection.beginTransaction();

    for (const user of users) {
      await connection.query(
        `INSERT INTO users (id, name, email, role, password_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          String(user.id),
          String(user.name || ''),
          String(user.email).trim().toLowerCase(),
          String(user.role || 'Civitas Akademika • Kampus 3 UMM'),
          String(user.passwordHash),
          toDate(user.createdAt),
          toDate(user.updatedAt, toDate(user.createdAt)),
        ]
      );
    }

    for (const menu of menus) {
      await connection.query(
        `INSERT INTO menus (id, name, description, price, image, category, label, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(menu.id),
          String(menu.name),
          menu.description || null,
          toNumber(menu.price),
          menu.image || null,
          String(menu.category || 'Lain-lain'),
          menu.label || null,
          menu.status === 'habis' ? 'habis' : 'active',
          toDate(menu.createdAt),
          toDate(menu.updatedAt, toDate(menu.createdAt)),
        ]
      );
    }

    for (const order of orders) {
      const items = Array.isArray(order.items) ? order.items : [];
      const user = users.find((entry) => String(entry.id) === String(order.userId));
      const createdAt = toDate(order.createdAt);
      const subtotal = toNumber(
        order.subtotal ?? items.reduce((sum, item) => sum + toNumber(item.subtotal), 0)
      );
      const deliveryFee = toNumber(order.deliveryFee);
      const total = toNumber(order.total || subtotal + deliveryFee);

      await connection.query(
        `INSERT INTO orders (
          id, order_number, user_id, client_request_id, customer_name, customer_email,
          status, payment_status, method, location, delivery_notes, subtotal,
          delivery_fee, total, payment_proof_file, payment_proof_submitted_at,
          payment_verified_at, payment_rejected_at, payment_rejection_reason,
          completion_notified, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(order.id),
          String(order.orderNumber || `#${order.id}`),
          String(order.userId),
          order.clientRequestId || null,
          order.customerName || user?.name || null,
          order.userEmail || user?.email || null,
          String(order.status || 'Menunggu'),
          String(order.paymentStatus || 'Menunggu konfirmasi'),
          String(order.method || 'Ambil di Kedai'),
          order.location || null,
          order.deliveryNotes || null,
          subtotal,
          deliveryFee,
          total,
          order.paymentProofFile || null,
          order.paymentProofSubmittedAt ? toDate(order.paymentProofSubmittedAt) : null,
          order.paymentVerifiedAt ? toDate(order.paymentVerifiedAt) : null,
          order.paymentRejectedAt ? toDate(order.paymentRejectedAt) : null,
          order.paymentRejectionReason || null,
          order.completionNotified ? 1 : 0,
          createdAt,
          toDate(order.updatedAt, createdAt),
        ]
      );

      for (const item of items) {
        const menuId = item.id === undefined ? null : String(item.id);
        const lineTotal = toNumber(item.subtotal ?? toNumber(item.price) * toNumber(item.quantity));
        await connection.query(
          `INSERT INTO order_items (order_id, menu_id, menu_name, unit_price, quantity, line_total)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            String(order.id),
            menuId && menuIds.has(menuId) ? menuId : null,
            String(item.name || 'Menu'),
            toNumber(item.price),
            Math.max(1, Math.trunc(toNumber(item.quantity))),
            lineTotal,
          ]
        );
      }

      for (const [messageIndex, message] of (Array.isArray(order.chatMessages) ? order.chatMessages : []).entries()) {
        const messageDate = toDate(message.createdAt, createdAt);
        await connection.query(
          `INSERT INTO order_messages (id, order_id, sender_user_id, sender_role, message, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            createLegacyMessageId(order.id, message.id, messageIndex),
            String(order.id),
            userIds.has(String(message.userId)) ? String(message.userId) : null,
            message.sender === 'seller' ? 'seller' : 'customer',
            String(message.text || ''),
            messageDate,
          ]
        );
      }
    }

    for (const device of devices) {
      const email = String(device.userEmail || '').trim().toLowerCase();
      const linkedUser = userIds.has(String(device.userId))
        ? String(device.userId)
        : userByEmail.get(email)?.id;
      await connection.query(
        `INSERT INTO devices (user_id, user_email, push_token, device_id, platform, device_name, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           user_id = VALUES(user_id), user_email = VALUES(user_email),
           device_id = VALUES(device_id), platform = VALUES(platform),
           device_name = VALUES(device_name), status = VALUES(status),
           updated_at = VALUES(updated_at)`,
        [
          linkedUser === undefined || linkedUser === null ? null : String(linkedUser),
          email || null,
          String(device.pushToken || ''),
          device.deviceId || null,
          device.platform || null,
          device.deviceName || null,
          device.status || 'active',
          toDate(device.createdAt),
          toDate(device.updatedAt, toDate(device.createdAt)),
        ]
      );
    }

    for (const notification of notifications) {
      const targetUserId = notification.targetUserId === undefined || notification.targetUserId === null
        ? null
        : String(notification.targetUserId);
      const orderId = notification.orderId === undefined || notification.orderId === null
        ? null
        : String(notification.orderId);
      const params = [
        notification.title || 'Notifikasi',
        notification.body || '',
        toJson(notification.data),
        String(notification.status || 'processed'),
        Math.max(0, Math.trunc(toNumber(notification.targetCount || notification.targetTokens?.length))),
        toJson(notification.expoResult || notification.response),
        notification.sentAt ? toDate(notification.sentAt) : null,
        toDate(notification.createdAt),
        userIds.has(String(targetUserId)) ? targetUserId : null,
        orderIds.has(String(orderId)) ? orderId : null,
      ];
      const numericId = Number(notification.id);
      if (Number.isSafeInteger(numericId) && numericId > 0) {
        await connection.query(
          `INSERT INTO notifications (
            id, title, body, data, status, target_count, expo_result, sent_at, created_at,
            target_user_id, order_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [numericId, ...params]
        );
      } else {
        await connection.query(
          `INSERT INTO notifications (
            title, body, data, status, target_count, expo_result, sent_at, created_at,
            target_user_id, order_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params
        );
      }
    }

    await connection.commit();
    console.log(
      `Migrasi berhasil: ${users.length} akun, ${menus.length} menu, ${orders.length} pesanan, ` +
      `${devices.length} perangkat, ${notifications.length} notifikasi.`
    );
    console.log(`Foto profil lama dipertahankan; ${orphanPhotoCount} baris tidak cocok dengan akun aktif.`);
    console.log('Sumber db.json tidak diubah.');
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

migrate()
  .catch((error) => {
    console.error('[Migrasi dibatalkan]', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await dbPool.end();
  });
