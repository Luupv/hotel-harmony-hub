const jwt = require('jsonwebtoken');
const { query } = require('../config/database');

// Fail-fast in production. Dev falls back to a warning so local setup still works.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ JWT_SECRET is required in production. Aborting.');
    process.exit(1);
  } else {
    console.warn('⚠️  JWT_SECRET chưa được set — dùng giá trị dev tạm. TUYỆT ĐỐI không dùng cho production.');
  }
}
const EFFECTIVE_JWT_SECRET = JWT_SECRET || 'dev-only-insecure-secret-change-me';

// Verify JWT token
async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Token không hợp lệ' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, EFFECTIVE_JWT_SECRET);

    // Get user info from simple users table
    const users = await query(
      `SELECT id, username, full_name, role, is_active
       FROM users
       WHERE id = ?`,
      [decoded.userId]
    );

    if (users.length === 0) {
      return res.status(401).json({ error: 'Tài khoản không tồn tại' });
    }

    const user = users[0];

    if (!user.is_active) {
      return res.status(403).json({ error: 'Tài khoản đã bị vô hiệu hóa' });
    }

    req.user = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      fullName: user.full_name,
      is_active: user.is_active,
      isActive: user.is_active === 1,
      role: user.role,
      isAdmin: user.role === 'admin',
      isReadOnly: user.role === 'viewer' || user.role === 'collaborator' || user.role === 'housekeeping' || user.role === 'roomtype_viewer',
      isViewer: user.role === 'viewer',
      isCollaborator: user.role === 'collaborator',
      isHousekeeping: user.role === 'housekeeping',
      isRoomTypeViewer: user.role === 'roomtype_viewer'
    };

    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token đã hết hạn' });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Token không hợp lệ' });
    }
    console.error('Auth error:', error);
    return res.status(500).json({ error: 'Lỗi xác thực' });
  }
}

// Check if user is admin
function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ error: 'Yêu cầu quyền Admin' });
  }
  next();
}

// Check if user can perform write operations
function requireWriteAccess(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Token không hợp lệ' });
  }
  if (req.user.isReadOnly) {
    return res.status(403).json({ error: 'Yêu cầu quyền chỉnh sửa' });
  }
  next();
}

// Generate JWT token
function generateToken(userId) {
  return jwt.sign(
    { userId },
    EFFECTIVE_JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

module.exports = {
  authenticate,
  requireAdmin,
  requireWriteAccess,
  generateToken
};
