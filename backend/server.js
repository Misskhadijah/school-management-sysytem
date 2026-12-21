require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const helmet = require("helmet");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("./db");
const { authenticate, adminOnly } = require("./middleware/auth");
const {
  defaultPermissions,
  hasPermission,
  moduleAccess,
  sanitizePermissions,
  storedPermissions,
} = require("./middleware/permissions");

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
const uploadDirectory = path.join(__dirname, "..", "uploads");
app.use("/uploads", express.static(uploadDirectory, { fallthrough: false }));
app.use((req, res, next) => {
  if (req.path === "/" || req.path.endsWith(".html")) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  } else if (/\.(css|js|jpg|jpeg|png|webp)$/i.test(req.path)) {
    res.set("Cache-Control", "no-cache, max-age=0, must-revalidate");
  }
  next();
});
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
      "photo_url",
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
      "department",
      "photo_url",
      "status",
    ],
    required: ["employee_no", "first_name", "last_name"],
    search: ["employee_no", "first_name", "last_name", "phone", "email"],
  },
  classes: {
    table: "classes",
    label: "Classes",
    fields: ["name", "level", "section", "room", "class_teacher_id", "academic_year"],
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
    fields: ["student_id", "class_id", "subject_id", "attendance_date", "status", "remarks"],
    required: ["student_id", "attendance_date", "status"],
    search: ["status", "remarks"],
    joins:
      " LEFT JOIN students s ON s.id = t.student_id LEFT JOIN classes c ON c.id = t.class_id LEFT JOIN subjects subj ON subj.id=t.subject_id ",
    select:
      "t.*, CONCAT(s.first_name, ' ', s.last_name) AS student_name, c.name AS class_name, subj.name AS subject_name",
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
      "academic_year_id",
      "term_id",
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
      "fee_structure_id",
    ],
    required: ["student_id", "fee_type", "amount"],
    search: ["fee_type", "status", "description"],
    searchExpressions: ["t.fee_type", "t.status", "t.description", "s.first_name", "s.last_name", "s.admission_no"],
    joins: " LEFT JOIN students s ON s.id = t.student_id LEFT JOIN classes c ON c.id=s.class_id ",
    select: "t.*, CONCAT(s.first_name, ' ', s.last_name) AS student_name, c.name AS class_name, s.class_id, COALESCE((SELECT SUM(p.amount_paid) FROM payments p WHERE p.fee_id=t.id),0) AS paid_amount, GREATEST(t.amount-COALESCE((SELECT SUM(p2.amount_paid) FROM payments p2 WHERE p2.fee_id=t.id),0),0) AS balance",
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
    searchExpressions: ["t.payment_method", "t.reference_no", "t.notes", "s.first_name", "s.last_name", "s.admission_no", "c.name"],
    joins: " LEFT JOIN students s ON s.id = t.student_id LEFT JOIN classes c ON c.id=s.class_id ",
    select: "t.*, CONCAT(s.first_name, ' ', s.last_name) AS student_name, s.class_id, c.name AS class_name",
  },
  class_subjects: {
    table: "class_subjects",
    label: "Class subject assignments",
    fields: ["class_id", "subject_id", "teacher_id", "academic_year_id", "term_id"],
    required: ["class_id", "subject_id"],
    search: [],
    joins: " LEFT JOIN classes c ON c.id=t.class_id LEFT JOIN subjects s ON s.id=t.subject_id LEFT JOIN teachers te ON te.id=t.teacher_id LEFT JOIN academic_years ay ON ay.id=t.academic_year_id LEFT JOIN academic_terms at ON at.id=t.term_id ",
    select: "t.*, c.name AS class_name, s.name AS subject_name, CONCAT(te.first_name, ' ', te.last_name) AS teacher_name, ay.name AS academic_year_name, at.name AS term_name",
  },
  academic_years: {
    table: "academic_years", label: "Academic years",
    fields: ["name", "start_date", "end_date", "status"],
    required: ["name", "start_date", "end_date"], search: ["name", "status"],
  },
  academic_terms: {
    table: "academic_terms", label: "Academic terms",
    fields: ["academic_year_id", "name", "start_date", "end_date", "status"],
    required: ["academic_year_id", "name", "start_date", "end_date"], search: ["name", "status"],
    joins: " LEFT JOIN academic_years ay ON ay.id=t.academic_year_id ",
    select: "t.*, ay.name AS academic_year_name",
  },
  fee_structures: {
    table: "fee_structures", label: "Fee structures",
    fields: ["class_id", "academic_year_id", "term_id", "fee_type", "amount", "due_date", "description", "status"],
    required: ["class_id", "academic_year_id", "term_id", "fee_type", "amount"],
    search: ["fee_type", "description"],
    joins: " LEFT JOIN classes c ON c.id=t.class_id LEFT JOIN academic_years ay ON ay.id=t.academic_year_id LEFT JOIN academic_terms at ON at.id=t.term_id ",
    select: "t.*, c.name AS class_name, ay.name AS academic_year_name, at.name AS term_name",
  },
  invoices: {
    table: "invoices", label: "Invoices", fields: [], required: [], search: ["invoice_no"],
    joins: " JOIN fees f ON f.id=t.fee_id JOIN students s ON s.id=f.student_id ",
    select: "t.*, f.fee_type, f.amount, f.status AS fee_status, CONCAT(s.first_name, ' ', s.last_name) AS student_name",
    readOnly: true,
  },
  grading_scales: {
    table: "grading_scales", label: "Grading scales",
    fields: ["grade", "minimum_percent", "maximum_percent", "remark", "is_passing"],
    required: ["grade", "minimum_percent", "maximum_percent"], search: ["grade", "remark"],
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

function validId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0;
}

function parseMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : NaN;
}

