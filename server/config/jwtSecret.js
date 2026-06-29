if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.error('FATAL: JWT_SECRET environment variable must be set in production.');
  process.exit(1);
}

module.exports = process.env.JWT_SECRET || 'invoiceos-dev-secret-change-me';
