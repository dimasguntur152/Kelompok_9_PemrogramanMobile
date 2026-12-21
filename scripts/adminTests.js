/* global __dirname */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
process.env.DATA_STORE = 'json';
const { server } = require('../server');

const httpServer = http.createServer(server);
const databasePath = path.join(__dirname, '..', 'db.json');
const paymentProofsPath = path.join(__dirname, '..', 'private_uploads', 'payment-proofs');

const hashPassword = (password) =>
  crypto.createHash('sha256').update(password).digest('hex');

const request = async (baseUrl, path, options = {}) => {
  const response = await fetch(`${baseUrl}${path}`, options);
  const data = await response.json();
  return { response, data };
};

const createProofForm = (order, { mimeType = 'image/png', fileName = 'proof.png', content } = {}) => {
  const form = new FormData();
  form.append('order', JSON.stringify(order));
  form.append(
    'proof',
    new Blob([content || Buffer.from('89504e470d0a1a0a00000000', 'hex')], { type: mimeType }),
    fileName
  );
  return form;
};

const runAdminTests = async () => {
  const originalDatabase = fs.readFileSync(databasePath, 'utf8');
  const originalProofFiles = new Set(fs.readdirSync(paymentProofsPath));
  const originalFetch = global.fetch;
  const expoPushRequests = [];
  global.fetch = async (input, options = {}) => {
    const requestUrl = typeof input === 'string' ? input : input?.url;
    if (requestUrl === 'https://exp.host/--/api/v2/push/send') {
      const messages = JSON.parse(options.body);
      expoPushRequests.push(messages);
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          data: messages.map(() => ({ status: 'ok', id: 'mocked-expo-ticket' })),
        }),
      };
    }
    return originalFetch(input, options);
  };
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  try {
    const adminLogin = await request(baseUrl, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@gmail.com',
        password: hashPassword('adminsasttishafadimas11'),
      }),
    });
    if (!adminLogin.response.ok || adminLogin.data.user?.role !== 'admin') {
      throw new Error('Kredensial admin atau role JWT tidak valid.');
    }
    console.log('[PASS] Login admin menerbitkan role administrator.');

    const customerLogin = await request(baseUrl, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'civitas@umm.ac.id',
        password: hashPassword('KedaiTong123'),
      }),
    });
    if (!customerLogin.response.ok || customerLogin.data.user?.role === 'admin') {
      throw new Error('Login customer berubah atau gagal.');
    }
    console.log('[PASS] Login customer tetap berada pada role customer.');

    const adminPushToken = `ExponentPushToken[Admin-${crypto.randomBytes(8).toString('hex')}]`;
    const customerPushToken = `ExponentPushToken[Customer-${crypto.randomBytes(8).toString('hex')}]`;
    const registerAdminDevice = await request(baseUrl, '/api/notifications/register-device', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pushToken: adminPushToken, platform: 'ios', deviceName: 'Admin test device' }),
    });
    const registerCustomerDevice = await request(baseUrl, '/api/notifications/register-device', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pushToken: customerPushToken, platform: 'ios', deviceName: 'Customer test device' }),
    });
    if (!registerAdminDevice.response.ok || !registerCustomerDevice.response.ok) {
      throw new Error('Perangkat uji admin dan customer gagal didaftarkan.');
    }

    const adminOrders = await request(baseUrl, '/api/admin/orders', {
      headers: { Authorization: `Bearer ${adminLogin.data.access_token}` },
    });
    if (!adminOrders.response.ok || !Array.isArray(adminOrders.data.data)) {
      throw new Error('Admin tidak dapat membaca daftar pesanan.');
    }
    console.log('[PASS] Admin dapat membaca seluruh daftar pesanan.');

    const customerOrders = await request(baseUrl, '/api/admin/orders', {
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
    });
    if (customerOrders.response.status !== 403) {
      throw new Error('Customer dapat mengakses daftar admin.');
    }
    console.log('[PASS] Customer ditolak dari endpoint daftar admin.');

    const menuMutation = await request(baseUrl, '/menus', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'menu tidak sah' }),
    });
    if (menuMutation.response.status !== 403) {
      throw new Error('Customer dapat mengubah data menu.');
    }
    console.log('[PASS] Customer ditolak dari perubahan data menu.');

    const unauthenticatedStatus = await request(baseUrl, '/orders/TDJ-002/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Selesai' }),
    });
    if (unauthenticatedStatus.response.status !== 401) {
      throw new Error('Endpoint status pesanan menerima request tanpa token.');
    }
    console.log('[PASS] Endpoint status pesanan mewajibkan token.');

    const orderWithoutProof = await request(baseUrl, '/orders', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        method: 'Ambil di Kedai',
        items: [{ id: '1', quantity: 2 }],
      }),
    });
    if (orderWithoutProof.response.status !== 400) {
      throw new Error('Backend menerima pesanan tanpa bukti pembayaran.');
    }

    const unsupportedProof = await request(baseUrl, '/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
      body: createProofForm({}, { mimeType: 'image/svg+xml', fileName: 'proof.svg' }),
    });
    if (
      unsupportedProof.response.status !== 400 ||
      !unsupportedProof.data.error?.includes('Format bukti tidak didukung') ||
      !unsupportedProof.data.error.includes('HEIC/HEIF')
    ) {
      throw new Error('Format bukti yang ditolak tidak menampilkan penjelasan dan daftar format yang didukung.');
    }

    const newOrder = await request(baseUrl, '/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
      body: createProofForm({
        requestId: 'customer-order-request-001',
        method: 'Ambil di Kedai',
        items: [{ id: '1', quantity: 2 }],
      }, {
        mimeType: 'image/gif',
        fileName: 'proof.gif',
        content: Buffer.from('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', 'base64'),
      }),
    });
    if (newOrder.response.status !== 201 || newOrder.data.data.total !== 26000) {
      throw new Error('Order tidak tersimpan dengan total yang dihitung server.');
    }
    const orderId = newOrder.data.data.id;
    if (
      newOrder.data.data.status !== 'Menunggu Konfirmasi Admin' ||
      newOrder.data.data.paymentStatus !== 'Menunggu konfirmasi' ||
      newOrder.data.data.hasPaymentProof !== true
    ) {
      throw new Error('Pesanan baru tidak masuk antrean verifikasi dengan bukti pembayaran.');
    }
    const orderPushMessages = expoPushRequests.flat().filter(
      (message) => message.data?.orderId === newOrder.data.data.id
    );
    const testDatabase = JSON.parse(fs.readFileSync(databasePath, 'utf8'));
    const adminUsers = (testDatabase.users || []).filter((user) => user.role === 'admin');
    const adminUserIds = new Set(adminUsers.map((user) => String(user.id)));
    const adminEmails = new Set(
      adminUsers.map((user) => String(user.email || '').trim().toLowerCase())
    );
    const expectedAdminTokens = new Set(
      (testDatabase.devices || [])
        .filter((device) =>
          device.status === 'active' &&
          (
            adminUserIds.has(String(device.userId)) ||
            adminEmails.has(String(device.userEmail || '').trim().toLowerCase())
          )
        )
        .map((device) => device.pushToken)
    );
    if (
      orderPushMessages.length < 1 ||
      orderPushMessages.some(
        (message) =>
          !expectedAdminTokens.has(message.to) ||
          message.title !== 'Pesanan Baru Masuk' ||
          message.to === customerPushToken
      ) ||
      !orderPushMessages.some((message) => message.to === adminPushToken)
    ) {
      throw new Error('Pesanan baru tidak mengirim push notification hanya ke perangkat admin.');
    }
    console.log('[PASS] Pesanan baru mengirim push notification hanya ke perangkat admin.');
    console.log('[PASS] Order baru masuk antrean verifikasi dengan bukti pembayaran.');

    const duplicateOrder = await request(baseUrl, '/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
      body: createProofForm({
        requestId: 'customer-order-request-001',
        method: 'Ambil di Kedai',
        items: [{ id: '1', quantity: 2 }],
      }),
    });
    if (duplicateOrder.response.status !== 200 || duplicateOrder.data.data.id !== newOrder.data.data.id) {
      throw new Error('Pengiriman ulang request membuat pesanan duplikat.');
    }
    if (
      expoPushRequests.flat().filter((message) => message.data?.orderId === newOrder.data.data.id).length !== 1
    ) {
      throw new Error('Pengiriman ulang pesanan mengirim notifikasi duplikat.');
    }
    console.log('[PASS] Request pesanan yang diulang aman dari order duplikat.');

    const unauthenticatedOrderDetail = await request(baseUrl, `/orders/${orderId}`);
    const customerOrderDetail = await request(baseUrl, `/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
    });
    if (
      unauthenticatedOrderDetail.response.status !== 401 ||
      customerOrderDetail.response.status !== 200 ||
      customerOrderDetail.data.data.paymentProofFile !== undefined
    ) {
      throw new Error('Detail order atau metadata bukti dapat diakses tanpa perlindungan.');
    }

    const internalOrder = JSON.parse(fs.readFileSync(databasePath, 'utf8')).orders.find((order) => order.id === orderId);
    const publicProofPath = await fetch(`${baseUrl}/uploads/payment-proofs/${internalOrder.paymentProofFile}`);
    if (publicProofPath.status !== 404) {
      throw new Error('File bukti pembayaran dapat diakses melalui folder publik.');
    }

    const directOrderMutation = await request(baseUrl, `/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${customerLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ paymentStatus: 'Lunas' }),
    });
    if (directOrderMutation.response.status !== 404) {
      throw new Error('Customer dapat memutasi order lewat endpoint JSON Server.');
    }
    console.log('[PASS] Detail dan bukti order tidak bocor lewat JSON Server atau folder publik.');

    const customerStatusChange = await request(baseUrl, `/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${customerLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'Selesai' }),
    });
    if (customerStatusChange.response.status !== 403) {
      throw new Error('Customer dapat mengubah status order.');
    }
    console.log('[PASS] Customer tidak dapat memalsukan status pesanan.');

    const paymentConfirmation = await request(baseUrl, `/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ paymentStatus: 'Lunas' }),
    });
    if (paymentConfirmation.response.status !== 400) {
      throw new Error('Admin dapat mengubah status lunas tanpa endpoint verifikasi bukti.');
    }
    const prematureStatusChange = await request(baseUrl, `/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'Diproses' }),
    });
    if (prematureStatusChange.response.status !== 409) {
      throw new Error('Admin dapat memproses order sebelum pembayaran diverifikasi.');
    }
    const missingRejectionReason = await request(baseUrl, `/api/admin/orders/${orderId}/payment-decision`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decision: 'reject', reason: '' }),
    });
    if (missingRejectionReason.response.status !== 400) {
      throw new Error('Backend menerima penolakan tanpa alasan.');
    }

    const rejectedPayment = await request(baseUrl, `/api/admin/orders/${orderId}/payment-decision`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decision: 'reject', reason: 'Nominal transaksi tidak sesuai.' }),
    });
    if (
      !rejectedPayment.response.ok ||
      rejectedPayment.data.data.paymentStatus !== 'Ditolak' ||
      rejectedPayment.data.data.paymentRejectionReason !== 'Nominal transaksi tidak sesuai.'
    ) {
      throw new Error('Admin gagal menolak pembayaran beserta alasannya.');
    }
    console.log('[PASS] Penolakan admin mewajibkan alasan dan tersimpan.');

    const retryProof = await request(baseUrl, `/orders/${orderId}/payment-proof`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
      body: createProofForm({}, {
        mimeType: 'image/heic',
        fileName: 'proof.heic',
        content: Buffer.from([
          0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
          0x00, 0x00, 0x00, 0x00, 0x6d, 0x69, 0x66, 0x31, 0x68, 0x65, 0x69, 0x63,
        ]),
      }),
    });
    if (
      !retryProof.response.ok ||
      retryProof.data.data.paymentStatus !== 'Menunggu konfirmasi' ||
      retryProof.data.data.status !== 'Menunggu Konfirmasi Admin'
    ) {
      throw new Error(
        `Customer tidak dapat mengirim ulang bukti yang ditolak (${retryProof.response.status}): ${retryProof.data.error || retryProof.data.message || 'respons tidak valid'}.`
      );
    }

    const customerProofAccess = await fetch(`${baseUrl}/api/admin/orders/${orderId}/payment-proof`, {
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
    });
    if (customerProofAccess.status !== 403) {
      throw new Error('Customer dapat mengakses endpoint bukti pembayaran khusus admin.');
    }
    const adminProofAccess = await fetch(`${baseUrl}/api/admin/orders/${orderId}/payment-proof`, {
      headers: { Authorization: `Bearer ${adminLogin.data.access_token}` },
    });
    if (adminProofAccess.status !== 200 || !adminProofAccess.headers.get('content-type')?.includes('image/heic')) {
      throw new Error('Admin tidak dapat melihat file bukti pembayaran.');
    }

    const approvedPayment = await request(baseUrl, `/api/admin/orders/${orderId}/payment-decision`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decision: 'approve' }),
    });
    if (
      !approvedPayment.response.ok ||
      approvedPayment.data.data.paymentStatus !== 'Lunas' ||
      approvedPayment.data.data.status !== 'Menunggu'
    ) {
      throw new Error('Konfirmasi admin tidak mengesahkan pembayaran.');
    }
    console.log('[PASS] Pembayaran hanya lunas setelah admin memverifikasi bukti.');

    const adminStatusChange = await request(baseUrl, `/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'Diproses' }),
    });
    if (!adminStatusChange.response.ok || adminStatusChange.data.order?.status !== 'Diproses') {
      throw new Error('Admin tidak dapat memperbarui status pemrosesan order.');
    }
    console.log('[PASS] Admin dapat memperbarui status proses order.');

    const customerMessage = await request(baseUrl, `/orders/${orderId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: 'Saya menunggu di GKB 2.' }),
    });
    if (customerMessage.response.status !== 201 || customerMessage.data.data.sender !== 'customer') {
      throw new Error('Customer tidak dapat mengirim pesan ke order miliknya.');
    }

    const adminMessage = await request(baseUrl, `/orders/${orderId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminLogin.data.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: 'Baik, pesanan segera kami antar.' }),
    });
    const sharedMessages = await request(baseUrl, `/orders/${orderId}/messages`, {
      headers: { Authorization: `Bearer ${customerLogin.data.access_token}` },
    });
    if (
      adminMessage.response.status !== 201 ||
      adminMessage.data.data.sender !== 'seller' ||
      sharedMessages.data.data.length !== 2
    ) {
      throw new Error('Percakapan admin dan customer tidak tersinkron.');
    }
    console.log('[PASS] Chat customer dan admin tersimpan dalam percakapan yang sama.');
  } finally {
    await new Promise((resolve) => httpServer.close(resolve));
    global.fetch = originalFetch;
    fs.writeFileSync(databasePath, originalDatabase, 'utf8');
    for (const fileName of fs.readdirSync(paymentProofsPath)) {
      if (!originalProofFiles.has(fileName)) {
        fs.unlinkSync(path.join(paymentProofsPath, fileName));
      }
    }
  }
};

runAdminTests().catch((error) => {
  console.error(`[FAIL] ${error.message}`);
  process.exitCode = 1;
});