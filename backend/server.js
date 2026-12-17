'use strict';
const config=require('./config');
const {createDatabase}=require('./db');
const {createApp}=require('./app');
const db=createDatabase();
const server=createApp(db).listen(config.port,'0.0.0.0',()=>console.log(`EduManage listening on port ${config.port}`));
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>{server.close(async()=>{await db.close();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();});
