import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { scanTrainerLibrary,publishTrainerLibrary,isLibraryChange } from '../scripts/trainer-library.mjs'
function save(version){const b=Buffer.alloc(8);b.write('GTOC');b.writeUInt32LE(version,4);return b}
test('recursive library generates deterministic encoded paths and removes sidecars and stale files',()=>{
 const root=mkdtempSync(join(tmpdir(),'trainer-library-'))
 try{
  const source=join(root,'input'),dest=join(root,'dist')
  mkdirSync(join(source,'BTN vs BB','#184'),{recursive:true});mkdirSync(dest)
  writeFileSync(join(source,'BTN vs BB','#184','As8h3d.gtoc'),save(8))
  writeFileSync(join(source,'2d4s8s.GTOC'),save(5))
  writeFileSync(join(source,'a.trainer.json'),'{}')
  writeFileSync(join(source,'flop-subset.json'),'{}')
  writeFileSync(join(dest,'old.gtoc'),save(7))
  const files=scanTrainerLibrary(source)
  assert.deepEqual(files.map(f=>f.path),['2d4s8s.GTOC','BTN%20vs%20BB/%23184/As8h3d.gtoc','a.trainer.json'])
  publishTrainerLibrary(files,dest)
  const manifest=JSON.parse(readFileSync(join(dest,'index.json'),'utf8'))
  assert.equal(manifest.files.length,3)
  assert.equal(manifest.files[1].name,'BTN vs BB · #184 · As8h3d')
  assert.ok(existsSync(join(dest,'BTN vs BB','#184','As8h3d.gtoc')))
  assert.ok(!existsSync(join(dest,'old.gtoc'))&&!existsSync(join(dest,'flop-subset.json')))
  publishTrainerLibrary([],dest)
  assert.deepEqual(JSON.parse(readFileSync(join(dest,'index.json'),'utf8')),{files:[]})
  writeFileSync(join(source,'full.gtoc'),save(4))
  assert.throws(()=>scanTrainerLibrary(source),/not a full checkpoint/)
 }finally{rmSync(root,{recursive:true,force:true})}
})
test('only library save changes are allowed during deploy',()=>{
 assert.ok(isLibraryChange('public/trainer-library/BTN BB/As8h3d.gtoc'))
 assert.ok(isLibraryChange('public/trainer-library/a.TRAINER.JSON'))
 assert.ok(!isLibraryChange('public/trainer-library/index.json'))
 assert.ok(!isLibraryChange('src/CompactTrainer.tsx'))
})
