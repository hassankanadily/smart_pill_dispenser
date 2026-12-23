import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
const dist='dist';
async function collect(folder){
 const entries=await readdir(folder,{withFileTypes:true});
 const out=[];for(const item of entries){
  const file=path.join(folder,item.name);if(item.isDirectory())out.push(...await collect(file));else if(item.name!=='sw.js'&&!item.name.endsWith('.map'))out.push(file);
 }return out;
}
const files=(await collect(dist)).sort();
const hash=createHash('sha256');for(const file of files){hash.update(file);hash.update(await readFile(file));}
const version=hash.digest('hex').slice(0,16);
const urls=files.map(file=>'/'+path.relative(dist,file).split(path.sep).join('/'));
const sw=await readFile(path.join(dist,'sw.js'),'utf8');
await writeFile(path.join(dist,'sw.js'),sw.replace("const CACHE_NAME='pill-shell-dev';","const CACHE_NAME='pill-shell-"+version+"';").replace('const PRECACHE=[];','const PRECACHE='+JSON.stringify(urls)+';'));
console.log('Prepared offline static app shell:',urls.length,'assets.');
