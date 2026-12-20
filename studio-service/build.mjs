import {build} from 'esbuild';
import {mkdir,readFile,writeFile,copyFile,readdir} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
process.chdir(dirname(fileURLToPath(import.meta.url)));
await mkdir('dist',{recursive:true});
await mkdir('dist/Bridge',{recursive:true});
for(const f of ['index.html','style.css'])await copyFile('web/'+f,'dist/'+f);
for(const f of ['call.html','call.css'])await copyFile('web/'+f,'dist/Bridge/'+f);
const bundles=new Set();
for(const name of ['client','call']){
  const out=await build({entryPoints:['web/'+name+'.js'],bundle:true,format:'iife',platform:'browser',minify:true,target:'safari17',
    legalComments:'inline',metafile:true,outfile:name==='client'?'dist/client.js':'dist/Bridge/call.js'});
  for(const key of Object.keys(out.metafile.inputs)){
    if(key.includes('node_modules/')) {
      const first=key.split('node_modules/').pop().split('/');
      bundles.add(first[0].startsWith('@')?first[0]+'/'+first[1]:first[0]);
    }
  }
}
let text='AufnahmeStudio · Drittanbieter des Medienfensters\n';
for (const name of [...bundles].sort()){
  const pkg=join('node_modules',name),info=JSON.parse(await readFile(join(pkg,'package.json'),'utf8'));
  const license=(await readdir(pkg)).find(x=>/^LICEN[CS]E(\..+)?$/i.test(basename(x)));
  if(!license)throw Error('Fehlender Lizenztext '+name);
  text+='\n\n'+name+' '+info.version+' · '+info.license+' · https://www.npmjs.com/package/'+name+'\n\n'+await readFile(join(pkg,license),'utf8');
}
for(const name of ['dist/Bridge/Lizenzen.txt','dist/Lizenzen.txt'])await writeFile(name,text);
console.log('Studio-Fenster und Gästezugang mit '+bundles.size+' Lizenztexten gebaut.');
