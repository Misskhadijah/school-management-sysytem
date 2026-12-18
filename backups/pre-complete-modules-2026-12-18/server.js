require("dotenv").config();
const express = require("express");
const path = require("path");
const helmet = require("helmet");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("./db");
const { authenticate, adminOnly } = require("./middleware/auth");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const defaultOrigins = [5500, 5501, 5502, 5503].flatMap((port) => [
  `http://localhost:${port}`,
  `http://127.0.0.1:${port}`,
]);
const allowedOrigins = new Set([
  ...defaultOrigins,
  ...(process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
]);
allowedOrigins.add(`http://localhost:${PORT}`);
allowedOrigins.add(`http://127.0.0.1:${PORT}`);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error("This frontend origin is not allowed by CORS."));
  },
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "..", "frontend")));

const MODULES = {
  students: {
    table: "students",
    label: "Students",
    fields: [
      "admission_no",
      "first_name",
      "last_name",
      "gender",
      "date_of_birth",
      "phone",
      "email",
      "address",
      "class_id",
      "guardian_name",
      "guardian_phone",
      "status",
    ],
    required: ["admission_no", "first_name", "last_name"],
    search: ["admission_no", "first_name", "last_name", "phone", "email"],
    joins: " LEFT JOIN classes c ON c.id = t.class_id ",
    select: "t.*, c.name AS class_name",
  },
  teachers: {
    table: "teachers",
    label: "Teachers",
    fields: [
      "employee_no",
      "first_name",
      "last_name",
      "gender",
      "phone",
      "email",
      "address",
      "hire_date",
      "specialization",
      "status",
    ],
    required: ["employee_no", "first_name", "last_name"],
    search: ["employee_no", "first_name", "last_name", "phone", "email"],
  },
  classes: {
    table: "classes",
    label: "Classes",
    fields: ["name", "level", "room", "class_teacher_id", "academic_year"],
    required: ["name", "level"],
    search: ["name", "level", "room", "academic_year"],
    joins: " LEFT JOIN teachers t2 ON t2.id = t.class_teacher_id ",
    select: "t.*, CONCAT(t2.first_name, ' ', t2.last_name) AS teacher_name",
  },
  subjects: {
    table: "subjects",
    label: "Subjects",
    fields: ["name", "code", "description"],
    required: ["name", "code"],
    search: ["name", "code", "description"],
  },
  attendance: {
    table: "attendance",
    label: "Attendance",
    fields: ["student_id", "class_id", "attendance_date", "status", "remarks"],
    required: ["student_id", "attendance_date", "status"],
    search: ["status", "remarks"],
    joins:
      " LEFT JOIN students s ON s.id = t.student_id LEFT JOIN classes c ON c.id = t.class_id ",
    select:
      "t.*, CONCAT(s.first_name, ' ', s.last_name) AS student_name, c.name AS class_name",
  },
  exams: {
    table: "exams",
    label: "Exams",
    fields: [
      "name",
      "subject_id",
      "class_id",
      "exam_date",
      "total_marks",
      "term",
    ],
    required: ["name", "subject_id", "class_id", "exam_date", "total_marks"],
    search: ["name", "term"],
    joins:
      " LEFT JOIN subjects s ON s.id = t.subject_id LEFT JOIN classes c ON c.id = t.class_id ",
    select: "t.*, s.name AS subject_name, c.name AS class_name",
  },
  results: {
    table: "results",
    label: "Results",
    fields: ["exam_id", "student_id", "marks_obtained", "remarks"],
    required: ["exam_id", "student_id", "marks_obtained"],
    search: ["remarks"],
    joins:
      " LEFT JOIN exams e ON e.id = t.exam_id LEFT JOIN students s ON s.id = t.student_id ",
    select:
      "t.*, e.name AS exam_name, e.total_marks AS total_marks, CONCAT(s.first_name, ' ', s.last_name) AS student_name",
  },
  fees: {
    table: "fees",
    label: "Fees",
    fields: [
      "student_id",
      "fee_type",
      "amount",
      "due_date",
      "status",
      "description",
    ],
    required: ["student_id", "fee_type", "amount"],
    search: ["fee_type", "status", "description"],
    joins: " LEFT JOIN students s ON s.id = t.student_id ",
    select: "t.*, CONCAT(s.first_name, ' ', s.last_name) AS student_name",
  },
  payments: {
    table: "payments",
    label: "Payments",
    fields: [
      "fee_id",
      "student_id",
      "amount_paid",
      "payment_date",
      "payment_method",
      "reference_no",
      "notes",
    ],
    required: ["fee_id", "student_id", "amount_paid", "payment_date"],
    search: ["payment_method", "reference_no", "notes"],
    joins: " LEFT JOIN students s ON s.id = t.student_id ",
    select: "t.*, CONCAT(s.first_name, ' ', s.last_name) AS student_name",
  },
};

