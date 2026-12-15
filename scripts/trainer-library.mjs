// Publish only supported trainer saves. Paths are relative to the manifest.
import { readdirSync,lstatSync,openSync,readSync,closeSync,mkdirSync,copyFileSync,writeFileSync,rmSync } from 'node:fs'
import { join,relative,sep,dirname } from 'node:path'
export const LIBRARY_PREFIX='public/trainer-library/'
export const isTrainerSave=p=>/\.(?:gtoc|trainer\.json)$/i.test(p)
export const isLibraryChange=p=>p.startsWith(LIBRARY_PREFIX)&&isTrainerSave(p)
const maxFile=100*1024*1024, maxLibrary=900*1024*1024
export function scanTrainerLibrary(root){
  const files=[]
  let bytes=0
  function walk(dir){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const path=join(dir,entry.name)
      if(entry.isSymbolicLink())throw Error('Refusing symlink in trainer library: '+path)
      if(entry.isDirectory()){walk(path);continue}
      if(!entry.isFile())throw Error('Unsupported trainer library entry: '+path)
      if(!isTrainerSave(entry.name))continue
      const size=lstatSync(path).size
      if(!size||size>maxFile)throw Error('Trainer save is empty or exceeds 100 MiB: '+path)
      if(/\.gtoc$/i.test(entry.name)){
        const header=Buffer.alloc(8),fd=openSync(path,'r')
        try{
          if(readSync(fd,header,0,8,0)!==8||header.toString('ascii',0,4)!=='GTOC'||![5,6,7,8].includes(header.readUInt32LE(4)))
            throw Error('Expected compact flop GTOC v5–v8 (not a full checkpoint): '+path)
        }finally{closeSync(fd)}
      }
      const parts=relative(root,path).split(sep)
      const filename=parts.at(-1).replace(/\.(?:gtoc|trainer\.json)$/i,'')
      const url=parts.map(encodeURIComponent).join('/')
      files.push({source:path,parts,name:[...parts.slice(0,-1),filename].join(' · '),path:url,size})
      bytes+=size
      if(bytes>maxLibrary)throw Error('Trainer library exceeds the 900 MiB deployment safety limit. Use local files or a separate host for large libraries.')
      if(files.length>10000)throw Error('Trainer library exceeds 10,000 saves')
    }
  }
  let info
  try{info=lstatSync(root)}catch(e){if(e.code!=='ENOENT')throw e;return []}
  if(!info.isDirectory()||info.isSymbolicLink())throw Error('Trainer library must be a real directory')
  walk(root)
  files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)
  return files
}
export function publishTrainerLibrary(files,destination){
  // The destination is disposable Vite build output. Remove the public copy
  // (including sidecars and any stale hand-written index) and recreate it.
  rmSync(destination,{recursive:true,force:true})
  mkdirSync(destination,{recursive:true})
  for(const file of files){
    const target=join(destination,...file.parts)
    mkdirSync(dirname(target),{recursive:true})
    copyFileSync(file.source,target)
  }
  writeFileSync(join(destination,'index.json'),JSON.stringify({files:files.map(({name,path})=>({name,path}))},null,2)+'\n')
}
