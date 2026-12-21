require('dotenv').config();
process.env.DATA_STORE = 'mysql';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { server } = require('../server');
const dbPool = require('../src/config/db');

const paymentProofsPath = path.join(__dirname, '..', 'private_uploads', 'payment-proofs');
const httpServer = http.createServer(server);
const hashPassword = (password) =>
  crypto.createHash('sha256').update(password).digest('hex');
const request = async (baseUrl, endpoint, options = {}) => {
  const response = await fetch(`${baseUrl}${endpoint}`, options);
  const data = await response.json();
  return { response, data };
};
const makeProofForm = (requestId, menuId) => {
  const form = new FormData();
  form.append(
    'order',
    JSON.stringify({
      requestId,
      method: 'Ambil di Kedai',
      items: [{ id: String(menuId), quantity: 2 }],
    })
  );
  form.append(
    'proof',
    new Blob([Buffer.from('89504e470d0a1a0a00000000', 'hex')], { type: 'image/png' }),
    'mysql-test-proof.png'
  );
  return form;
};
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
  console.log(`[PASS] ${message}`);
};

const run = async () => {
  const originalFetch = global.fetch;
  const expoRequests = [];
  const adminToken = `ExponentPushToken[Admin-${crypto.randomBytes(8).toString('hex')}]`;
  const customerToken = `ExponentPushToken[Customer-${crypto.randomBytes(8).toString('hex')}]`;
  const deviceId = `mysql-test-${crypto.randomUUID()}`;
  const requestId = `mysql-test-${crypto.randomUUID()}`;
  const testEmail = `mysql-test-${crypto.randomUUID()}@example.test`;
  let baseUrl;
  let orderId = null;
  let proofFile = null;
  let testUserId = null;

  global.fetch = async (input, options = {}) => {
    const url = typeof input === 'string' ? input : input?.url;
    if (url === 'https://exp.host/--/api/v2/push/send') {
      const messages = JSON.parse(options.body);
      expoRequests.push(messages);
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          data: messages.map(() => ({ status: 'ok', id: 'mysql-test-ticket' })),
        }),
      };
    }
    return originalFetch(input, options);
  };

  try {
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

    const adminLogin = await request(baseUrl, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@gmail.com',
        password: hashPassword('adminsasttishafadimas11'),
      }),
    });
    assert(adminLogin.response.ok && adminLogin.data.user?.role === 'admin', 'Login admin MySQL berhasil.');

    const customerLogin = await request(baseUrl, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'civitas@umm.ac.id',
        password: hashPassword('KedaiTong123'),
      }),
    });
    assert(customerLogin.response.ok && customerLogin.data.user?.role !== 'admin', 'Login customer MySQL berhasil.');

    const registration = await request(baseUrl, '/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'MySQL Test Account', email: testEmail, password: 'mysql-test-password' }),
    });
    assert(registration.response.status === 201, 'Akun baru tersimpan ke tabel users.');
    testUserId = String(registration.data.user.id);
    const testUserLogin = await request(baseUrl, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: testEmail, password: 'mysql-test-password' }),
    });
    assert(testUserLogin.response.ok, 'Akun baru dapat login melalui MySQL.');
    const profilePhoto = new FormData();
    profilePhoto.append(
      'photo',
      new Blob([Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex')], { type: 'image/jpeg' }),
      'profile-test.jpg'
    );
    const photoUpload = await request(baseUrl, '/profile/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${testUserLogin.data.access_token}` },
      body: profilePhoto,
    });
    assert(photoUpload.response.ok, 'Foto akun baru tersimpan tanpa mengubah ID menjadi angka.');
    const [photoRows] = await dbPool.query(
      'SELECT user_id FROM profile_photos WHERE user_id = ?',
      [testUserId]
    );
    assert(photoRows.length === 1 && String(photoRows[0].user_id) === testUserId, 'Foto tertaut ke ID akun aslinya, bukan ID 1.');

    const menus = await request(baseUrl, '/menus');
    assert(Array.isArray(menus.data) && menus.data.length === 31, 'Daftar menu dibaca dari MySQL.');
    const [activeMenus] = await dbPool.query(
      `SELECT id, price FROM menus WHERE status <> 'habis' ORDER BY name LIMIT 1`
    );
    if (!activeMenus.length) throw new Error('Tidak ada menu aktif untuk menguji pemesanan.');

    for (const [pushToken, label, accessToken] of [
      [adminToken, 'admin', adminLogin.data.access_token],
      [customerToken, 'customer', customerLogin.data.access_token],
    ]) {
      const device = await request(baseUrl, '/api/notifications/register-device', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pushToken, deviceId: `${deviceId}-${label}`, platform: 'test' }),
      });
      assert(device.response.ok, `Perangkat ${label} tersimpan di MySQL.`);
    }
    const [adminDeviceRows] = await dbPool.query(
      `SELECT DISTINCT d.push_token
       FROM devices d
       INNER JOIN users u
         ON u.role = 'admin' AND (u.id = d.user_id OR LOWER(u.email) = LOWER(d.user_email))
       WHERE d.status = 'active'`
    );
    const expectedAdminTokens = new Set(adminDeviceRows.map((row) => row.push_token));

    const adminList = await request(baseUrl, '/api/admin/orders', {
      headers: { Authorization: `Bearer ${adminLogin.data.access_token}` },
    });
    assert(adminList.response.ok && Array.isArray(adminList.data.data), 'Daftar pesanan admin dibaca dari MySQL.');
    const forbiddenList = await request(baseUrl, '/api/admin/orders', {
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
    });
    assert(forbiddenList.response.status === 403, 'Customer tetap ditolak dari endpoint pesanan admin.');

    const newOrder = await request(baseUrl, '/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
      body: makeProofForm(requestId, activeMenus[0].id),
    });
    assert(newOrder.response.status === 201, 'Pesanan baru tersimpan melalui API MySQL.');
    orderId = newOrder.data.data.id;
    proofFile = (await dbPool.query('SELECT payment_proof_file FROM orders WHERE id = ?', [orderId]))[0][0]
      ?.payment_proof_file;
    assert(
      newOrder.data.data.total === Number(activeMenus[0].price) * 2,
      'Total pesanan dihitung dari harga menu di MySQL.'
    );

    await new Promise((resolve) => setTimeout(resolve, 50));
    const newOrderPushes = expoRequests.flat().filter((message) => message.data?.orderId === orderId);
    assert(
      newOrderPushes.length >= 1 &&
        newOrderPushes.every((message) => expectedAdminTokens.has(message.to)) &&
        expectedAdminTokens.has(adminToken) &&
        !newOrderPushes.some((message) => message.to === customerToken),
      'Notifikasi pesanan baru hanya dikirim ke perangkat admin.'
    );

    const duplicateOrder = await request(baseUrl, '/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
      body: makeProofForm(requestId, activeMenus[0].id),
    });
    assert(
      duplicateOrder.response.status === 200 && duplicateOrder.data.data.id === orderId,
      'Retry dengan request ID sama tidak membuat pesanan duplikat.'
    );

    const customerOrders = await request(baseUrl, '/orders', {
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
    });
    assert(
      customerOrders.response.ok && customerOrders.data.data.some((order) => order.id === orderId),
      'Customer hanya membaca pesanan miliknya dari MySQL.'
    );

    const decision = await request(baseUrl, `/api/admin/orders/${orderId}/payment-decision`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert(decision.response.ok && decision.data.data.paymentStatus === 'Lunas', 'Keputusan pembayaran tersimpan di MySQL.');

    const completed = await request(baseUrl, `/api/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'Selesai' }),
    });
    assert(completed.response.ok && completed.data.order.status === 'Selesai', 'Status pesanan selesai tersimpan di MySQL.');
    const completionPushes = expoRequests.flat().filter((message) => message.title === 'Pesanan Selesai! 🎉');
    assert(
      completionPushes.length === 1 && completionPushes[0].to === customerToken,
      'Notifikasi selesai dikirim ke customer pemilik pesanan.'
    );

    const [storedItems] = await dbPool.query('SELECT COUNT(*) AS count FROM order_items WHERE order_id = ?', [orderId]);
    assert(Number(storedItems[0].count) === 1, 'Rincian item pesanan tersimpan terpisah di order_items.');
  } finally {
    try {
      const [createdOrders] = await dbPool.query(
        'SELECT id, payment_proof_file FROM orders WHERE client_request_id = ?',
        [requestId]
      );
      const cleanupOrderId = orderId || createdOrders[0]?.id;
      proofFile = proofFile || createdOrders[0]?.payment_proof_file;
      if (cleanupOrderId) {
        await dbPool.query('DELETE FROM notifications WHERE order_id = ?', [cleanupOrderId]);
        await dbPool.query('DELETE FROM orders WHERE id = ?', [cleanupOrderId]);
      }
      await dbPool.query('DELETE FROM devices WHERE device_id LIKE ?', [`${deviceId}-%`]);
      if (testUserId) {
        await dbPool.query('DELETE FROM profile_photos WHERE user_id = ?', [testUserId]);
        await dbPool.query('DELETE FROM users WHERE id = ?', [testUserId]);
      }
      if (proofFile) {
        const proofPath = path.join(paymentProofsPath, path.basename(proofFile));
        if (fs.existsSync(proofPath)) fs.unlinkSync(proofPath);
      }
    } finally {
      global.fetch = originalFetch;
      if (httpServer.listening) {
        await new Promise((resolve) => httpServer.close(resolve));
      }
      await dbPool.end();
    }
  }
};

run()
  .then(() => {
    console.log('\nSemua pengujian API MySQL berhasil.');
  })
  .catch((error) => {
    console.error('\nPengujian API MySQL gagal:', error.message);
    process.exitCode = 1;
  });
