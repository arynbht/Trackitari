const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'invoiceos-dev-secret-change-me';

// When mounted at /api, req.path is relative (e.g. /time-entries/export/pdf)
const VIEWER_ALLOWED_POSTS = ['/time-entries/export/pdf'];

module.exports = function authMiddleware(req, res, next) {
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

    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
};
