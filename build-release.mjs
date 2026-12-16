/* Regenerate the offline release after changing shipped web files. No packages are required. */
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.dirname(fileURLToPath(import.meta.url));
function publicTree(folder) {
  const files=[];
  for (const entry of readdirSync(path.join(root,folder),{withFileTypes:true})) {
    const name=folder+'/'+entry.name;
    if (entry.isDirectory()) files.push(...publicTree(name));
    else if (entry.isFile() && /\.(?:png|ico|webp|jpg|woff2?|js|html|css|txt)$/i.test(name)) files.push(name);
  }
  return files;
}
const sources=['index.html','style.css','script.js','table-room.js','engine.js','ai.js','ai-worker.js','languages.js',
  'config.js','manifest.json','firebase-rooms.js','refresh.js',...publicTree('assets'),...publicTree('offline')].sort();
const hash=createHash('sha256');
for (const f of [...sources,'sw.js']) hash.update(f).update('\0').update(readFileSync(path.join(root,f))).update('\0');
const id=hash.digest('hex').slice(0,16);
writeFileSync(path.join(root,'release.js'),'globalThis.DAMANE_RELEASE = '+JSON.stringify({id,files:[...sources,'release.js']},null,2)+';\n');
writeFileSync(path.join(root,'release.json'),JSON.stringify({app:'Yarya Damane',id})+'\n');
console.log('Yarya Damane '+id+' · '+(sources.length+1)+' offline files');
