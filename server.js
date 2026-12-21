/* global __dirname */
/**
 * Kedai Tong Djajakarta - Backend Server
 * Week 5: From API to Secure API
 * 
 * Features:
 * - Public REST API for menus (Week 4 compatibility)
 * - Secure Token-Based Authentication (JWT)
 * - Password hashing with bcryptjs (Salt rounds: 10)
 * - Protected endpoints with Bearer Token verification
 * - Token revocation mechanism upon logout
 * - Zero leakage of sensitive data (no password/hash in responses or logs)
 */

require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jsonServer = require('json-server');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const express = require('express');
const dbPool = require('./src/config/db');
const registerMysqlRoutes = require('./src/backend/mysqlRoutes');

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'kedai_tong_djajakarta_super_secret_jwt_key_2026_umm';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  console.warn('[Security WARN] JWT_SECRET belum diatur di environment production!');
}
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1h';
const DB_FILE = path.join(__dirname, 'db.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const PAYMENT_PROOFS_DIR = path.join(__dirname, 'private_uploads', 'payment-proofs');
const PAYMENT_PROOF_EXTENSIONS = Object.freeze({
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/tiff': '.tif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/avif': '.avif',
});
const PAYMENT_PROOF_MIME_TYPES = Object.freeze(
  Object.fromEntries(Object.entries(PAYMENT_PROOF_EXTENSIONS).map(([mimeType, extension]) => [extension, mimeType]))
);
const PAYMENT_PROOF_FORMATS_LABEL = 'JPG, PNG, WEBP, GIF, BMP, TIFF, HEIC/HEIF, atau AVIF';

function hasIsoBmffBrand(buffer, acceptedBrands) {
  if (buffer.length < 16 || buffer.toString('ascii', 4, 8) !== 'ftyp') return false;
  const boxSize = buffer.readUInt32BE(0);
  const boxEnd = boxSize === 0 ? buffer.length : Math.min(buffer.length, boxSize);
  if (acceptedBrands.includes(buffer.toString('ascii', 8, 12))) return true;
  for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
    if (acceptedBrands.includes(buffer.toString('ascii', offset, offset + 4))) return true;
  }
  return false;
}

function isValidPaymentProof(buffer, mimeType) {
  switch (mimeType) {
    case 'image/jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/webp':
      return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP';
    case 'image/gif':
      return buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6));
    case 'image/bmp':
      return buffer.length >= 2 && buffer.toString('ascii', 0, 2) === 'BM';
    case 'image/tiff':
      return buffer.length >= 4 && (
        buffer.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) ||
        buffer.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a])) ||
        buffer.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2b, 0x00])) ||
        buffer.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2b]))
      );
    case 'image/heic':
      return hasIsoBmffBrand(buffer, ['heic', 'heix', 'hevc', 'hevx']);
    case 'image/heif':
      return hasIsoBmffBrand(buffer, ['mif1', 'msf1', 'heic', 'heix', 'hevc', 'hevx']);
    case 'image/avif':
      return hasIsoBmffBrand(buffer, ['avif', 'avis']);
    default:
      return false;
  }
}

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PAYMENT_PROOFS_DIR, { recursive: true });

// Akun Demo Kedai Tong Djajakarta (Mendukung hash SHA-256 dari Frontend & Plaintext)
const DEMO_EMAIL = 'civitas@umm.ac.id';
const DEMO_PASSWORD_RAW = 'KedaiTong123';
const DEMO_PASSWORD_HASH = crypto.createHash('sha256').update(DEMO_PASSWORD_RAW).digest('hex');
const ADMIN_EMAIL = 'admin@gmail.com';
const DATA_STORE = String(process.env.DATA_STORE || 'json').toLowerCase();
const USE_MYSQL = DATA_STORE === 'mysql';

const server = jsonServer.create();
server.set('trust proxy', 1);
const router = !USE_MYSQL && fs.existsSync(DB_FILE) ? jsonServer.router(DB_FILE) : null;
const mysqlApiRouter = express.Router();
const middlewares = jsonServer.defaults();

// Set of revoked tokens (Token Blacklist for secure logout)
const revokedTokens = new Set();

server.use(middlewares);
server.use('/uploads', express.static(UPLOADS_DIR));
server.use(jsonServer.bodyParser);
server.use((req, res, next) => {
  if (!USE_MYSQL) return next();
  return mysqlApiRouter(req, res, (error) => {
    if (error) return next(error);
    return res.status(404).json({ success: false, error: 'Endpoint tidak ditemukan.' });
  });
});

// =========================================================================
// HELPER FUNCTIONS
// =========================================================================

/**
 * Safely read db.json data
 */
function readDb() {
  const raw = fs.readFileSync(DB_FILE, 'utf-8');
  return JSON.parse(raw);
}

/**
 * Safely write db.json data
 */
function writeDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

/**
 * Sanitize user object to remove password/hash before sending to client
 */
function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role || 'Civitas Akademika • Kampus 3 UMM',
  };
}

// =========================================================================
// AUTHENTICATION MIDDLEWARE (verifyToken)
// =========================================================================

function verifyToken(req, res, next) {
  const authHeader = req.headers['authorization'] || req.headers['Authorization'];

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Token tidak valid atau sesi telah berakhir',
      error: 'Akses ditolak: Token autentikasi diperlukan (Authorization: Bearer <token>).',
    });
  }

  const token = authHeader.substring(7).trim();

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Token tidak valid atau sesi telah berakhir',
      error: 'Akses ditolak: Token kosong.',
    });
  }

  // Check if token was revoked (e.g. after logout)
  if (revokedTokens.has(token)) {
    return res.status(401).json({
      success: false,
      message: 'Token tidak valid atau sesi telah berakhir',
      error: 'Akses ditolak: Token telah dicabut (revoked). Silakan login kembali.',
    });
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          message: 'Token tidak valid atau sesi telah berakhir',
          error: 'Akses ditolak: Token telah kedaluwarsa (expired). Silakan login kembali.',
        });
      }
      return res.status(401).json({
        success: false,
        message: 'Token tidak valid atau sesi telah berakhir',
        error: 'Akses ditolak: Token tidak valid.',
      });
    }

    req.user = decoded;
    req.token = token;
    next();
  });
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ success: false, error: 'Akses khusus administrator.' });
  }
  next();
}

function canAccessOrder(req, order) {
  return req.user?.role === 'admin' || String(order?.userId) === String(req.user?.sub);
}

function publicOrder(order) {
  const { paymentProofFile, clientRequestId, ...safeOrder } = order;
  return {
    ...safeOrder,
    hasPaymentProof: Boolean(paymentProofFile),
  };
}

const paymentProofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!Object.prototype.hasOwnProperty.call(PAYMENT_PROOF_EXTENSIONS, file.mimetype?.toLowerCase())) {
      const error = new Error(`Format bukti tidak didukung. Gunakan ${PAYMENT_PROOF_FORMATS_LABEL}.`);
      error.code = 'INVALID_PAYMENT_PROOF';
      callback(error);
      return;
    }
    callback(null, true);
  },
});

