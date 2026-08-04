const jwt = require('jsonwebtoken');
const { db } = require('../db/database');
const JWT_SECRET = require('../config/jwtSecret');

// Allowed POST endpoints for viewer role
const VIEWER_ALLOWED_POSTS = ['/time-entries/export/pdf'];

// Role-based restrictions
const ROLE_PERMISSIONS = {
  admin: {
    blockedAll: [],
    blockedWrite: [],
  },
  manager: {
    blockedAll: [],
    blockedWrite: ['/settings/import'],
  },
  accountant: {
    blockedAll: ['/team', '/settings', '/viewer-links'],
    blockedWrite: ['/time-entries', '/clients', '/projects', '/daily-reports'],
  },
  member: {
    blockedAll: ['/invoices', '/estimates', '/viewer-links', '/settings', '/team', '/payments', '/recurring', '/integrations'],
    blockedWrite: ['/clients', '/projects', '/files', '/account'],
  },
};

module.exports = async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = (authHeader && authHeader.startsWith('Bearer '))
    ? authHeader.slice(7)
    : req.query.token;

  if (!token) return res.status(401).json({ error: 'Authentication required' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;

    // Active check for all non-admin account users
    if (['member', 'manager', 'accountant'].includes(payload.role)) {
      const { rows: [user] } = await db.execute({
        sql: 'SELECT is_active, role FROM users WHERE id = ? AND account_id = ?',
        args: [payload.user_id, payload.account_id],
      });
      if (!user || !user.is_active) {
        return res.status(401).json({ error: 'Account has been deactivated' });
      }
      // Keep req.user.role in sync if role was updated in DB
      if (user.role) {
        req.user.role = user.role;
      }
    }

    const role = req.user.role || 'member';

    // Viewer read-only enforcement
    if (role === 'viewer') {
      const isReadOnly = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      const isAllowedPost = VIEWER_ALLOWED_POSTS.includes(req.path);
      if (!isReadOnly && !isAllowedPost) {
        return res.status(403).json({ error: 'Read-only access' });
      }
      return next();
    }

    // Role-based path authorization
    const perms = ROLE_PERMISSIONS[role];
    if (perms) {
      const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      const blockedAll = perms.blockedAll.some(p => req.path.startsWith(p));
      const blockedWrite = perms.blockedWrite.some(p => req.path.startsWith(p));

      if (blockedAll || (blockedWrite && isWrite)) {
        return res.status(403).json({ error: `Access denied for ${role} role` });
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
