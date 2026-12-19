require("dotenv").config();
const pool = require("../db");

const firstNames = ["Amina", "Hodan", "Abdi", "Yusuf", "Maryan", "Ahmed", "Sahra", "Hamza", "Fadumo", "Ismail"];
const lastNames = ["Hassan", "Ali", "Warsame", "Omar", "Abdullahi", "Mohamed", "Nur", "Farah", "Ibrahim", "Osman"];
const teacherNames = [
  ["Asha", "Hassan"], ["Mohamed", "Ali"], ["Hodan", "Omar"], ["Abdi", "Farah"],
  ["Fadumo", "Nur"], ["Yusuf", "Warsame"], ["Sahra", "Ibrahim"], ["Ahmed", "Osman"],
];
const classNames = ["Grade 5", "Grade 6", "Form 1", "Form 2", "Form 3"];
const subjects = [
  ["Mathematics", "HWD-MATH"], ["English", "HWD-ENG"], ["Science", "HWD-SCI"],
  ["Somali", "HWD-SOM"], ["Geography", "HWD-GEO"], ["Islamic Studies", "HWD-ISL"],
];

function shiftDays(date, days) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function shiftMonths(date, months) {
  const result = new Date(`${date.slice(0, 7)}-15T12:00:00Z`);
  result.setUTCMonth(result.getUTCMonth() + months);
  return result.toISOString().slice(0, 10);
}

