/**
 * Chuẩn hoá lỗi API + wrapper async cho controller.
 * Mọi controller nên `throw new ApiError(...)` hoặc để lỗi tự bay ra —
 * asyncHandler bắt và chuyển sang global error handler.
 */

class ApiError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} message Thông báo tiếng Việt cho end-user
   * @param {object} [meta] Chi tiết bổ sung (log nội bộ, không lộ trong prod)
   */
  constructor(status, message, meta) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.meta = meta;
    this.expose = true; // đánh dấu là lỗi "an toàn để hiển thị"
  }
}

// Wrap async controller để không phải try/catch thủ công trong mọi handler.
// Lỗi sẽ tự bay tới global error middleware trong index.js.
function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// Chuyển các mã lỗi MySQL / JWT / body-parser sang ApiError thân thiện.
function normalizeError(err) {
  if (err instanceof ApiError) return err;

  // MySQL
  if (err && typeof err.code === 'string') {
    switch (err.code) {
      case 'ER_DUP_ENTRY':
        return new ApiError(409, 'Bản ghi đã tồn tại (trùng khoá).', { code: err.code });
      case 'ER_NO_REFERENCED_ROW_2':
      case 'ER_NO_REFERENCED_ROW':
        return new ApiError(400, 'Dữ liệu tham chiếu không tồn tại.', { code: err.code });
      case 'ER_ROW_IS_REFERENCED_2':
      case 'ER_ROW_IS_REFERENCED':
        return new ApiError(409, 'Không thể xoá vì đang được dữ liệu khác tham chiếu.', { code: err.code });
      case 'ER_DATA_TOO_LONG':
        return new ApiError(400, 'Dữ liệu quá dài so với cho phép.', { code: err.code });
      case 'ER_BAD_NULL_ERROR':
        return new ApiError(400, 'Thiếu trường bắt buộc.', { code: err.code });
      case 'ER_PARSE_ERROR':
      case 'ER_BAD_FIELD_ERROR':
        return new ApiError(500, 'Lỗi truy vấn cơ sở dữ liệu.', { code: err.code });
      case 'ECONNREFUSED':
      case 'PROTOCOL_CONNECTION_LOST':
      case 'ER_CON_COUNT_ERROR':
        return new ApiError(503, 'Không kết nối được cơ sở dữ liệu, thử lại sau.', { code: err.code });
      default:
        break;
    }
  }

  // JWT
  if (err && err.name === 'TokenExpiredError') return new ApiError(401, 'Phiên đã hết hạn, đăng nhập lại.');
  if (err && err.name === 'JsonWebTokenError') return new ApiError(401, 'Token không hợp lệ.');

  // body-parser JSON syntax
  if (err && err.type === 'entity.parse.failed') {
    return new ApiError(400, 'Dữ liệu gửi lên không phải JSON hợp lệ.');
  }
  if (err && err.type === 'entity.too.large') {
    return new ApiError(413, 'Dữ liệu gửi lên quá lớn.');
  }

  return null; // để caller quyết định fallback
}

module.exports = { ApiError, asyncHandler, normalizeError };
