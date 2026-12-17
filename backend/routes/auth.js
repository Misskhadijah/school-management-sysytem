'use strict';
const express=require('express');
const bcrypt=require('bcryptjs');
const {randomBytes}=require('node:crypto');
const {rateLimit}=require('express-rate-limit');
const config=require('../config');
const {authenticate,hash,cookie,publicUser}=require('../middleware/auth');
const {audit}=require('../db');
const v=require('../lib/validation');
const dummyHash=bcrypt.hashSync('NotAnAccount-4371859',12);
module.exports=db=>{
 const router=express.Router();
 const cookieOptions={httpOnly:true,secure:config.production,sameSite:'strict',path:'/',maxAge:config.sessionHours*3600000};
 router.post('/login',rateLimit({windowMs:15*60000,limit:10,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many sign-in attempts. Try again in 15 minutes.'}}),async(req,res)=>{
  const identifier=v.text(req.body.identifier,'Username or email',{max:254});
  const password=req.body.password;
  v.assert(typeof password==='string'&&password.length>0&&Buffer.byteLength(password)<=72,400,'Enter a valid password of at most 72 UTF-8 bytes.');
  const users=await db.query('SELECT u.*,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE (u.username=? OR u.email=?) LIMIT 1',[identifier,identifier]);
  const user=users[0];const valid=await bcrypt.compare(password,user?.password_hash || dummyHash);
  if(!valid || !user?.active) return res.status(401).json({error:'Incorrect username or password.'});
  const token=randomBytes(32).toString('hex'),csrfToken=randomBytes(32).toString('hex');
  await db.transaction(async tx=>{
    if(cookie(req)) await tx.query('DELETE FROM sessions WHERE token_hash=?',[hash(cookie(req))]);
    await tx.query('DELETE FROM sessions WHERE expires_at<=UTC_TIMESTAMP()');
    await tx.query('INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES(?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 8 HOUR))',[hash(token),user.id,csrfToken]);
    await audit(tx,user.id,'login','users',user.id);
  });
  res.cookie(config.cookieName,token,cookieOptions).json({user:publicUser(user),csrfToken});
 });
 router.use(authenticate(db));
 router.get('/me',(req,res)=>res.json({user:publicUser(req.user),csrfToken:req.user.csrf_token}));
 router.post('/logout',async(req,res)=>{
  await db.transaction(async tx=>{await tx.query('DELETE FROM sessions WHERE token_hash=?',[req.sessionHash]);await audit(tx,req.user.id,'logout','users',req.user.id);});
  res.clearCookie(config.cookieName,{...cookieOptions,maxAge:undefined}).json({message:'Signed out.'});
 });
 router.put('/profile',async(req,res)=>{
  const name=v.text(req.body.name,'Full name',{max:160}),email=v.email(req.body.email,{required:true});
  await db.transaction(async tx=>{await tx.query('UPDATE users SET name=?,email=? WHERE id=?',[name,email,req.user.id]);await audit(tx,req.user.id,'update-profile','users',req.user.id);});
  res.json({user:{...publicUser(req.user),name,email}});
 });
 router.post('/password',async(req,res)=>{
  const nextPassword=v.password(req.body.newPassword);
  const [user]=await db.query('SELECT password_hash FROM users WHERE id=?',[req.user.id]);
  if(!await bcrypt.compare(String(req.body.currentPassword || ''),user.password_hash)) throw new v.HttpError(400,'Current password is incorrect.');
  const passwordHash=await bcrypt.hash(nextPassword,12);
  await db.transaction(async tx=>{await tx.query('UPDATE users SET password_hash=? WHERE id=?',[passwordHash,req.user.id]);await tx.query('DELETE FROM sessions WHERE user_id=?',[req.user.id]);await audit(tx,req.user.id,'change-password','users',req.user.id);});
  res.clearCookie(config.cookieName,{...cookieOptions,maxAge:undefined}).json({message:'Password changed. Please sign in again.'});
 });
 return router;
};
