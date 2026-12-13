/** Xóa đúng kho demo đã sao lưu; không đụng kho thật hoặc tài khoản. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
const {MongoClient}=require('mongodb');
const {EJSON}=require('bson');
const arg=name=>process.argv.find(v=>v.startsWith(`--${name}=`))?.slice(name.length+3);
const root=path.resolve(arg('backup')||'');
const target=arg('database');
const execute=process.argv.includes('--execute');

(async()=>{
  if(!arg('backup')||!target)throw new Error('require_exact_database_and_backup');
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
  const protectedNames=new Set(['admin','local','config',manifest.real,manifest.auth,...manifest.scopes.map(s=>s.db)]);
  if(target!==manifest.demo||target!==(process.env.MONGODB_DB||'customer_radar')||protectedNames.has(target)||/_auth$|^cr_.*t_/.test(target))throw new Error('protected_database');
  const client=new MongoClient(process.env.MONGODB_URI,{maxPoolSize:2,serverSelectionTimeoutMS:15000,appName:'customer-radar-retire-authorized-demo'});
  try{
    await client.connect();
    const db=client.db(target);
    const actual=await db.listCollections({}, {nameOnly:true}).toArray();
    if(actual.some(c=>['users','sessions','butler_links','billing_orders'].includes(c.name)))throw new Error('auth_data_found');
    if(actual.length!==manifest.demoSnapshot.length||actual.some(c=>!manifest.demoSnapshot.some(b=>b.collection===c.name)))throw new Error('backup_collection_mismatch');
    const active=await db.collection('live_sessions').countDocuments({status:{$in:['live','running','connecting','reconnecting']}});
    if(active)throw new Error('demo_live_session_active');
    const indexes={};
    for(const item of manifest.demoSnapshot){
      const backupFile=path.resolve(root,item.file);
      if(path.dirname(backupFile)!==root)throw new Error('unsafe_backup_path');
      const local=crypto.createHash('sha256').update(fs.readFileSync(backupFile)).digest('hex');
      if(local!==item.sha256)throw new Error('backup_checksum_mismatch');
      const digest=crypto.createHash('sha256');let count=0;
      for await(const doc of db.collection(item.collection).find({})){digest.update(`${EJSON.stringify(doc)}\n`);count++;}
      if(count!==item.count||digest.digest('hex')!==item.sha256)throw new Error('database_changed_since_backup');
      indexes[item.collection]=await db.collection(item.collection).indexes();
    }
    fs.writeFileSync(path.join(root,'demo-indexes.ejson'),EJSON.stringify(indexes));
    const result={database:target,backupVerified:true,collections:actual.length,documents:manifest.demoSnapshot.reduce((s,c)=>s+c.count,0),execute};
    if(execute){
      result.dropped=await db.dropDatabase();
      result.remainingCollections=(await db.listCollections({}, {nameOnly:true}).toArray()).length;
      result.at=new Date().toISOString();
      fs.writeFileSync(path.join(root,'demo-retirement.json'),JSON.stringify(result,null,2));
    }
    console.log(JSON.stringify(result));
  }finally{await client.close();}
})().catch(e=>{console.log(JSON.stringify({stopped:true,error:/^[a-z_]+$/.test(e.message)?e.message:e.name}));process.exitCode=1;});
