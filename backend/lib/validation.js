'use strict';
class HttpError extends Error { constructor(status,message){super(message);this.status=status;this.name='HttpError';} }
function assert(condition,status,message){if(!condition)throw new HttpError(status,message);}
const missing=x=>x===undefined||x===null||x==='';
function text(value,label,{required=true,max=200,min=0}={}){
 if(missing(value)){if(!required)return null;throw new HttpError(400,`${label} is required.`);}
 assert(typeof value==='string',400,`${label} must be text.`);const result=value.trim();
 if(!result){if(!required)return null;throw new HttpError(400,`${label} is required.`);}
 assert(result.length>=min&&result.length<=max,400,`${label} must contain ${min} to ${max} characters.`);return result;
}
function integer(value,label,{min=1,max=2147483647,optional=false}={}){
 if(missing(value)&&optional)return null;
 assert(typeof value==='number'||(typeof value==='string'&&/^-?(?:0|[1-9]\d*)$/.test(value.trim())),400,`${label} must be a whole number.`);
 const result=Number(value);assert(Number.isSafeInteger(result)&&result>=min&&result<=max,400,`${label} must be between ${min} and ${max}.`);return result;
}
function decimalMoney(value,label='Amount'){
 assert(typeof value==='string'||typeof value==='number',400,`${label} is invalid.`);const candidate=String(value).trim();
 assert(candidate.length<=12&&/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(candidate),400,`${label} must be nonnegative with at most two decimal places.`);
 const [whole,fraction='']=candidate.split('.');const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
 assert(cents<=99999999999n,400,`${label} exceeds the maximum.`);return Number(cents);
}
function date(value,label='Date',{optional=false}={}){
 if(missing(value)&&optional)return null;assert(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value),400,`${label} must use YYYY-MM-DD.`);
 const [y,m,d]=value.split('-').map(Number);assert(y>=1900&&y<=2200&&m>=1&&m<=12&&d>=1&&d<=new Date(Date.UTC(y,m,0)).getUTCDate(),400,`${label} must be a valid calendar date.`);return value;
}
function oneOf(value,choices,label='Value'){assert(choices.includes(value),400,`${label} is invalid.`);return value;}
function email(value,{required=false}={}){const result=text(value,'Email',{required,max:254});if(result===null)return null;assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)&&!result.includes('..'),400,'Enter a valid email address.');return result;}
function paginate(query={}){const page=integer(query.page??1,'Page'),pageSize=integer(query.pageSize??20,'Page size',{max:100});return {page,pageSize,offset:(page-1)*pageSize};}
function escapeCsv(value){let result=value==null?'':String(value);if(/^[\s\uFEFF]*[=+\-@\t\r\n]/u.test(result))result="'"+result;return '"'+result.replace(/"/g,'""')+'"';}
function grade(percentage,bands){const score=Number(percentage);assert(Number.isFinite(score)&&score>=0&&score<=100,400,'Invalid percentage.');return [...bands].sort((a,b)=>Number(b.min_percentage)-Number(a.min_percentage)).find(b=>score>=Number(b.min_percentage)&&score<=Number(b.max_percentage))||null;}
function password(value){assert(typeof value==='string'&&Buffer.byteLength(value)>=12&&Buffer.byteLength(value)<=72,400,'Password must contain 12 to 72 UTF-8 bytes.');assert(/\p{L}/u.test(value)&&/\p{Nd}/u.test(value),400,'Password must include a letter and a digit.');return value;}
function time(value,label='Time'){assert(typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value),400,`${label} must be a valid HH:mm time.`);return value.length===5?value+':00':value;}
module.exports={HttpError,assert,text,integer,decimalMoney,date,oneOf,email,paginate,escapeCsv,grade,password,time};