async function recalculateFeeStatus(connection, feeId) {
  const [[fee]] = await connection.execute(
    "SELECT id, amount, due_date FROM fees WHERE id = ? FOR UPDATE",
    [feeId],
  );
  if (!fee) return;
  const [[totals]] = await connection.execute(
    "SELECT COALESCE(SUM(amount_paid), 0) AS paid FROM payments WHERE fee_id = ?",
    [feeId],
  );
  const paid = parseMoney(totals.paid);
  const amount = parseMoney(fee.amount);
  const status = paid >= amount
    ? "Paid"
    : fee.due_date && new Date(fee.due_date) < new Date(new Date().toDateString())
      ? "Overdue"
      : paid > 0
        ? "Partially Paid"
        : "Unpaid";
  await connection.execute("UPDATE fees SET status = ? WHERE id = ?", [status, feeId]);
}

async function checkPayment(connection, payload, ignorePaymentId = null) {
  if (!validId(payload.fee_id) || !validId(payload.student_id)) {
    throw Object.assign(new Error("Select a valid fee and student."), { status: 400 });
  }
  const amount = parseMoney(payload.amount_paid);
  if (!(amount > 0)) throw Object.assign(new Error("Payment amount must be greater than zero."), { status: 400 });
  const [[fee]] = await connection.execute(
    "SELECT id, student_id, amount FROM fees WHERE id = ? FOR UPDATE",
    [payload.fee_id],
  );
  if (!fee) throw Object.assign(new Error("The selected fee record does not exist."), { status: 400 });
  if (Number(fee.student_id) !== Number(payload.student_id)) {
    throw Object.assign(new Error("The selected student does not own this fee record."), { status: 400 });
  }
  const [totals] = await connection.execute(
    "SELECT COALESCE(SUM(amount_paid), 0) AS paid FROM payments WHERE fee_id = ? AND id <> COALESCE(?, 0)",
    [payload.fee_id, ignorePaymentId],
  );
  if (parseMoney(totals[0].paid) + amount > parseMoney(fee.amount) + 0.0001) {
    throw Object.assign(new Error("This payment would exceed the fee balance."), { status: 400 });
  }
  return amount;
}

function receiptNumber(id) {
  return `RCT-${new Date().getFullYear()}-${String(id).padStart(6, "0")}`;
}

function invoiceNumber(id) {
  return `INV-${new Date().getFullYear()}-${String(id).padStart(6, "0")}`;
}

async function logAdminActivity(actorId, targetId, action, details = {}) {
  await pool.execute(
    "INSERT INTO admin_activity_logs (actor_user_id, target_user_id, action, details) VALUES (?, ?, ?, ?)",
    [actorId || null, targetId || null, action, JSON.stringify(details)],
  );
}

function auditAdminMutation(req, res, next) {
  res.once("finish", () => {
    if (
      res.statusCode < 200 ||
      res.statusCode >= 300 ||
      !["super_admin", "admin", "assistant_admin"].includes(req.user?.role)
    ) {
      return;
    }
    const resource = req.params.module || req.params.kind || req.path.split("/").filter(Boolean).slice(-1)[0] || "account";
    logAdminActivity(req.user.id, null, `${req.method.toLowerCase()}_${resource}`, {
      path: req.path,
    }).catch((error) => {
      console.error("Could not record administrator activity:", error.code || error.message);
    });
  });
  next();
}

function blockSubordinateAdmin(req, res, next) {
  if (["admin", "assistant_admin"].includes(req.user?.role)) {
    return res.status(403).json({ message: "Super Admin permission required." });
  }
  next();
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

app.get("/api/admin-management/permissions", authenticate, adminOnly, (req, res) => {
  res.json({
    admin: defaultPermissions("admin"),
    assistant_admin: defaultPermissions("assistant_admin"),
  });
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ message: "Enter username and password." });

    const [rows] = await pool.execute(
      "SELECT id, full_name, username, password_hash, role, is_active, permissions, auth_version FROM users WHERE username = ? LIMIT 1",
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

    if (["super_admin", "admin", "assistant_admin"].includes(user.role)) {
      await logAdminActivity(user.id, user.id, "login");
    }
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        name: user.full_name,
        role: user.role,
        auth_version: user.auth_version,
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
        permissions: storedPermissions(user.role, user.permissions),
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
  res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      name: req.user.name,
      role: req.user.role,
      permissions: req.user.permissions,
    },
  }),
);

app.get("/api/dashboard", authenticate, moduleAccess("dashboard"), async (req, res) => {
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
        "SELECT COALESCE(SUM(GREATEST(f.amount-COALESCE(p.paid,0),0)),0) AS total FROM fees f LEFT JOIN (SELECT fee_id,SUM(amount_paid) AS paid FROM payments GROUP BY fee_id) p ON p.fee_id=f.id",
      ],
      ["feesCollected", "SELECT COALESCE(SUM(amount_paid),0) AS total FROM payments"],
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
    const [[overdue]] = await pool.query(
      "SELECT COALESCE(SUM(GREATEST(f.amount-COALESCE(p.paid,0),0)),0) AS total FROM fees f LEFT JOIN (SELECT fee_id,SUM(amount_paid) AS paid FROM payments GROUP BY fee_id) p ON p.fee_id=f.id WHERE f.due_date < CURDATE() AND f.amount > COALESCE(p.paid,0)",
    );
    result.overdueFees = Number(overdue.total);
    const [attendanceRows] = await pool.query(
      "SELECT status, COUNT(*) AS total FROM attendance WHERE attendance_date=CURDATE() GROUP BY status",
    );
    result.attendanceToday = { Present: 0, Absent: 0, Late: 0, Excused: 0 };
    for (const row of attendanceRows) result.attendanceToday[row.status] = Number(row.total);
    const [[termSetting]] = await pool.execute(
      "SELECT setting_value FROM school_settings WHERE setting_key='current_term'",
    );
    result.newStudentsThisTerm = 0;
    if (termSetting?.setting_value && validId(termSetting.setting_value)) {
      const [[term]] = await pool.execute(
        "SELECT start_date, end_date FROM academic_terms WHERE id=?",
        [termSetting.setting_value],
      );
      if (term) {
        const [[count]] = await pool.execute(
          "SELECT COUNT(*) AS total FROM students WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)",
          [term.start_date, term.end_date],
        );
        result.newStudentsThisTerm = Number(count.total);
      }
    }
    const [upcoming] = await pool.query(
      "SELECT e.id, e.name, e.exam_date, c.name AS class_name, s.name AS subject_name FROM exams e JOIN classes c ON c.id=e.class_id JOIN subjects s ON s.id=e.subject_id WHERE e.exam_date >= CURDATE() ORDER BY e.exam_date ASC LIMIT 5",
    );
    result.upcomingExams = req.user.role === "assistant_admin" ? [] : upcoming;
    if (["admin", "assistant_admin"].includes(req.user.role)) {
      delete result.unpaidFees;
      delete result.feesCollected;
      delete result.overdueFees;
    }
    if (["admin", "assistant_admin"].includes(req.user.role)) {
      if (!hasPermission(req.user, "students", "view")) {
        delete result.students;
        delete result.recentStudents;
        delete result.newStudentsThisTerm;
      }
      if (!hasPermission(req.user, "teachers", "view")) delete result.teachers;
      if (!hasPermission(req.user, "classes", "view")) delete result.classes;
      if (!hasPermission(req.user, "subjects", "view")) delete result.subjects;
      if (!hasPermission(req.user, "attendance", "view")) {
        delete result.presentToday;
        delete result.attendanceToday;
      }
      if (!hasPermission(req.user, "exams", "view")) result.upcomingExams = [];
    }
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Could not load dashboard." });
  }
});

