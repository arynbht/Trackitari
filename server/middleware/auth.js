const jwt = require('jsonwebtoken');
const { db } = require('../db/database');
const JWT_SECRET = require('../config/jwtSecret');

// When mounted at /api, req.path is relative (e.g. /time-entries/export/pdf)
const VIEWER_ALLOWED_POSTS = ['/time-entries/export/pdf'];

// Routes members cannot access at all (any method)
const MEMBER_BLOCKED_ALL = ['/invoices', '/viewer-links'];
// Routes members cannot write to
const MEMBER_BLOCKED_WRITE = ['/clients', '/settings', '/files', '/account'];

module.exports = async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = (authHeader && authHeader.startsWith('Bearer '))
    ? authHeader.slice(7)
    : req.query.token;

  if (!token) return res.status(401).json({ error: 'Authentication required' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;

    if (payload.role === 'viewer') {
      const isReadOnly = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      const isAllowedPost = VIEWER_ALLOWED_POSTS.includes(req.path);
      if (!isReadOnly && !isAllowedPost) {
        return res.status(403).json({ error: 'Read-only access' });
      }
    }

    if (payload.role === 'member') {
      // Verify account is still active (one DB lookup per request for members).
      const { rows: [user] } = await db.execute({
        sql: 'SELECT is_active FROM users WHERE id = ? AND account_id = ?',
        args: [payload.user_id, payload.account_id],
      });
      if (!user || !user.is_active) {
        return res.status(401).json({ error: 'Account has been deactivated' });
      }

      const blocked = MEMBER_BLOCKED_ALL.some(p => req.path.startsWith(p));
      const blockedWrite = MEMBER_BLOCKED_WRITE.some(p => req.path.startsWith(p));
      const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);

      if (blocked || (blockedWrite && isWrite)) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    next(err);
  }
};