function handlePaymentProofUpload(req, res, next) {
  paymentProofUpload.single('proof')(req, res, (error) => {
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Ukuran bukti pembayaran maksimal 5 MB.'
        : error.message || 'Bukti pembayaran gagal diproses.';
      return res.status(400).json({ success: false, error: message });
    }

    if (!req.file?.buffer) {
      return res.status(400).json({ success: false, error: 'Pilih bukti pembayaran terlebih dahulu.' });
    }

    if (!isValidPaymentProof(req.file.buffer, req.file.mimetype?.toLowerCase())) {
      return res.status(400).json({
        success: false,
        error: `Isi file tidak sesuai format gambar. Pastikan file benar-benar ${PAYMENT_PROOF_FORMATS_LABEL}.`,
      });
    }
    next();
  });
}

// =========================================================================
// PUBLIC AUTH ENDPOINTS (Register, Login)
// =========================================================================

/**
 * POST /register (dan /auth/register)
 * Mendaftarkan akun baru dengan password hashing bcrypt
 */
const handleRegister = async (req, res) => {
  try {
    const { name, email, password } = req.body || {};

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Nama lengkap wajib diisi.' });
    }
    if (!email || !email.trim()) {
      return res.status(400).json({ success: false, error: 'Email wajib diisi.' });
    }
    if (!password) {
      return res.status(400).json({ success: false, error: 'Password wajib diisi.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'Password minimal harus 6 karakter.' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({ success: false, error: 'Format email tidak valid.' });
    }

    const db = readDb();
    const users = db.users || [];
    const normalizedEmail = email.trim().toLowerCase();

    if (normalizedEmail === ADMIN_EMAIL) {
      return res.status(403).json({
        success: false,
        error: 'Email tersebut dikhususkan untuk administrator.',
      });
    }

    // Check if email already registered
    const exists = users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (exists) {
      return res.status(400).json({
        success: false,
        error: 'Email sudah terdaftar. Silakan gunakan email lain atau masuk.',
      });
    }

    // Hash password with bcryptjs (salt rounds = 10)
    const passwordHash = await bcrypt.hash(password, 10);

    const newUser = {
      id: Date.now(),
      name: name.trim(),
      email: normalizedEmail,
      role: 'Civitas Akademika • Kampus 3 UMM',
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    users.push(newUser);
    db.users = users;
    writeDb(db);

    return res.status(201).json({
      success: true,
      message: 'Registrasi akun Kedai Tong Djajakarta berhasil.',
      user: sanitizeUser(newUser),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Terjadi kesalahan pada server saat registrasi.',
    });
  }
};

server.post('/register', handleRegister);
server.post('/auth/register', handleRegister);
server.post('/api/register', handleRegister);

/**
 * POST /login (dan /auth/login)
 * Memvalidasi kredensial dan menerbitkan JWT access token
 */
const handleLogin = async (req, res) => {
  try {
    const { email, identifier, password } = req.body || {};
    const loginIdentifier = (email || identifier || '').trim().toLowerCase();

    if (!loginIdentifier || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email/username dan password wajib diisi.',
      });
    }

    const db = readDb();
    const users = db.users || [];

    const user = users.find(
      (u) =>
        u.email.toLowerCase() === loginIdentifier ||
        u.name.toLowerCase() === loginIdentifier
    );

    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Email atau password salah.',
      });
    }

    // Autentikasi kredensial pengguna:
    // 1. Akun demo "civitas@umm.ac.id" & "KedaiTong123": cocokkan hash SHA-256 dari frontend atau teks aslinya
    let isMatch = false;
    if (user.email.toLowerCase() === ADMIN_EMAIL && user.role === 'admin') {
      isMatch = await bcrypt.compare(password, user.passwordHash || '');
    }
    if (!isMatch && user.email.toLowerCase() === DEMO_EMAIL) {
      if (password === DEMO_PASSWORD_HASH || password === DEMO_PASSWORD_RAW) {
        isMatch = true;
      }
    }

    // 2. Jika bukan demo / belum cocok, cocokkan dengan bcrypt hash di database
    if (!isMatch && user.passwordHash) {
      isMatch = await bcrypt.compare(password, user.passwordHash);
    }
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Email atau password salah.',
      });
    }

    // Generate signed JWT
    const payload = {
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };

    const accessToken = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });

    return res.status(200).json({
      success: true,
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      user: sanitizeUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Terjadi kesalahan pada server saat memproses login.',
    });
  }
};

server.post('/login', handleLogin);
server.post('/auth/login', handleLogin);
server.post('/api/login', handleLogin);

// =========================================================================
// PROTECTED ENDPOINTS (Profile, Logout, Orders)
// =========================================================================

/**
 * GET /profile (dan /auth/profile, /auth/me)
 * Mengambil profil akun pengguna yang terotentikasi oleh JWT
 * Pengguna TIDAK BISA mengakses profil orang lain dengan memodifikasi ID
 */
const handleGetProfile = (req, res) => {
  try {
    const db = readDb();
    const users = db.users || [];
    const userId = req.user.sub;

    const user = users.find((u) => u.id === userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'Data pengguna tidak ditemukan.',
      });
    }

    return res.status(200).json({
      success: true,
      user: sanitizeUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Terjadi kesalahan server saat mengambil profil.',
    });
  }
};

server.get('/profile', verifyToken, handleGetProfile);
server.get('/auth/profile', verifyToken, handleGetProfile);
server.get('/auth/me', verifyToken, handleGetProfile);

// =========================================================================
// PROFILE PHOTO ENDPOINTS (MySQL LongBlob Persistence)
// =========================================================================

// Konfigurasi Multer untuk menangani multipart/form-data field "photo"
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // Maksimal 5 MB
  },
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/jpg'];
    if (allowedMimeTypes.includes(file.mimetype?.toLowerCase())) {
      cb(null, true);
    } else {
      const err = new Error('Format foto tidak didukung');
      err.code = 'INVALID_FORMAT';
      cb(err, false);
    }
  },
});

/**
 * Middleware untuk menangani validasi file upload foto profil
 */
function handlePhotoUpload(req, res, next) {
  photoUpload.single('photo')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          message: 'Ukuran foto terlalu besar. Maksimal 5 MB.',
        });
      }
      if (err.code === 'INVALID_FORMAT' || err.message === 'Format foto tidak didukung') {
        return res.status(400).json({
          success: false,
          message: 'Format foto tidak didukung',
        });
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({
          success: false,
          message: 'Foto belum dipilih',
        });
      }
      return res.status(400).json({
        success: false,
        message: err.message || 'Gagal memproses file foto',
      });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: 'Foto belum dipilih',
      });
    }

    if (req.file.buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: 'Ukuran foto terlalu besar. Maksimal 5 MB.',
      });
    }

    next();
  });
}

/**
 * POST /profile/photo
 * Menyimpan atau memperbarui foto profil pengguna di MySQL (tabel profile_photos)
 * user_id diambil secara terisolasi dari claim JWT (req.user.sub)
 */
const handleSaveProfilePhoto = async (req, res) => {
  try {
    const userId = req.user.sub;
    const { buffer, mimetype } = req.file;

    const cleanMimeType = mimetype?.toLowerCase() === 'image/png' ? 'image/png' : 'image/jpeg';

    let dbUserId = Number(userId);
    if (isNaN(dbUserId)) {
      dbUserId = 1;
    } else if (dbUserId > 2147483647 || dbUserId < -2147483648) {
      dbUserId = Math.abs(dbUserId % 2147483647) || 1;
    }

    // Cek apakah user sudah mempunyai record pada profile_photos
    const [existingRows] = await dbPool.query(
      'SELECT id FROM profile_photos WHERE user_id = ? LIMIT 1',
      [dbUserId]
    );

    if (existingRows && existingRows.length > 0) {
      // Jika sudah ada: UPDATE record tersebut
      await dbPool.query(
        'UPDATE profile_photos SET image_data = ?, mime_type = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?',
        [buffer, cleanMimeType, dbUserId]
      );
    } else {
      // Jika belum ada: INSERT
      await dbPool.query(
        'INSERT INTO profile_photos (user_id, image_data, mime_type) VALUES (?, ?, ?)',
        [dbUserId, buffer, cleanMimeType]
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Foto profil berhasil disimpan',
    });
  } catch (error) {
    console.error('[MySQL Error] Gagal menyimpan foto profil:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal menyimpan foto profil',
    });
  }
};