function cleanPayload(config, body) {
  const output = {};
  for (const field of config.fields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      output[field] = body[field] === "" ? null : body[field];
    }
  }
  return output;
}

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", api: "running", database: "connected" });
  } catch (err) {
    console.error("Health check database connection failed:", err.code || err.message);
    res
      .status(503)
      .json({ status: "error", api: "running", database: "unavailable", message: "The API is running, but it cannot connect to MySQL. Check DB_HOST, DB_PORT, DB_USER, DB_PASSWORD and DB_NAME in .env." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ message: "Enter username and password." });

    const [rows] = await pool.execute(
      "SELECT id, full_name, username, password_hash, role, is_active FROM users WHERE username = ? LIMIT 1",
      [username],
    );
    const user = rows[0];
    if (
      !user ||
      !user.is_active ||
      !(await bcrypt.compare(password, user.password_hash))
    ) {
      return res
        .status(401)
        .json({ message: "Incorrect username or password." });
    }

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        name: user.full_name,
        role: user.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: "8h" },
    );
    res.json({
      token,
      user: {
        id: user.id,
        name: user.full_name,
        username: user.username,
        role: user.role,
      },
    });
  } catch (err) {
    console.error(err);
    const databaseUnavailable = [
      "ER_ACCESS_DENIED_ERROR",
      "ECONNREFUSED",
      "ER_BAD_DB_ERROR",
      "ETIMEDOUT",
    ].includes(err.code);
    res.status(databaseUnavailable ? 503 : 500).json({
      message: databaseUnavailable
        ? "Login is temporarily unavailable because the school database connection failed. Check the MySQL settings in .env."
        : "Login could not be completed. Check the server log for details.",
    });
  }
});

app.get("/api/auth/me", authenticate, (req, res) =>
  res.json({ user: req.user }),
);

app.get("/api/dashboard", authenticate, async (req, res) => {
  try {
    const queries = [
      ["students", "SELECT COUNT(*) AS total FROM students"],
      ["teachers", "SELECT COUNT(*) AS total FROM teachers"],
      ["classes", "SELECT COUNT(*) AS total FROM classes"],
      ["subjects", "SELECT COUNT(*) AS total FROM subjects"],
      [
        "presentToday",
        "SELECT COUNT(*) AS total FROM attendance WHERE attendance_date = CURDATE() AND status = 'Present'",
      ],
      [
        "unpaidFees",
        "SELECT COALESCE(SUM(amount),0) AS total FROM fees WHERE status <> 'Paid'",
      ],
    ];
    const result = {};
    for (const [key, sql] of queries) {
      const [rows] = await pool.query(sql);
      result[key] = Number(rows[0].total);
    }
    const [recent] = await pool.query(
      "SELECT s.id, s.admission_no, s.first_name, s.last_name, s.status, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id ORDER BY s.id DESC LIMIT 5",
    );
    result.recentStudents = recent;
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Could not load dashboard." });
  }
});

app.get("/api/lookups", authenticate, async (req, res) => {
  try {
    const [classes] = await pool.query(
      "SELECT id, name FROM classes ORDER BY name",
    );
    const [students] = await pool.query(
      "SELECT id, admission_no, first_name, last_name FROM students ORDER BY first_name",
    );
    const [teachers] = await pool.query(
      "SELECT id, first_name, last_name FROM teachers ORDER BY first_name",
    );
    const [subjects] = await pool.query(
      "SELECT id, name FROM subjects ORDER BY name",
    );
    const [exams] = await pool.query(
      "SELECT id, name FROM exams ORDER BY exam_date DESC",
    );
    const [fees] = await pool.query(
      "SELECT id, student_id, fee_type FROM fees ORDER BY id DESC",
    );
    res.json({ classes, students, teachers, subjects, exams, fees });
  } catch (err) {
    res.status(500).json({ message: "Could not load dropdown data." });
  }
});

