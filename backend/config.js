'use strict';
require('dotenv').config({ quiet: true });
const path = require('node:path');
const production = process.env.NODE_ENV === 'production';
const config = {
  production,
  port: Number(process.env.PORT || 3000),
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../uploads')),
  sessionHours: 8,
  cookieName: production ? '__Host-edumanage' : 'edumanage',
  databaseUrl: process.env.DATABASE_URL || process.env.MYSQL_URL,
  db: {
    host: process.env.DB_HOST || process.env.MYSQLHOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
    user: process.env.DB_USER || process.env.MYSQLUSER || 'edumanage',
    password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD || '',
    database: process.env.DB_NAME || process.env.MYSQLDATABASE || 'edumanage'
  },
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true, ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') } : {}) } : undefined
};
if (production && (!process.env.APP_URL || !config.appUrl.startsWith('https://'))) throw new Error('APP_URL must be the public HTTPS origin in production.');
module.exports = config;
