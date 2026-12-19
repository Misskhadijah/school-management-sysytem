require("dotenv").config();
const bcrypt = require("bcryptjs");
const pool = require("../db");

async function provisionAdmin() {
  try {
    const [[activeAdmin]] = await pool.query(
      "SELECT id FROM users WHERE role='admin' AND is_active=1 LIMIT 1",
    );
    if (activeAdmin) {
      console.log("An active administrator already exists. It was left unchanged.");
      return;
    }

    const username = String(process.env.ADMIN_USERNAME || "admin").trim();
    const fullName = String(process.env.ADMIN_FULL_NAME || "School Administrator").trim();
    const password = process.env.ADMIN_PASSWORD;
    if (!username || !fullName || typeof password !== "string" || password.length < 12) {
      throw new Error("Set ADMIN_USERNAME, ADMIN_FULL_NAME, and an ADMIN_PASSWORD of at least 12 characters in Railway Variables.");
    }

    const [[existingUser]] = await pool.execute(
      "SELECT id FROM users WHERE username=? LIMIT 1",
      [username],
    );
    if (existingUser) {
      throw new Error("The chosen administrator username already exists but is not an active administrator.");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await pool.execute(
      `INSERT INTO users (full_name, username, password_hash, role, is_active)
       VALUES (?, ?, ?, 'admin', 1)`,
      [fullName, username, passwordHash],
    );
    console.log(`Administrator account created for username: ${username}. Password was not logged.`);
  } finally {
    await pool.end();
  }
}

provisionAdmin().catch((error) => {
  console.error("Railway administrator setup failed:", error.message);
  process.exitCode = 1;
});
