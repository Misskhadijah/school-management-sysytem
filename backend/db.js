const mysql = require("mysql2/promise");
require("dotenv").config();

const host = process.env.DB_HOST || "localhost";
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const normalizedHost = host.toLowerCase();
const isLocalHost = localHosts.has(normalizedHost);
const isRailwayPrivateHost = normalizedHost.endsWith(".railway.internal");
const allowPublicKeyRetrieval = isLocalHost || (
  isRailwayPrivateHost && process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true"
);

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
  // Permit RSA key retrieval for loopback development or when explicitly
  // enabled for a Railway private-network MySQL hostname. Never enable it for
  // arbitrary remote hosts; those should use TLS or a trusted server key.
  allowPublicKeyRetrieval,
});

module.exports = pool;
