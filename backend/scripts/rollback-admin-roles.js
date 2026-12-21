require("dotenv").config();
const pool = require("../db");

async function rollback() {
  const connection = await pool.getConnection();
  try {
    const [[subordinates]] = await connection.query(
      "SELECT COUNT(*) AS total FROM users WHERE role IN ('admin','assistant_admin')",
    );
    if (Number(subordinates.total) > 0) {
      throw new Error("Cannot roll back while Admin or Assistant Admin accounts still exist.");
    }

    const [[superAdmins]] = await connection.query(
      "SELECT COUNT(*) AS total FROM users WHERE role='super_admin'",
    );
    if (Number(superAdmins.total) === 0) {
      throw new Error("The existing Super Admin account was not found; no changes were made.");
    }

    await connection.beginTransaction();
    await connection.query(
      "UPDATE users SET role='admin', auth_version=auth_version+1 WHERE role='super_admin'",
    );
    await connection.query(
      "DELETE FROM admin_role_migration_state WHERE id=1",
    );
    await connection.commit();
    try {
      await connection.query(
        "ALTER TABLE users MODIFY COLUMN role ENUM('admin','teacher','accountant') NOT NULL DEFAULT 'admin'",
      );
    } catch (error) {
      await connection.beginTransaction();
      await connection.query(
        "UPDATE users SET role='super_admin', auth_version=auth_version+1 WHERE role='admin'",
      );
      await connection.query(
        "INSERT INTO admin_role_migration_state (id) VALUES (1)",
      );
      await connection.commit();
      throw error;
    }
    console.log("Administrator roles were rolled back. Added columns, logs and records were preserved.");
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await pool.end();
  }
}

rollback().catch((error) => {
  console.error("Administrator role rollback failed:", error.code || error.message);
  process.exitCode = 1;
});