/**
 * GET /profile/photo
 * Mengambil foto profil aktif pengguna dari database MySQL
 * Mengembalikan binary stream dengan header Content-Type yang sesuai
 */
const handleGetProfilePhoto = async (req, res) => {
  try {
    const userId = req.user.sub;

    let dbUserId = Number(userId);
    if (isNaN(dbUserId)) {
      dbUserId = 1;
    } else if (dbUserId > 2147483647 || dbUserId < -2147483648) {
      dbUserId = Math.abs(dbUserId % 2147483647) || 1;
    }

    const [rows] = await dbPool.query(
      'SELECT image_data, mime_type FROM profile_photos WHERE user_id = ? LIMIT 1',
      [dbUserId]
    );

    if (!rows || rows.length === 0 || !rows[0].image_data) {
      return res.status(404).json({
        success: false,
        message: 'Foto profil belum tersedia',
      });
    }

    const photo = rows[0];
    res.setHeader('Content-Type', photo.mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).send(photo.image_data);
  } catch (error) {
    console.error('[MySQL Error] Gagal mengambil foto profil:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil foto profil',
    });
  }
};

server.post('/profile/photo', verifyToken, handlePhotoUpload, handleSaveProfilePhoto);
server.get('/profile/photo', verifyToken, handleGetProfilePhoto);

// =========================================================================
// MENU IMAGE UPLOAD (MySQL + JSON-backed menu API)
// =========================================================================