app.get("/api/lookups", authenticate, async (req, res) => {
  try {
    const [classes] = await pool.query(
      "SELECT id, name, section FROM classes ORDER BY name, section",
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
    const [academic_years] = await pool.query("SELECT id, name, status FROM academic_years ORDER BY start_date DESC");
    const [academic_terms] = await pool.query("SELECT id, academic_year_id, name, status FROM academic_terms ORDER BY start_date DESC");
    const [fee_structures] = await pool.query("SELECT id, class_id, fee_type, amount FROM fee_structures ORDER BY id DESC");
    const subordinate = ["admin", "assistant_admin"].includes(req.user.role);
    const lookupResult = {
      classes: !subordinate || hasPermission(req.user, "classes", "view") ? classes : [],
      students: !subordinate || hasPermission(req.user, "students", "view") ? students : [],
      teachers: !subordinate || hasPermission(req.user, "teachers", "view") ? teachers : [],
      subjects: !subordinate || hasPermission(req.user, "subjects", "view") ? subjects : [],
      exams: !subordinate || hasPermission(req.user, "exams", "view") ? exams : [],
      academic_years: !subordinate || hasPermission(req.user, "academic_years", "view") ? academic_years : [],
      academic_terms: !subordinate || hasPermission(req.user, "academic_terms", "view") ? academic_terms : [],
    };
    if (!subordinate || req.user.role === "super_admin") {
      lookupResult.fees = fees;
      lookupResult.fee_structures = fee_structures;
    }
    res.json(lookupResult);
  } catch (err) {
    res.status(500).json({ message: "Could not load dropdown data." });
  }
});

app.get("/api/settings", authenticate, blockSubordinateAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT setting_key, setting_value FROM school_settings");
    res.json(Object.fromEntries(rows.map(row => [row.setting_key, row.setting_value])));
  } catch (err) { res.status(500).json({ message: "Could not load school settings." }); }
});

app.put("/api/settings", authenticate, adminOnly, auditAdminMutation, async (req, res) => {
  const allowed = ["school_name", "school_phone", "school_email", "school_address", "school_logo", "current_academic_year", "current_term", "currency"];
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const key of allowed) if (Object.hasOwn(req.body, key)) {
      await connection.execute("INSERT INTO school_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)", [key, String(req.body[key] ?? "").slice(0, 2000)]);
    }
    await connection.commit(); res.json({ message: "School settings saved." });
  } catch (err) { await connection.rollback(); res.status(500).json({ message: "Could not save school settings." }); }
  finally { connection.release(); }
});

app.put("/api/auth/profile", authenticate, auditAdminMutation, async (req, res) => {
  const fullName = String(req.body.full_name || "").trim();
  const username = String(req.body.username || "").trim();
  if (!fullName || !username) return res.status(400).json({ message: "Full name and username are required." });
  try {
    await pool.execute("UPDATE users SET full_name=?, username=? WHERE id=?", [fullName, username, req.user.id]);
    const token = jwt.sign({ id: req.user.id, username, name: fullName, role: req.user.role, auth_version: req.user.auth_version }, process.env.JWT_SECRET, { expiresIn: "8h" });
    res.json({ token, user: { id: req.user.id, username, name: fullName, role: req.user.role, permissions: req.user.permissions }, message: "Profile updated." });
  } catch (err) { res.status(err.code === "ER_DUP_ENTRY" ? 409 : 500).json({ message: err.code === "ER_DUP_ENTRY" ? "That username is already in use." : "Could not update profile." }); }
});

app.put("/api/auth/password", authenticate, auditAdminMutation, async (req, res) => {
  const { current_password: currentPassword, new_password: newPassword } = req.body;
  if (!currentPassword || typeof newPassword !== "string" || newPassword.length < 8) return res.status(400).json({ message: "Enter your current password and a new password of at least 8 characters." });
  try {
    const [[user]] = await pool.execute("SELECT password_hash FROM users WHERE id=?", [req.user.id]);
    if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) return res.status(400).json({ message: "Current password is incorrect." });
    await pool.execute("UPDATE users SET password_hash=? WHERE id=?", [await bcrypt.hash(newPassword, 12), req.user.id]);
    res.json({ message: "Password updated successfully." });
  } catch (err) { res.status(500).json({ message: "Could not update password." }); }
});

