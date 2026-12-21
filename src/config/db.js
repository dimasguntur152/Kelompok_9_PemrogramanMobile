require('dotenv').config();
const mysql = require('mysql2/promise');

/**
 * MySQL Database Connection Pool for Kedai Tong Djajakarta
 *
 * Mendukung dua mode konfigurasi:
 * 1. Variabel terpisah (.env lokal XAMPP atau cloud):
 *    - DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, DB_PORT
 * 2. Connection URL cloud (DATABASE_URL atau MYSQL_URL)
 *
 * Opsional SSL/TLS untuk cloud MySQL (Aiven, Railway, TiDB, dll):
 * - DB_SSL=true
 * - DB_SSL_REJECT_UNAUTHORIZED=true|false (default: true)
 */

const buildPoolConfig = () => {
  const connectionUrl = process.env.MYSQL_URL || process.env.DATABASE_URL;
  const useSslFromEnv =
    String(process.env.DB_SSL || '').toLowerCase() === 'true' ||
    String(process.env.DB_SSL || '') === '1';

  const baseOptions = {
    waitForConnections: true,
    connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '10', 10),
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
    connectTimeout: parseInt(process.env.DB_CONNECT_TIMEOUT_MS || '10000', 10),
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
  };

  if (connectionUrl && !process.env.DB_HOST) {
    const parsed = new URL(connectionUrl);
    const sslMode = parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('sslMode');
    const enableSsl = useSslFromEnv || (sslMode && sslMode.toUpperCase() !== 'DISABLED');

    return {
      ...baseOptions,
      host: parsed.hostname,
      port: parseInt(parsed.port || '3306', 10),
      user: decodeURIComponent(parsed.username || 'root'),
      password: decodeURIComponent(parsed.password || ''),
      database: parsed.pathname.replace(/^\//, '') || 'kedai_tong_djajakarta',
      ...(enableSsl
        ? {
            ssl: {
              rejectUnauthorized:
                String(process.env.DB_SSL_REJECT_UNAUTHORIZED || 'true').toLowerCase() !== 'false',
            },
          }
        : {}),
    };
  }

  return {
    ...baseOptions,
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'kedai_tong_djajakarta',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    ...(useSslFromEnv
      ? {
          ssl: {
            rejectUnauthorized:
              String(process.env.DB_SSL_REJECT_UNAUTHORIZED || 'true').toLowerCase() !== 'false',
          },
        }
      : {}),
  };
};

const pool = mysql.createPool(buildPoolConfig());

module.exports = pool;