const menuImageStorage = multer.diskStorage({
  destination: (req, file, callback) => callback(null, UPLOADS_DIR),
  filename: (req, file, callback) => {
    const extensionByMime = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
    };
    const extension = extensionByMime[file.mimetype?.toLowerCase()];
    callback(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${extension}`);
  },
});

const menuImageUpload = multer({
  storage: menuImageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (allowedMimeTypes.includes(file.mimetype?.toLowerCase())) {
      return callback(null, true);
    }
    const error = new Error('Format gambar harus JPEG, PNG, atau WebP.');
    error.code = 'INVALID_IMAGE_FORMAT';
    return callback(error);
  },
});

function handleMenuImageFile(req, res, next) {
  menuImageUpload.single('foto')(req, res, (error) => {
    if (!error) {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Gambar belum dipilih.' });
      }
      return next();
    }

    const status = error.code === 'LIMIT_FILE_SIZE' || error.code === 'INVALID_IMAGE_FORMAT' ? 400 : 500;
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Ukuran gambar maksimal 5 MB.'
      : error.code === 'INVALID_IMAGE_FORMAT'
        ? error.message
        : 'Gagal memproses file gambar.';
    return res.status(status).json({ success: false, message });
  });
}

server.post('/api/upload-foto', verifyToken, requireAdmin, handleMenuImageFile, async (req, res) => {
  const menuName = String(req.body?.menuName || '').trim();
  if (!menuName) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ success: false, message: 'Nama menu wajib diisi.' });
  }

  const imageUrl = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;

  try {
    const [rows] = await dbPool.query(
      'SELECT id, name FROM menus WHERE name = ? LIMIT 1',
      [menuName]
    );
    if (!rows.length) {
      fs.unlink(req.file.path, () => {});
      return res.status(404).json({ success: false, message: 'Menu tidak ditemukan di database.' });
    }

    await dbPool.query('UPDATE menus SET image = ? WHERE id = ?', [imageUrl, rows[0].id]);

    // GET /menus currently uses json-server, so keep its existing image field in sync.
    if (router) {
      const jsonMenu = router.db.get('menus').find({ name: rows[0].name });
      if (jsonMenu.value()) {
        jsonMenu.assign({ image: imageUrl }).write();
      }
    }

    return res.status(200).json({
      success: true,
      filename: req.file.filename,
      imageUrl,
      menuName: rows[0].name,
    });
  } catch (error) {
    fs.unlink(req.file.path, () => {});
    console.error('[Menu Image Upload] Gagal menyimpan gambar:', error.message);
    return res.status(500).json({ success: false, message: 'Gagal menyimpan gambar menu.' });
  }
});


/**
 * POST /logout (dan /auth/logout)
 * Mencabut token di server (Token Revocation / Blacklist)
 */
const handleLogout = (req, res) => {
  try {
    if (req.token) {
      revokedTokens.add(req.token);
    }

    return res.status(200).json({
      success: true,
      message: 'Logout berhasil. Token telah dicabut (revoked) di server.',
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Terjadi kesalahan saat logout.',
    });
  }
};

server.post('/logout', verifyToken, handleLogout);
server.post('/auth/logout', verifyToken, handleLogout);

/**
 * GET /orders
 * Mengambil pesanan hanya milik user yang terotentikasi (ID isolation)
 */
server.get('/orders', verifyToken, (req, res) => {
  try {
    const db = readDb();
    const orders = db.orders || [];
    const userOrders = orders
      .filter((order) => String(order.userId) === String(req.user.sub))
      .map(publicOrder);
    return res.status(200).json({
      success: true,
      data: userOrders,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: 'Gagal mengambil data pesanan.' });
  }
});

server.get('/orders/:id', verifyToken, (req, res) => {
  try {
    const order = (readDb().orders || []).find((item) => String(item.id) === String(req.params.id));
    if (!order || !canAccessOrder(req, order)) {
      return res.status(order ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
    }
    return res.status(200).json({ success: true, data: publicOrder(order) });
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Gagal mengambil detail pesanan.' });
  }
});

server.get('/api/admin/orders', verifyToken, requireAdmin, (req, res) => {
  try {
    const db = readDb();
    const usersById = new Map((db.users || []).map((user) => [String(user.id), user]));
    const orders = (db.orders || []).map((order) => {
      const owner = usersById.get(String(order.userId));
      return {
        ...publicOrder(order),
        customerName: order.customerName || owner?.name || 'Customer',
        userEmail: order.userEmail || owner?.email || '',
      };
    });
    return res.status(200).json({ success: true, data: orders });
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Gagal mengambil daftar pesanan.' });
  }
});

server.get('/api/admin/orders/:id/payment-proof', verifyToken, requireAdmin, (req, res) => {
  try {
    const order = (readDb().orders || []).find((item) => String(item.id) === String(req.params.id));
    if (!order) return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
    if (!order.paymentProofFile) {
      return res.status(404).json({ success: false, error: 'Bukti pembayaran belum tersedia.' });
    }

    const fileName = path.basename(order.paymentProofFile);
    const filePath = path.join(PAYMENT_PROOFS_DIR, fileName);
    if (fileName !== order.paymentProofFile || !fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, error: 'File bukti pembayaran tidak ditemukan.' });
    }
    const contentType = PAYMENT_PROOF_MIME_TYPES[path.extname(fileName)];
    if (!contentType) return res.status(404).json({ success: false, error: 'Format bukti pembayaran tidak valid.' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(contentType).sendFile(filePath);
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Bukti pembayaran gagal dimuat.' });
  }
});

server.patch('/api/admin/orders/:id', verifyToken, requireAdmin, (req, res) => {
  try {
    const db = readDb();
    const orders = db.orders || [];
    const order = orders.find((item) => String(item.id) === String(req.params.id));
    if (!order) {
      return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
    }

    const { status, paymentStatus } = req.body || {};
    const validStatuses = ['Menunggu', 'Diproses', 'Sedang Diantar', 'Siap Diambil', 'Selesai', 'Dibatalkan'];
    if (status !== undefined && !validStatuses.includes(status)) {
      return res.status(400).json({ success: false, error: 'Status pesanan tidak valid.' });
    }
    if (paymentStatus !== undefined) {
      return res.status(400).json({
        success: false,
        error: 'Status pembayaran hanya dapat diubah melalui proses verifikasi bukti.',
      });
    }
    if (status !== undefined) order.status = status;
    if (status && status !== 'Dibatalkan' && order.paymentStatus !== 'Lunas') {
      return res.status(409).json({ success: false, error: 'Pembayaran harus diverifikasi sebelum pesanan diproses.' });
    }
    order.updatedAt = new Date().toISOString();
    db.orders = orders;
    writeDb(db);
    return res.status(200).json({ success: true, data: publicOrder(order) });
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Gagal memperbarui pesanan.' });
  }
});

server.patch('/api/admin/orders/:id/payment-decision', verifyToken, requireAdmin, async (req, res) => {
  try {
    const db = readDb();
    const order = (db.orders || []).find((item) => String(item.id) === String(req.params.id));
    if (!order) return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
    if (!order.paymentProofFile || order.paymentStatus !== 'Menunggu konfirmasi') {
      return res.status(409).json({ success: false, error: 'Pesanan belum memiliki bukti yang menunggu verifikasi.' });
    }

    const decision = req.body?.decision;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ success: false, error: 'Keputusan pembayaran tidak valid.' });
    }
    if (decision === 'reject' && (reason.length < 5 || reason.length > 500)) {
      return res.status(400).json({ success: false, error: 'Alasan penolakan wajib diisi (5–500 karakter).' });
    }

    const now = new Date().toISOString();
    if (decision === 'approve') {
      order.paymentStatus = 'Lunas';
      order.status = 'Menunggu';
      order.paymentVerifiedAt = now;
      order.paymentRejectionReason = null;
    } else {
      order.paymentStatus = 'Ditolak';
      order.status = 'Pembayaran Ditolak';
      order.paymentRejectionReason = reason;
      order.paymentRejectedAt = now;
    }
    order.updatedAt = now;
    writeDb(db);

    const devices = (db.devices || []).filter(
      (device) => String(device.userId) === String(order.userId) &&
        device.status === 'active' && device.pushToken && isExpoPushToken(device.pushToken)
    );
    if (devices.length) {
      const isApproved = decision === 'approve';
      const tokens = Array.from(new Set(devices.map((device) => device.pushToken)));
      try {
        await sendExpoPushNotification({
          tokens,
          title: isApproved ? 'Pembayaran Dikonfirmasi' : 'Bukti Pembayaran Ditolak',
          body: isApproved
            ? `Pembayaran pesanan ${order.orderNumber} telah dikonfirmasi.`
            : `Bukti pembayaran pesanan ${order.orderNumber} ditolak: ${reason}`,
          data: { screen: 'order_detail', orderId: order.id },
        });
      } catch (notificationError) {
        console.error('[PaymentDecision] Notifikasi pembayaran gagal dikirim:', notificationError.message);
      }
    }

    return res.status(200).json({ success: true, data: publicOrder(order) });
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Keputusan pembayaran gagal disimpan.' });
  }
});

server.post('/orders/:id/payment-proof', verifyToken, handlePaymentProofUpload, (req, res) => {
  try {
    const db = readDb();
    const order = (db.orders || []).find((item) => String(item.id) === String(req.params.id));
    if (!order || String(order.userId) !== String(req.user.sub)) {
      return res.status(order ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
    }
    if (order.paymentStatus !== 'Ditolak') {
      return res.status(409).json({ success: false, error: 'Bukti hanya dapat dikirim ulang setelah ditolak admin.' });
    }

    const extension = PAYMENT_PROOF_EXTENSIONS[req.file.mimetype.toLowerCase()];
    const fileName = `${crypto.randomBytes(16).toString('hex')}${extension}`;
    const filePath = path.join(PAYMENT_PROOFS_DIR, fileName);
    fs.writeFileSync(filePath, req.file.buffer, { flag: 'wx' });
    const oldFile = order.paymentProofFile;
    order.paymentProofFile = fileName;
    order.paymentProofSubmittedAt = new Date().toISOString();
    order.paymentStatus = 'Menunggu konfirmasi';
    order.status = 'Menunggu Konfirmasi Admin';
    order.paymentRejectionReason = null;
    order.updatedAt = new Date().toISOString();
    db.orders = db.orders || [];
    try {
      writeDb(db);
    } catch (error) {
      fs.unlinkSync(filePath);
      throw error;
    }
    if (oldFile && path.basename(oldFile) === oldFile) {
      const oldFilePath = path.join(PAYMENT_PROOFS_DIR, oldFile);
      if (fs.existsSync(oldFilePath)) {
        try {
          fs.unlinkSync(oldFilePath);
        } catch (cleanupError) {
          console.error('[PaymentProof] Bukti lama gagal dibersihkan:', cleanupError.message);
        }
      }
    }
    return res.status(200).json({ success: true, data: publicOrder(order) });
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Bukti pembayaran gagal disimpan.' });
  }
});

server.get('/orders/:id/messages', verifyToken, (req, res) => {
  try {
    const order = (readDb().orders || []).find((item) => String(item.id) === String(req.params.id));
    if (!order || !canAccessOrder(req, order)) {
      return res.status(order ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
    }
    return res.status(200).json({ success: true, data: order.chatMessages || [] });
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Gagal mengambil pesan.' });
  }
});

server.post('/orders/:id/messages', verifyToken, (req, res) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 1000) {
      return res.status(400).json({ success: false, error: 'Pesan wajib diisi dan maksimal 1000 karakter.' });
    }

    const db = readDb();
    const orders = db.orders || [];
    const order = orders.find((item) => String(item.id) === String(req.params.id));
    if (!order || !canAccessOrder(req, order)) {
      return res.status(order ? 403 : 404).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
    }

    const now = new Date();
    const message = {
      id: `msg_${now.getTime()}_${crypto.randomBytes(3).toString('hex')}`,
      sender: req.user.role === 'admin' ? 'seller' : 'customer',
      text,
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      createdAt: now.toISOString(),
    };
    order.chatMessages = [...(order.chatMessages || []), message];
    db.orders = orders;
    writeDb(db);
    return res.status(201).json({ success: true, data: message });
  } catch (_error) {
    return res.status(500).json({ success: false, error: 'Gagal mengirim pesan.' });
  }
});

/**
 * POST /orders
 * Membuat pesanan terikat ke user yang terotentikasi
 */
server.post('/orders', verifyToken, handlePaymentProofUpload, async (req, res) => {
  try {
    const db = readDb();
    const orders = db.orders || [];
    let orderInput = req.body || {};
    if (typeof req.body?.order === 'string') {
      try {
        orderInput = JSON.parse(req.body.order);
      } catch (_error) {
        return res.status(400).json({ success: false, error: 'Data pesanan tidak valid.' });
      }
    }
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Bukti pembayaran wajib diunggah.' });
    }
    const requestId = typeof orderInput.requestId === 'string' ? orderInput.requestId.trim() : '';
    if (requestId && !/^[a-zA-Z0-9_-]{8,128}$/.test(requestId)) {
      return res.status(400).json({ success: false, error: 'ID permintaan pesanan tidak valid.' });
    }
    if (requestId) {
      const previousSubmission = orders.find((order) => order.clientRequestId === requestId);
      if (previousSubmission) {
        if (String(previousSubmission.userId) !== String(req.user.sub)) {
          return res.status(409).json({ success: false, error: 'ID permintaan pesanan sudah digunakan.' });
        }
        return res.status(200).json({ success: true, data: publicOrder(previousSubmission) });
      }
    }
    let requestItems = orderInput.items;
    if (typeof requestItems === 'string') {
      try {
        requestItems = JSON.parse(requestItems);
      } catch (_error) {
        return res.status(400).json({ success: false, error: 'Item pesanan tidak valid.' });
      }
    }
    requestItems = Array.isArray(requestItems) ? requestItems : [];
    if (requestItems.length === 0 || requestItems.length > 30) {
      return res.status(400).json({ success: false, error: 'Item pesanan tidak valid.' });
    }

    const items = [];
    for (const requestedItem of requestItems) {
      const menu = (db.menus || []).find((item) => String(item.id) === String(requestedItem.id));
      const quantity = Number(requestedItem.quantity);
      if (!menu || menu.status === 'habis' || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        return res.status(400).json({ success: false, error: 'Menu atau jumlah pesanan tidak valid.' });
      }
      items.push({
        id: String(menu.id),
        name: menu.name,
        price: Number(menu.price),
        quantity,
        subtotal: Number(menu.price) * quantity,
      });
    }

    const sequence = orders.reduce((highest, order) => {
      const number = Number(String(order.id).match(/(\d+)$/)?.[1] || 0);
      return Math.max(highest, number);
    }, 0) + 1;
    const id = `TDJ-${String(sequence).padStart(3, '0')}`;
    const method = orderInput.method === 'Diantar' ? 'Diantar' : 'Ambil di Kedai';
    const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
    const deliveryFee = method === 'Diantar' ? 3000 : 0;
    const extension = PAYMENT_PROOF_EXTENSIONS[req.file.mimetype.toLowerCase()];
    const proofFileName = `${crypto.randomBytes(16).toString('hex')}${extension}`;
    const proofFilePath = path.join(PAYMENT_PROOFS_DIR, proofFileName);
    const newOrder = {
      id,
      orderNumber: `#${id}`,
      userId: req.user.sub,
      ...(requestId ? { clientRequestId: requestId } : {}),
      userEmail: req.user.email,
      customerName: req.user.name,
      date: 'Baru saja',
      status: 'Menunggu Konfirmasi Admin',
      paymentStatus: 'Menunggu konfirmasi',
      method,
      location: method === 'Diantar'
        ? String(orderInput.location || '').trim().slice(0, 240)
        : 'GKB 2 Basement, Kampus 3 UMM',
      deliveryNotes: String(orderInput.deliveryNotes || '').trim().slice(0, 500),
      deliveryFee,
      items,
      subtotal,
      total: subtotal + deliveryFee,
      paymentProofFile: proofFileName,
      paymentProofSubmittedAt: new Date().toISOString(),
      chatMessages: [],
      createdAt: new Date().toISOString(),
    };
    if (method === 'Diantar' && !newOrder.location) {
      return res.status(400).json({ success: false, error: 'Lokasi pengantaran wajib diisi.' });
    }
    orders.unshift(newOrder);
    db.orders = orders;
    try {
      fs.writeFileSync(proofFilePath, req.file.buffer, { flag: 'wx' });
      writeDb(db);
    } catch (error) {
      if (fs.existsSync(proofFilePath)) fs.unlinkSync(proofFilePath);
      throw error;
    }

    const adminUsers = (db.users || []).filter((user) => user.role === 'admin');
    const adminUserIds = new Set(adminUsers.map((user) => String(user.id)));
    const adminEmails = new Set(
      adminUsers.map((user) => String(user.email || '').trim().toLowerCase())
    );
    const adminPushTokens = [...new Set(
      (db.devices || [])
        .filter((device) =>
          device.status === 'active' &&
          isExpoPushToken(device.pushToken) &&
          (
            adminUserIds.has(String(device.userId)) ||
            adminEmails.has(String(device.userEmail || '').trim().toLowerCase())
          )
        )
        .map((device) => device.pushToken)
    )];

    if (adminPushTokens.length > 0) {
      void sendExpoPushNotification({
        tokens: adminPushTokens,
        title: 'Pesanan Baru Masuk',
        body: `${newOrder.orderNumber} dari ${newOrder.customerName || newOrder.userEmail || 'customer'} menunggu diproses.`,
        data: {
          type: 'new_order',
          screen: 'admin_dashboard',
          orderId: newOrder.id,
        },
      }).then((pushResult) => {
        if (!pushResult.success) {
          console.error('[NewOrderNotification] Push ke perangkat admin gagal:', pushResult.error);
        }
      }).catch((error) => {
        console.error('[NewOrderNotification] Push ke perangkat admin gagal:', error.message);
      });
    } else {
      console.warn('[NewOrderNotification] Tidak ada perangkat admin aktif yang terdaftar.');
    }

    return res.status(201).json({
      success: true,
      data: publicOrder(newOrder),
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: 'Gagal menyimpan pesanan.' });
  }
});

