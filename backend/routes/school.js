'use strict';
const express=require('express');
const {randomUUID}=require('node:crypto');
const bcrypt=require('bcryptjs');
const v=require('../lib/validation');
const {admin,permission}=require('../middleware/auth');
const {audit}=require('../db');
const id=x=>v.integer(x,'Record ID');
const money=x=>(v.decimalMoney(x)/100).toFixed(2);
const optional=(x,label,max=200)=>v.text(x,label,{required:false,max});
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Mogadishu',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const invoiceSelect=`SELECT i.*,s.full_name,s.admission_no,s.phone,c.name AS class_name,c.section,
 COALESCE(p.paid,0) AS paid,(i.amount-COALESCE(p.paid,0)) AS balance,
 CASE WHEN i.status='void' THEN 'Void' WHEN COALESCE(p.paid,0)>=i.amount THEN 'Paid' WHEN i.due_date<DATE(UTC_TIMESTAMP()+INTERVAL 3 HOUR) THEN 'Overdue' ELSE 'Pending' END AS payment_status
 FROM invoices i JOIN students s ON s.id=i.student_id JOIN classes c ON c.id=s.class_id LEFT JOIN (SELECT invoice_id,SUM(amount) paid FROM payments GROUP BY invoice_id) p ON p.invoice_id=i.id`;
async function exists(tx,table,value,condition=''){const [row]=await tx.query(`SELECT * FROM ${table} WHERE id=? ${condition}`,[value]);v.assert(row,404,'The selected record was not found.');return row;}
async function insert(tx,table,record){const keys=Object.keys(record);const result=await tx.query(`INSERT INTO ${table} (${keys.map(k=>'`'+k+'`').join(',')}) VALUES (${keys.map(()=>'?').join(',')})`,Object.values(record));return result.insertId;}
async function update(tx,table,record,recordId){await exists(tx,table,recordId);const keys=Object.keys(record);await tx.query(`UPDATE ${table} SET ${keys.map(k=>'`'+k+'`=?').join(',')} WHERE id=?`,[...Object.values(record),recordId]);}
async function listing(db,sql,where,params,query,order){const {page,pageSize,offset}=v.paginate(query);const clause=where.length?' WHERE '+where.join(' AND '):'';const [count]=await db.query(`SELECT COUNT(*) total FROM (${sql+clause}) results`,params);const data=await db.query(`${sql+clause} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${offset}`,params);return {data,total:Number(count.total),page,pageSize};}
module.exports=db=>{
 const router=express.Router();
 router.get('/reference',async(req,res)=>{
  const keys=['classes','subjects','teachers','academicYears','terms','feeStructures','exams','gradingBands','settings'];
  const queries=['SELECT * FROM classes ORDER BY id','SELECT * FROM subjects ORDER BY name',"SELECT id,full_name,status FROM teachers ORDER BY full_name",'SELECT * FROM academic_years ORDER BY start_date DESC','SELECT * FROM academic_terms ORDER BY start_date DESC','SELECT * FROM fee_structures ORDER BY name','SELECT * FROM exams ORDER BY exam_date DESC','SELECT * FROM grading_bands ORDER BY min_percentage DESC','SELECT * FROM school_settings'];
  const result=Object.fromEntries(await Promise.all(queries.map(async(q,i)=>[keys[i],await db.query(q)])));
  result.settings=Object.fromEntries(result.settings.map(x=>[x.setting_key,x.setting_value]));res.json(result);
 });
 router.get('/students',async(req,res)=>{
  const where=[],params=[];if(req.query.q){const q='%'+v.text(req.query.q,'Search',{max:100})+'%';where.push('(s.full_name LIKE ? OR s.admission_no LIKE ? OR s.phone LIKE ? OR g.phone LIKE ?)');params.push(q,q,q,q);}
  for(const key of ['class_id','gender','status'])if(req.query[key]){where.push(`s.${key}=?`);params.push(key==='class_id'?id(req.query[key]):v.oneOf(req.query[key],key==='gender'?['Male','Female']:['active','archived'],key));}
  res.json(await listing(db,'SELECT s.*,c.name AS class_name,c.section,c.level,g.name AS guardian_name,g.phone AS guardian_phone,g.relationship AS guardian_relationship,g.email AS guardian_email FROM students s JOIN classes c ON c.id=s.class_id LEFT JOIN guardians g ON g.id=s.guardian_id',where,params,req.query,'s.id DESC'));
 });
 router.get('/students/:id',async(req,res)=>{
  const [student]=await db.query('SELECT s.*,c.name AS class_name,c.section,c.level,g.name AS guardian_name,g.phone AS guardian_phone,g.relationship AS guardian_relationship,g.email AS guardian_email FROM students s JOIN classes c ON c.id=s.class_id LEFT JOIN guardians g ON g.id=s.guardian_id WHERE s.id=?',[id(req.params.id)]);v.assert(student,404,'Student not found.');res.json(student);
 });
 async function saveStudent(req,res){
  const b=req.body,record={full_name:v.text(b.full_name,'Full name',{max:160}),gender:v.oneOf(b.gender,['Male','Female'],'Gender'),date_of_birth:v.date(b.date_of_birth,'Date of birth',{optional:true}),address:optional(b.address,'Address',1000),phone:optional(b.phone,'Phone',40),class_id:id(b.class_id),admission_date:v.date(b.admission_date,'Admission date')};
  v.assert(!record.date_of_birth||record.date_of_birth<=record.admission_date,400,'Birth date must be before admission.');
  const guardian={name:v.text(b.guardian_name,'Guardian name',{max:160}),phone:v.text(b.guardian_phone,'Guardian phone',{max:40}),relationship:v.text(b.guardian_relationship,'Relationship',{max:60}),email:v.email(b.guardian_email),address:record.address};
  const studentId=await db.transaction(async tx=>{
   await exists(tx,'classes',record.class_id,'AND active=1 FOR UPDATE');
   let current;if(req.params.id)current=await exists(tx,'students',id(req.params.id),'FOR UPDATE');
   const [{total}]=await tx.query("SELECT COUNT(*) total FROM students WHERE class_id=? AND status='active' AND id<>?",[record.class_id,current?.id||0]);
   const schoolClass=await exists(tx,'classes',record.class_id);v.assert(total<schoolClass.capacity||current?.status==='archived',400,'This class is full. Increase its capacity or choose another class.');
   if(current?.guardian_id){await update(tx,'guardians',guardian,current.guardian_id);record.guardian_id=current.guardian_id;}else record.guardian_id=await insert(tx,'guardians',guardian);
   let studentId;if(current){studentId=current.id;await update(tx,'students',record,studentId);}else{
    record.admission_no='NEW-'+randomUUID();studentId=await insert(tx,'students',record);await tx.query('UPDATE students SET admission_no=? WHERE id=?',['HW-'+String(studentId).padStart(6,'0'),studentId]);
   }
   await audit(tx,req.user.id,current?'update':'register','students',studentId);
   return studentId;
  });res.status(req.params.id?200:201).json(await exists(db,'students',studentId));
 }
 router.post('/students',permission(db,'students.write'),saveStudent);router.put('/students/:id',permission(db,'students.write'),saveStudent);
 for(const entity of ['students','teachers'])router.patch(`/${entity}/:id/status`,admin,async(req,res)=>{
  const status=v.oneOf(req.body.status,['active','archived'],'Status');const recordId=id(req.params.id);
  await db.transaction(async tx=>{const record=await exists(tx,entity,recordId,'FOR UPDATE');if(entity==='students'&&status==='active'&&record.status!=='active'){const c=await exists(tx,'classes',record.class_id,'FOR UPDATE');const [{total}]=await tx.query("SELECT COUNT(*) total FROM students WHERE class_id=? AND status='active'",[c.id]);v.assert(c.active&&total<c.capacity,400,'The class is inactive or full. Edit the student class before restoring.');}await tx.query(`UPDATE ${entity} SET status=? WHERE id=?`,[status,recordId]);await audit(tx,req.user.id,status==='active'?'restore':'archive',entity,recordId);});res.json({id:recordId,status});
 });
 router.get('/teachers',async(req,res)=>{const where=[],params=[];if(req.query.q){where.push('(t.full_name LIKE ? OR t.phone LIKE ? OR t.specialization LIKE ?)');const q='%'+v.text(req.query.q,'Search',{max:100})+'%';params.push(q,q,q);}if(req.query.status){where.push('t.status=?');params.push(v.oneOf(req.query.status,['active','archived'],'Status'));}res.json(await listing(db,"SELECT t.*,(SELECT GROUP_CONCAT(DISTINCT CONCAT(c.name,' ',c.section) SEPARATOR ', ') FROM teacher_assignments a JOIN classes c ON c.id=a.class_id WHERE a.teacher_id=t.id) AS assigned_classes FROM teachers t",where,params,req.query,'t.id DESC'));});
 router.get('/teachers/:id',async(req,res)=>res.json(await exists(db,'teachers',id(req.params.id))));
 async function saveTeacher(req,res){const b=req.body;const record={full_name:v.text(b.full_name,'Full name',{max:160}),gender:v.oneOf(b.gender,['Male','Female'],'Gender'),email:v.email(b.email),phone:optional(b.phone,'Phone',40),specialization:optional(b.specialization,'Specialization',160),employment_date:v.date(b.employment_date,'Employment date')};const recordId=await db.transaction(async tx=>{let n;if(req.params.id){n=id(req.params.id);await update(tx,'teachers',record,n);}else n=await insert(tx,'teachers',record);await audit(tx,req.user.id,req.params.id?'update':'register','teachers',n);return n;});res.status(req.params.id?200:201).json(await exists(db,'teachers',recordId));}
 router.post('/teachers',admin,saveTeacher);router.put('/teachers/:id',admin,saveTeacher);
 // Configurable academic reference records. Identifiers below are fixed server allowlists.
 const definitions={
  classes:{table:'classes',read:'SELECT c.*,(SELECT COUNT(*) FROM students s WHERE s.class_id=c.id AND s.status=\'active\') AS student_count FROM classes c',fields:b=>({name:v.text(b.name,'Class name',{max:100}),level:v.oneOf(b.level,['Primary','Secondary'],'Level'),section:optional(b.section,'Section',40)||'',capacity:v.integer(b.capacity,'Capacity',{max:1000}),active:b.active===false||b.active==='0'?0:1})},
  subjects:{table:'subjects',fields:b=>({name:v.text(b.name,'Subject name',{max:120}),code:v.text(b.code,'Subject code',{max:30}),active:b.active===false||b.active==='0'?0:1})},
  'academic-years':{table:'academic_years',fields:b=>({name:v.text(b.name,'Academic year',{max:80}),start_date:v.date(b.start_date,'Start date'),end_date:v.date(b.end_date,'End date'),is_current:b.is_current===true||b.is_current==='1'?1:0})},
  terms:{table:'academic_terms',fields:b=>({academic_year_id:id(b.academic_year_id),name:v.text(b.name,'Term',{max:80}),start_date:v.date(b.start_date,'Start date'),end_date:v.date(b.end_date,'End date')})},
  assignments:{table:'teacher_assignments',read:'SELECT a.*,t.full_name AS teacher_name,c.name AS class_name,c.section,s.name AS subject_name FROM teacher_assignments a JOIN teachers t ON t.id=a.teacher_id JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id',fields:b=>({teacher_id:id(b.teacher_id),class_id:id(b.class_id),subject_id:id(b.subject_id)})},
  timetables:{table:'timetables',read:'SELECT a.*,t.full_name AS teacher_name,c.name AS class_name,c.section,s.name AS subject_name FROM timetables a JOIN teachers t ON t.id=a.teacher_id JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id',fields:b=>({class_id:id(b.class_id),teacher_id:id(b.teacher_id),subject_id:id(b.subject_id),day_of_week:v.integer(b.day_of_week,'Day',{max:7}),start_time:v.time(b.start_time),end_time:v.time(b.end_time),room:optional(b.room,'Room',80)})},
  'fee-structures':{table:'fee_structures',fields:b=>({name:v.text(b.name,'Fee name',{max:160}),class_id:v.integer(b.class_id,'Class',{optional:true}),amount:money(b.amount),frequency:v.oneOf(b.frequency,['monthly','term','annual'],'Frequency'),active:b.active===false||b.active==='0'?0:1})}
 };
 for(const [route,def] of Object.entries(definitions)){
  router.get('/'+route,async(req,res)=>{let sql=def.read||`SELECT * FROM ${def.table}`;const where=[],params=[];if(req.query.class_id&&['timetables','assignments'].includes(route)){where.push('a.class_id=?');params.push(id(req.query.class_id));}res.json(await listing(db,sql,where,params,req.query,'id DESC'));});
  const save=async(req,res)=>{
   const record=def.fields(req.body),recordId=req.params.id?id(req.params.id):null;
   const n=await db.transaction(async tx=>{
    if(record.start_date)v.assert(record.end_date>=record.start_date,400,'End date must follow start date.');
    if(route==='academic-years'){
     await tx.query('SELECT id FROM academic_years FOR UPDATE');
     if(recordId){const [{total}]=await tx.query('SELECT COUNT(*) total FROM academic_terms WHERE academic_year_id=? AND (start_date<? OR end_date>?)',[recordId,record.start_date,record.end_date]);v.assert(!total,400,'Existing terms must remain inside the academic year.');}
     if(record.is_current)await tx.query('UPDATE academic_years SET is_current=0');
    }
    if(route==='terms'){const y=await exists(tx,'academic_years',record.academic_year_id,'FOR UPDATE');v.assert(record.start_date>=y.start_date&&record.end_date<=y.end_date,400,'Term dates must be inside the academic year.');}
    if(route==='classes'&&recordId){await exists(tx,'classes',recordId,'FOR UPDATE');const [{total}]=await tx.query("SELECT COUNT(*) total FROM students WHERE class_id=? AND status='active'",[recordId]);v.assert(record.capacity>=total,400,'Capacity cannot be less than enrolled students.');}
    if(['assignments','timetables'].includes(route)){await exists(tx,'teachers',record.teacher_id,"AND status='active' FOR UPDATE");await exists(tx,'classes',record.class_id,'AND active=1 FOR UPDATE');await exists(tx,'subjects',record.subject_id,'AND active=1');}
    if(route==='timetables'){
     v.assert(record.end_time>record.start_time,400,'Lesson end must follow its start.');
     const clashes=await tx.query('SELECT id FROM timetables WHERE id<>? AND day_of_week=? AND (class_id=? OR teacher_id=?) AND start_time<? AND end_time>?',[recordId||0,record.day_of_week,record.class_id,record.teacher_id,record.end_time,record.start_time]);v.assert(!clashes.length,409,'This class or teacher already has a lesson at that time.');
    }
    if(route==='fee-structures')v.assert(v.decimalMoney(record.amount)>0,400,'Fee must be greater than zero.');
    let n=recordId;if(n)await update(tx,def.table,record,n);else n=await insert(tx,def.table,record);
    await audit(tx,req.user.id,recordId?'update':'create',def.table,n);return n;
   });res.status(recordId?200:201).json(await exists(db,def.table,n));
  };router.post('/'+route,admin,save);router.put('/'+route+'/:id',admin,save);
 }
 router.get('/attendance',async(req,res)=>{
  const classId=id(req.query.class_id),subjectId=id(req.query.subject_id),date=v.date(req.query.date);
  const rows=await db.query("SELECT s.id AS student_id,s.full_name,s.admission_no,s.photo_path,a.status,a.id FROM students s LEFT JOIN attendance a ON a.student_id=s.id AND a.subject_id=? AND a.date=? WHERE s.class_id=? AND s.status='active' ORDER BY s.full_name",[subjectId,date,classId]);res.json({data:rows});
 });
 router.post('/attendance',permission(db,'attendance.write'),async(req,res)=>{
  const b=req.body,classId=id(b.class_id),subjectId=id(b.subject_id),date=v.date(b.date);v.assert(date<=today(),400,'Attendance cannot be marked in the future.');v.assert(Array.isArray(b.records)&&b.records.length>0&&b.records.length<=1000,400,'Choose up to 1,000 attendance records.');
  const records=b.records.map(r=>({student_id:id(r.student_id),status:v.oneOf(r.status,['Present','Absent','Late'],'Attendance status')}));v.assert(new Set(records.map(r=>r.student_id)).size===records.length,400,'A student appears more than once.');
  await db.transaction(async tx=>{
   await exists(tx,'classes',classId,'AND active=1 FOR UPDATE');await exists(tx,'subjects',subjectId,'AND active=1');
   for(const r of records){const s=await exists(tx,'students',r.student_id,'FOR UPDATE');v.assert(s.class_id===classId&&s.status==='active',400,'All students must be active members of this class.');await tx.query('INSERT INTO attendance(student_id,class_id,subject_id,date,status,marked_by) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status),marked_by=VALUES(marked_by)',[r.student_id,classId,subjectId,date,r.status,req.user.id]);}
   await audit(tx,req.user.id,'save-attendance','classes',classId,{date,subject_id:subjectId,count:records.length});
  });res.json({saved:records.length});
 });
 router.get('/exams',async(req,res)=>res.json(await listing(db,'SELECT e.*,c.name AS class_name,y.name AS academic_year,t.name AS term_name FROM exams e JOIN classes c ON c.id=e.class_id JOIN academic_years y ON y.id=e.academic_year_id LEFT JOIN academic_terms t ON t.id=e.term_id',[],[],req.query,'e.exam_date DESC')));
 const saveExam=async(req,res)=>{
  const b=req.body,record={name:v.text(b.name,'Exam name',{max:160}),class_id:id(b.class_id),academic_year_id:id(b.academic_year_id),term_id:v.integer(b.term_id,'Term',{optional:true}),exam_date:v.date(b.exam_date,'Exam date'),max_marks:money(b.max_marks),status:v.oneOf(b.status||'draft',['draft','published'],'Status')};
  v.assert(v.decimalMoney(record.max_marks)>0&&Number(record.max_marks)<=999999,400,'Maximum marks must be between 0.01 and 999999.');
  v.assert(Array.isArray(b.subject_ids)&&b.subject_ids.length>0&&b.subject_ids.length<=100,400,'Select at least one subject.');const subjectIds=[...new Set(b.subject_ids.map(id))];
  const n=await db.transaction(async tx=>{
   const y=await exists(tx,'academic_years',record.academic_year_id);v.assert(record.exam_date>=y.start_date&&record.exam_date<=y.end_date,400,'Exam date must be inside the academic year.');
   if(record.term_id){const term=await exists(tx,'academic_terms',record.term_id);v.assert(term.academic_year_id===record.academic_year_id&&record.exam_date>=term.start_date&&record.exam_date<=term.end_date,400,'Exam must belong to the selected year and term dates.');}
   let n;if(req.params.id){n=id(req.params.id);const old=await exists(tx,'exams',n,'FOR UPDATE');const results=await tx.query('SELECT subject_id,MAX(marks) max_marks FROM exam_results WHERE exam_id=? GROUP BY subject_id',[n]);v.assert(!results.length||old.class_id===record.class_id,400,'Cannot change class after marks are entered.');v.assert(results.every(r=>subjectIds.includes(r.subject_id)&&Number(r.max_marks)<=Number(record.max_marks)),400,'Existing marks or subjects conflict with this change.');await update(tx,'exams',record,n);await tx.query(`DELETE FROM exam_subjects WHERE exam_id=? AND subject_id NOT IN (${subjectIds.map(()=>'?').join(',')})`,[n,...subjectIds]);}else n=await insert(tx,'exams',record);
   for(const subject of subjectIds){await exists(tx,'subjects',subject,'AND active=1');await tx.query('INSERT IGNORE INTO exam_subjects(exam_id,subject_id) VALUES(?,?)',[n,subject]);}await audit(tx,req.user.id,req.params.id?'update':'create','exams',n);return n;
  });res.status(req.params.id?200:201).json(await exists(db,'exams',n));
 };router.post('/exams',admin,saveExam);router.put('/exams/:id',admin,saveExam);
 router.get('/exams/:id/results',async(req,res)=>{
  const exam=await exists(db,'exams',id(req.params.id));const subjects=await db.query('SELECT s.* FROM subjects s JOIN exam_subjects es ON es.subject_id=s.id WHERE es.exam_id=? ORDER BY s.name',[exam.id]);
  const rows=await db.query("SELECT s.id AS student_id,s.full_name,s.admission_no,s.status,es.subject_id,sub.name AS subject_name,r.marks FROM students s CROSS JOIN exam_subjects es JOIN subjects sub ON sub.id=es.subject_id LEFT JOIN exam_results r ON r.student_id=s.id AND r.exam_id=es.exam_id AND r.subject_id=es.subject_id WHERE es.exam_id=? AND ((s.class_id=? AND s.status='active') OR r.id IS NOT NULL) ORDER BY s.full_name,sub.name",[exam.id,exam.class_id]);
  const bands=await db.query('SELECT * FROM grading_bands ORDER BY min_percentage DESC');res.json({exam,subjects,data:rows,gradingBands:bands});
 });
 router.put('/exams/:id/results',permission(db,'exam_results.write'),async(req,res)=>{
  const examId=id(req.params.id),subjectId=id(req.body.subject_id);v.assert(Array.isArray(req.body.records)&&req.body.records.length>0&&req.body.records.length<=1000,400,'Provide up to 1,000 results.');const records=req.body.records.map(r=>({student_id:id(r.student_id),marks:money(r.marks)}));v.assert(new Set(records.map(r=>r.student_id)).size===records.length,400,'A student appears more than once.');
  await db.transaction(async tx=>{const exam=await exists(tx,'exams',examId,'FOR UPDATE');v.assert(exam.status!=='published'||req.user.role==='admin',403,'Only an administrator can correct published marks.');const subjects=await tx.query('SELECT subject_id FROM exam_subjects WHERE exam_id=? AND subject_id=?',[examId,subjectId]);v.assert(subjects.length,400,'Subject is not assigned to this exam.');
   for(const r of records){v.assert(Number(r.marks)<=Number(exam.max_marks),400,'Marks exceed the exam maximum.');const s=await exists(tx,'students',r.student_id);v.assert(s.class_id===exam.class_id&&s.status==='active',400,'Student does not belong to this exam class.');await tx.query('INSERT INTO exam_results(exam_id,subject_id,student_id,marks,entered_by) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE marks=VALUES(marks),entered_by=VALUES(entered_by)',[examId,subjectId,r.student_id,r.marks,req.user.id]);}await audit(tx,req.user.id,'save-results','exams',examId,{subject_id:subjectId,count:records.length});
  });res.json({saved:records.length});
 });
 router.get('/invoices',async(req,res)=>{const where=[],params=[];if(req.query.q){const q='%'+v.text(req.query.q,'Search',{max:100})+'%';where.push('(s.full_name LIKE ? OR s.admission_no LIKE ? OR s.phone LIKE ? OR EXISTS (SELECT 1 FROM guardians g WHERE g.id=s.guardian_id AND g.phone LIKE ?))');params.push(q,q,q,q);}if(req.query.class_id){where.push('s.class_id=?');params.push(id(req.query.class_id));}if(req.query.student_id){where.push('s.id=?');params.push(id(req.query.student_id));}if(req.query.from){where.push('i.issued_date>=?');params.push(v.date(req.query.from));}if(req.query.to){where.push('i.issued_date<=?');params.push(v.date(req.query.to));}let sql=invoiceSelect+(where.length?' WHERE '+where.join(' AND '):'');const outer=[],outerParams=[...params];if(req.query.status){outer.push('payment_status=?');outerParams.push(v.oneOf(req.query.status,['Paid','Pending','Overdue','Void'],'Status'));}res.json(await listing(db,'SELECT * FROM ('+sql+') invoice_data',outer,outerParams,req.query,'id DESC'));});
 router.post('/invoices',admin,async(req,res)=>{
  const b=req.body,record={invoice_no:'INV-'+randomUUID(),student_id:id(b.student_id),fee_structure_id:v.integer(b.fee_structure_id,'Fee structure',{optional:true}),description:v.text(b.description,'Description',{max:500}),amount:money(b.amount),issued_date:v.date(b.issued_date,'Issued date'),due_date:v.date(b.due_date,'Due date')};v.assert(Number(record.amount)>0,400,'Invoice amount must be positive.');v.assert(record.due_date>=record.issued_date,400,'Due date must follow the issue date.');
  const n=await db.transaction(async tx=>{const student=await exists(tx,'students',record.student_id,"AND status='active' FOR UPDATE");if(record.fee_structure_id){const fee=await exists(tx,'fee_structures',record.fee_structure_id,'AND active=1');v.assert(!fee.class_id||fee.class_id===student.class_id,400,'Fee structure is for another class.');v.assert(record.amount===money(fee.amount),400,'Invoice amount must match the selected fee structure.');}const n=await insert(tx,'invoices',record);await tx.query('UPDATE invoices SET invoice_no=? WHERE id=?',['HW-INV-'+String(n).padStart(7,'0'),n]);await audit(tx,req.user.id,'issue-invoice','invoices',n,{amount:record.amount});return n;});res.status(201).json(await exists(db,'invoices',n));
 });
 router.patch('/invoices/:id/void',admin,async(req,res)=>{const n=id(req.params.id);await db.transaction(async tx=>{await exists(tx,'invoices',n,'FOR UPDATE');const [{total}]=await tx.query('SELECT COUNT(*) total FROM payments WHERE invoice_id=?',[n]);v.assert(!total,409,'An invoice with payments cannot be voided.');await tx.query("UPDATE invoices SET status='void' WHERE id=?",[n]);await audit(tx,req.user.id,'void','invoices',n);});res.json({id:n,status:'void'});});
 router.post('/payments',admin,async(req,res)=>{
  const b=req.body,record={invoice_id:id(b.invoice_id),amount:money(b.amount),method:v.oneOf(b.method,['Cash','Bank','Mobile'],'Payment method'),reference:optional(b.reference,'Transaction reference',160),payment_date:v.date(b.payment_date,'Payment date'),idempotency_key:v.text(b.idempotency_key,'Payment key',{max:36}),created_by:req.user.id};
  v.assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.idempotency_key),400,'Payment key must be a UUID.');v.assert(Number(record.amount)>0,400,'Payment amount must be positive.');v.assert(record.payment_date<=today(),400,'Payment date cannot be in the future.');v.assert(record.method==='Cash'||record.reference,400,'Bank and mobile payments require a transaction reference.');
  const result=await db.transaction(async tx=>{
   const invoice=await exists(tx,'invoices',record.invoice_id,'FOR UPDATE');
   const [existing]=await tx.query('SELECT * FROM payments WHERE idempotency_key=?',[record.idempotency_key]);
   if(existing){v.assert(existing.invoice_id===record.invoice_id&&money(existing.amount)===record.amount&&existing.method===record.method&&existing.reference===record.reference&&existing.payment_date===record.payment_date,409,'This payment key has already been used for different payment details.');return {payment:existing,replayed:true};}
   v.assert(invoice.status==='active',409,'A void invoice cannot receive payments.');v.assert(record.payment_date>=invoice.issued_date,400,'Payment date must be on or after the invoice issue date.');
   const [{paid}]=await tx.query('SELECT COALESCE(SUM(amount),0) paid FROM payments WHERE invoice_id=?',[record.invoice_id]);const balance=v.decimalMoney(invoice.amount)-v.decimalMoney(paid);v.assert(v.decimalMoney(record.amount)<=balance,400,'Payment exceeds the outstanding balance.');
   record.receipt_no='HW-RCPT-'+randomUUID();const n=await insert(tx,'payments',record);await tx.query('UPDATE payments SET receipt_no=? WHERE id=?',['HW-RCPT-'+String(n).padStart(7,'0'),n]);await audit(tx,req.user.id,'record-payment','payments',n,{invoice_id:record.invoice_id,amount:record.amount});return {payment:await exists(tx,'payments',n),replayed:false};
  });res.status(result.replayed?200:201).json(result.payment);
 });
 router.get('/payments',async(req,res)=>{const where=[],params=[];if(req.query.invoice_id){where.push('p.invoice_id=?');params.push(id(req.query.invoice_id));}res.json(await listing(db,'SELECT p.*,i.invoice_no,s.full_name,s.admission_no FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN students s ON s.id=i.student_id',where,params,req.query,'p.id DESC'));});
 router.get('/payments/:id',async(req,res)=>{const [payment]=await db.query('SELECT p.*,i.invoice_no,i.description,i.amount AS invoice_amount,s.full_name,s.admission_no,c.name AS class_name,u.name AS received_by,(SELECT COALESCE(SUM(p2.amount),0) FROM payments p2 WHERE p2.invoice_id=i.id AND p2.id<=p.id) AS paid_to_receipt FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN students s ON s.id=i.student_id JOIN classes c ON c.id=s.class_id LEFT JOIN users u ON u.id=p.created_by WHERE p.id=?',[id(req.params.id)]);v.assert(payment,404,'Receipt not found.');res.json(payment);});
 router.get('/reports/:type',async(req,res)=>{
  const type=v.oneOf(req.params.type,['students','teachers','classes','attendance','exams','financial','outstanding'],'Report');const where=[],params=[];const range=column=>{if(req.query.from){where.push(column+'>=?');params.push(v.date(req.query.from));}if(req.query.to){where.push(column+'<=?');params.push(v.date(req.query.to));}};
  let sql;
  if(type==='students'){sql='SELECT s.admission_no,s.full_name,s.gender,c.name AS class_name,c.section,s.admission_date,s.status FROM students s JOIN classes c ON c.id=s.class_id';range('s.admission_date');}
  if(type==='teachers'){sql='SELECT full_name,gender,email,phone,specialization,employment_date,status FROM teachers';range('employment_date');}
  if(type==='classes')sql="SELECT c.name,c.section,c.level,c.capacity,(SELECT COUNT(*) FROM students s WHERE s.class_id=c.id AND s.status='active') AS students FROM classes c";
  if(type==='attendance'){sql='SELECT a.date,c.name AS class_name,s.admission_no,s.full_name,sub.name AS subject,a.status FROM attendance a JOIN students s ON s.id=a.student_id JOIN classes c ON c.id=a.class_id JOIN subjects sub ON sub.id=a.subject_id';range('a.date');}
  if(type==='exams'){sql='SELECT e.name AS exam,e.exam_date,s.admission_no,s.full_name,sub.name AS subject,r.marks,e.max_marks,ROUND(r.marks/e.max_marks*100,2) AS percentage FROM exam_results r JOIN exams e ON e.id=r.exam_id JOIN students s ON s.id=r.student_id JOIN subjects sub ON sub.id=r.subject_id';range('e.exam_date');}
  if(type==='financial'){sql='SELECT p.receipt_no,p.payment_date,s.full_name,s.admission_no,i.invoice_no,p.amount,p.method,p.reference FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN students s ON s.id=i.student_id';range('p.payment_date');}
  if(type==='outstanding'){sql=invoiceSelect;where.push("i.status='active' AND i.amount>COALESCE(p.paid,0)");range('i.due_date');}
  if(req.query.class_id&&['students','attendance','exams','financial','outstanding'].includes(type)){where.push((type==='attendance'?'a.class_id':type==='exams'?'e.class_id':'s.class_id')+'=?');params.push(id(req.query.class_id));}
  const clause=where.length?' WHERE '+where.join(' AND '):'';const [{total}]=await db.query(`SELECT COUNT(*) total FROM (${sql+clause}) report_rows`,params);v.assert(total<=10000,400,'This report exceeds 10,000 rows. Narrow the date range or class.');const data=await db.query(sql+clause+' ORDER BY 1',params);
  let summary={records:data.length};if(type==='attendance'){summary.present=data.filter(x=>x.status==='Present').length;summary.late=data.filter(x=>x.status==='Late').length;summary.percentage=data.length?Math.round((summary.present+summary.late)/data.length*10000)/100:0;}
  if(type==='financial')summary.total=(data.reduce((n,x)=>n+v.decimalMoney(x.amount),0)/100).toFixed(2);
  if(type==='outstanding')summary.total=(data.reduce((n,x)=>n+v.decimalMoney(x.balance),0)/100).toFixed(2);
  if(type==='exams'){const bands=await db.query('SELECT * FROM grading_bands');for(const r of data){const band=v.grade(Number(r.percentage),bands);r.grade=band?.label||'Unconfigured';r.result=band?.is_pass?'Pass':'Fail';}}
  if(req.query.format==='csv'){const keys=Object.keys(data[0]||{});res.set('Content-Disposition',`attachment; filename="edumanage-${type}.csv"`);return res.type('text/csv').send('\uFEFF'+[keys.map(v.escapeCsv).join(','),...data.map(r=>keys.map(k=>v.escapeCsv(r[k])).join(','))].join('\r\n'));}res.json({data,summary});
 });
 router.get('/settings',async(req,res)=>res.json(Object.fromEntries((await db.query('SELECT * FROM school_settings')).map(r=>[r.setting_key,r.setting_value]))));
 router.put('/settings',admin,async(req,res)=>{const b=req.body,settings={school_name:v.text(b.school_name,'School name',{max:200}),motto:v.text(b.motto,'Motto',{max:200}),school_address:optional(b.school_address,'Address',1000)||'',school_email:v.email(b.school_email)||'',school_phone:optional(b.school_phone,'Phone',40)||'',currency:v.oneOf(b.currency,['USD'],'Currency'),timezone:v.oneOf(b.timezone,['Africa/Mogadishu'],'Time zone')};await db.transaction(async tx=>{for(const [k,value] of Object.entries(settings))await tx.query('INSERT INTO school_settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)',[k,value]);await audit(tx,req.user.id,'update-settings','school_settings');});res.json(settings);});
 router.put('/grading',admin,async(req,res)=>{
  v.assert(Array.isArray(req.body.bands)&&req.body.bands.length>=2&&req.body.bands.length<=20,400,'Provide 2 to 20 grading bands.');const bands=req.body.bands.map(b=>({label:v.text(b.label,'Grade label',{max:20}),min_percentage:money(b.min_percentage),max_percentage:money(b.max_percentage),is_pass:b.is_pass===true||b.is_pass===1||b.is_pass==='1'?1:0})).sort((a,b)=>Number(a.min_percentage)-Number(b.min_percentage));
  v.assert(Number(bands[0].min_percentage)===0&&Number(bands.at(-1).max_percentage)===100&&new Set(bands.map(b=>b.label)).size===bands.length,400,'Grades must cover 0 to 100 with unique labels.');bands.forEach((b,i)=>v.assert(Number(b.max_percentage)>Number(b.min_percentage)&&(!i||b.min_percentage===bands[i-1].max_percentage),400,'Grade bands must share adjacent boundaries without overlaps or gaps.'));
  await db.transaction(async tx=>{await tx.query("SELECT setting_key FROM school_settings WHERE setting_key='school_name' FOR UPDATE");await tx.query('DELETE FROM grading_bands');for(const band of bands)await insert(tx,'grading_bands',band);await audit(tx,req.user.id,'update-grading','grading_bands');});res.json({bands});
 });
 router.get('/users',admin,async(req,res)=>res.json(await listing(db,'SELECT u.id,u.name,u.username,u.email,u.active,u.photo_path,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id',[],[],req.query,'u.id DESC')));
 const saveUser=async(req,res)=>{const b=req.body,record={name:v.text(b.name,'Full name',{max:160}),username:v.text(b.username,'Username',{max:80}),email:v.email(b.email,{required:true}),active:b.active===false||b.active==='0'?0:1};const role=v.oneOf(b.role,['admin','staff'],'Role');if(!req.params.id||b.password)record.password_hash=await bcrypt.hash(v.password(b.password),12);
  const n=await db.transaction(async tx=>{await tx.query('SELECT id FROM users WHERE role_id=(SELECT id FROM roles WHERE name=\'admin\') FOR UPDATE');const [r]=await tx.query('SELECT id FROM roles WHERE name=?',[role]);record.role_id=r.id;let n;if(req.params.id){n=id(req.params.id);const old=await exists(tx,'users',n);const [oldRole]=await tx.query('SELECT name FROM roles WHERE id=?',[old.role_id]);if(oldRole.name==='admin'&&old.active&&(role!=='admin'||!record.active)){const [{total}]=await tx.query("SELECT COUNT(*) total FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' AND u.active=1");v.assert(total>1,400,'At least one active administrator is required.');}v.assert(n!==req.user.id||record.active,400,'You cannot disable your own account.');await update(tx,'users',record,n);await tx.query('DELETE FROM sessions WHERE user_id=?',[n]);}else n=await insert(tx,'users',record);await audit(tx,req.user.id,req.params.id?'update-user':'create-user','users',n,{role,active:record.active});return n;});res.status(req.params.id?200:201).json({id:n});
 };router.post('/users',admin,saveUser);router.put('/users/:id',admin,saveUser);
 router.get('/permissions',admin,async(req,res)=>res.json({data:await db.query('SELECT r.name AS role,p.name AS permission FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id ORDER BY r.name,p.name')}));
 router.get('/audit-logs',admin,async(req,res)=>res.json(await listing(db,'SELECT a.id,a.action,a.entity,a.entity_id,a.details,a.created_at,u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id',[],[],req.query,'a.id DESC')));
 router.get('/notifications',async(req,res)=>res.json({data:await db.query('SELECT n.*,CASE WHEN nr.user_id IS NULL THEN 0 ELSE 1 END AS is_read FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id=n.id AND nr.user_id=? WHERE n.user_id IS NULL OR n.user_id=? ORDER BY n.id DESC LIMIT 50',[req.user.id,req.user.id])}));
 router.post('/notifications',admin,async(req,res)=>{const title=v.text(req.body.title,'Title',{max:200}),message=v.text(req.body.message,'Message',{max:2000});const n=await db.transaction(async tx=>{const n=await insert(tx,'notifications',{title,message,user_id:null});await audit(tx,req.user.id,'post-notification','notifications',n);return n;});res.status(201).json({id:n});});
 router.post('/notifications/:id/read',async(req,res)=>{const n=id(req.params.id);const [notice]=await db.query('SELECT id FROM notifications WHERE id=? AND (user_id IS NULL OR user_id=?)',[n,req.user.id]);v.assert(notice,404,'Notification not found.');await db.query('INSERT IGNORE INTO notification_reads(notification_id,user_id) VALUES(?,?)',[n,req.user.id]);res.json({id:n,is_read:true});});
 return router;
};
module.exports.today=today;