app.post(
  "/api/uploads/:kind",
  authenticate,
  (req, res, next) => {
    if (req.params.kind === "school") return adminOnly(req, res, next);
    const module = req.params.kind === "student" ? "students" : "teachers";
    return moduleAccess(module)(req, res, next);
  },
  auditAdminMutation,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }),
  async (req, res) => {
  const signatures = { "image/jpeg": Buffer.from([0xff,0xd8,0xff]), "image/png": Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), "image/webp": Buffer.from("RIFF") };
  const kind = req.params.kind;
  const type = req.headers["content-type"];
  const data = req.body;
  const validWebp = type === "image/webp" && data?.length >= 12 && data.toString("ascii",8,12) === "WEBP";
  if (!["student", "teacher", "school"].includes(kind) || !Buffer.isBuffer(data) || !data.length || !(data.subarray(0, signatures[type]?.length).equals(signatures[type]) || validWebp)) return res.status(400).json({ message: "Choose a valid JPEG, PNG or WebP image under 5 MB." });
  try {
    await fs.promises.mkdir(uploadDirectory, { recursive: true });
    const ext = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[type];
    const filename = `${kind}-${crypto.randomUUID()}.${ext}`;
    await fs.promises.writeFile(path.join(uploadDirectory, filename), data, { flag: "wx" });
    res.status(201).json({ url: `/uploads/${filename}` });
  } catch (err) { res.status(500).json({ message: "Could not save the image." }); }
  },
);

app.post("/api/fee-structures/:id/apply", authenticate, adminOnly, auditAdminMutation, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[structure]] = await connection.execute("SELECT * FROM fee_structures WHERE id=? AND status='Active' FOR UPDATE", [req.params.id]);
    if (!structure) { await connection.rollback(); return res.status(404).json({ message: "Active fee structure not found." }); }
    const [students] = await connection.execute("SELECT id FROM students WHERE class_id=? AND status='Active'", [structure.class_id]);
    let created = 0;
    for (const student of students) {
      const [result] = await connection.execute("INSERT IGNORE INTO fees (student_id, fee_type, amount, due_date, status, description, fee_structure_id) VALUES (?, ?, ?, ?, 'Unpaid', ?, ?)", [student.id, structure.fee_type, structure.amount, structure.due_date, structure.description, structure.id]);
      created += result.affectedRows;
    }
    await connection.commit(); res.json({ message: `Fee applied to ${created} students.`, created, skipped: students.length-created });
  } catch (err) { await connection.rollback(); res.status(500).json({ message: "Could not apply fee structure." }); }
  finally { connection.release(); }
});

app.get("/api/users", authenticate, adminOnly, async (req, res) => {
  try { const [rows] = await pool.query("SELECT id, full_name, username, role, is_active, created_at FROM users WHERE role IN ('teacher','accountant') ORDER BY id"); res.json(rows); }
  catch (err) { res.status(500).json({ message: "Could not load user accounts." }); }
});
app.post("/api/users", authenticate, adminOnly, auditAdminMutation, async (req, res) => {
  const name = String(req.body.full_name || "").trim(), username = String(req.body.username || "").trim(), password = req.body.password;
  const role = ["teacher", "accountant"].includes(req.body.role) ? req.body.role : "teacher";
  if (!name || !username || typeof password !== "string" || password.length < 8) return res.status(400).json({ message: "Name, username and a password of at least 8 characters are required." });
  try { const [result] = await pool.execute("INSERT INTO users (full_name, username, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)", [name, username, await bcrypt.hash(password, 12), role]); res.status(201).json({ id: result.insertId, message: "User account created." }); }
  catch (err) { res.status(err.code === "ER_DUP_ENTRY" ? 409 : 500).json({ message: err.code === "ER_DUP_ENTRY" ? "That username is already in use." : "Could not create user account." }); }
});
app.put("/api/users/:id", authenticate, adminOnly, auditAdminMutation, async (req, res) => {
  const id = Number(req.params.id), name = String(req.body.full_name || "").trim(), username = String(req.body.username || "").trim();
  if (!validId(id) || !name || !username) return res.status(400).json({ message: "Provide a valid user ID, full name and username." });
  if (typeof req.body.password === "string" && req.body.password.length && req.body.password.length < 8) return res.status(400).json({ message: "Password must be at least 8 characters." });
  try {
    const role = ["teacher", "accountant"].includes(req.body.role) ? req.body.role : "teacher";
    const [[current]] = await pool.execute("SELECT role, is_active FROM users WHERE id=?", [id]);
    if (!current) return res.status(404).json({ message: "User account not found." });
    if (!["teacher", "accountant"].includes(current.role)) return res.status(403).json({ message: "Administrator accounts can only be managed in Admin Management." });
    await pool.execute("UPDATE users SET full_name=?, username=?, role=?, is_active=? WHERE id=?", [name, username, role, req.body.is_active ? 1 : 0, id]);
    if (typeof req.body.password === "string" && req.body.password.length) {
      await pool.execute("UPDATE users SET password_hash=?, auth_version=auth_version+1 WHERE id=?", [await bcrypt.hash(req.body.password, 12), id]);
    }
    res.json({ message: "User account updated." });
  } catch (err) { res.status(err.code === "ER_DUP_ENTRY" ? 409 : 500).json({ message: err.code === "ER_DUP_ENTRY" ? "That username is already in use." : "Could not update user account." }); }
});
app.delete("/api/users/:id", authenticate, adminOnly, auditAdminMutation, async (req, res) => {
  const id = Number(req.params.id);
  if (!validId(id)) return res.status(400).json({ message: "Invalid user ID." });
  if (id === Number(req.user.id)) return res.status(400).json({ message: "You cannot delete your own signed-in account." });
  try {
    const [[target]] = await pool.execute("SELECT role FROM users WHERE id=?", [id]);
    if (!target) return res.status(404).json({ message: "User account not found." });
    if (!["teacher", "accountant"].includes(target.role)) return res.status(403).json({ message: "Administrator accounts cannot be deleted." });
    await pool.execute("DELETE FROM users WHERE id=?", [id]); res.json({ message: "User account deleted." });
  } catch (err) { res.status(500).json({ message: "Could not delete user account." }); }
});