/**
 * PATCH & POST /api/orders/:id/status (dan /orders/:id/status)
 * Memperbarui status pesanan secara terpusat.
 * 
 * Pengiriman Notifikasi Otomatis (Tujuan Perubahan):
 * Ketika admin/barista mengubah status pesanan menjadi "Selesai":
 * - Backend secara otomatis mengirim push notification ke customer pemilik pesanan.
 * - Menggunakan Expo Push Token customer yang tersimpan di tabel "devices".
 * - Judul: "Pesanan Selesai! 🎉"
 * - Isi: "Pesanan #[NOMOR_PESANAN] telah selesai. Terima kasih sudah memesan di Kedai Tong Djajakarta! Silakan cek detail pesananmu."
 * - Nomor pesanan diambil secara dinamis dari data pesanan asli.
 * - Mencegah notifikasi berulang (duplikat) jika status pesanan sudah pernah "Selesai".
 */
const handleUpdateOrderStatus = async (req, res) => {
  try {
    const orderId = req.params.id;
    const { status: targetStatus, orderData } = req.body || {};

    if (!targetStatus) {
      return res.status(400).json({ success: false, error: 'Status pesanan wajib disertakan.' });
    }

    const db = readDb();
    const orders = db.orders || [];

    // Cari pesanan berdasarkan ID atau nomor pesanan
    let orderIndex = orders.findIndex(
      (o) => o.id === orderId || o.orderNumber === orderId || o.orderNumber === `#${orderId}`
    );

    let currentOrder;
    let isNewOrderSynced = false;

    if (orderIndex === -1) {
      // Jika pesanan belum tersimpan di backend (misal dari state client), sinkronkan pesanan
      if (orderData && typeof orderData === 'object') {
        currentOrder = {
          ...orderData,
          id: orderId,
          orderNumber: orderData.orderNumber || (orderId.startsWith('#') ? orderId : `#${orderId}`),
          status: targetStatus,
          userId: orderData.userId || (req.user ? req.user.sub : null),
          createdAt: orderData.createdAt || new Date().toISOString(),
          completionNotified: false,
        };
        orders.unshift(currentOrder);
        orderIndex = 0;
        isNewOrderSynced = true;
      } else {
        return res.status(404).json({ success: false, error: 'Pesanan tidak ditemukan.' });
      }
    } else {
      currentOrder = orders[orderIndex];
    }

    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Hanya administrator yang dapat mengubah status pesanan.' });
    }
    if (!isNewOrderSynced && !canAccessOrder(req, currentOrder)) {
      return res.status(403).json({ success: false, error: 'Pesanan tidak dapat diakses.' });
    }
    const validStatuses = ['Menunggu', 'Diproses', 'Sedang Diantar', 'Siap Diambil', 'Selesai', 'Dibatalkan'];
    if (!validStatuses.includes(targetStatus)) {
      return res.status(400).json({ success: false, error: 'Status pesanan tidak valid.' });
    }
    if (targetStatus !== 'Dibatalkan' && currentOrder.paymentStatus !== 'Lunas') {
      return res.status(409).json({
        success: false,
        error: 'Pembayaran harus diverifikasi sebelum pesanan diproses.',
      });
    }

    const previousStatus = isNewOrderSynced ? 'Menunggu' : currentOrder.status;
    const orderNumberClean = (currentOrder.orderNumber || currentOrder.id || orderId).replace(/^#/, '');

    // Perbarui status pesanan
    currentOrder.status = targetStatus;
    currentOrder.updatedAt = new Date().toISOString();

    // Reset status notifikasi jika pesanan dikembalikan ke status sebelum selesai
    if (targetStatus !== 'Selesai') {
      currentOrder.completionNotified = false;
    }

    let notificationSent = false;
    let notifDetails = null;

    // Notifikasi HANYA dikirim jika status pesanan berubah menjadi "Selesai"
    // dan belum pernah dinotifikasi sebelumnya (pencegahan duplikasi ganda)
    if (targetStatus === 'Selesai' && previousStatus !== 'Selesai' && !currentOrder.completionNotified) {
      console.log('\n==================================================');
      console.log(`[OrderStatus] Pesanan #${orderNumberClean} (ID: ${currentOrder.id}) berstatus SELESAI.`);
      console.log('[OrderStatus] Menyiapkan pengiriman Push Notification otomatis...');

      currentOrder.completionNotified = true;

      // Ambil owner/userId pesanan
      const targetUserId = currentOrder.userId || (req.user ? req.user.sub : null);
      console.log(`[OrderStatus] Pemilik pesanan (UserId): ${targetUserId || 'Tidak ada user ID'}`);

      const devices = db.devices || [];
      // Cari perangkat aktif milik pemilik pesanan dengan token asli yang valid
      let targetDevices = devices.filter(
        (d) =>
          d.status === 'active' &&
          d.pushToken &&
          isExpoPushToken(d.pushToken) &&
          (targetUserId ? String(d.userId) === String(targetUserId) : true)
      );

      // Fallback: jika belum tertaut userId, ambil perangkat aktif apapun yang memiliki token valid
      if (targetDevices.length === 0) {
        console.log(`[OrderStatus] Tidak ada perangkat tertaut ke userId ${targetUserId}, memeriksa perangkat aktif lainnya...`);
        targetDevices = devices.filter(
          (d) => d.status === 'active' && d.pushToken && isExpoPushToken(d.pushToken)
        );
      }

      console.log(`[OrderStatus] Ditemukan ${targetDevices.length} perangkat aktif untuk dikirimi notifikasi.`);

      if (targetDevices.length > 0) {
        const tokens = Array.from(new Set(targetDevices.map((d) => d.pushToken)));
        const notifTitle = 'Pesanan Selesai! 🎉';
        const notifBody = `Pesanan #${orderNumberClean} telah selesai. Terima kasih sudah memesan di Kedai Tong Djajakarta! Silakan cek detail pesananmu.`;
        const notifData = {
          screen: 'order_detail',
          orderId: currentOrder.id,
          orderNumber: `#${orderNumberClean}`,
        };

        try {
          const pushResult = await sendExpoPushNotification({
            tokens,
            title: notifTitle,
            body: notifBody,
            data: notifData,
          });

          // Simpan log ke tabel notifications di db.json
          const notifications = db.notifications || [];
          const notifLog = {
            id: Date.now(),
            title: notifTitle,
            body: notifBody,
            data: notifData,
            orderId: currentOrder.id,
            targetUserId: targetUserId || null,
            targetTokens: tokens,
            status: pushResult.success ? 'sent' : 'failed',
            expoResult: pushResult,
            createdAt: new Date().toISOString(),
          };
          notifications.unshift(notifLog);
          db.notifications = notifications;

          notificationSent = pushResult.success;
          notifDetails = notifLog;

          if (pushResult.success) {
            console.log(`[OrderStatus] Push Notification pesanan #${orderNumberClean} BERHASIL dikirim ke Expo Gateway.`);
          } else {
            console.error(`[OrderStatus ERROR] Push Notification pesanan #${orderNumberClean} GAGAL:`, pushResult.error || pushResult.errors);
          }
        } catch (notifErr) {
          console.error(`[OrderStatus ERROR] Exception saat mengirim push notification pesanan #${orderNumberClean}:`, notifErr.message);
        }
      } else {
        console.warn(`[OrderStatus WARN] Tidak ada token perangkat Expo yang valid untuk pesanan #${orderNumberClean}. Notifikasi tidak dikirim.`);
      }
      console.log('==================================================\n');
    } else if (targetStatus === 'Selesai' && currentOrder.completionNotified) {
      console.log(`[OrderStatus INFO] Notifikasi pesanan #${orderNumberClean} sudah pernah dikirim sebelumnya. Pengiriman ganda dicegah.`);
    }

    orders[orderIndex] = currentOrder;
    db.orders = orders;
    writeDb(db);

    return res.status(200).json({
      success: true,
      message: `Status pesanan #${orderNumberClean} berhasil diperbarui menjadi ${targetStatus}.`,
      order: currentOrder,
      notificationSent,
      notification: notifDetails,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: `Gagal memperbarui status pesanan: ${error.message}`,
    });
  }
};

