/* global __dirname */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { server } = require('../server');

const httpServer = http.createServer(server);
const databasePath = path.join(__dirname, '..', 'db.json');

const hashPassword = (password) =>
  crypto.createHash('sha256').update(password).digest('hex');

const request = async (baseUrl, path, options = {}) => {
  const response = await fetch(`${baseUrl}${path}`, options);
  const data = await response.json();
  return { response, data };
};

const runAdminTests = async () => {
  const originalDatabase = fs.readFileSync(databasePath, 'utf8');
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

    const newOrder = await request(baseUrl, '/orders', {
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
    if (newOrder.response.status !== 201 || newOrder.data.data.total !== 26000) {
      throw new Error('Order tidak tersimpan dengan total yang dihitung server.');
    }
    const orderId = newOrder.data.data.id;
    console.log('[PASS] Order customer tersimpan dan total dihitung backend.');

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
    if (!paymentConfirmation.response.ok || paymentConfirmation.data.data.paymentStatus !== 'Lunas') {
      throw new Error('Admin tidak dapat mengonfirmasi pembayaran.');
    }
    console.log('[PASS] Admin dapat mengonfirmasi pembayaran order.');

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
    fs.writeFileSync(databasePath, originalDatabase, 'utf8');
  }
};

runAdminTests().catch((error) => {
  console.error(`[FAIL] ${error.message}`);
  process.exitCode = 1;
});