app.get("/api/admin-management", authenticate, adminOnly, async (req, res) => {
  const search = String(req.query.search || "").trim();
  const role = String(req.query.role || "").trim();
  const conditions = ["role IN ('super_admin','admin','assistant_admin')"];
  const params = [];
  if (search) {
    conditions.push("(full_name LIKE ? OR username LIKE ? OR email LIKE ?)");
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (["super_admin", "admin", "assistant_admin"].includes(role)) {
    conditions.push("role = ?");
    params.push(role);
  }
  try {
    const [rows] = await pool.execute(
      `SELECT id, full_name, username, email, role, is_active, permissions, created_at
       FROM users WHERE ${conditions.join(" AND ")} ORDER BY role, full_name`,
      params,
    );
    res.json(rows);
  } catch (err) {
    console.error("Could not load administrator accounts:", err.code || err.message);
    res.status(500).json({ message: "Could not load administrator accounts." });
  }
});

app.get("/api/admin-management/activity", authenticate, adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT l.id, l.action, l.details, l.created_at,
              a.full_name AS actor_name, a.role AS actor_role,
              t.full_name AS target_name, t.role AS target_role
       FROM admin_activity_logs l
       LEFT JOIN users a ON a.id = l.actor_user_id
       LEFT JOIN users t ON t.id = l.target_user_id
       ORDER BY l.id DESC`,
    );
    res.json(rows);
  } catch (err) {
    console.error("Could not load administrator activity:", err.code || err.message);
    res.status(500).json({ message: "Could not load administrator activity." });
  }
});

app.post("/api/admin-management", authenticate, adminOnly, async (req, res) => {
  const fullName = String(req.body.full_name || "").trim();
  const username = String(req.body.username || "").trim();
  const email = String(req.body.email || "").trim();
  const password = req.body.password;
  const role = req.body.role;
  if (!fullName || !username || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: "Enter a full name, username and valid email address." });
  }
  if (!["admin", "assistant_admin"].includes(role)) {
    return res.status(400).json({ message: "Only Admin and Assistant Admin accounts can be created here." });
  }
  if (typeof password !== "string" || password.length < 8 || password !== req.body.confirm_password) {
    return res.status(400).json({ message: "Passwords must match and be at least 8 characters." });
  }
  let permissions;
  try {
    permissions = sanitizePermissions(role, req.body.permissions);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [created] = await connection.execute(
      `INSERT INTO users (full_name, username, email, password_hash, role, permissions, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [fullName, username, email, await bcrypt.hash(password, 12), role, JSON.stringify(permissions)],
    );
    await connection.execute(
      `INSERT INTO admin_activity_logs (actor_user_id, target_user_id, action, details)
       VALUES (?, ?, 'created', ?)`,
      [req.user.id, created.insertId, JSON.stringify({ role })],
    );
    await connection.commit();
    res.status(201).json({ id: created.insertId, message: "Administrator account created." });
  } catch (err) {
    await connection.rollback();
    res.status(err.code === "ER_DUP_ENTRY" ? 409 : 500).json({
      message: err.code === "ER_DUP_ENTRY" ? "That username or email is already in use." : "Could not create administrator account.",
    });
  } finally {
    connection.release();
  }
});

app.put("/api/admin-management/:id", authenticate, adminOnly, async (req, res) => {
  const id = Number(req.params.id);
  if (!validId(id)) return res.status(400).json({ message: "Invalid administrator ID." });
  const fullName = String(req.body.full_name || "").trim();
  const username = String(req.body.username || "").trim();
  const email = String(req.body.email || "").trim();
  const role = req.body.role;
  if (!fullName || !username || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: "Enter a full name, username and valid email address." });
  }
  if (!["admin", "assistant_admin"].includes(role)) {
    return res.status(400).json({ message: "Only Admin and Assistant Admin roles can be assigned." });
  }
  if (![true, false, 0, 1].includes(req.body.is_active)) {
    return res.status(400).json({ message: "Provide a valid account status." });
  }
  const isActive = req.body.is_active === true || req.body.is_active === 1;
  let permissions;
  try {
    permissions = sanitizePermissions(role, req.body.permissions);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[target]] = await connection.execute(
      "SELECT role FROM users WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!target || !["admin", "assistant_admin"].includes(target.role)) {
      await connection.rollback();
      return res.status(404).json({ message: "Subordinate administrator not found." });
    }
    await connection.execute(
      `UPDATE users SET full_name=?, username=?, email=?, role=?, permissions=?, is_active=?,
       auth_version=auth_version+1
       WHERE id=?`,
      [fullName, username, email, role, JSON.stringify(permissions), isActive ? 1 : 0, id],
    );
    await connection.execute(
      `INSERT INTO admin_activity_logs (actor_user_id, target_user_id, action, details)
       VALUES (?, ?, 'updated', ?)`,
      [req.user.id, id, JSON.stringify({ role, is_active: isActive })],
    );
    await connection.commit();
    res.json({ message: "Administrator account updated." });
  } catch (err) {
    await connection.rollback();
    res.status(err.code === "ER_DUP_ENTRY" ? 409 : 500).json({
      message: err.code === "ER_DUP_ENTRY" ? "That username or email is already in use." : "Could not update administrator account.",
    });
  } finally {
    connection.release();
  }
});