server.patch('/api/orders/:id/status', verifyToken, handleUpdateOrderStatus);
server.patch('/orders/:id/status', verifyToken, handleUpdateOrderStatus);
server.post('/api/orders/:id/status', verifyToken, handleUpdateOrderStatus);
server.post('/orders/:id/status', verifyToken, handleUpdateOrderStatus);

// =========================================================================
// WEEK 11: PUSH NOTIFICATION BACKEND ENDPOINTS (Task 01 & Task 02)
// =========================================================================

/**
 * Validasi apakah sebuah token merupakan format Expo Push Token asli (bukan simulasi)
 */
function isExpoPushToken(token) {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  // Tolak token simulasi
  if (trimmed.includes('Simulated') || trimmed.includes('simulated')) {
    return false;
  }
  return (
    (trimmed.startsWith('ExponentPushToken[') || trimmed.startsWith('ExpoPushToken[')) &&
    trimmed.endsWith(']') &&
    trimmed.length > 20
  );
}

/**
 * Kirim notifikasi melalui Expo Push Notification Service API
 * POST https://exp.host/--/api/v2/push/send
 */
async function sendExpoPushNotification({ tokens, title, body, data = {} }) {
  if (!tokens || !tokens.length) {
    console.warn('[PushNotification WARN] Tidak ada token tujuan yang disertakan.');
    return { success: false, error: 'Tidak ada token perangkat tujuan.' };
  }

  // Filter hanya token Expo asli yang valid
  const validTokens = tokens.filter((t) => isExpoPushToken(t));
  const simulatedTokens = tokens.filter(
    (t) => typeof t === 'string' && (t.includes('Simulated') || t.includes('simulated'))
  );

  if (simulatedTokens.length > 0) {
    console.warn(
      `[PushNotification WARN] ${simulatedTokens.length} token simulasi diabaikan karena tidak dapat diproses oleh APNs/FCM.`
    );
  }

  if (!validTokens.length) {
    console.error(
      '[PushNotification ERROR] Tidak ada token Expo asli yang valid untuk dikirim. Pengiriman dibatalkan.'
    );
    return {
      success: false,
      error: 'Tidak ada token Expo asli yang valid. Token simulasi tidak didukung untuk pengiriman nyata.',
    };
  }

  const messages = validTokens.map((token) => ({
    to: token,
    sound: 'default',
    title: title || 'Kedai Tong Djajakarta',
    body: body || 'Pemberitahuan baru dari Kedai Tong Djajakarta.',
    data: data || {},
    channelId: 'default',
    priority: 'high',
    badge: 1,
    _displayInForeground: true,
  }));

  console.log(`[PushNotification] Mengirim push notification ke ${validTokens.length} perangkat Expo.`);
  console.log(`[PushNotification] Detail Judul: "${title}"`);
  console.log(`[PushNotification] Detail Pesan: "${body}"`);
  console.log(`[PushNotification] Payload Data:`, JSON.stringify(data));

  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });

    const result = await response.json();
    console.log(`[PushNotification] Respon HTTP Expo Status: ${response.status} ${response.statusText || ''}`);
    console.log('[PushNotification] Respon Mentah Expo:', JSON.stringify(result, null, 2));

    const tickets = Array.isArray(result?.data) ? result.data : [result?.data || result];
    const ticketErrors = [];
    const ticketSuccesses = [];

    tickets.forEach((ticket, idx) => {
      if (ticket?.status === 'error') {
        const errDetail = ticket.details?.error || 'UnknownError';
        const errMsg = `Perangkat #${idx + 1}: ${ticket.message} (${errDetail})`;
        console.error(`[PushNotification ERROR] Tiket #${idx + 1} Gagal: ${errMsg}`);
        ticketErrors.push(errMsg);
      } else if (ticket?.status === 'ok') {
        console.log(`[PushNotification SUCCESS] Tiket #${idx + 1} berhasil. ID Tiket Expo: ${ticket.id}`);
        ticketSuccesses.push(ticket.id);
      }
    });

    const hasAnySuccess = response.ok && ticketSuccesses.length > 0;

    return {
      success: hasAnySuccess,
      status: response.status,
      data: result?.data || result,
      tickets,
      errors: ticketErrors.length > 0 ? ticketErrors : undefined,
    };
  } catch (error) {
    console.error(`[PushNotification ERROR] Gagal menghubungi endpoint Expo Push API: ${error.message}`);
    return {
      success: false,
      error: `Gagal menghubungi Expo Push Service: ${error.message}`,
    };
  }
}

