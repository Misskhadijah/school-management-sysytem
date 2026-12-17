'use strict';
const express=require('express');
module.exports=db=>{
 const router=express.Router();
 router.get('/',async(req,res)=>{
  const [totals,enrollment,fees,performance,recentStudents,activities,calendar,academicYear,attendance]=await Promise.all([
   db.query("SELECT (SELECT COUNT(*) FROM students WHERE status='active') students,(SELECT COUNT(*) FROM teachers WHERE status='active') teachers,(SELECT COUNT(*) FROM classes WHERE active=1) classes,(SELECT COALESCE(SUM(amount),0) FROM payments) fees_collected"),
   db.query("SELECT DATE_FORMAT(admission_date,'%Y-%m') month,COUNT(*) total FROM students WHERE admission_date>=DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 3 HOUR),INTERVAL 1 YEAR) GROUP BY month ORDER BY month"),
   db.query("SELECT DATE_FORMAT(payment_date,'%Y-%m') month,SUM(amount) total FROM payments WHERE payment_date>=DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 3 HOUR),INTERVAL 1 YEAR) GROUP BY month ORDER BY month"),
   db.query('SELECT e.id,e.name,ROUND(AVG(r.marks/e.max_marks)*100,2) average FROM exam_results r JOIN exams e ON e.id=r.exam_id GROUP BY e.id,e.name,e.exam_date ORDER BY e.exam_date DESC LIMIT 6'),
   db.query("SELECT s.id,s.admission_no,s.full_name,s.photo_path,s.admission_date,c.name AS class_name,c.section FROM students s JOIN classes c ON c.id=s.class_id WHERE s.status='active' ORDER BY s.id DESC LIMIT 5"),
   db.query('SELECT a.id,a.action,a.entity,a.created_at,u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 6'),
   db.query('SELECT e.id,e.name,e.exam_date,c.name AS class_name FROM exams e JOIN classes c ON c.id=e.class_id ORDER BY e.exam_date DESC LIMIT 200'),
   db.query('SELECT * FROM academic_years WHERE is_current=1 LIMIT 1'),
   db.query("SELECT status,COUNT(*) total FROM attendance WHERE date=DATE(UTC_TIMESTAMP()+INTERVAL 3 HOUR) GROUP BY status")
  ]);
  res.json({totals:totals[0],enrollment,fees,performance,recentStudents,activities,calendar,academicYear:academicYear[0]||null,attendance});
 });return router;
};