app.get("/api/:module", authenticate, async (req, res, next) => {
  const config = MODULES[req.params.module];
  if (!config) return next();
  try {
    const search = String(req.query.search || "").trim();
    let sql = `SELECT ${config.select || "t.*"} FROM ${config.table} t ${config.joins || ""}`;
    const params = [];
    if (search && config.search.length) {
      sql +=
        " WHERE " +
        config.search.map((field) => `t.${field} LIKE ?`).join(" OR ");
      for (let i = 0; i < config.search.length; i++) params.push(`%${search}%`);
    }
    sql += " ORDER BY t.id DESC LIMIT 500";
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: `Could not load ${config.label}.` });
  }
});

app.post("/api/:module", authenticate, adminOnly, async (req, res, next) => {
  const config = MODULES[req.params.module];
  if (!config) return next();
  try {
    const data = cleanPayload(config, req.body);
    const missing = config.required.filter(
      (field) => data[field] === undefined || data[field] === null,
    );
    if (missing.length)
      return res
        .status(400)
        .json({ message: "Required fields: " + missing.join(", ") });

    const fields = Object.keys(data);
    const placeholders = fields.map(() => "?").join(", ");
    const sql = `INSERT INTO ${config.table} (${fields.join(", ")}) VALUES (${placeholders})`;
    const [result] = await pool.execute(
      sql,
      fields.map((field) => data[field]),
    );
    res
      .status(201)
      .json({
        id: result.insertId,
        message: `${config.label} record created.`,
      });
  } catch (err) {
    console.error(err);
    if (err.code === "ER_DUP_ENTRY")
      return res
        .status(409)
        .json({ message: "That record already exists (duplicate value)." });
    if (err.code === "ER_NO_REFERENCED_ROW_2")
      return res
        .status(400)
        .json({ message: "Select a valid related record." });
    res
      .status(500)
      .json({
        message: "Could not create record. Check required fields and values.",
      });
  }
});

app.put("/api/:module/:id", authenticate, adminOnly, async (req, res, next) => {
  const config = MODULES[req.params.module];
  if (!config) return next();
  try {
    const data = cleanPayload(config, req.body);
    const fields = Object.keys(data);
    if (!fields.length)
      return res
        .status(400)
        .json({ message: "No editable fields were supplied." });
    const sql = `UPDATE ${config.table} SET ${fields.map((field) => `${field} = ?`).join(", ")} WHERE id = ?`;
    const [result] = await pool.execute(sql, [
      ...fields.map((field) => data[field]),
      req.params.id,
    ]);
    if (!result.affectedRows)
      return res.status(404).json({ message: "Record not found." });
    res.json({ message: `${config.label} record updated.` });
  } catch (err) {
    console.error(err);
    if (err.code === "ER_DUP_ENTRY")
      return res.status(409).json({ message: "That record already exists." });
    res.status(500).json({ message: "Could not update record." });
  }
});

app.delete(
  "/api/:module/:id",
  authenticate,
  adminOnly,
  async (req, res, next) => {
    const config = MODULES[req.params.module];
    if (!config) return next();
    try {
      const [result] = await pool.execute(
        `DELETE FROM ${config.table} WHERE id = ?`,
        [req.params.id],
      );
      if (!result.affectedRows)
        return res.status(404).json({ message: "Record not found." });
      res.json({ message: `${config.label} record deleted.` });
    } catch (err) {
      console.error(err);
      if (err.code === "ER_ROW_IS_REFERENCED_2")
        return res
          .status(409)
          .json({
            message:
              "This record is being used by another record. Remove related records first.",
          });
      res.status(500).json({ message: "Could not delete record." });
    }
  },
);

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "index.html"));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: "Unexpected server error." });
});

if (!process.env.JWT_SECRET) {
  console.error(
    "Missing JWT_SECRET. Copy .env.example to .env and set a secret.",
  );
  process.exit(1);
}

const server = app.listen(PORT, () =>
  console.log(`Hanti-Wadaag School Management System running at http://localhost:${PORT}`),
);
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Stop the other server or set another PORT in .env.`);
  } else {
    console.error("Could not start the school API server:", err.message);
  }
  process.exitCode = 1;
});
