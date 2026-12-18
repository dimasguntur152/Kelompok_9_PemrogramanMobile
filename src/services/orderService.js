import { authenticatedFetch } from './apiClient';

const readResponse = async (response, fallbackMessage) => {
  let payload = {};
  try {
    payload = await response.json();
  } catch (_error) {
    payload = {};
  }
  if (!response.ok || payload.success === false) {
    throw new Error(payload.error || fallbackMessage);
  }
  return payload;
};

export const createCustomerOrder = async (order) => {
  const response = await authenticatedFetch('/orders', {
    method: 'POST',
    body: JSON.stringify(order),
  });
  const payload = await readResponse(response, 'Pesanan gagal disimpan. Coba lagi.');
  return payload.data;
};

export const fetchAdminOrders = async () => {
  const response = await authenticatedFetch('/api/admin/orders');
  const payload = await readResponse(response, 'Daftar pesanan gagal dimuat.');
  return Array.isArray(payload.data) ? payload.data : [];
};

export const fetchCustomerOrders = async () => {
  const response = await authenticatedFetch('/orders');
  const payload = await readResponse(response, 'Riwayat pesanan gagal dimuat.');
  return Array.isArray(payload.data) ? payload.data : [];
};

export const updateAdminOrder = async (orderId, updates) => {
  if (updates.status) {
    const statusResponse = await authenticatedFetch(`/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: updates.status }),
    });
    const statusPayload = await readResponse(statusResponse, 'Status pesanan gagal diperbarui.');
    return statusPayload.data || statusPayload.order;
  }

  const response = await authenticatedFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  const payload = await readResponse(response, 'Pesanan gagal diperbarui.');
  return payload.data;
};

export const fetchOrderMessages = async (orderId) => {
  const response = await authenticatedFetch(`/orders/${encodeURIComponent(orderId)}/messages`);
  const payload = await readResponse(response, 'Percakapan gagal dimuat.');
  return Array.isArray(payload.data) ? payload.data : [];
};

export const sendOrderMessage = async (orderId, text) => {
  const response = await authenticatedFetch(`/orders/${encodeURIComponent(orderId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
  const payload = await readResponse(response, 'Pesan gagal dikirim.');
  return payload.data;
};
