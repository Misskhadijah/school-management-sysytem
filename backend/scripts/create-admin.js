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

    const [[existingSuperAdmin]] = await pool.query(
      "SELECT id, username FROM users WHERE role='super_admin' ORDER BY id LIMIT 1",
    );
    const [[existingUsername]] = await pool.execute(
      "SELECT id, role FROM users WHERE username=? LIMIT 1",
      [username],
    );
    if (existingSuperAdmin && Number(existingSuperAdmin.id) !== Number(existingUsername?.id)) {
      throw new Error("A Super Admin already exists. This script will not create a duplicate administrator.");
    }
    if (existingUsername && existingUsername.role !== "super_admin") {
      throw new Error("That username belongs to a non-Super-Admin account and cannot be promoted by this script.");
    }

    const hash = await bcrypt.hash(password, 12);
    if (existingUsername) {
      await pool.execute(
        "UPDATE users SET full_name=?, password_hash=?, is_active=1, auth_version=auth_version+1 WHERE id=?",
        [fullName, hash, existingUsername.id],
      );
    } else {
      await pool.execute(
        `INSERT INTO users (full_name, username, password_hash, role, is_active)
         VALUES (?, ?, ?, 'super_admin', 1)`,
        [fullName, username, hash],
      );
    }
    console.log(`Super Admin account ready. Username: ${username}`);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
