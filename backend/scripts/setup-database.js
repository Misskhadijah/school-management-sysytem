require("dotenv").config();
const fs = require("fs");
const path = require("path");
const pool = require("../db");

async function initializeDatabase() {
  const schemaPath = path.join(__dirname, "..", "..", "database", "school.sql");
  const schema = fs.readFileSync(schemaPath, "utf8");
  const statements = schema.split(/;\s*(?:\r?\n|$)/).map((sql) => sql.trim()).filter(Boolean);
  const connection = await pool.getConnection();

  try {
    for (const sql of statements) {
      if (/^(CREATE\s+DATABASE|USE)\b/i.test(sql)) continue;

      const indexMatch = sql.match(/^CREATE\s+INDEX\s+`?([\w]+)`?\s+ON\s+`?([\w]+)`?/i);
      if (indexMatch) {
        const [, indexName, tableName] = indexMatch;
        const [existing] = await connection.execute(
          `SELECT 1 FROM information_schema.STATISTICS
           WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=? LIMIT 1`,
          [tableName, indexName],
        );
        if (existing.length) continue;
      }

      await connection.query(sql);
    }
    console.log("Core schema from database/school.sql is ready.");
  } finally {
    connection.release();
    await pool.end();
  }
}

initializeDatabase().catch((error) => {
  console.error("Core database setup failed:", error.code || error.message);
  process.exitCode = 1;
});
