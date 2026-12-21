const dbPool = require('../config/db');

const toIsoString = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const parseJson = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const mapMenu = (row) => ({
  id: String(row.id),
  name: row.name,
  description: row.description || '',
  price: Number(row.price),
  image: row.image || null,
  category: row.category,
  label: row.label || null,
  status: row.status,
  createdAt: toIsoString(row.created_at),
  updatedAt: toIsoString(row.updated_at),
});

const mapUser = (row) => ({
  id: String(row.id),
  name: row.name,
  email: row.email,
  role: row.role,
  passwordHash: row.password_hash,
  createdAt: toIsoString(row.created_at),
  updatedAt: toIsoString(row.updated_at),
});

const mapOrderRow = (row) => {
  const createdAt = toIsoString(row.created_at);
  return {
    id: String(row.id),
    orderNumber: row.order_number,
    userId: String(row.user_id),
    clientRequestId: row.client_request_id || undefined,
    userEmail: row.customer_email || '',
    customerName: row.customer_name || '',
    date: createdAt ? new Date(createdAt).toLocaleString('id-ID') : '',
    status: row.status,
    paymentStatus: row.payment_status,
    method: row.method,
    location: row.location || '',
    deliveryNotes: row.delivery_notes || '',
    deliveryFee: Number(row.delivery_fee),
    subtotal: Number(row.subtotal),
    total: Number(row.total),
    paymentProofFile: row.payment_proof_file || null,
    paymentProofSubmittedAt: toIsoString(row.payment_proof_submitted_at),
    paymentVerifiedAt: toIsoString(row.payment_verified_at),
    paymentRejectedAt: toIsoString(row.payment_rejected_at),
    paymentRejectionReason: row.payment_rejection_reason || null,
    completionNotified: Boolean(row.completion_notified),
    createdAt,
    updatedAt: toIsoString(row.updated_at),
  };
};

const mapOrderItem = (row) => ({
  id: row.menu_id === null ? row.menu_name : String(row.menu_id),
  name: row.menu_name,
  price: Number(row.unit_price),
  quantity: Number(row.quantity),
  subtotal: Number(row.line_total),
});

const mapOrderMessage = (row) => {
  const createdAt = toIsoString(row.created_at);
  const date = createdAt ? new Date(createdAt) : new Date();
  return {
    id: String(row.id),
    sender: row.sender_role,
    text: row.message,
    time: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
    createdAt,
  };
};

const mapDevice = (row) => ({
  id: Number(row.id),
  userId: row.user_id === null ? null : String(row.user_id),
  userEmail: row.user_email || null,
  pushToken: row.push_token,
  deviceId: row.device_id || null,
  platform: row.platform || 'mobile',
  deviceName: row.device_name || 'Perangkat Pengguna',
  status: row.status,
  createdAt: toIsoString(row.created_at),
  updatedAt: toIsoString(row.updated_at),
});

const mapNotification = (row) => ({
  id: Number(row.id),
  title: row.title,
  body: row.body,
  data: parseJson(row.data) || {},
  orderId: row.order_id || null,
  targetUserId: row.target_user_id === null ? null : String(row.target_user_id),
  status: row.status,
  targetCount: Number(row.target_count),
  expoResult: parseJson(row.expo_result),
  response: parseJson(row.expo_result),
  createdAt: toIsoString(row.created_at),
  sentAt: toIsoString(row.sent_at),
});

const loadOrderRows = async (rows, connection = dbPool) => {
  if (!rows.length) return [];
  const ids = rows.map((row) => String(row.id));
  const [itemRows] = await connection.query(
    'SELECT * FROM order_items WHERE order_id IN (?) ORDER BY id',
    [ids]
  );
  const [messageRows] = await connection.query(
    'SELECT * FROM order_messages WHERE order_id IN (?) ORDER BY created_at, id',
    [ids]
  );
  const itemsByOrder = new Map(ids.map((id) => [id, []]));
  const messagesByOrder = new Map(ids.map((id) => [id, []]));

  for (const row of itemRows) {
    itemsByOrder.get(String(row.order_id))?.push(mapOrderItem(row));
  }
  for (const row of messageRows) {
    messagesByOrder.get(String(row.order_id))?.push(mapOrderMessage(row));
  }

  return rows.map((row) => {
    const order = mapOrderRow(row);
    order.items = itemsByOrder.get(order.id) || [];
    order.chatMessages = messagesByOrder.get(order.id) || [];
    return order;
  });
};

const getOrder = async (identifier, connection = dbPool) => {
  const value = String(identifier);
  const normalizedOrderNumber = value.startsWith('#') ? value : `#${value}`;
  const [rows] = await connection.query(
    'SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1',
    [value, normalizedOrderNumber]
  );
  const [order] = await loadOrderRows(rows, connection);
  return order || null;
};

const listOrders = async (userId, connection = dbPool) => {
  const [rows] = await connection.query(
    'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC',
    [String(userId)]
  );
  return loadOrderRows(rows, connection);
};

const listAdminOrders = async (connection = dbPool) => {
  const [rows] = await connection.query(
    'SELECT * FROM orders ORDER BY created_at DESC, id DESC'
  );
  return loadOrderRows(rows, connection);
};

module.exports = {
  dbPool,
  getOrder,
  listAdminOrders,
  listOrders,
  mapDevice,
  mapMenu,
  mapNotification,
  mapOrderMessage,
  mapOrderRow,
  mapUser,
};
