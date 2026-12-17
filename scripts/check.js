'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
let count=0;
function walk(directory){for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isDirectory())walk(file);else if(file.endsWith('.js')){const isFrontend=directory.startsWith('frontend');const result=spawnSync(process.execPath,isFrontend?['--input-type=module','--check']:['--check',file],{input:isFrontend?fs.readFileSync(file):undefined,encoding:'utf8'});if(result.status!==0){console.error(file,result.stderr);process.exitCode=1;}count++;}}}
for(const directory of ['backend','frontend','scripts','tests'])if(fs.existsSync(directory))walk(directory);
for(const file of ['package.json','railway.json'])JSON.parse(fs.readFileSync(file));
for(const file of ['frontend/index.html','frontend/styles.css','frontend/assets/logo.svg','frontend/assets/school.jpg','node_modules/chart.js/dist/chart.umd.js','node_modules/lucide/dist/umd/lucide.js'])if(!fs.existsSync(file)){console.error('Missing asset: '+file);process.exitCode=1;}
if(!process.exitCode)console.log(`Syntax checked ${count} JavaScript files; configuration and required assets present.`);
