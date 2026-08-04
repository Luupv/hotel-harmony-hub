const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { query, getConnection } = require('../config/database');
const { generateToken } = require('../middleware/auth.middleware');

// Login
async function login(req, res) {
  try {
    const { username, password } = req.body;

    // Find user by username
    const users = await query(
      `SELECT id, username, password_hash, full_name, role, is_active
       FROM users
       WHERE username = ?
       LIMIT 1`,
      [username]
    );

    if (users.length === 0) {
      return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng' });
    }

    const user = users[0];

    // Check if account is active
    if (!user.is_active) {
      return res.status(403).json({ error: 'Tài khoản đã bị vô hiệu hóa' });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng' });
    }

    // Generate token
    const token = generateToken(user.id);

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        fullName: user.full_name,
        role: user.role,
        is_active: user.is_active,
        isActive: user.is_active === 1,
        isAdmin: user.role === 'admin',
        isReadOnly: user.role === 'viewer' || user.role === 'collaborator' || user.role === 'housekeeping',
        isViewer: user.role === 'viewer',
        isCollaborator: user.role === 'collaborator',
        isHousekeeping: user.role === 'housekeeping'
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Lỗi đăng nhập' });
  }
}

// Setup first admin (bootstrap)
// Yêu cầu SETUP_ADMIN_TOKEN (env) khi có; hỗ trợ qua header X-Setup-Token hoặc body.setupToken.
// Nếu env không set thì rơi về hành vi cũ (chỉ cho phép khi chưa có admin nào).
async function setupAdmin(req, res) {
  try {
    const configured = process.env.SETUP_ADMIN_TOKEN;
    // Production BẮT BUỘC phải có SETUP_ADMIN_TOKEN để tránh ai cũng bootstrap admin mới
    // sau khi admin cũ bị xoá/inactive.
    if (process.env.NODE_ENV === 'production' && !configured) {
      return res.status(503).json({
        error: 'Endpoint bootstrap admin đã bị vô hiệu hoá. Đặt biến môi trường SETUP_ADMIN_TOKEN để bật lại.'
      });
    }
    if (configured) {
      const provided = req.headers['x-setup-token'] || req.body?.setupToken;
      if (provided !== configured) {
        return res.status(403).json({ error: 'Setup token không hợp lệ' });
      }
    }

    // Check if any admin exists
    const existingAdmins = await query(
      `SELECT COUNT(*) as count FROM users WHERE role = 'admin'`
    );

    if (existingAdmins[0].count > 0) {
      return res.status(400).json({ error: 'Hệ thống đã có tài khoản Admin' });
    }

    const { username, password, fullName } = req.body;
    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(password, 10);

    // Create admin user
    await query(
      `INSERT INTO users (id, username, password_hash, full_name, role, is_active) 
       VALUES (?, ?, ?, ?, 'admin', 1)`,
      [userId, username, passwordHash, fullName]
    );

    // Generate token
    const token = generateToken(userId);

    res.status(201).json({
      message: 'Tạo tài khoản Admin thành công',
      token,
      user: {
        id: userId,
        username,
        fullName,
        role: 'admin',
        isAdmin: true
      }
    });
  } catch (error) {
    console.error('Setup admin error:', error);
    
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Username đã tồn tại' });
    }
    
    res.status(500).json({ error: 'Lỗi tạo tài khoản' });
  }
}

// Get current user
async function getCurrentUser(req, res) {
  res.json({
    user: req.user
  });
}

// Change password
async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.id;

    // Get current password hash
    const users = await query('SELECT password_hash FROM users WHERE id = ?', [userId]);
    
    if (users.length === 0) {
      return res.status(404).json({ error: 'Tài khoản không tồn tại' });
    }

    // Verify current password
    const isValid = await bcrypt.compare(currentPassword, users[0].password_hash);
    if (!isValid) {
      return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });
    }

    // Hash new password
    const newPasswordHash = await bcrypt.hash(newPassword, 10);

    // Update password
    await query('UPDATE users SET password_hash = ? WHERE id = ?', [newPasswordHash, userId]);

    res.json({ message: 'Đổi mật khẩu thành công' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Lỗi đổi mật khẩu' });
  }
}

module.exports = {
  login,
  setupAdmin,
  getCurrentUser,
  changePassword
};
