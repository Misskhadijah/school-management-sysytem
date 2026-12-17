'use strict';
const {createHash,timingSafeEqual} = require('node:crypto');
const config=require('../config');
const hash=value=>createHash('sha256').update(value).digest('hex');
const cookie=req=>String(req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith(config.cookieName+'='))?.slice(config.cookieName.length+1);
function authenticate(db) { return async(req,res,next)=>{
  const token=cookie(req);
  if(!token || !/^[a-f0-9]{64}$/.test(token)) return res.status(401).json({error:'Please sign in to continue.'});
  const rows=await db.query('SELECT u.id,u.name,u.username,u.email,u.photo_path,r.name AS role,s.csrf_token,s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP() AND u.active=1',[hash(token)]);
  if(!rows[0]) return res.status(401).json({error:'Your session has expired. Please sign in again.'});
  req.user=rows[0]; req.sessionHash=rows[0].token_hash;
  if(!['GET','HEAD','OPTIONS'].includes(req.method)) {
    const sent=req.get('X-CSRF-Token') || '';
    if(!/^[a-f0-9]{64}$/.test(sent) || !timingSafeEqual(Buffer.from(sent),Buffer.from(req.user.csrf_token))) return res.status(403).json({error:'Your security token is invalid. Reload and try again.'});
  }
  next();
}; }
function admin(req,res,next) { if(req.user.role!=='admin') return res.status(403).json({error:'This action requires an administrator.'}); next(); }
function permission(db,name) { return async(req,res,next)=>{
  const rows=await db.query('SELECT p.id FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id JOIN roles r ON r.id=rp.role_id WHERE r.name=? AND p.name=?',[req.user.role,name]);
  if(!rows.length) return res.status(403).json({error:'Your role does not have permission for this action.'}); next();
}; }
function publicUser(user) { const {id,name,username,email,photo_path,role}=user;return {id,name,username,email,photo_path,role}; }
module.exports={authenticate,admin,permission,hash,cookie,publicUser};