app.post("/api/admin-management/:id/reset-password", authenticate, adminOnly, async (req, res) => {
  const id = Number(req.params.id);
  const password = req.body.password;
  if (!validId(id) || typeof password !== "string" || password.length < 8 || password !== req.body.confirm_password) {
    return res.status(400).json({ message: "Passwords must match and be at least 8 characters." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[target]] = await connection.execute(
      "SELECT role FROM users WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!target || !["admin", "assistant_admin"].includes(target.role)) {
      await connection.rollback();
      return res.status(404).json({ message: "Subordinate administrator not found." });
    }
    await connection.execute(
      "UPDATE users SET password_hash=?, auth_version=auth_version+1 WHERE id=?",
      [await bcrypt.hash(password, 12), id],
    );
    await connection.execute(
      `INSERT INTO admin_activity_logs (actor_user_id, target_user_id, action)
       VALUES (?, ?, 'password_reset')`,
      [req.user.id, id],
    );
    await connection.commit();
    res.json({ message: "Administrator password reset successfully." });
  } catch (err) {
    await connection.rollback();
    res.status(500).json({ message: "Could not reset administrator password." });
  } finally {
    connection.release();
  }
});

app.post("/api/fees/:id/invoice", authenticate, adminOnly, auditAdminMutation, async (req, res) => {
  try {
    const [[fee]] = await pool.execute("SELECT id, due_date FROM fees WHERE id=?", [req.params.id]);
    if (!fee) return res.status(404).json({ message: "Fee record not found." });
    const [[existing]] = await pool.execute("SELECT * FROM invoices WHERE fee_id=?", [fee.id]);
    if (existing) return res.json(existing);
    const temporaryNumber = `TMP-${crypto.randomUUID()}`;
    const [insert] = await pool.execute("INSERT INTO invoices (invoice_no, fee_id, issue_date, due_date) VALUES (?, ?, CURDATE(), ?)", [temporaryNumber, fee.id, fee.due_date]);
    const invoiceNo = invoiceNumber(insert.insertId);
    await pool.execute("UPDATE invoices SET invoice_no=? WHERE id=?", [invoiceNo, insert.insertId]);
    const [[invoice]] = await pool.execute("SELECT * FROM invoices WHERE id=?", [insert.insertId]); res.status(201).json(invoice);
  } catch (err) { res.status(500).json({ message: "Could not generate invoice." }); }
});

app.get("/api/report-cards/:studentId", authenticate, moduleAccess("reports"), async (req, res) => {
  try {
    const [[student]] = await pool.execute("SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?", [req.params.studentId]);
    if (!student) return res.status(404).json({ message: "Student not found." });
    const [results] = await pool.execute("SELECT r.*, e.name AS exam_name, e.total_marks, e.exam_date, e.class_id, s.name AS subject_name FROM results r JOIN exams e ON e.id=r.exam_id JOIN subjects s ON s.id=e.subject_id WHERE r.student_id=? ORDER BY e.exam_date DESC", [req.params.studentId]);
    const [scales] = await pool.query("SELECT grade, minimum_percent, maximum_percent, remark, is_passing FROM grading_scales ORDER BY minimum_percent DESC");
    for (const result of results) {
      const marks = Number(result.marks_obtained), total = Number(result.total_marks);
      result.percentage = total ? Math.round(marks / total * 10000) / 100 : null;
      const scale = scales.find(item => result.percentage >= Number(item.minimum_percent) && result.percentage <= Number(item.maximum_percent));
      result.grade = scale?.grade || null; result.remark = scale?.remark || result.remarks || null;
      result.pass_status = scale ? (Number(scale.is_passing) ? "Pass" : "Fail") : null;
      const [[rank]] = await pool.execute("SELECT COUNT(*)+1 AS position FROM results r JOIN exams e ON e.id=r.exam_id WHERE r.exam_id=? AND r.marks_obtained>?", [result.exam_id, marks]);
      result.position = Number(rank.position);
    }
    res.json({ student, results, grading_scales: scales });
  } catch (err) { res.status(500).json({ message: "Could not generate student report card." }); }
});

app.get("/api/:module", authenticate, moduleAccess((req) => req.params.module), async (req, res, next) => {
  const config = MODULES[req.params.module];
  if (!config) return next();
  try {
    const search = String(req.query.search || "").trim();
    let sql = `SELECT ${config.select || "t.*"} FROM ${config.table} t ${config.joins || ""}`;
    const params = [];
    const filters = [];
    if (search && config.search.length) {
      const searchFields = config.searchExpressions || config.search.map((field) => `t.${field}`);
      sql +=
        " WHERE " +
        searchFields.map((field) => `${field} LIKE ?`).join(" OR ");
      for (let i = 0; i < searchFields.length; i++) params.push(`%${search}%`);
    }
    if (req.params.module === "attendance") {
      for (const field of ["attendance_date", "class_id", "subject_id"]) if (req.query[field]) { filters.push(`t.${field} = ?`); params.push(req.query[field]); }
      if (filters.length) sql += search && config.search.length ? ` AND ${filters.join(" AND ")}` : ` WHERE ${filters.join(" AND ")}`;
    }
    sql += " ORDER BY t.id DESC LIMIT 500";
    const [rows] = await pool.execute(sql, params);
    if (req.params.module === "results") {
      const [scales] = await pool.query("SELECT grade, minimum_percent, maximum_percent, is_passing FROM grading_scales ORDER BY minimum_percent DESC");
      for (const row of rows) {
        const total = Number(row.total_marks), marks = Number(row.marks_obtained);
        row.score_percent = total ? Math.round(marks / total * 10000) / 100 : null;
        const matchedScale = scales.find(scale => row.score_percent >= Number(scale.minimum_percent) && row.score_percent <= Number(scale.maximum_percent));
        row.grade = matchedScale?.grade || null;
        row.pass_status = matchedScale ? (Number(matchedScale.is_passing) ? "Pass" : "Fail") : null;
        const [[rank]] = await pool.execute("SELECT COUNT(*)+1 AS position FROM results WHERE exam_id=? AND marks_obtained>?", [row.exam_id, marks]);
        row.position = Number(rank.position);
      }
    }
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: `Could not load ${config.label}.` });
  }
});

