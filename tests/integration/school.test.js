'use strict';
const {describe,it,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const url=process.env.TEST_DATABASE_URL;
describe('School workflows against a real isolated database',{skip:!url&&'Set TEST_DATABASE_URL to a disposable edumanage_test database',concurrency:false},()=>{
 let db,server,base,session,staff,studentId,classId,subjectId,teacherId,yearId,termId,examId;
 const run=Date.now().toString(36),password='TestOnly1-'+randomBytes(18).toString('hex');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Mogadishu',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 async function request(path,{method='GET',body,auth=session,headers={}}={}){
  const result=await fetch(base+'/api'+path,{method,headers:{...(auth?{Cookie:auth.cookie,'X-CSRF-Token':auth.csrfToken}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined});
  const data=await result.json();return {status:result.status,body:data,headers:result.headers};
 }
 async function post(path,body,auth=session){const r=await request(path,{method:'POST',body,auth});assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}
 async function login(username){const r=await request('/auth/login',{method:'POST',auth:null,body:{identifier:username,password}});assert.equal(r.status,200,JSON.stringify(r.body));assert.match(r.headers.get('set-cookie'),/HttpOnly/i);return {cookie:r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; '),csrfToken:r.body.csrfToken,user:r.body.user};}
 before(async()=>{
  const database=decodeURIComponent(new URL(url).pathname.slice(1));assert.match(database,/edumanage_test/i,'Tests require an isolated database');process.env.NODE_ENV='test';process.env.DATABASE_URL=url;
  const {createDatabase}=require('../../backend/db');db=createDatabase();await require('../../backend/scripts/migrate').migrate(db);
  const hash=await require('bcryptjs').hash(password,10);for(const role of ['admin','staff']){await db.query('INSERT INTO users(name,username,email,password_hash,role_id) VALUES(?,?,?,?,(SELECT id FROM roles WHERE name=?))',['Integration '+role,role+'_'+run,role+'_'+run+'@example.test',hash,role]);}
  server=require('../../backend/app').createApp(db).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base='http://127.0.0.1:'+server.address().port;session=await login('admin_'+run);staff=await login('staff_'+run);
  const c=await post('/classes',{name:'Test class '+run,level:'Primary',capacity:40});classId=c.id;subjectId=(await db.query('SELECT id FROM subjects ORDER BY id LIMIT 1'))[0].id;
 });
 after(async()=>{if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});if(db)await db.close();});
 it('enforces authentication and backend admin permissions',async()=>{
  assert.equal((await request('/students',{auth:null})).status,401);assert.equal((await request('/auth/login',{method:'POST',auth:null,body:{identifier:'missing_'+run,password}})).status,401);
  assert.equal((await request('/settings',{method:'PUT',body:{},auth:staff})).status,403);assert.equal((await request('/settings',{method:'PUT',body:{},headers:{'X-CSRF-Token':''}})).status,403);
 });
 it('registers and searches a student with a normalized guardian and unique admission',async()=>{
  const s=await post('/students',{full_name:'Integration Student '+run,gender:'Female',class_id:classId,date_of_birth:'2013-01-15',admission_date:today,guardian_name:'Integration Guardian',guardian_phone:'+252614000000',guardian_relationship:'Parent'},staff);studentId=s.id;assert.match(s.admission_no,/^HW-\d+$/);assert.ok(s.guardian_id);
  const results=await request('/students?q='+s.admission_no);assert.equal(results.body.total,1);assert.equal(results.body.data[0].guardian_name,'Integration Guardian');
  const sql=await request('/students?q='+encodeURIComponent("' OR 1=1 --"));assert.equal(sql.body.total,0);
 });
 it('archives and restores records without removing student history',async()=>{assert.equal((await request('/students/'+studentId+'/status',{method:'PATCH',body:{status:'archived'}})).status,200);assert.equal((await request('/students/'+studentId)).body.status,'archived');assert.equal((await request('/students/'+studentId+'/status',{method:'PATCH',body:{status:'active'}})).status,200);});
 it('creates teacher assignments and rejects overlapping timetable lessons',async()=>{
  teacherId=(await post('/teachers',{full_name:'Integration Teacher '+run,gender:'Male',phone:'+252615000000',specialization:'Mathematics',employment_date:today})).id;
  await post('/assignments',{class_id:classId,subject_id:subjectId,teacher_id:teacherId});await post('/timetables',{class_id:classId,subject_id:subjectId,teacher_id:teacherId,day_of_week:1,start_time:'08:00',end_time:'09:00'});
  assert.equal((await request('/timetables',{method:'POST',body:{class_id:classId,subject_id:subjectId,teacher_id:teacherId,day_of_week:1,start_time:'08:30',end_time:'09:30'}})).status,409);
  assert.equal((await request('/teachers?q='+run)).body.data[0].assigned_classes,'Test class '+run+' ');
 });
 it('updates attendance without duplicates and rejects wrong-class students',async()=>{
  for(const status of ['Present','Late']){assert.equal((await request('/attendance',{method:'POST',auth:staff,body:{class_id:classId,subject_id:subjectId,date:today,records:[{student_id:studentId,status}]}})).status,200);}
  const rows=await db.query('SELECT status FROM attendance WHERE student_id=? AND subject_id=? AND date=?',[studentId,subjectId,today]);assert.equal(rows.length,1);assert.equal(rows[0].status,'Late');
  const wrong=await request('/attendance',{method:'POST',body:{class_id:1,subject_id:subjectId,date:today,records:[{student_id:studentId,status:'Present'}]}});assert.equal(wrong.status,400);
 });
 it('validates academic dates, assigns exam subjects and updates marks',async()=>{
  const year=Number(today.slice(0,4));yearId=(await post('/academic-years',{name:'Test year '+run,start_date:year+'-01-01',end_date:year+'-12-31',is_current:true})).id;
  termId=(await post('/terms',{name:'Test term',academic_year_id:yearId,start_date:year+'-01-01',end_date:year+'-12-31'})).id;
  examId=(await post('/exams',{name:'Integration exam '+run,class_id:classId,academic_year_id:yearId,term_id:termId,exam_date:today,max_marks:'100',subject_ids:[subjectId]})).id;
  const bad=await request('/exams/'+examId+'/results',{method:'PUT',body:{subject_id:subjectId,records:[{student_id:studentId,marks:'100.01'}]}});assert.equal(bad.status,400);
  for(const marks of ['75','85'])assert.equal((await request('/exams/'+examId+'/results',{method:'PUT',auth:staff,body:{subject_id:subjectId,records:[{student_id:studentId,marks}]}})).status,200);
  const result=await request('/exams/'+examId+'/results');assert.equal(result.body.data.length,1);assert.equal(Number(result.body.data[0].marks),85);
 });
 const invoice=async()=>post('/invoices',{student_id:studentId,description:'Test tuition',amount:'100.00',issued_date:today,due_date:today});
 const pay=(invoiceId,amount,key=randomUUID())=>request('/payments',{method:'POST',body:{invoice_id:invoiceId,amount,method:'Cash',payment_date:today,idempotency_key:key}});
 it('replays identical payments once and rejects changed idempotency keys',async()=>{
  const i=await invoice(),key=randomUUID(),first=await pay(i.id,'25.00',key);assert.equal(first.status,201,JSON.stringify(first.body));const replay=await pay(i.id,'25.00',key);assert.equal(replay.status,200);assert.equal(replay.body.id,first.body.id);assert.equal((await pay(i.id,'26.00',key)).status,409);
  const [{total,paid}]=await db.query('SELECT COUNT(*) total,SUM(amount) paid FROM payments WHERE invoice_id=?',[i.id]);assert.equal(Number(total),1);assert.equal(Number(paid),25);
  const r=await request('/payments/'+first.body.id);assert.equal(Number(r.body.paid_to_receipt),25);assert.ok(r.body.received_by);
 });
 it('prevents overpayment, concurrent negative balances and paid invoice voiding',async()=>{
  const i=await invoice();assert.equal((await pay(i.id,'100.01')).status,400);const results=await Promise.all([pay(i.id,'75.00'),pay(i.id,'75.00')]);assert.deepEqual(results.map(r=>r.status).sort(),[201,400]);
  const list=await request('/invoices?student_id='+studentId);const actual=list.body.data.find(x=>x.id===i.id);assert.equal(Number(actual.paid),75);assert.equal(Number(actual.balance),25);assert.equal((await request('/invoices/'+i.id+'/void',{method:'PATCH'})).status,409);
  assert.equal((await pay(i.id,'25.00')).status,201);const after=await request('/invoices?student_id='+studentId+'&status=Paid');assert.ok(after.body.data.some(x=>x.id===i.id));
 });
 it('records audit entries in transactions and derives dashboard counts from records',async()=>{
  const logs=await db.query("SELECT * FROM audit_logs WHERE action='record-payment'");assert.ok(logs.length>=3);const d=await request('/dashboard');assert.equal(d.status,200,JSON.stringify(d.body));const [{total}]=await db.query("SELECT COUNT(*) total FROM students WHERE status='active'");assert.equal(Number(d.body.totals.students),Number(total));assert.ok(d.body.performance.length);
 });
 it('produces every report and protects exported CSV content',async()=>{
  for(const type of ['students','teachers','classes','attendance','exams','financial','outstanding']){const r=await request('/reports/'+type);assert.equal(r.status,200,type+': '+JSON.stringify(r.body));assert.ok(Array.isArray(r.body.data));}
  const report=await request('/reports/attendance?class_id='+classId);assert.equal(report.body.summary.percentage,100);
  const csv=await fetch(base+'/api/reports/financial?format=csv',{headers:{Cookie:session.cookie}});assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);assert.match(await csv.text(),/receipt_no/);
 });
 it('keeps broadcast notification read state per user',async()=>{const n=await post('/notifications',{title:'Test notice',message:'Integration test'});assert.equal((await request('/notifications/'+n.id+'/read',{method:'POST'})).status,200);const adminNotices=await request('/notifications'),staffNotices=await request('/notifications',{auth:staff});assert.equal(adminNotices.body.data.find(x=>x.id===n.id).is_read,1);assert.equal(staffNotices.body.data.find(x=>x.id===n.id).is_read,0);});
 it('validates and re-encodes image content and restricts access',async()=>{
  const sharp=require('sharp');const image=await sharp({create:{width:24,height:24,channels:3,background:'#008cff'}}).png().toBuffer();const data=new FormData();data.append('photo',new Blob([image],{type:'image/png'}),'test.png');const r=await fetch(base+'/api/uploads/students/'+studentId,{method:'POST',headers:{Cookie:session.cookie,'X-CSRF-Token':session.csrfToken},body:data});assert.equal(r.status,201);const photo=await r.json();assert.match(photo.photo_path,/\.webp$/);assert.equal((await fetch(base+photo.photo_path)).status,401);assert.equal((await fetch(base+photo.photo_path,{headers:{Cookie:session.cookie}})).status,200);
  const bad=new FormData();bad.append('photo',new Blob(['<script>alert(1)</script>'],{type:'image/png'}),'bad.png');assert.equal((await fetch(base+'/api/uploads/students/'+studentId,{method:'POST',headers:{Cookie:session.cookie,'X-CSRF-Token':session.csrfToken},body:bad})).status,400);
 });
 it('revokes the server-side session on logout',async()=>{assert.equal((await request('/auth/logout',{method:'POST'})).status,200);assert.equal((await request('/auth/me')).status,401);});
});
