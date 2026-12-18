import { Platform } from 'react-native';
import { authenticatedFetch, getBaseUrl } from './apiClient';
import { getItem } from './secureStoreService';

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

const appendImage = async (formData, fieldName, imageAsset) => {
  const imageUri = typeof imageAsset === 'string' ? imageAsset : imageAsset?.uri;
  if (!imageUri) throw new Error('Bukti pembayaran tidak dapat dibaca.');
  if (Platform.OS === 'web') {
    const response = await fetch(imageUri);
    if (!response.ok) throw new Error('Bukti pembayaran tidak dapat dibaca.');
    const imageBlob = await response.blob();
    const assetType = typeof imageAsset === 'object' ? imageAsset.mimeType : null;
    const mimeType = ['image/jpeg', 'image/png', 'image/webp'].includes(imageBlob.type)
      ? imageBlob.type
      : ['image/jpeg', 'image/png', 'image/webp'].includes(assetType)
        ? assetType
        : 'image/jpeg';
    const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const fileName = typeof imageAsset === 'object' && imageAsset.fileName
      ? imageAsset.fileName
      : `bukti-pembayaran.${extension}`;
    formData.append(fieldName, imageBlob, fileName);
    return;
  }

  const assetType = typeof imageAsset === 'object' ? imageAsset.mimeType : null;
  const uriExtension = imageUri.split('?')[0].split('.').pop()?.toLowerCase();
  const mimeType = ['image/jpeg', 'image/png', 'image/webp'].includes(assetType)
    ? assetType
    : uriExtension === 'png'
      ? 'image/png'
      : uriExtension === 'webp'
        ? 'image/webp'
        : 'image/jpeg';
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  formData.append(fieldName, {
    uri: imageUri,
    name: typeof imageAsset === 'object' && imageAsset.fileName
      ? imageAsset.fileName
      : `bukti-pembayaran.${extension}`,
    type: mimeType,
  });
};

const createProofFormData = async (order, proofUri) => {
  if (!proofUri) throw new Error('Pilih bukti pembayaran terlebih dahulu.');
  const formData = new FormData();
  formData.append('order', JSON.stringify(order));
  await appendImage(formData, 'proof', proofUri);
  return formData;
};

export const createCustomerOrder = async (order, proofUri) => {
  const body = await createProofFormData(order, proofUri);
  const response = await authenticatedFetch('/orders', {
    method: 'POST',
    body,
  });
  const payload = await readResponse(response, 'Pesanan gagal disimpan. Coba lagi.');
  return payload.data;
};

export const resubmitPaymentProof = async (orderId, proofUri) => {
  const token = await getItem('access_token');
  if (!token) throw new Error('Sesi Anda berakhir. Silakan masuk kembali.');

  const formData = new FormData();
  await appendImage(formData, 'proof', proofUri);
  const response = await fetch(
    `${getBaseUrl()}/orders/${encodeURIComponent(orderId)}/payment-proof`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    }
  );
  const payload = await readResponse(response, 'Bukti pembayaran gagal dikirim.');
  return payload.data;
};

export const fetchAdminOrders = async () => {
  const response = await authenticatedFetch('/api/admin/orders');
  const payload = await readResponse(response, 'Daftar pesanan gagal dimuat.');
  return Array.isArray(payload.data) ? payload.data : [];
};

export const fetchAdminPaymentProof = async (orderId) => {
  const token = await getItem('access_token');
  if (!token) throw new Error('Sesi Anda berakhir. Silakan masuk kembali.');
  const response = await fetch(
    `${getBaseUrl()}/api/admin/orders/${encodeURIComponent(orderId)}/payment-proof`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || 'Bukti pembayaran gagal dimuat.');
  }

  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Bukti pembayaran gagal dibaca.'));
    reader.readAsDataURL(blob);
  });
};

export const decideAdminPayment = async (orderId, decision, reason = '') => {
  const response = await authenticatedFetch(
    `/api/admin/orders/${encodeURIComponent(orderId)}/payment-decision`,
    {
      method: 'PATCH',
      body: JSON.stringify({ decision, reason }),
    }
  );
  const payload = await readResponse(response, 'Keputusan pembayaran gagal disimpan.');
  return payload.data;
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
