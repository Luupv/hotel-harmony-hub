const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { query, getConnection } = require('../config/database');

// Get all users
async function getAllUsers(req, res) {
  try {
    const users = await query(
      `SELECT id, username, full_name, role, is_active, created_at
       FROM users
       ORDER BY created_at DESC`
    );

    res.json(users.map(user => ({
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      isActive: user.is_active === 1,
      createdAt: user.created_at
    })));
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách người dùng' });
  }
}

// Create new user
async function createUser(req, res) {
  const connection = await getConnection();

  try {
    await connection.beginTransaction();

    const { username, password, fullName, role } = req.body;
    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(password, 10);

    await connection.execute(
      'INSERT INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
      [userId, username, passwordHash, fullName, role]
    );

    await connection.commit();

    res.status(201).json({
      message: 'Tạo tài khoản thành công',
      user: {
        id: userId,
        username,
        fullName,
        role,
        isActive: true
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Create user error:', error);

    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Username đã tồn tại' });
    }

    res.status(500).json({ error: 'Lỗi tạo tài khoản' });
  } finally {
    connection.release();
  }
}

// Update user
async function updateUser(req, res) {
  const connection = await getConnection();

  try {
    const { id } = req.params;
    const { fullName, isActive, role } = req.body;

    if (id === req.user.id && isActive === false) {
      return res.status(400).json({ error: 'Không thể vô hiệu hóa tài khoản của chính mình' });
    }

    const updates = [];
    const params = [];

    if (fullName !== undefined) {
      updates.push('full_name = ?');
      params.push(fullName);
    }
    if (isActive !== undefined) {
      updates.push('is_active = ?');
      params.push(isActive ? 1 : 0);
    }
    if (role !== undefined) {
      updates.push('role = ?');
      params.push(role);
    }

    if (updates.length > 0) {
      params.push(id);
      await connection.beginTransaction();
      await connection.execute(
        `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
        params
      );
      await connection.commit();
    }

    res.json({ message: 'Cập nhật thành công' });
  } catch (error) {
    await connection.rollback();
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật người dùng' });
  } finally {
    connection.release();
  }
}

// Delete user
async function deleteUser(req, res) {
  try {
    const { id } = req.params;

    if (id === req.user.id) {
      return res.status(400).json({ error: 'Không thể xóa tài khoản của chính mình' });
    }

    const result = await query('DELETE FROM users WHERE id = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    }

    res.json({ message: 'Xóa người dùng thành công' });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: 'Lỗi xóa người dùng' });
  }
}

// Reset password
async function resetPassword(req, res) {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    const passwordHash = await bcrypt.hash(newPassword, 10);

    const result = await query(
      'UPDATE users SET password_hash = ? WHERE id = ?',
      [passwordHash, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    }

    res.json({ message: 'Reset mật khẩu thành công' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Lỗi reset mật khẩu' });
  }
}

module.exports = {
  getAllUsers,
  createUser,
  updateUser,
  deleteUser,
  resetPassword
};