/**
 * POST /api/notifications/register-device (dan /notifications/register-device)
 * Task 01: Mendaftarkan perangkat dan menyimpan Expo Push Token ke database
 */
const handleRegisterDevice = (req, res) => {
  try {
    const { pushToken, deviceId, platform, deviceName, userId, userEmail } = req.body || {};

    if (!pushToken || typeof pushToken !== 'string' || !pushToken.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Push token wajib disertakan untuk registrasi perangkat.',
      });
    }

    const cleanToken = pushToken.trim();
    const cleanDeviceId = (deviceId || cleanToken).trim();
    const cleanPlatform = platform || 'mobile';
    const cleanDeviceName = deviceName || 'Perangkat Pengguna';

    // Ambil info user dari JWT jika ada Authorization header, atau dari request body
    let effectiveUserId = userId || null;
    let effectiveUserEmail = userEmail || null;

    const authHeader = req.headers['authorization'] || req.headers['Authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const tokenStr = authHeader.substring(7).trim();
        const decoded = jwt.verify(tokenStr, JWT_SECRET);
        if (decoded && decoded.sub) {
          effectiveUserId = decoded.sub;
          effectiveUserEmail = decoded.email || effectiveUserEmail;
        }
      } catch (_e) {
        // Abaikan jika token tidak valid / expired, gunakan info dari body
      }
    }

    const db = readDb();
    const devices = db.devices || [];

    // Cek duplikasi: cari berdasarkan pushToken atau deviceId
    const existingIndex = devices.findIndex(
      (d) => d.pushToken === cleanToken || (cleanDeviceId && d.deviceId === cleanDeviceId)
    );

    const now = new Date().toISOString();
    let savedDevice;

    if (cleanToken.includes('Simulated') || cleanToken.includes('simulated')) {
      console.warn(`[RegisterDevice WARN] Perangkat mengirimkan token simulasi (tidak valid untuk APNs/FCM): ${cleanToken}`);
    } else {
      console.log(`[RegisterDevice SUCCESS] Mendaftarkan Expo Push Token asli: ${cleanToken} (${cleanPlatform} / ${cleanDeviceName}) untuk User: ${effectiveUserEmail || effectiveUserId || 'Anon'}`);
    }

    if (existingIndex !== -1) {
      // Perbarui data perangkat yang sudah ada (hindari duplikasi)
      devices[existingIndex] = {
        ...devices[existingIndex],
        pushToken: cleanToken,
        deviceId: cleanDeviceId,
        platform: cleanPlatform,
        deviceName: cleanDeviceName,
        userId: effectiveUserId || devices[existingIndex].userId,
        userEmail: effectiveUserEmail || devices[existingIndex].userEmail,
        status: 'active',
        updatedAt: now,
      };
      savedDevice = devices[existingIndex];
    } else {
      // Tambahkan perangkat baru
      savedDevice = {
        id: Date.now(),
        pushToken: cleanToken,
        deviceId: cleanDeviceId,
        platform: cleanPlatform,
        deviceName: cleanDeviceName,
        userId: effectiveUserId,
        userEmail: effectiveUserEmail,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      devices.push(savedDevice);
    }

    db.devices = devices;
    writeDb(db);

    return res.status(200).json({
      success: true,
      message: 'Perangkat dan Expo Push Token berhasil didaftarkan.',
      device: savedDevice,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Terjadi kesalahan server saat mendaftarkan perangkat.',
    });
  }
};

server.post('/api/notifications/register-device', handleRegisterDevice);
server.post('/notifications/register-device', handleRegisterDevice);

/**
 * GET /api/notifications/devices (dan /notifications/devices)
 * Mengambil daftar perangkat yang terdaftar
 */
const handleGetDevices = (req, res) => {
  try {
    const db = readDb();
    const devices = db.devices || [];
    return res.status(200).json({
      success: true,
      data: devices,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Gagal mengambil data perangkat terdaftar.',
    });
  }
};

server.get('/api/notifications/devices', handleGetDevices);
server.get('/notifications/devices', handleGetDevices);

