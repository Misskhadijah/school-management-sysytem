require("dotenv").config();
const pool = require("../db");

async function hasColumn(connection, table, column) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return rows.length > 0;
}

async function addColumn(connection, table, column, definition) {
  if (!(await hasColumn(connection, table, column))) {
    await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    console.log(`Added ${table}.${column}`);
  }
}

async function hasForeignKey(connection, table, constraint) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ?
       AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
    [table, constraint],
  );
  return rows.length > 0;
}

async function hasIndex(connection, table, index) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index],
  );
  return rows.length > 0;
}

async function addForeignKey(connection, table, constraint, sql) {
  if (!(await hasForeignKey(connection, table, constraint))) {
    await connection.query(`ALTER TABLE \`${table}\` ADD CONSTRAINT \`${constraint}\` ${sql}`);
  }
}

async function migrate() {
  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS academic_years (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(40) NOT NULL UNIQUE,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        status ENUM('Planned','Current','Closed') NOT NULL DEFAULT 'Planned',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS academic_terms (
        id INT AUTO_INCREMENT PRIMARY KEY,
        academic_year_id INT NOT NULL,
        name VARCHAR(40) NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        status ENUM('Planned','Current','Closed') NOT NULL DEFAULT 'Planned',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_term_year_name (academic_year_id, name),
        CONSTRAINT fk_term_year FOREIGN KEY (academic_year_id)
          REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS class_subjects (
        id INT AUTO_INCREMENT PRIMARY KEY,
        class_id INT NOT NULL,
        subject_id INT NOT NULL,
        teacher_id INT NULL,
        academic_year_id INT NULL,
        term_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_class_subject_term (class_id, subject_id, academic_year_id, term_id),
        CONSTRAINT fk_class_subject_class FOREIGN KEY (class_id)
          REFERENCES classes(id) ON UPDATE CASCADE ON DELETE CASCADE,
        CONSTRAINT fk_class_subject_subject FOREIGN KEY (subject_id)
          REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        CONSTRAINT fk_class_subject_teacher FOREIGN KEY (teacher_id)
          REFERENCES teachers(id) ON UPDATE CASCADE ON DELETE SET NULL,
        CONSTRAINT fk_class_subject_year FOREIGN KEY (academic_year_id)
          REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE SET NULL,
        CONSTRAINT fk_class_subject_term FOREIGN KEY (term_id)
          REFERENCES academic_terms(id) ON UPDATE CASCADE ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS fee_structures (
        id INT AUTO_INCREMENT PRIMARY KEY,
        class_id INT NOT NULL,
        academic_year_id INT NOT NULL,
        term_id INT NOT NULL,
        fee_type VARCHAR(100) NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        due_date DATE NULL,
        description VARCHAR(255) NULL,
        status ENUM('Active','Inactive') NOT NULL DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_fee_structure (class_id, academic_year_id, term_id, fee_type),
        CONSTRAINT fk_fee_structure_class FOREIGN KEY (class_id)
          REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        CONSTRAINT fk_fee_structure_year FOREIGN KEY (academic_year_id)
          REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        CONSTRAINT fk_fee_structure_term FOREIGN KEY (term_id)
          REFERENCES academic_terms(id) ON UPDATE CASCADE ON DELETE RESTRICT
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS invoices (
        id INT AUTO_INCREMENT PRIMARY KEY,
        invoice_no VARCHAR(40) NOT NULL UNIQUE,
        fee_id INT NOT NULL UNIQUE,
        issue_date DATE NOT NULL,
        due_date DATE NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_invoice_fee FOREIGN KEY (fee_id)
          REFERENCES fees(id) ON UPDATE CASCADE ON DELETE RESTRICT
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS school_settings (
        setting_key VARCHAR(80) PRIMARY KEY,
        setting_value TEXT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS grading_scales (
        id INT AUTO_INCREMENT PRIMARY KEY,
        grade VARCHAR(12) NOT NULL UNIQUE,
        minimum_percent DECIMAL(5,2) NOT NULL,
        maximum_percent DECIMAL(5,2) NOT NULL,
        remark VARCHAR(100) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB
    `);
    await addColumn(connection, "students", "photo_url", "VARCHAR(500) NULL");
    await addColumn(connection, "classes", "section", "VARCHAR(50) NULL");
    await addColumn(connection, "teachers", "photo_url", "VARCHAR(500) NULL");
    await addColumn(connection, "teachers", "department", "VARCHAR(100) NULL");
    await addColumn(connection, "grading_scales", "is_passing", "TINYINT(1) NOT NULL DEFAULT 0");
    await addColumn(connection, "attendance", "subject_id", "INT NULL");
    await addColumn(connection, "attendance", "subject_session_key", "INT NOT NULL DEFAULT 0");
    if (!(await hasIndex(connection, "attendance", "idx_attendance_student"))) {
      await connection.query("ALTER TABLE attendance ADD KEY idx_attendance_student (student_id)");
    }
    if (!(await hasIndex(connection, "attendance", "uq_attendance_session"))) {
      await connection.query("ALTER TABLE attendance ADD UNIQUE KEY uq_attendance_session (student_id, attendance_date, subject_session_key)");
    }
    if (await hasIndex(connection, "attendance", "unique_student_attendance")) {
      await connection.query("ALTER TABLE attendance DROP INDEX unique_student_attendance");
    }
    await addForeignKey(
      connection,
      "attendance",
      "fk_attendance_subject",
      "FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE SET NULL",
    );
    await addColumn(connection, "exams", "academic_year_id", "INT NULL");
    await addColumn(connection, "exams", "term_id", "INT NULL");
    await addForeignKey(
      connection,
      "exams",
      "fk_exam_year",
      "FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE SET NULL",
    );
    await addForeignKey(
      connection,
      "exams",
      "fk_exam_term",
      "FOREIGN KEY (term_id) REFERENCES academic_terms(id) ON UPDATE CASCADE ON DELETE SET NULL",
    );
    await addColumn(connection, "fees", "fee_structure_id", "INT NULL");
    if (!(await hasIndex(connection, "fees", "uq_fee_structure_student"))) {
      await connection.query("ALTER TABLE fees ADD UNIQUE KEY uq_fee_structure_student (fee_structure_id, student_id)");
    }
    await addForeignKey(
      connection,
      "fees",
      "fk_fee_structure",
      "FOREIGN KEY (fee_structure_id) REFERENCES fee_structures(id) ON UPDATE CASCADE ON DELETE SET NULL",
    );
    await addColumn(connection, "payments", "receipt_no", "VARCHAR(40) NULL");
    await connection.query(`
      ALTER TABLE students
      MODIFY COLUMN status ENUM('Active','Inactive','Graduated','On Leave') DEFAULT 'Active'
    `);
    await connection.query(`
      ALTER TABLE fees
      MODIFY COLUMN status ENUM('Unpaid','Partially Paid','Paid','Overdue') DEFAULT 'Unpaid'
    `);
    if (!(await hasIndex(connection, "payments", "uq_payment_receipt_no"))) {
      await connection.query(
        "ALTER TABLE payments ADD UNIQUE KEY uq_payment_receipt_no (receipt_no)",
      );
    }
    console.log("School modules database migration completed without deleting existing records.");
  } finally {
    connection.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error("School modules migration failed:", error.code || error.message);
  process.exitCode = 1;
});
