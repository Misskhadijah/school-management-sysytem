'use strict';
const express=require('express');
const helmet=require('helmet');
const path=require('node:path');
const config=require('./config');
const {authenticate}=require('./middleware/auth');
function createApp(db) {
 const app=express();app.disable('x-powered-by');
 if(config.production) app.set('trust proxy',1);
 app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:','blob:'],connectSrc:["'self'"],fontSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"],upgradeInsecureRequests:config.production?[]:null}},strictTransportSecurity:config.production?undefined:false}));
 app.use(express.json({limit:'1mb'}));
 app.use('/api',(req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)) {
   const origin=req.get('Origin');
   if(req.get('Sec-Fetch-Site')==='cross-site' || (origin && origin!==new URL(config.appUrl).origin)) return res.status(403).json({error:'Cross-origin requests are not allowed.'});
  }
  next();
 });
 app.get('/api/health',async(req,res)=>{try {await db.query('SELECT 1');res.json({status:'ok',service:'EduManage'});}catch{res.status(503).json({status:'unavailable',service:'EduManage'});}});
 app.get('/api/branding',async(req,res)=>{
  const settings=await db.query("SELECT setting_key,setting_value FROM school_settings WHERE setting_key IN ('school_name','motto','school_logo')");
  res.json(Object.fromEntries(settings.map(x=>[x.setting_key,x.setting_value])));
 });
 app.get('/api/branding/logo',async(req,res)=>{
  const [logo]=await db.query("SELECT setting_value FROM school_settings WHERE setting_key='school_logo'");
  const filename=logo?.setting_value?.replace('/api/photos/','');
  if(filename&&/^[a-f0-9-]{36}\.webp$/.test(filename))return res.sendFile(path.join(config.uploadDir,filename));
  res.sendFile(path.resolve(__dirname,'../frontend/assets/logo.svg'));
 });
 app.use('/api/auth',require('./routes/auth')(db));
 app.use('/api',authenticate(db));
 app.use('/api/dashboard',require('./routes/dashboard')(db));
 app.use('/api',require('./routes/school')(db));
 app.use('/api',require('./routes/uploads')(db));
 app.use('/api',(_req,res)=>res.status(404).json({error:'API endpoint not found.'}));
 app.get('/vendor/chart.js',(_req,res)=>res.sendFile(path.resolve(__dirname,'../node_modules/chart.js/dist/chart.umd.js')));
 app.get('/vendor/lucide.js',(_req,res)=>res.sendFile(path.resolve(__dirname,'../node_modules/lucide/dist/umd/lucide.js')));
 app.use(express.static(path.resolve(__dirname,'../frontend'),{maxAge:config.production?'1h':0}));
 app.use((req,res)=>res.status(404).json({error:'Page not found.'}));
 app.use((error,req,res,_next)=>{
  let status=error.status || (error.code==='ER_DUP_ENTRY'?409:error.code==='ER_NO_REFERENCED_ROW_2'?400:500);
  if(error.code==='LIMIT_FILE_SIZE') status=400;
  const unavailable=['ECONNREFUSED','ETIMEDOUT','ENOTFOUND','ER_ACCESS_DENIED_ERROR','ER_BAD_DB_ERROR','ER_NO_SUCH_TABLE'].includes(error.code);
  if(unavailable) status=503;
  const message=unavailable?'The school database is unavailable. Ask your administrator to check the database setup.':error.code==='ER_DUP_ENTRY'?'This record already exists. Check unique names, codes or payment references.':error.code==='ER_NO_REFERENCED_ROW_2'?'A linked record could not be found. Refresh and try again.':error.code==='LIMIT_FILE_SIZE'?'Images must be 5 MB or smaller.':status<500?error.message:'Something went wrong. Please try again.';
  if(status>=500) console.error(`[${req.method} ${req.path}] ${error.code || error.name}`);
  res.status(status).json({error:message});
 });
 return app;
}
module.exports={createApp};
