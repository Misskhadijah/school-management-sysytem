'use strict';
const express=require('express');
const multer=require('multer');
const sharp=require('sharp');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const config=require('../config');
const {audit}=require('../db');
const v=require('../lib/validation');
module.exports=db=>{
 const router=express.Router();
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:0},fileFilter:(_req,file,cb)=>cb(null,['image/jpeg','image/png','image/webp'].includes(file.mimetype))});
 router.post('/uploads/:entity/:id',upload.single('photo'),async(req,res)=>{
  const entity=v.oneOf(req.params.entity,['students','teachers','users','school'],'Image type'),recordId=v.integer(req.params.id,'Record ID');
  v.assert(req.file,400,'Choose a JPEG, PNG or WebP image under 5 MB.');
  v.assert(req.user.role==='admin'||(entity==='users'&&recordId===req.user.id),403,'Only an administrator can change this image.');
  let buffer;try{const image=sharp(req.file.buffer,{limitInputPixels:16000000});const meta=await image.metadata();v.assert(['jpeg','png','webp'].includes(meta.format),400,'Unsupported image.');buffer=await image.rotate().resize(800,800,{fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();}catch{throw new v.HttpError(400,'The image is invalid or exceeds 16 megapixels.');}
  const filename=randomUUID()+'.webp',photoPath='/api/photos/'+filename;await fs.mkdir(config.uploadDir,{recursive:true});await fs.writeFile(path.join(config.uploadDir,filename),buffer,{flag:'wx'});
  try{await db.transaction(async tx=>{
   if(entity==='school'){await tx.query("UPDATE school_settings SET setting_value=? WHERE setting_key='school_logo'",[photoPath]);}
   else{const [record]=await tx.query(`SELECT id FROM ${entity} WHERE id=?`,[recordId]);v.assert(record,404,'Record not found.');await tx.query(`UPDATE ${entity} SET photo_path=? WHERE id=?`,[photoPath,recordId]);}
   await audit(tx,req.user.id,'upload-photo',entity,recordId);
  });}catch(error){await fs.unlink(path.join(config.uploadDir,filename));throw error;}
  res.status(201).json({photo_path:photoPath});
 });
 router.get('/photos/:filename',async(req,res)=>{
  v.assert(/^[a-f0-9-]{36}\.webp$/.test(req.params.filename),404,'Photo not found.');res.set('Cache-Control','private, max-age=3600');res.sendFile(path.join(config.uploadDir,req.params.filename));
 });return router;
};
