/* global __dirname */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const dbPool = require('../src/config/db');

const PREFERRED_TABLE_ORDER = [
  'users',
  'menus',
  'orders',
  'order_items',
  'order_messages',
  'devices',
  'notifications',
  'profile_photos',
  'payment_proofs',
  'menu_images',
];

const PAYMENT_PROOFS_DIR = path.join(__dirname, '..', 'private_uploads', 'payment-proofs');
const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.tif': 'image/tiff',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.avif': 'image/avif',
};

const normalizeCreateTableSql = (sql) =>
  sql.replace(
    /longtext\s+CHARACTER SET\s+utf8mb4\s+COLLATE\s+utf8mb4_bin\s+DEFAULT\s+NULL\s+CHECK\s*\(json_valid\([^)]+\)\)/gi,
    'longtext DEFAULT NULL'
  );

const parseOutPath = () => {
  const outArg = process.argv.find((arg) => arg.startsWith('--out='));
  if (outArg) {
    return path.resolve(process.cwd(), outArg.slice('--out='.length));
  }
  return path.join(__dirname, '..', 'backups', 'kedai_tong_djajakarta_backup.sql');
};

const formatSqlDate = (date) => {
  const pad = (num) => String(num).padStart(2, '0');
  return (
    `'${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}'`
  );
};

const formatSqlValue = (value) => {
  if (value === null || value === undefined) return 'NULL';
  if (Buffer.isBuffer(value)) {
    return value.length === 0 ? "''" : `UNHEX('${value.toString('hex')}')`;
  }
  if (value instanceof Date) {
    return formatSqlDate(value);
  }
  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  if (typeof value === 'object') {
    return dbPool.escape(JSON.stringify(value));
  }
  return dbPool.escape(String(value));
};

const orderTables = (tableNames) => {
  const orderIndex = new Map(PREFERRED_TABLE_ORDER.map((name, idx) => [name, idx]));
  return [...tableNames].sort((a, b) => {
    const idxA = orderIndex.has(a) ? orderIndex.get(a) : Number.MAX_SAFE_INTEGER;
    const idxB = orderIndex.has(b) ? orderIndex.get(b) : Number.MAX_SAFE_INTEGER;
    if (idxA !== idxB) return idxA - idxB;
    return a.localeCompare(b);
  });
};

