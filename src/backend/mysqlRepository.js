const dbPool = require('../config/db');

const toIsoString = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const WIB_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const UTC_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const getDateParts = (formatter, date) => {
  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return parts;
};

// Legacy rows written before UTC standardization (TDJ-001..TDJ-015 from local XAMPP /
// WIB Node backend without timezone: 'Z') stored created_at as WIB wall-clock.
// Also guard any row where created_at is >60s ahead of TiDB UTC updated_at.
const LEGACY_WIB_ORDER_CUTOFF_NUM = 15;

const isLegacyWibCreatedAt = (orderId, createdAtIso, updatedAtIso) => {
  if (typeof orderId === 'string') {
    const match = orderId.match(/^TDJ-(\d+)$/);
    if (match && Number(match[1]) <= LEGACY_WIB_ORDER_CUTOFF_NUM) {
      return true;
    }
  }
  if (!createdAtIso || !updatedAtIso) return false;
  const createdMs = new Date(createdAtIso).getTime();
  const updatedMs = new Date(updatedAtIso).getTime();
  if (Number.isNaN(createdMs) || Number.isNaN(updatedMs)) return false;
  return createdMs - updatedMs > 60_000;
};

const formatOrderDateWib = (orderId, createdAtIso, updatedAtIso) => {
  if (!createdAtIso) return '';
  const date = new Date(createdAtIso);
  if (Number.isNaN(date.getTime())) return '';
  const formatter = isLegacyWibCreatedAt(orderId, createdAtIso, updatedAtIso)
    ? UTC_PARTS_FORMATTER
    : WIB_PARTS_FORMATTER;
  const p = getDateParts(formatter, date);
  return `${p.day}/${p.month}/${p.year}, ${p.hour}.${p.minute}.${p.second} WIB`;
};

const formatMessageTimeWib = (createdAtIso) => {
  const date = createdAtIso ? new Date(createdAtIso) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  const p = getDateParts(WIB_PARTS_FORMATTER, date);
  return `${p.hour}:${p.minute}`;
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
  const updatedAt = toIsoString(row.updated_at);
  return {
    id: String(row.id),
    orderNumber: row.order_number,
    userId: String(row.user_id),
    clientRequestId: row.client_request_id || undefined,
    userEmail: row.customer_email || '',
    customerName: row.customer_name || '',
    date: formatOrderDateWib(row.id, createdAt, updatedAt),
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
    updatedAt,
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
  return {
    id: String(row.id),
    sender: row.sender_role,
    text: row.message,
    time: formatMessageTimeWib(createdAt),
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
  let itemRows;
  let messageRows;
  if (connection === dbPool) {
    [[itemRows], [messageRows]] = await Promise.all([
      connection.query(
        'SELECT * FROM order_items WHERE order_id IN (?) ORDER BY id',
        [ids]
      ),
      connection.query(
        'SELECT * FROM order_messages WHERE order_id IN (?) ORDER BY created_at, id',
        [ids]
      ),
    ]);
  } else {
    [itemRows] = await connection.query(
      'SELECT * FROM order_items WHERE order_id IN (?) ORDER BY id',
      [ids]
    );
    [messageRows] = await connection.query(
      'SELECT * FROM order_messages WHERE order_id IN (?) ORDER BY created_at, id',
      [ids]
    );
  }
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
    `SELECT * FROM orders
     WHERE user_id = ?
     ORDER BY
       CASE WHEN id REGEXP '^TDJ-[0-9]+$' THEN 0 ELSE 1 END,
       CAST(SUBSTRING(id, 5) AS UNSIGNED) DESC,
       created_at DESC,
       id DESC`,
    [String(userId)]
  );
  return loadOrderRows(rows, connection);
};

const listAdminOrders = async (connection = dbPool) => {
  const [rows] = await connection.query(
    `SELECT * FROM orders
     ORDER BY
       CASE WHEN id REGEXP '^TDJ-[0-9]+$' THEN 0 ELSE 1 END,
       CAST(SUBSTRING(id, 5) AS UNSIGNED) DESC,
       created_at DESC,
       id DESC`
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
