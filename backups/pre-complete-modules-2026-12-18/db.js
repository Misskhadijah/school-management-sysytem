const mysql = require("mysql2/promise");
require("dotenv").config();

const host = process.env.DB_HOST || "localhost";
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);

const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "school_management",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  decimalNumbers: true,
  // Permit MySQL 8 RSA key retrieval only for loopback development databases.
  // Remote databases should use TLS or a trusted server public key instead.
  allowPublicKeyRetrieval: localHosts.has(host.toLowerCase()),
});

module.exports = pool;
