require("dotenv").config();
const bcrypt = require("bcryptjs");
const pool = require("../db");

(async () => {
  try {
    const username = process.argv[2] || "admin";
    const password = process.argv[3];
    const fullName = process.argv[4] || "System Administrator";

    if (!password || password.length < 8) {
      console.error(
        'Usage: npm run seed:admin -- admin "StrongPassword123" "Administrator Name"',
      );
      console.error("Password must be at least 8 characters.");
      process.exit(1);
    }

    const hash = await bcrypt.hash(password, 12);
    await pool.execute(
      `INSERT INTO users (full_name, username, password_hash, role, is_active)
       VALUES (?, ?, ?, 'admin', 1)
       ON DUPLICATE KEY UPDATE full_name=VALUES(full_name), password_hash=VALUES(password_hash), role='admin', is_active=1`,
      [fullName, username, hash],
    );
    console.log(`Admin account ready. Username: ${username}`);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