const backupDatabase = async () => {
  const outPath = parseOutPath();
  const dbName = process.env.DB_NAME || 'kedai_tong_djajakarta';

  const [tableRows] = await dbPool.query('SHOW TABLES');
  const rawTables = tableRows.map((row) => Object.values(row)[0]);
  const tables = orderTables(rawTables);

  const chunks = [];
  chunks.push(`-- Kedai Tong Djajakarta MySQL Backup`);
  chunks.push(`-- Source Database: ${dbName}`);
  chunks.push(`-- Generated At: ${new Date().toISOString()}`);
  chunks.push(`-- Mode: Read-Only Export (Structure + Data)`);
  chunks.push('');
  const offsetMinutes = -new Date().getTimezoneOffset();
  const offsetSign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const offsetString = `${offsetSign}${String(Math.floor(absOffset / 60)).padStart(2, '0')}:${String(absOffset % 60).padStart(2, '0')}`;

  chunks.push('SET NAMES utf8mb4;');
  chunks.push(`SET TIME_ZONE = '${offsetString}';`);
  chunks.push("SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';");
  chunks.push('SET FOREIGN_KEY_CHECKS = 0;');
  chunks.push('');

  const summary = [];

  for (const table of tables) {
    const [createRows] = await dbPool.query('SHOW CREATE TABLE ??', [table]);
    const createSql = normalizeCreateTableSql(createRows[0]['Create Table']);

    chunks.push(`-- --------------------------------------------------------`);
    chunks.push(`-- Table structure for \`${table}\``);
    chunks.push(`-- --------------------------------------------------------`);
    chunks.push(`DROP TABLE IF EXISTS \`${table}\`;`);
    chunks.push(`${createSql};`);
    chunks.push('');

    const [rows] = await dbPool.query('SELECT * FROM ??', [table]);
    let effectiveRows = rows;
    if (table === 'payment_proofs' && rows.length === 0) {
      const [ordersWithProof] = await dbPool.query(
        'SELECT id, payment_proof_file FROM orders WHERE payment_proof_file IS NOT NULL'
      );
      effectiveRows = ordersWithProof
        .map((order) => {
          const fileName = path.basename(String(order.payment_proof_file || ''));
          const fullPath = path.join(PAYMENT_PROOFS_DIR, fileName);
          if (!fileName || !fs.existsSync(fullPath)) return null;
          return {
            file_name: fileName,
            order_id: String(order.id),
            mime_type: MIME_BY_EXT[path.extname(fileName).toLowerCase()] || 'image/jpeg',
            image_data: fs.readFileSync(fullPath),
          };
        })
        .filter(Boolean);
    }
    summary.push({ table, rows: effectiveRows.length });

    if (effectiveRows.length > 0) {
      const columns = Object.keys(effectiveRows[0]);
      const quotedColumns = columns.map((col) => `\`${col}\``).join(', ');
      const hasBlobColumn = effectiveRows.some((row) =>
        columns.some((col) => Buffer.isBuffer(row[col]))
      );
      const batchSize = hasBlobColumn ? 1 : 50;

      chunks.push(`-- Dumping data for \`${table}\` (${effectiveRows.length} rows)`);
      for (let i = 0; i < effectiveRows.length; i += batchSize) {
        const batch = effectiveRows.slice(i, i + batchSize);
        const valueTuples = batch.map((row) => {
          const vals = columns.map((col) => formatSqlValue(row[col])).join(', ');
          return `(${vals})`;
        });
        chunks.push(
          `INSERT INTO \`${table}\` (${quotedColumns}) VALUES\n  ${valueTuples.join(',\n  ')};`
        );
      }
      chunks.push('');
    }
  }

  if (!tables.includes('payment_proofs')) {
    chunks.push('-- --------------------------------------------------------');
    chunks.push('-- Table structure for `payment_proofs` (cloud file persistence)');
    chunks.push('-- --------------------------------------------------------');
    chunks.push('DROP TABLE IF EXISTS `payment_proofs`;');
    chunks.push(`CREATE TABLE \`payment_proofs\` (
  \`file_name\` varchar(255) NOT NULL,
  \`order_id\` varchar(32) NOT NULL,
  \`mime_type\` varchar(64) NOT NULL,
  \`image_data\` longblob NOT NULL,
  \`created_at\` datetime NOT NULL DEFAULT current_timestamp(),
  \`updated_at\` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (\`file_name\`),
  KEY \`idx_payment_proofs_order_id\` (\`order_id\`),
  CONSTRAINT \`fk_payment_proofs_order\` FOREIGN KEY (\`order_id\`) REFERENCES \`orders\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    chunks.push('');

    const [ordersWithProof] = await dbPool.query(
      'SELECT id, payment_proof_file FROM orders WHERE payment_proof_file IS NOT NULL'
    );
    let exportedProofCount = 0;
    for (const order of ordersWithProof) {
      const fileName = path.basename(String(order.payment_proof_file || ''));
      const fullPath = path.join(PAYMENT_PROOFS_DIR, fileName);
      if (!fileName || !fs.existsSync(fullPath)) continue;
      const buffer = fs.readFileSync(fullPath);
      const mimeType = MIME_BY_EXT[path.extname(fileName).toLowerCase()] || 'image/jpeg';
      chunks.push(
        `INSERT INTO \`payment_proofs\` (\`file_name\`, \`order_id\`, \`mime_type\`, \`image_data\`) VALUES (${dbPool.escape(fileName)}, ${dbPool.escape(String(order.id))}, ${dbPool.escape(mimeType)}, ${formatSqlValue(buffer)});`
      );
      exportedProofCount++;
    }
    if (exportedProofCount > 0) chunks.push('');
    summary.push({ table: 'payment_proofs (from disk)', rows: exportedProofCount });
  }

  if (!tables.includes('menu_images')) {
    chunks.push('-- --------------------------------------------------------');
    chunks.push('-- Table structure for `menu_images` (cloud file persistence)');
    chunks.push('-- --------------------------------------------------------');
    chunks.push('DROP TABLE IF EXISTS `menu_images`;');
    chunks.push(`CREATE TABLE \`menu_images\` (
  \`file_name\` varchar(255) NOT NULL,
  \`mime_type\` varchar(64) NOT NULL,
  \`image_data\` longblob NOT NULL,
  \`created_at\` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (\`file_name\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    chunks.push('');
  }

  chunks.push('SET FOREIGN_KEY_CHECKS = 1;');
  chunks.push('');

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, chunks.join('\n'), 'utf8');

  console.log(`Backup SQL berhasil dibuat: ${outPath}`);
  for (const item of summary) {
    console.log(`- ${item.table}: ${item.rows} baris`);
  }
};

backupDatabase()
  .catch((error) => {
    console.error('[Backup SQL Gagal]', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await dbPool.end();
  });