async function seedDemoData() {
  const connection = await pool.getConnection();
  try {
    const [[{ today }]] = await connection.query(
      "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today",
    );
    const todayText = today;
    const year = Number(todayText.slice(0, 4));
    const [[existing]] = await connection.execute(
      "SELECT COUNT(*) AS total FROM students WHERE admission_no LIKE 'HWDEMO-%'",
    );
    if (Number(existing.total)) {
      console.log("Hanti-Wadaag demo records already exist. No records were added.");
      return;
    }

    await connection.beginTransaction();
    const [yearResult] = await connection.execute(
      "INSERT INTO academic_years (name, start_date, end_date, status) VALUES (?, ?, ?, 'Current')",
      [`HWDEMO-${year}`, `${year}-01-01`, `${year}-12-31`],
    );
    const yearId = yearResult.insertId;
    const [termResult] = await connection.execute(
      "INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, status) VALUES (?, 'Demo Term 1', ?, ?, 'Current')",
      [yearId, `${year}-01-01`, `${year}-12-31`],
    );
    const termId = termResult.insertId;

    const teacherIds = [];
    for (let i = 0; i < teacherNames.length; i++) {
      const [result] = await connection.execute(
        `INSERT INTO teachers
          (employee_no, first_name, last_name, gender, phone, email, hire_date, specialization, department, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
        [
          `HWDEMO-T${String(i + 1).padStart(2, "0")}`,
          teacherNames[i][0], teacherNames[i][1], i % 2 ? "Male" : "Female",
          `061000${String(i + 1).padStart(4, "0")}`,
          `hw-demo-teacher-${i + 1}@example.test`, `${year}-01-15`, subjects[i % subjects.length][0],
          i < 3 ? "Primary" : "Secondary",
        ],
      );
      teacherIds.push(result.insertId);
    }

    const classIds = [];
    for (let i = 0; i < classNames.length; i++) {
      const [result] = await connection.execute(
        `INSERT INTO classes (name, level, section, room, class_teacher_id, academic_year)
         VALUES (?, ?, 'A', ?, ?, ?)`,
        [
          `HWDEMO ${classNames[i]}`, i < 2 ? "Primary" : "Secondary",
          `Demo ${101 + i}`, teacherIds[i], String(year),
        ],
      );
      classIds.push(result.insertId);
    }

    const subjectIds = [];
    for (const [name, code] of subjects) {
      const [result] = await connection.execute(
        "INSERT INTO subjects (name, code, description) VALUES (?, ?, ?)",
        [`HWDEMO ${name}`, code, "Sample school subject records for dashboard charts."],
      );
      subjectIds.push(result.insertId);
    }

    for (let classIndex = 0; classIndex < classIds.length; classIndex++) {
      for (let subjectIndex = 0; subjectIndex < subjectIds.length; subjectIndex++) {
        await connection.execute(
          `INSERT INTO class_subjects (class_id, subject_id, teacher_id, academic_year_id, term_id)
           VALUES (?, ?, ?, ?, ?)`,
          [classIds[classIndex], subjectIds[subjectIndex], teacherIds[(classIndex + subjectIndex) % teacherIds.length], yearId, termId],
        );
      }
    }

    const feeStructureIds = [];
    for (const classId of classIds) {
      const [result] = await connection.execute(
        `INSERT INTO fee_structures
          (class_id, academic_year_id, term_id, fee_type, amount, due_date, description, status)
         VALUES (?, ?, ?, 'Tuition', 450, ?, 'HWDEMO sample tuition fee', 'Active')`,
        [classId, yearId, termId, shiftDays(todayText, 60)],
      );
      feeStructureIds.push(result.insertId);
    }

    const studentIdsByClass = classIds.map(() => []);
    const feeRows = [];
    for (let i = 0; i < 50; i++) {
      const classIndex = i % classIds.length;
      const firstName = firstNames[i % firstNames.length];
      const lastName = `${lastNames[Math.floor(i / firstNames.length) % lastNames.length]}${Math.floor(i / 10) + 1}`;
      const [studentResult] = await connection.execute(
        `INSERT INTO students
          (admission_no, first_name, last_name, gender, date_of_birth, phone, email, address,
           class_id, guardian_name, guardian_phone, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
        [
          `HWDEMO-S${String(i + 1).padStart(3, "0")}`, firstName, lastName,
          i % 2 ? "Male" : "Female", `${year - 10 - (i % 6)}-06-15`,
          `061200${String(i + 1).padStart(4, "0")}`, `hw-demo-student-${i + 1}@example.test`,
          "Hanti-Wadaag School", classIds[classIndex], `Guardian ${i + 1}`,
          `061300${String(i + 1).padStart(4, "0")}`,
        ],
      );
      const studentId = studentResult.insertId;
      studentIdsByClass[classIndex].push(studentId);

      const dueDate = i % 4 === 0 ? shiftDays(todayText, -10) : shiftDays(todayText, 60);
      const [feeResult] = await connection.execute(
        `INSERT INTO fees (student_id, fee_type, amount, due_date, status, description, fee_structure_id)
         VALUES (?, 'Tuition', 450, ?, 'Unpaid', 'HWDEMO sample tuition fee', ?)`,
        [studentId, dueDate, feeStructureIds[classIndex]],
      );
      feeRows.push({ id: feeResult.insertId, studentId, studentIndex: i, dueDate });

      const generalStatus = ["Present", "Present", "Present", "Present", "Absent", "Late", "Present"][i % 7];
      await connection.execute(
        `INSERT INTO attendance
          (student_id, class_id, subject_id, subject_session_key, attendance_date, status, remarks)
         VALUES (?, ?, NULL, 0, ?, ?, ?)`,
        [studentId, classIds[classIndex], todayText, generalStatus, "HWDEMO sample attendance"],
      );
    }

    for (const fee of feeRows) {
      const firstPayment = 150 + (fee.studentIndex % 4) * 50;
      const secondPayment = fee.studentIndex % 2 === 0 ? 100 : 0;
      const payments = [
        { amount: firstPayment, date: shiftMonths(todayText, -5 + (fee.studentIndex % 6)) },
        ...(secondPayment ? [{ amount: secondPayment, date: shiftMonths(todayText, -1) }] : []),
      ];
      let paidTotal = 0;
      for (let paymentIndex = 0; paymentIndex < payments.length; paymentIndex++) {
        const payment = payments[paymentIndex];
        const [paymentResult] = await connection.execute(
          `INSERT INTO payments
            (fee_id, student_id, amount_paid, payment_date, payment_method, reference_no, notes, receipt_no)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            fee.id, fee.studentId, payment.amount, payment.date,
            ["Cash", "Bank", "Mobile Money"][fee.studentIndex % 3],
            `HWDEMO-R${fee.studentIndex + 1}-${paymentIndex + 1}`,
            "HWDEMO sample payment", `HWDEMO-TMP-${fee.studentIndex + 1}-${paymentIndex + 1}`,
          ],
        );
        paidTotal += payment.amount;
        await connection.execute(
          "UPDATE payments SET receipt_no=? WHERE id=?",
          [`HWDEMO-RCT-${String(paymentResult.insertId).padStart(6, "0")}`, paymentResult.insertId],
        );
      }
      const status = paidTotal >= 450 ? "Paid" : fee.dueDate < todayText ? "Overdue" : paidTotal ? "Partially Paid" : "Unpaid";
      await connection.execute("UPDATE fees SET status=? WHERE id=?", [status, fee.id]);
    }

    const examIdsByClass = classIds.map(() => []);
    for (let classIndex = 0; classIndex < classIds.length; classIndex++) {
      for (let examIndex = 0; examIndex < 2; examIndex++) {
        const subjectId = subjectIds[(classIndex + examIndex) % subjectIds.length];
        const examDate = examIndex === 0 ? shiftDays(todayText, -40) : shiftDays(todayText, 20 + classIndex * 3);
        const [examResult] = await connection.execute(
          `INSERT INTO exams (name, subject_id, class_id, exam_date, total_marks, term, academic_year_id, term_id)
           VALUES (?, ?, ?, ?, 100, 'Demo Term 1', ?, ?)`,
          [`HWDEMO ${examIndex === 0 ? "Midterm" : "Final"} ${classNames[classIndex]}`, subjectId, classIds[classIndex], examDate, yearId, termId],
        );
        examIdsByClass[classIndex].push(examResult.insertId);
        for (let studentIndex = 0; studentIndex < studentIdsByClass[classIndex].length; studentIndex++) {
          const marks = 52 + ((studentIndex * 7 + classIndex * 11 + examIndex * 13) % 47);
          await connection.execute(
            "INSERT INTO results (exam_id, student_id, marks_obtained, remarks) VALUES (?, ?, ?, ?)",
            [examResult.insertId, studentIdsByClass[classIndex][studentIndex], marks, "HWDEMO sample result"],
          );
        }
      }
    }

    await connection.commit();
    console.log("Demo records added to MySQL:");
    console.log("50 students, 8 teachers, 5 classes, 6 subjects, 30 class-subject assignments.");
    console.log("50 fees, 75 payments across the last six months, 50 attendance records for today.");
    console.log("10 examinations and 100 student results.");
    console.log("All demo records use HWDEMO- markers. Existing school data was left unchanged.");
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await pool.end();
  }
}

seedDemoData().catch((error) => {
  console.error("Demo data could not be added:", error.code || error.message);
  process.exitCode = 1;
});
