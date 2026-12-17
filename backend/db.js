'use strict';
const mysql = require('mysql2/promise');
const config = require('./config');
function createDatabase(options = {}) {
  let connection = { ...config.db };
  if (config.databaseUrl) {
    const url = new URL(config.databaseUrl);
    if (url.protocol !== 'mysql:') throw new Error('DATABASE_URL must use mysql://');
    connection = {host:url.hostname,port:Number(url.port || 3306),user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),database:decodeURIComponent(url.pathname.slice(1))};
  }
  const pool = mysql.createPool({ ...connection, ssl: config.ssl, waitForConnections:true, connectionLimit:10, queueLimit:100, timezone:'Z',dateStrings:true, supportBigNumbers:true, bigNumberStrings:false, multipleStatements:false, ...options });
  const wrap = client => ({query:async (sql,params=[]) => { const [rows] = await client.execute(sql,params); return rows; }});
  const db = { ...wrap(pool), pool, close:()=>pool.end(), transaction:async work=>{
    const connection = await pool.getConnection();
    try { await connection.beginTransaction(); const result=await work(wrap(connection)); await connection.commit(); return result; }
    catch(error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }};
  return db;
}
async function audit(tx,userId,action,entity,entityId=null,details={}) {
  await tx.query('INSERT INTO audit_logs (user_id,action,entity,entity_id,details) VALUES (?,?,?,?,?)',[userId,action,entity,entityId,JSON.stringify(details)]);
}
module.exports = { createDatabase, audit };