/**
 * POST /api/notifications/send (dan /notifications/send)
 * Task 02: Mengirim push notification ke target pengguna/perangkat melalui Expo Push Service
 */
const handleSendNotification = async (req, res) => {
  try {
    const { targetUserId, targetPushToken, title, body, data } = req.body || {};

    if (!title || !title.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Judul notifikasi (title) wajib diisi.',
      });
    }

    if (!body || !body.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Isi pesan notifikasi (body) wajib diisi.',
      });
    }

    const db = readDb();
    const devices = db.devices || [];

    // Tentukan target push token
    let targetTokens = [];

    if (targetPushToken && typeof targetPushToken === 'string') {
      targetTokens.push(targetPushToken.trim());
    } else if (targetUserId) {
      // Ambil token untuk user tertentu
      const userDevices = devices.filter(
        (d) => String(d.userId) === String(targetUserId) && d.status === 'active' && d.pushToken
      );
      targetTokens = userDevices.map((d) => d.pushToken);
    } else {
      // Broadcast ke seluruh perangkat aktif
      const activeDevices = devices.filter((d) => d.status === 'active' && d.pushToken);
      targetTokens = activeDevices.map((d) => d.pushToken);
    }

    // Hilangkan duplikasi token tujuan
    targetTokens = [...new Set(targetTokens)];

    if (!targetTokens.length) {
      return res.status(404).json({
        success: false,
        error: 'Tidak ditemukan token perangkat aktif untuk target pengiriman.',
      });
    }

    // Kirim notifikasi melalui Expo Push Notification Service
    const pushResult = await sendExpoPushNotification({
      tokens: targetTokens,
      title: title.trim(),
      body: body.trim(),
      data: data || {},
    });

    // Simpan riwayat pengiriman notifikasi ke db.json
    const notifications = db.notifications || [];
    const notificationLog = {
      id: Date.now(),
      title: title.trim(),
      body: body.trim(),
      data: data || {},
      targetCount: targetTokens.length,
      targetTokens,
      sentAt: new Date().toISOString(),
      status: pushResult.success ? 'sent' : 'processed',
      response: pushResult.data || pushResult.error,
    };
    notifications.unshift(notificationLog);
    db.notifications = notifications;

    // Jika Expo merespons dengan tiket error DeviceNotRegistered, update status perangkat
    if (Array.isArray(pushResult.data)) {
      pushResult.data.forEach((ticket, idx) => {
        if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
          const expiredToken = targetTokens[idx];
          const dev = devices.find((d) => d.pushToken === expiredToken);
          if (dev) {
            dev.status = 'inactive';
            dev.updatedAt = new Date().toISOString();
          }
        }
      });
      db.devices = devices;
    }

    writeDb(db);

    return res.status(200).json({
      success: true,
      message: 'Permintaan pengiriman notifikasi berhasil diproses.',
      count: targetTokens.length,
      tickets: pushResult.data,
      notification: notificationLog,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Terjadi kesalahan pada server saat mengirim notifikasi.',
    });
  }
};

server.post('/api/notifications/send', handleSendNotification);
server.post('/notifications/send', handleSendNotification);

/**
 * GET /api/notifications/history (dan /notifications/history)
 * Mengambil riwayat pengiriman notifikasi
 */
const handleGetNotificationHistory = (req, res) => {
  try {
    const db = readDb();
    const notifications = db.notifications || [];
    return res.status(200).json({
      success: true,
      data: notifications,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'Gagal mengambil riwayat notifikasi.',
    });
  }
};

server.get('/api/notifications/history', handleGetNotificationHistory);
server.get('/notifications/history', handleGetNotificationHistory);

// =========================================================================
// PERTEMUAN 6: TESTING & ERROR SIMULATION MIDDLEWARE FOR GET /menus
// =========================================================================
// Memungkinkan pengujian kondisi response API (HTTP 4xx & 5xx) secara aman
// tanpa mengganggu request menu normal (HTTP 200).
server.get('/menus', (req, res, next) => {
  const simulateError = req.query.simulate_error;
  if (!simulateError) {
    return next();
  }

  const statusCode = parseInt(simulateError, 10);
  if (statusCode === 400) {
    return res.status(400).json({
      success: false,
      error: 'Permintaan tidak dapat diproses. Silakan coba lagi.',
    });
  }
  if (statusCode === 401) {
    return res.status(401).json({
      success: false,
      error: 'Sesi Anda tidak valid. Silakan login kembali.',
    });
  }
  if (statusCode === 403) {
    return res.status(403).json({
      success: false,
      error: 'Akses ke data menu ditolak. Silakan coba lagi.',
    });
  }
  if (statusCode === 404) {
    return res.status(404).json({
      success: false,
      error: 'Data menu tidak ditemukan.',
    });
  }
  if (statusCode >= 500 && statusCode < 600) {
    return res.status(statusCode).json({
      success: false,
      error: 'Terjadi masalah pada server. Silakan coba lagi.',
    });
  }

  return next();
});

// =========================================================================
// PUBLIC REST API ROUTER (Menus & static data)
// =========================================================================
// Endpoint GET /menus dan GET /menus/:id tetap publik sesuai Week 4
server.use((req, res, next) => {
  if (!/^\/orders(?:\/|$)/.test(req.path)) return next();
  return verifyToken(req, res, () =>
    res.status(404).json({ success: false, error: 'Endpoint pesanan tidak ditemukan.' })
  );
});
server.use((req, res, next) => {
  const isMenuMutation = /^\/menus(?:\/|$)/.test(req.path) &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (!isMenuMutation) return next();
  return verifyToken(req, res, () => requireAdmin(req, res, next));
});
if (USE_MYSQL) {
  registerMysqlRoutes(mysqlApiRouter, {
    ADMIN_EMAIL,
    DEMO_EMAIL,
    DEMO_PASSWORD_HASH,
    DEMO_PASSWORD_RAW,
    JWT_SECRET,
    PAYMENT_PROOF_EXTENSIONS,
    PAYMENT_PROOF_MIME_TYPES,
    PAYMENT_PROOFS_DIR,
    UPLOADS_DIR,
    handleMenuImageFile,
    handlePaymentProofUpload,
    handlePhotoUpload,
    isExpoPushToken,
    requireAdmin,
    revokedTokens,
    sendExpoPushNotification,
    verifyToken,
  });
} else if (router) {
  server.use(router);
}

// Start Server if run directly
if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Kedai Tong Djajakarta API] Server berjalan di port ${PORT}`);
    console.log(`- Local:            http://localhost:${PORT}`);
    console.log(`- Network (LAN):    http://0.0.0.0:${PORT}`);
    console.log(`- REST API Menus:   GET  http://localhost:${PORT}/menus (Publik)`);
    console.log(`- Register:         POST http://localhost:${PORT}/register (Publik)`);
    console.log(`- Login (JWT):      POST http://localhost:${PORT}/login (Publik)`);
    console.log(`- Profile:          GET  http://localhost:${PORT}/profile (Protected Bearer Token)`);
    console.log(`- Photo Profile:    GET  http://localhost:${PORT}/profile/photo (Protected Bearer Token)`);
    console.log(`- Upload Photo:     POST http://localhost:${PORT}/profile/photo (Protected Multipart Form)`);
    console.log(`- Logout:           POST http://localhost:${PORT}/logout (Protected Token Revocation)`);
  });
}

module.exports = { server, revokedTokens };
