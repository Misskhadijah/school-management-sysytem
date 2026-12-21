require("dotenv").config();
const pool = require("../db");

async function hasColumn(connection, column) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = ?`,
    [column],
  );
  return rows.length > 0;
}

async function hasIndex(connection, index) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = ?`,
    [index],
  );
  return rows.length > 0;
}

async function migrate() {
  const connection = await pool.getConnection();
  try {
    const [[roleColumn]] = await connection.query(
      "SHOW COLUMNS FROM users LIKE 'role'",
    );
    if (!roleColumn) throw new Error("The existing users.role column is missing.");

    const [existingRoles] = await connection.execute(
      `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`,
    );
    const type = existingRoles[0]?.COLUMN_TYPE || roleColumn.Type;
    const requiresLegacyRoleMigration = !type.includes("'super_admin'");
    if (!type.includes("'super_admin'") || !type.includes("'assistant_admin'")) {
      await connection.query(
        "ALTER TABLE users MODIFY COLUMN role ENUM('super_admin','admin','assistant_admin','teacher','accountant') NOT NULL DEFAULT 'teacher'",
      );
      console.log("Expanded users.role with the additional administrator roles.");
    }

    if (!(await hasColumn(connection, "email"))) {
      await connection.query("ALTER TABLE users ADD COLUMN email VARCHAR(120) NULL");
      console.log("Added users.email.");
    }
    if (!(await hasColumn(connection, "permissions"))) {
      await connection.query("ALTER TABLE users ADD COLUMN permissions JSON NULL");
      console.log("Added users.permissions.");
    }
    if (!(await hasColumn(connection, "auth_version"))) {
      await connection.query("ALTER TABLE users ADD COLUMN auth_version INT NOT NULL DEFAULT 0");
      console.log("Added users.auth_version for session revocation.");
    }
    if (!(await hasIndex(connection, "uq_users_email"))) {
      await connection.query("ALTER TABLE users ADD UNIQUE KEY uq_users_email (email)");
      console.log("Added the unique administrator email index.");
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS admin_role_migration_state (
        id TINYINT PRIMARY KEY,
        completed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB
    `);
    const [[migrationState]] = await connection.execute(
      "SELECT id FROM admin_role_migration_state WHERE id = 1",
    );
    if (!migrationState && requiresLegacyRoleMigration) {
      const [[existingSuperAdmins]] = await connection.query(
        "SELECT COUNT(*) AS total FROM users WHERE role = 'super_admin'",
      );
      const [legacyAdmins] = await connection.query(
        "SELECT id, password_hash FROM users WHERE role = 'admin' ORDER BY id",
      );
      if (legacyAdmins.length > 1 || (legacyAdmins.length && Number(existingSuperAdmins.total))) {
        throw new Error("Ambiguous administrator accounts found. No accounts were promoted.");
      }
      if (legacyAdmins.length === 1) {
        await connection.execute(
          "UPDATE users SET role = 'super_admin' WHERE role = 'admin'",
        );
        const [[preservedAccount]] = await connection.execute(
          "SELECT id, password_hash FROM users WHERE id = ? AND role = 'super_admin'",
          [legacyAdmins[0].id],
        );
        if (
          !preservedAccount ||
          preservedAccount.password_hash !== legacyAdmins[0].password_hash
        ) {
          throw new Error("Existing administrator credentials did not verify after role migration.");
        }
        console.log("Preserved the existing administrator account and password hash as Super Admin.");
      }
      await connection.execute(
        "INSERT INTO admin_role_migration_state (id) VALUES (1)",
      );
    } else if (!migrationState) {
      await connection.execute(
        "INSERT INTO admin_role_migration_state (id) VALUES (1)",
      );
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS admin_activity_logs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        actor_user_id INT NULL,
        target_user_id INT NULL,
        action VARCHAR(80) NOT NULL,
        details TEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_admin_activity_created (created_at),
        KEY idx_admin_activity_actor (actor_user_id),
        KEY idx_admin_activity_target (target_user_id),
        CONSTRAINT fk_admin_activity_actor FOREIGN KEY (actor_user_id)
          REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
        CONSTRAINT fk_admin_activity_target FOREIGN KEY (target_user_id)
          REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);
    console.log("Administrator role migration completed without deleting school records.");
  } finally {
    connection.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error("Administrator role migration failed:", error.code || error.message);
  process.exitCode = 1;
});
