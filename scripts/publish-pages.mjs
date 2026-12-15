// Build locally, publish only compiled assets to main:/docs. No custom CI.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, copyFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { scanTrainerLibrary, publishTrainerLibrary, isLibraryChange } from './trainer-library.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
process.chdir(root)
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
const runNpm=(...args)=>{
  // npm provides the actual CLI path, avoiding shell quoting and .cmd issues on Windows.
  if(!process.env.npm_execpath)throw Error('Run this script through npm run pages:build or npm run pages:push')
  execFileSync(process.execPath,[process.env.npm_execpath,...args],{cwd:root,stdio:'inherit'})
}
const docs=join(root,'docs'),dist=join(root,'dist'),manifestPath=join(docs,'.pages-build.json')
const mode=process.argv[2]??'build'
if(!['build','push'].includes(mode))throw Error('Expected build or push')
if(git('branch','--show-current')!=='main')throw Error('Switch to main first')
// Only explicit trainer saves may be added/removed by the deployment itself.
const changes=execFileSync('git',['status','--porcelain=v1','-z','--untracked-files=all','--no-renames'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
if(changes.some(line=>!isLibraryChange(line.slice(3))))throw Error('Commit or stash unrelated changes first; only public/trainer-library save changes may be published automatically')
const trainerFiles=scanTrainerLibrary(join(root,'public','trainer-library'))
console.log('Trainer library: '+trainerFiles.length+' compact/portable saves (public on GitHub Pages)')

const env=loadEnv('production',root,'VITE_')
let url
try{url=new URL(env.VITE_SUPABASE_URL)}catch{throw Error('Configure VITE_SUPABASE_URL in .env.local before building')}
const key=env.VITE_SUPABASE_PUBLISHABLE_KEY??''
if(url.protocol!=='https:'||url.hostname==='your-project-ref.supabase.co'||!key.startsWith('sb_publishable_')||key==='sb_publishable_your_key'||key.length<20)
  throw Error('Configure the real Supabase URL and publishable client key in .env.local (never a secret/service-role key)')
const sha=git('rev-parse','HEAD')
runNpm('test')
runNpm('run','build')
if(!existsSync(join(dist,'index.html')))throw Error('Vite did not produce dist/index.html')
publishTrainerLibrary(trainerFiles,join(dist,'trainer-library'))
writeFileSync(join(dist,'.nojekyll'),'')
const portable=p=>p.split(sep).join('/')
function list(dir){
  const found=[]
  for(const entry of readdirSync(dir,{withFileTypes:true})){
    const full=join(dir,entry.name)
    if(entry.isSymbolicLink())throw Error('Refusing to publish symbolic link '+full)
    if(entry.isDirectory())found.push(...list(full))
    else if(entry.isFile())found.push(portable(relative(dist,full)))
    else throw Error('Unsupported asset '+full)
  }
  return found
}
const generated=list(dist).sort()
function safePath(p){
  if(typeof p!=='string'||!p||p.includes('\\')||p.split('/').some(s=>!s||s==='.'||s==='..')||p==='.pages-build.json')
    throw Error('Unsafe generated asset path')
  const target=resolve(docs,p)
  if(!target.startsWith(docs+sep))throw Error('Unsafe generated asset path')
  // Refuse existing symlink components, including dangling links.
  let current=docs
  for(const part of p.split('/')){
    current=join(current,part)
    try{if(lstatSync(current).isSymbolicLink())throw Error('Refusing symlink '+current)}
    catch(e){if(e.code!=='ENOENT')throw e}
  }
  return target
}
const previous=existsSync(manifestPath)?JSON.parse(readFileSync(manifestPath,'utf8')):{files:[]}
if(!Array.isArray(previous.files))throw Error('Invalid previous Pages manifest')
const owned=new Set(previous.files.map(f=>f.path))
for(const p of owned)safePath(p)
for(const p of generated){
  const target=safePath(p)
  if(existsSync(target)&&(!owned.has(p)||!lstatSync(target).isFile()))
    throw Error('Build would overwrite an existing documentation file: '+p)
}
const hashes=generated.map(path=>({path,sha256:createHash('sha256').update(readFileSync(join(dist,path))).digest('hex')}))
for(const p of owned)if(!generated.includes(p))rmSync(safePath(p),{force:true})
for(const p of generated){
  const target=safePath(p)
  mkdirSync(dirname(target),{recursive:true})
  copyFileSync(join(dist,p),target)
}
// Fingerprint the actual build inputs, not the commit ID, so a docs-only
// publication commit does not force another rebuild.
if(mode==='push'&&changes.length)git('add','-A','--','public/trainer-library')
const inputs=git('ls-files','-s','--','src','public','scripts','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts')
writeFileSync(manifestPath,JSON.stringify({format:1,sourceHash:createHash('sha256').update(inputs).digest('hex'),files:hashes},null,2)+'\n')
console.log('Prepared '+generated.length+' static files in docs/ from '+sha.slice(0,7))
if(mode==='push'){
  git('add','-A','--','docs')
  if(git('diff','--cached','--name-only')){
    execFileSync('git',['commit','-m','Publish compiled PokerTools site'],{stdio:'inherit',cwd:root})
  }
  // Push source and compiled files together. Never force-push.
  execFileSync('git',['push','origin','main'],{stdio:'inherit',cwd:root})
}else console.log('Review and commit docs/ and any trainer save changes, then git push origin main; Pages must use main /docs.')