app.post("/api/:module", authenticate, moduleAccess((req) => req.params.module), auditAdminMutation, async (req, res, next) => {
  const config = MODULES[req.params.module];
  if (!config) return next();
  try {
    if (config.readOnly) return res.status(405).json({ message: `${config.label} are generated from their related records.` });
    if (req.params.module === "fees") {
      const data=cleanPayload(config,req.body);
      const missing=config.required.filter(field=>data[field]===undefined||data[field]===null);
      if(missing.length)return res.status(400).json({message:"Required fields: "+missing.join(", ")});
      const amount=parseMoney(data.amount);
      if(!(amount>0))return res.status(400).json({message:"Fee amount must be greater than zero."});
      const connection=await pool.getConnection();
      try{
        await connection.beginTransaction();
        if(data.fee_structure_id){
          const [[structure]]=await connection.execute("SELECT class_id FROM fee_structures WHERE id=?",[data.fee_structure_id]);
          const [[student]]=await connection.execute("SELECT class_id FROM students WHERE id=?",[data.student_id]);
          if(!structure||!student||Number(structure.class_id)!==Number(student.class_id)){await connection.rollback();return res.status(400).json({message:"The fee structure does not belong to the selected student's class."});}
        }
        const [created]=await connection.execute("INSERT INTO fees (student_id,fee_type,amount,due_date,status,description,fee_structure_id) VALUES (?,?,?,?, 'Unpaid', ?, ?)",[data.student_id,data.fee_type,amount,data.due_date||null,data.description||null,data.fee_structure_id||null]);
        await recalculateFeeStatus(connection,created.insertId);
        await connection.commit();return res.status(201).json({id:created.insertId,message:"Fee record created."});
      }catch(error){await connection.rollback();if(error.code==="ER_DUP_ENTRY")return res.status(409).json({message:"This fee structure has already been applied to the selected student."});if(error.code==="ER_NO_REFERENCED_ROW_2")return res.status(400).json({message:"Select a valid student or fee structure."});return res.status(500).json({message:"Could not create fee record."});}
      finally{connection.release();}
    }
    if (req.params.module === "attendance") {
      const { student_id: studentId, subject_id: subjectId, attendance_date: date, status, remarks } = req.body;
      if (!validId(studentId) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) || !["Present", "Absent", "Late", "Excused"].includes(status)) {
        return res.status(400).json({ message: "Choose a student, a valid date and an attendance status." });
      }
      const [[student]] = await pool.execute("SELECT class_id FROM students WHERE id=?", [studentId]);
      if (!student) return res.status(400).json({ message: "The selected student does not exist." });
      const classId = req.body.class_id || student.class_id || null;
      if (req.body.class_id && Number(req.body.class_id) !== Number(student.class_id)) return res.status(400).json({ message: "The selected student is not enrolled in that class." });
      if (subjectId && !validId(subjectId)) return res.status(400).json({ message: "Select a valid subject." });
      const [saved] = await pool.execute(
        "INSERT INTO attendance (student_id, class_id, subject_id, subject_session_key, attendance_date, status, remarks) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE class_id=VALUES(class_id), subject_id=VALUES(subject_id), status=VALUES(status), remarks=VALUES(remarks)",
        [studentId, classId, subjectId || null, subjectId || 0, date, status, remarks || null],
      );
      return res.status(saved.insertId ? 201 : 200).json({ id: saved.insertId || null, message: "Attendance saved." });
    }
    if (req.params.module === "payments") {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const data = cleanPayload(config, req.body);
        const amount = await checkPayment(connection, data);
        const [created] = await connection.execute("INSERT INTO payments (fee_id, student_id, amount_paid, payment_date, payment_method, reference_no, notes) VALUES (?, ?, ?, ?, ?, ?, ?)", [data.fee_id, data.student_id, amount, data.payment_date, data.payment_method || "Cash", data.reference_no || null, data.notes || null]);
        const receipt = receiptNumber(created.insertId);
        await connection.execute("UPDATE payments SET receipt_no=? WHERE id=?", [receipt, created.insertId]);
        await recalculateFeeStatus(connection, data.fee_id);
        await connection.commit(); return res.status(201).json({ id: created.insertId, receipt_no: receipt, message: "Payment recorded and fee balance updated." });
      } catch (error) { await connection.rollback(); return res.status(error.status || 500).json({ message: error.status ? error.message : "Could not record payment." }); }
      finally { connection.release(); }
    }
    if (req.params.module === "results") {
      const [[exam]] = await pool.execute("SELECT total_marks, class_id FROM exams WHERE id=?", [req.body.exam_id]);
      const [[student]] = await pool.execute("SELECT class_id FROM students WHERE id=?", [req.body.student_id]);
      if (!exam || !student || Number(exam.class_id) !== Number(student.class_id)) return res.status(400).json({ message: "Choose a student from the exam's class." });
      if (Number(req.body.marks_obtained) < 0 || Number(req.body.marks_obtained) > Number(exam.total_marks)) return res.status(400).json({ message: `Marks must be between 0 and ${exam.total_marks}.` });
    }
    if (req.params.module === "grading_scales") {
      const min=Number(req.body.minimum_percent), max=Number(req.body.maximum_percent);
      if (!Number.isFinite(min)||!Number.isFinite(max)||min<0||max>100||min>max) return res.status(400).json({ message: "Grade boundaries must be between 0 and 100, with the minimum not above the maximum." });
      const [[overlap]]=await pool.execute("SELECT COUNT(*) AS total FROM grading_scales WHERE minimum_percent<=? AND maximum_percent>=?",[max,min]);
      if(Number(overlap.total))return res.status(409).json({message:"This percentage range overlaps an existing grade."});
    }
    const data = cleanPayload(config, req.body);
    if (req.params.module === "grading_scales") data.is_passing=Number(req.body.is_passing)===1?1:0;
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

app.put("/api/:module/:id", authenticate, moduleAccess((req) => req.params.module), auditAdminMutation, async (req, res, next) => {
  const config = MODULES[req.params.module];
  if (!config) return next();
  try {
    if (config.readOnly) return res.status(405).json({ message: `${config.label} cannot be edited directly.` });
    if (req.params.module === "fees") {
      const connection=await pool.getConnection();
      try{
        await connection.beginTransaction();
        const [[oldFee]]=await connection.execute("SELECT id,student_id,amount FROM fees WHERE id=? FOR UPDATE",[req.params.id]);
        if(!oldFee){await connection.rollback();return res.status(404).json({message:"Fee record not found."});}
        const data=cleanPayload(config,req.body),fields=Object.keys(data);
        if(!fields.length){await connection.rollback();return res.status(400).json({message:"No editable fee fields were supplied."});}
        const [[totals]]=await connection.execute("SELECT COALESCE(SUM(amount_paid),0) AS paid FROM payments WHERE fee_id=?",[req.params.id]);
        if(data.amount!==undefined&&parseMoney(data.amount)<parseMoney(totals.paid)){await connection.rollback();return res.status(400).json({message:"Fee total cannot be less than the payments already recorded."});}
        if(data.student_id!==undefined&&Number(data.student_id)!==Number(oldFee.student_id)&&Number(totals.paid)>0){await connection.rollback();return res.status(400).json({message:"A fee with payments cannot be reassigned to another student."});}
        await connection.execute(`UPDATE fees SET ${fields.map(field=>`${field}=?`).join(",")} WHERE id=?`,[...fields.map(field=>data[field]),req.params.id]);
        await recalculateFeeStatus(connection,req.params.id);
        await connection.commit();return res.json({message:"Fee record updated and balance recalculated."});
      }catch(error){await connection.rollback();if(error.code==="ER_DUP_ENTRY")return res.status(409).json({message:"This fee structure has already been applied to this student."});return res.status(500).json({message:"Could not update fee record."});}
      finally{connection.release();}
    }
    if (req.params.module === "attendance") {
      const studentId=Number(req.body.student_id), status=req.body.status, date=String(req.body.attendance_date||"");
      if (!validId(studentId)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!["Present","Absent","Late","Excused"].includes(status)) return res.status(400).json({ message: "Choose a student, a valid date and an attendance status." });
      const [[student]]=await pool.execute("SELECT class_id FROM students WHERE id=?",[studentId]);
      if (!student) return res.status(400).json({ message: "The selected student does not exist." });
      if (req.body.class_id && Number(req.body.class_id)!==Number(student.class_id)) return res.status(400).json({ message: "The selected student is not enrolled in that class." });
    }
    if (req.params.module === "payments") {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [[old]] = await connection.execute("SELECT fee_id FROM payments WHERE id=? FOR UPDATE", [req.params.id]);
        if (!old) { await connection.rollback(); return res.status(404).json({ message: "Payment not found." }); }
        const data = cleanPayload(config, req.body);
        const amount = await checkPayment(connection, data, Number(req.params.id));
        await connection.execute("UPDATE payments SET fee_id=?, student_id=?, amount_paid=?, payment_date=?, payment_method=?, reference_no=?, notes=? WHERE id=?", [data.fee_id, data.student_id, amount, data.payment_date, data.payment_method || "Cash", data.reference_no || null, data.notes || null, req.params.id]);
        await recalculateFeeStatus(connection, old.fee_id);
        if (Number(old.fee_id) !== Number(data.fee_id)) await recalculateFeeStatus(connection, data.fee_id);
        await connection.commit(); return res.json({ message: "Payment updated and balances recalculated." });
      } catch (error) { await connection.rollback(); return res.status(error.status || 500).json({ message: error.status ? error.message : "Could not update payment." }); }
      finally { connection.release(); }
    }
    if (req.params.module === "results" && Object.hasOwn(req.body, "marks_obtained")) {
      const [[row]] = await pool.execute("SELECT e.total_marks FROM results r JOIN exams e ON e.id=r.exam_id WHERE r.id=?", [req.params.id]);
      if (row && (Number(req.body.marks_obtained) < 0 || Number(req.body.marks_obtained) > Number(row.total_marks))) return res.status(400).json({ message: `Marks must be between 0 and ${row.total_marks}.` });
    }
    if (req.params.module === "grading_scales" && (Object.hasOwn(req.body,"minimum_percent")||Object.hasOwn(req.body,"maximum_percent"))) {
      const [[oldScale]]=await pool.execute("SELECT minimum_percent, maximum_percent FROM grading_scales WHERE id=?",[req.params.id]);
      const min=Number(req.body.minimum_percent??oldScale?.minimum_percent),max=Number(req.body.maximum_percent??oldScale?.maximum_percent);
      if (!Number.isFinite(min)||!Number.isFinite(max)||min<0||max>100||min>max) return res.status(400).json({ message: "Grade boundaries must be between 0 and 100, with the minimum not above the maximum." });
      const [[overlap]]=await pool.execute("SELECT COUNT(*) AS total FROM grading_scales WHERE id<>? AND minimum_percent<=? AND maximum_percent>=?",[req.params.id,max,min]);
      if(Number(overlap.total))return res.status(409).json({message:"This percentage range overlaps an existing grade."});
    }
    const data = cleanPayload(config, req.body);
    if (req.params.module === "grading_scales" && Object.hasOwn(req.body,"is_passing")) data.is_passing=Number(req.body.is_passing)===1?1:0;
    const fields = Object.keys(data);
    if (!fields.length)
      return res
        .status(400)
        .json({ message: "No editable fields were supplied." });
    if (req.params.module === "attendance") {
      data.subject_session_key = data.subject_id || 0;
      fields.push("subject_session_key");
    }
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
  moduleAccess((req) => req.params.module),
  auditAdminMutation,
  async (req, res, next) => {
    const config = MODULES[req.params.module];
    if (!config) return next();
    try {
      if (config.readOnly) return res.status(405).json({ message: `${config.label} cannot be deleted directly.` });
      if (req.params.module === "payments") {
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const [[payment]] = await connection.execute("SELECT fee_id FROM payments WHERE id=? FOR UPDATE", [req.params.id]);
          if (!payment) { await connection.rollback(); return res.status(404).json({ message: "Payment not found." }); }
          await connection.execute("DELETE FROM payments WHERE id=?", [req.params.id]);
          await recalculateFeeStatus(connection, payment.fee_id);
          await connection.commit(); return res.json({ message: "Payment deleted and fee balance recalculated." });
        } catch (error) { await connection.rollback(); return res.status(500).json({ message: "Could not delete payment." }); }
        finally { connection.release(); }
      }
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
