'use strict';
const bcrypt=require('bcryptjs');
const {createDatabase,audit}=require('../db');
const v=require('../lib/validation');
async function createAdmin(db,env=process.env){
 const name=v.text(env.ADMIN_NAME,'ADMIN_NAME',{max:160});const username=v.text(env.ADMIN_USERNAME,'ADMIN_USERNAME',{max:80});
 const email=v.email(env.ADMIN_EMAIL,{required:true});const password=v.password(env.ADMIN_PASSWORD);
 const hash=await bcrypt.hash(password,12);
 await db.transaction(async tx=>{
  const [role]=await tx.query("SELECT id FROM roles WHERE name='admin'");if(!role)throw new Error('Run migrations first.');
  const result=await tx.query('INSERT INTO users(name,username,email,password_hash,role_id) VALUES(?,?,?,?,?)',[name,username,email,hash,role.id]);
  await audit(tx,result.insertId,'bootstrap-admin','users',result.insertId);
 });console.log('Administrator created. Remove ADMIN_PASSWORD from the environment after bootstrap.');
}
if(require.main===module){const db=createDatabase();createAdmin(db).catch(error=>{console.error(`Admin creation failed: ${error.code || error.message}`);process.exitCode=1;}).finally(()=>db.close());}
module.exports={createAdmin};
