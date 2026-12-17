'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {createDatabase}=require('../db');
async function migrate(db){
 const connection=await db.pool.getConnection();
 try{
  const [[lock]]=await connection.query("SELECT GET_LOCK(CONCAT(DATABASE(),':edumanage:migrate'),30) AS acquired");
  if(lock.acquired!==1)throw new Error('Another migration is running.');
  await connection.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(255) PRIMARY KEY,checksum CHAR(64) NOT NULL,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
  const directory=path.join(__dirname,'../../database/migrations');
  for(const name of (await fs.readdir(directory)).filter(x=>x.endsWith('.sql')).sort()){
   const sql=await fs.readFile(path.join(directory,name),'utf8');const checksum=createHash('sha256').update(sql).digest('hex');
   const [existing]=await connection.execute('SELECT checksum FROM schema_migrations WHERE name=?',[name]);
   if(existing.length){if(existing[0].checksum!==checksum)throw new Error(`Applied migration ${name} has changed. Restore it and add a new migration.`);continue;}
   // MySQL DDL auto-commits. A failed migration must be investigated; never silently rerun partial DDL.
   const statements=sql.split('\n').filter(line=>!line.trim().startsWith('--')).join('\n').split(';').map(x=>x.trim()).filter(Boolean);
   for(const statement of statements)await connection.query(statement);
   await connection.execute('INSERT INTO schema_migrations(name,checksum) VALUES(?,?)',[name,checksum]);console.log(`Applied ${name}`);
  }
 }finally{await connection.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(),':edumanage:migrate'))");connection.release();}
}
if(require.main===module){const db=createDatabase();migrate(db).catch(error=>{console.error(`Migration failed: ${error.code || error.message}`);process.exitCode=1;}).finally(()=>db.close());}
module.exports={migrate};
