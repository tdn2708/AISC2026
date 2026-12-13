/**
 * Rà soát kho thật theo lô, có snapshot/tiếp tục/lịch sử; không sửa nguồn nhãn thành ViSoBERT.
 * node scripts/review_real_labels.js --phase=snapshot --out=D:/.../run
 * node scripts/review_real_labels.js --phase=review --out=D:/.../run
 * node scripts/review_real_labels.js --phase=crosscheck --provider=GEMINI --interval=15000 --out=D:/.../run
 * node scripts/review_real_labels.js --phase=apply --out=D:/.../run
 * node scripts/review_real_labels.js --phase=verify --out=D:/.../run
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
process.env.LABEL_TIMEOUT_MS = '45000';
// Giữ dưới 15 lượt/phút trên khóa Gemini hiện có; dùng chung lịch cho hai worker.
process.env.LLM_MIN_INTERVAL_MS = '4500';
const { MongoClient } = require('mongodb');
const { EJSON } = require('bson');
const { normalizeLabels, applyHumanLabels } = require('../services/context_compute');
const taxonomy = require('../services/taxonomy');
const { maskPII, stripHtml } = require('../services/normalizer');
const { analyzeChunkWithLLM } = require('../services/ai_analyzer');
const { signature, needsVerification, reviewDecision } = require('../services/label_review');
const arg = (key, fallback) => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3) || fallback;
const phase = arg('phase', 'snapshot');
const out = path.resolve(arg('out', path.join(__dirname, '../../.local/label-review')));
const runId = path.basename(out);
const atomic = (name, value) => { const p=path.join(out,name); fs.writeFileSync(`${p}.tmp`, JSON.stringify(value,null,2)); fs.renameSync(`${p}.tmp`,p); };
const read = name => JSON.parse(fs.readFileSync(path.join(out,name),'utf8'));
const append = (name,value) => fs.appendFileSync(path.join(out,name),`${JSON.stringify(value)}\n`);
const readLines = name => fs.existsSync(path.join(out,name)) ? fs.readFileSync(path.join(out,name),'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse) : [];
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const labelFields=['category','subCategory','sentiment','rootCauses','rootEvidence','secondaryRootEvidence','rootCandidates','failureTiming','aspects','entities','aiSummary','labelledBy','labelProvenance','needsReview','sarcasm','labelVotes','analysisReview'];
const picked = f => Object.fromEntries(labelFields.filter(k=>Object.hasOwn(f,k)).map(k=>[k,f[k]]));
const fingerprint = f => hash({text:f.originalText,rating:f.rating,productName:f.productName,labels:picked(f)});
// Không in lỗi SDK có URL chứa API key hoặc đoạn bình luận.
console.error=(...args)=>{const message=String(args[1]||'');console.log(JSON.stringify({event:'provider_error',provider:String(args[0]).match(/\[(\w+)\]/)?.[1]||null,status:message.match(/\b(400|401|403|404|429|500|503)\b/)?.[0]||null,quotaIds:[...new Set(message.match(/Generate(?:Requests|Content|Tokens)[A-Za-z0-9_-]+/g)||[])],quotaKind:message.match(/(?:tokens|requests) per (?:minute|day)/i)?.[0]||null,limits:message.match(/(?:Limit|Requested|Used):?\s*[\d,.]+/g)||[],retrySeconds:message.match(/(?:retry in|try again in)\s+([\d.]+)\s*s/i)?.[1]||null,errorKind:/JSON|Unexpected token|Unterminated/i.test(message)?'invalid_json':/Mã phản hồi|Số nhãn/.test(message)?'unaligned_results':/timed?\s*out|timeout/i.test(message)?'timeout':null}));};

async function snapshot(client) {
  if(fs.existsSync(path.join(out,'manifest.json'))) throw new Error('snapshot_exists');
  const demo=process.env.MONGODB_DB||'customer_radar';
  const real=process.env.MONGODB_REAL_DB||'customer_radar_real';
  const auth=process.env.MONGODB_AUTH_DB||`${demo}_auth`;
  const users=await client.db(auth).collection('users').find({tenantDb:{$exists:true}},{projection:{tenantDb:1}}).toArray();
  const databases=[...new Set([real,...users.map(u=>u.tenantDb).filter(n=>/^cr_t_[a-f0-9]{24}$/.test(n))])];
  if(new Set([demo,real,auth]).size!==3||databases.includes(demo)||/^(admin|local|config)$/.test(demo))throw new Error('unsafe_database_scope');
  const manifest={runId,createdAt:new Date().toISOString(),demo,real,auth,scopes:[],demoSnapshot:[]};
  for(const [i,name] of databases.entries()){
    const db=client.db(name);
    const feedback=await db.collection('feedbacks').find({}).toArray();
    const audits=await db.collection('audit_labels').find({}).toArray();
    const scope=`real-${i}`;
    fs.writeFileSync(path.join(out,`${scope}-feedback.ejson`),EJSON.stringify(feedback));
    fs.writeFileSync(path.join(out,`${scope}-audit.ejson`),EJSON.stringify(audits));
    manifest.scopes.push({scope,db:name,feedback:feedback.length,audits:audits.length,sha256:hash(feedback)});
  }
  const demoDb=client.db(demo);
  for(const c of await demoDb.listCollections({}, {nameOnly:true}).toArray()){
    const filename=`demo-${hash(c.name).slice(0,16)}.ejsonl`;
    const dest=path.join(out,filename); fs.writeFileSync(dest,'');
    let count=0;
    for await(const doc of demoDb.collection(c.name).find({})){fs.appendFileSync(dest,`${EJSON.stringify(doc)}\n`);count++;}
    manifest.demoSnapshot.push({collection:c.name,file:filename,count,sha256:crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex')});
  }
  atomic('manifest.json',manifest);
  console.log(JSON.stringify({phase,scopes:manifest.scopes.map(({scope,feedback,audits})=>({scope,feedback,audits})),demoCollections:manifest.demoSnapshot.length,demoDocuments:manifest.demoSnapshot.reduce((s,x)=>s+x.count,0)}));
}

function inputRows(manifest){
  const rows=[];
  for(const scope of manifest.scopes){
    const feedback=EJSON.parse(fs.readFileSync(path.join(out,`${scope.scope}-feedback.ejson`),'utf8'));
    const audits=EJSON.parse(fs.readFileSync(path.join(out,`${scope.scope}-audit.ejson`),'utf8'));
    const normalized=feedback.map(normalizeLabels);
    applyHumanLabels(normalized,audits);
    feedback.forEach((f,i)=>{
      const item={text:maskPII(stripHtml(f.originalText||'')).text,rating:f.rating??null,productName:f.productName,productType:f.productType||taxonomy.productTypeOf(f.productName)||f.productCategory||null};
      const effective=normalized[i];
      rows.push({scope:scope.scope,id:String(f._id),input:item,original:picked(effective),humanReviewed:effective.labelledBy==='human',fingerprint:fingerprint(f),key:hash(item)});
    });
  }
  return rows;
}

async function review(manifest){
  const rows=inputRows(manifest);
  const unique=[...new Map(rows.map(r=>[r.key,r])).values()];
  const originals=new Map();
  for(const row of rows){if(!originals.has(row.key))originals.set(row.key,[]);originals.get(row.key).push(row.original);}
  const cached=new Map(readLines('predictions.jsonl').filter(r=>r.first?.labelledBy==='llm'&&(!needsVerification(originals.get(r.key)||[],r.first)||r.second?.labelledBy==='llm')).map(r=>[r.key,r]));
  const pending=unique.filter(r=>!cached.has(r.key));
  const priority=r=>r.humanReviewed?3:r.original.category!=='Other'?0:r.original.sentiment==='Negative'?1:2;
  pending.sort((a,b)=>priority(a)-priority(b));
  const limit=Number(arg('limit','0'));
  const batchSize=Math.max(1,Math.min(20,Number(arg('batch','16'))||16));
  const concurrency=Math.max(1,Math.min(4,Number(arg('concurrency','2'))||2));
  let next=0,done=0,failures=0,stop=false;
  const work=limit?pending.slice(0,limit):pending;
  const startedAt=new Date().toISOString();
  const progress=()=>atomic('progress.json',{phase,runId,totalRows:rows.length,uniqueInputs:unique.length,pendingAtStart:pending.length,completedThisRun:done,cached:cached.size,failures,startedAt,updatedAt:new Date().toISOString()});
  progress();
  await Promise.all(Array.from({length:concurrency},async()=>{
    while(!stop&&next<work.length){
      const batch=work.slice(next,next+batchSize);next+=batch.length;
      const reviewOptions={respectProviderCooldown:true,retryTransient:true};
      const first=await analyzeChunkWithLLM(batch.map(r=>r.input),reviewOptions);
      const verify=batch.map((r,i)=>({r,i})).filter(({r,i})=>first[i]?.labelledBy==='llm'&&needsVerification(originals.get(r.key),first[i]));
      // Lượt đọc thứ hai không nhìn thấy câu trả lời của lượt đầu.
      const second=verify.length?await analyzeChunkWithLLM(verify.map(({r})=>r.input),{...reviewOptions,preferredProvider:'GROQ'}):[];
      const at=new Map(verify.map(({i},j)=>[i,second[j]]));
      batch.forEach((r,i)=>{const result={key:r.key,first:first[i],verificationRequired:at.has(i),second:at.get(i)||null};append('predictions.jsonl',result);if(first[i]?.labelledBy==='llm'&&(!result.verificationRequired||result.second?.labelledBy==='llm'))cached.set(r.key,result);else failures++;});
      done+=batch.length;progress();
      console.log(JSON.stringify({phase,done,total:work.length,failures}));
      if(failures>=30){stop=true;throw new Error('providers_unavailable_resume_later');}
    }
  }));
  finalizeReview(manifest);
}

function finalizeReview(manifest){
  const rows=inputRows(manifest);
  const unique=[...new Map(rows.map(r=>[r.key,r])).values()];
  const cached=new Map(readLines('predictions.jsonl').filter(r=>r.first?.labelledBy==='llm'&&(!r.verificationRequired||r.second?.labelledBy==='llm')).map(r=>[r.key,r]));
  const attempted=new Map(readLines('predictions.jsonl').map(p=>[p.key,p]));
  // Lượt đối chiếu độc lập lưu riêng, không tranh ghi với tiến trình rà soát chính.
  for(const cross of readLines('crosschecks.jsonl')){
    const prediction=cached.get(cross.key)||attempted.get(cross.key);
    if(prediction&&hash(prediction.first)===cross.firstHash&&cross.second?.labelledBy==='llm'){
      cached.set(cross.key,{...prediction,second:cross.second,verificationRequired:true});
    }
  }
  const decisions=rows.map(r=>{const p=cached.get(r.key)||attempted.get(r.key);return {scope:r.scope,id:r.id,key:r.key,fingerprint:r.fingerprint,humanReviewed:r.humanReviewed,...(p?reviewDecision(r.input,r.original,p.first,p.second,{humanReviewed:r.humanReviewed}):{status:'pending',issues:['not_processed'],apply:false}),firstProvenance:p?.first?.labelProvenance,secondProvenance:p?.second?.labelProvenance};});
  atomic('decisions.json',decisions);
  const counts=decisions.reduce((a,r)=>(a[r.status]=(a[r.status]||0)+1,a),{});
  atomic('review-summary.json',{runId,total:rows.length,uniqueInputs:unique.length,counts,ready:decisions.filter(d=>d.apply).length,humanProtected:rows.filter(r=>r.humanReviewed).length,issues:decisions.reduce((a,r)=>{for(const k of r.issues||[])a[k]=(a[k]||0)+1;return a;},{})});
  console.log(JSON.stringify(read('review-summary.json')));
}

/** Đối chiếu câu có L3 ngoài từ khóa bằng mô hình khác; không gửi đáp án lượt đầu. */
async function crosscheck(manifest){
  const rows=[...new Map(inputRows(manifest).map(r=>[r.key,r])).values()];
  const predictions=new Map(readLines('predictions.jsonl').filter(p=>p.first?.labelledBy==='llm').map(p=>[p.key,p]));
  const completed=new Set(readLines('crosschecks.jsonl').filter(c=>c.second?.labelledBy==='llm').map(c=>`${c.key}:${c.firstHash}`));
  const pending=rows.filter(r=>{
    const p=predictions.get(r.key);
    if(!p||completed.has(`${r.key}:${hash(p.first)}`)||p.first.labelProvenance?.provider!=='gemini')return false;
    const decision=reviewDecision(r.input,r.original,p.first,p.second,{humanReviewed:r.humanReviewed});
    return decision.issues?.includes('insufficient_grounding')&&decision.proposal?.rootCandidates?.length;
  });
  const batchSize=Math.max(1,Math.min(10,Number(arg('batch','8'))));
  const interval=Math.max(1000,Number(arg('interval','60000')));
  const provider=arg('provider','GROQ').toUpperCase();
  if(!['GEMINI','GROQ'].includes(provider))throw new Error('unsupported_review_provider');
  let done=0,failures=0,lastStart=0;
  for(let offset=0;offset<pending.length;offset+=batchSize){
    const remaining=interval-(Date.now()-lastStart);
    if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
    lastStart=Date.now();
    const batch=pending.slice(offset,offset+batchSize);
    const second=await analyzeChunkWithLLM(batch.map(r=>r.input),{onlyProvider:provider,respectProviderCooldown:true,retryTransient:true,reasoningEffort:'low',maxOutputTokens:provider==='GEMINI'?8192:3072,compactReview:true,...(provider==='GEMINI'?{geminiModel:'gemini-2.5-flash',thinkingBudget:0}:{})});
    batch.forEach((r,i)=>{append('crosschecks.jsonl',{key:r.key,firstHash:hash(predictions.get(r.key).first),second:second[i]});if(second[i]?.labelledBy!=='llm')failures++;});
    done+=batch.length;
    const progress={phase,total:pending.length,done,failures,updatedAt:new Date().toISOString()};
    atomic('crosscheck-progress.json',progress);console.log(JSON.stringify(progress));
    if(failures>=batchSize*2)throw new Error('crosscheck_provider_unavailable');
  }
}

async function apply(client,manifest){
  const decisions=read('decisions.json');
  if(decisions.some(d=>d.status==='pending'))throw new Error('review_not_complete');
  const real=process.env.MONGODB_REAL_DB||'customer_radar_real';
  const auth=process.env.MONGODB_AUTH_DB||`${process.env.MONGODB_DB||'customer_radar'}_auth`;
  if(manifest.real!==real||manifest.auth!==auth)throw new Error('database_scope_mismatch');
  const users=await client.db(auth).collection('users').find({tenantDb:{$exists:true}},{projection:{tenantDb:1}}).toArray();
  const allowed=new Set([real,...users.map(u=>u.tenantDb).filter(n=>/^cr_t_[a-f0-9]{24}$/.test(n))]);
  for(const scope of manifest.scopes){
    if(!allowed.has(scope.db)||[manifest.demo,auth,'admin','local','config'].includes(scope.db))throw new Error('protected_database');
    const snapshot=EJSON.parse(fs.readFileSync(path.join(out,`${scope.scope}-feedback.ejson`),'utf8'));
    if(hash(snapshot)!==scope.sha256)throw new Error('snapshot_checksum_mismatch');
    const group=decisions.filter(d=>d.scope===scope.scope);
    const ids=new Set(snapshot.map(f=>String(f._id)));
    if(group.length!==snapshot.length||new Set(group.map(d=>d.id)).size!==ids.size||group.some(d=>!ids.has(d.id)))throw new Error('decision_scope_mismatch');
  }
  if(decisions.some(d=>!manifest.scopes.some(s=>s.scope===d.scope)))throw new Error('decision_scope_mismatch');
  const {ObjectId}=require('mongodb');
  const stats={updated:0,reviewed:0,needsReview:0,failed:0,concurrentChanges:0,humanProtected:0};
  try {
    for(const scope of manifest.scopes){
      const db=client.db(scope.db);
      const group=decisions.filter(d=>d.scope===scope.scope);
      for(let offset=0;offset<group.length;offset+=100){
        const batch=group.slice(offset,offset+100);
        const ids=batch.map(d=>ObjectId.isValid(d.id)?new ObjectId(d.id):d.id);
        const currentRows=await db.collection('feedbacks').find({_id:{$in:ids}}).toArray();
        const currentById=new Map(currentRows.map(f=>[String(f._id),f]));
        const humanRows=await db.collection('audit_labels').find({feedbackId:{$in:[...ids,...batch.map(d=>d.id)]}}).toArray();
        const humans=new Map(humanRows.map(h=>[String(h.feedbackId),h]));
        const reviews=[],history=[],updates=[],changedIds=[];
        for(const d of batch){
          const current=currentById.get(d.id);
          if(!current||current.analysisReview?.runId===runId)continue;
          if(fingerprint(current)!==d.fingerprint){stats.concurrentChanges++;append('apply-skipped.jsonl',{scope:scope.scope,id:d.id,reason:'concurrent_change'});continue;}
          const id=current._id;
          const human=humans.get(d.id);
          const humanChanged=human&&new Date(human.at||0)>new Date(manifest.createdAt);
          const summary={runId,status:humanChanged?'needs_review':d.status,issues:humanChanged?['human_changed_during_run']:d.issues||[],humanProtected:!!human,checkedAt:new Date(),primary:d.firstProvenance||null,verification:d.secondProvenance||null};
          reviews.push({updateOne:{filter:{_id:`${runId}:${d.id}`},update:{$setOnInsert:{feedbackId:id,...summary,proposal:d.proposal||null}},upsert:true}});
          const update={analysisReview:summary};
          const willChange=d.apply&&!human;
          if(willChange){
            history.push({updateOne:{filter:{_id:`${runId}:${d.id}`},update:{$setOnInsert:{feedbackId:id,runId,before:picked(current),state:'prepared',at:new Date()}},upsert:true}});
            Object.assign(update,picked(d.proposal),{labelledBy:'llm',needsReview:false,labelUpdatedAt:new Date()});
            update.sarcasm={suspected:!!d.proposal.sarcasm,verdict:d.proposal.sarcasm?'sarcastic':'literal',by:'llm'};
            changedIds.push(id);
          }
          if(summary.status==='needs_review'||summary.status==='failed')update.needsReview=true;
          const filter={_id:id,...Object.fromEntries(['originalText','rating','productName',...labelFields].map(k=>[k,Object.hasOwn(current,k)?current[k]:{$exists:false}]))};
          updates.push({updateOne:{filter,update:{$set:update,...(willChange?{$unset:{labelVotes:''}}:{})}}});
        }
        if(reviews.length)await db.collection('analysis_reviews').bulkWrite(reviews,{ordered:false});
        if(history.length)await db.collection('label_history').bulkWrite(history,{ordered:false});
        if(updates.length){
          const written=await db.collection('feedbacks').bulkWrite(updates,{ordered:false});
          stats.concurrentChanges+=updates.length-written.matchedCount;
        }
        if(changedIds.length){
          const applied=await db.collection('feedbacks').find({_id:{$in:changedIds},'analysisReview.runId':runId},{projection:{_id:1}}).toArray();
          if(applied.length)await db.collection('label_history').updateMany({_id:{$in:applied.map(f=>`${runId}:${f._id}`)}},{$set:{state:'applied',appliedAt:new Date()}});
        }
        console.log(JSON.stringify({phase,scope:scope.scope,processed:Math.min(offset+100,group.length),total:group.length}));
      }
    }
  } finally {
    for(const s of manifest.scopes)await client.db(s.db).collection('meta').updateOne({_id:'labels'},{$inc:{version:1},$set:{updatedAt:new Date(),by:runId}},{upsert:true});
  }
  // Đếm từ dữ liệu đã ghi để tiếp tục một lượt dở vẫn báo đúng tổng số.
  for(const scope of manifest.scopes){
    const db=client.db(scope.db);
    const reviewed=await db.collection('feedbacks').find({'analysisReview.runId':runId},{projection:{analysisReview:1}}).toArray();
    stats.updated+=await db.collection('label_history').countDocuments({runId,state:'applied'});
    for(const f of reviewed){
      if(f.analysisReview.humanProtected)stats.humanProtected++;
      stats[f.analysisReview.status==='reviewed'?'reviewed':f.analysisReview.status==='failed'?'failed':'needsReview']++;
    }
  }
  atomic('apply-summary.json',stats);console.log(JSON.stringify({phase,...stats}));
}

/** Đọc lại toàn bộ sau ghi, đối chiếu nhãn, nội dung gốc và bản duyệt đã sao lưu. */
async function verify(client,manifest){
  const decisions=read('decisions.json');
  const stable=value=>{
    if(Array.isArray(value))return value.map(stable);
    if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
    return value;
  };
  const digest=value=>hash(stable(JSON.parse(EJSON.stringify(value))));
  const ordered=rows=>[...rows].sort((a,b)=>String(a._id).localeCompare(String(b._id)));
  const content=f=>Object.fromEntries(Object.entries(f).filter(([k])=>!labelFields.includes(k)&&k!=='labelUpdatedAt'));
  const coverage=rows=>{
    const eligible=rows.filter(f=>taxonomy.isApplianceProduct(f.productName,f.productType)&&f.category!=='Other'&&taxonomy.rootCausesFor(f.subCategory).length);
    return {total:rows.length,complaints:rows.filter(f=>f.category!=='Other').length,withL3:rows.filter(f=>f.rootCauses?.length).length,eligibleL3:eligible.length,missingEligibleL3:eligible.filter(f=>!f.rootCauses?.length).length};
  };
  const report={runId,checkedAt:new Date().toISOString(),demoCollections:(await client.db(manifest.demo).listCollections({}, {nameOnly:true}).toArray()).length,scopes:[]};
  for(const scope of manifest.scopes){
    const db=client.db(scope.db);
    const before=EJSON.parse(fs.readFileSync(path.join(out,`${scope.scope}-feedback.ejson`),'utf8'));
    const oldAudits=EJSON.parse(fs.readFileSync(path.join(out,`${scope.scope}-audit.ejson`),'utf8'));
    const after=await db.collection('feedbacks').find({}).toArray();
    const audits=await db.collection('audit_labels').find({}).toArray();
    const byId=new Map(after.map(f=>[String(f._id),f]));
    const oldIds=new Set(before.map(f=>String(f._id)));
    const oldEffective=before.map(normalizeLabels),newEffective=after.map(normalizeLabels);
    applyHumanLabels(oldEffective,oldAudits);applyHumanLabels(newEffective,audits);
    const humanIds=new Set(audits.map(a=>String(a.feedbackId)));
    const applied=after.filter(f=>f.analysisReview?.runId===runId);
    const proposals=decisions.filter(d=>d.scope===scope.scope&&d.apply&&!humanIds.has(d.id));
    const meta=await db.collection('meta').findOne({_id:'labels'});
    report.scopes.push({scope:scope.scope,before:coverage(oldEffective),after:coverage(newEffective),
      auditsBefore:oldAudits.length,auditsAfter:audits.length,auditsUnchanged:digest(ordered(oldAudits))===digest(ordered(audits)),
      removedRows:before.filter(f=>!byId.has(String(f._id))).length,newRows:after.filter(f=>!oldIds.has(String(f._id))).length,
      originalContentChanged:before.filter(f=>byId.has(String(f._id))&&digest(content(f))!==digest(content(byId.get(String(f._id))))).length,
      reviewRecorded:applied.length,notRecorded:before.filter(f=>byId.get(String(f._id))?.analysisReview?.runId!==runId).length,
      statuses:applied.reduce((a,f)=>(a[f.analysisReview.status]=(a[f.analysisReview.status]||0)+1,a),{}),
      proposalMismatches:proposals.filter(d=>{const f=byId.get(d.id);return !f||f.analysisReview?.runId!==runId||signature(f)!==signature(d.proposal)||f.labelledBy!=='llm'||!f.labelProvenance?.provider||!f.labelProvenance?.model;}).length,
      humanMachineLabelsChanged:before.filter(f=>humanIds.has(String(f._id))&&byId.has(String(f._id))&&signature(f)!==signature(byId.get(String(f._id)))).length,
      cacheVersionUpdated:meta?.by===runId
    });
  }
  report.ok=report.demoCollections===0&&report.scopes.every(s=>s.auditsUnchanged&&!s.removedRows&&!s.newRows&&!s.originalContentChanged&&!s.notRecorded&&!s.proposalMismatches&&!s.humanMachineLabelsChanged&&s.cacheVersionUpdated);
  atomic('verification.json',report);console.log(JSON.stringify(report));
}

(async()=>{
  fs.mkdirSync(out,{recursive:true});
  if(phase==='review')return review(read('manifest.json'));
  if(phase==='finalize')return finalizeReview(read('manifest.json'));
  if(phase==='crosscheck')return crosscheck(read('manifest.json'));
  const client=new MongoClient(process.env.MONGODB_URI,{maxPoolSize:3,serverSelectionTimeoutMS:15000,appName:'customer-radar-label-maintenance'});
  try{await client.connect();if(phase==='snapshot')await snapshot(client);else if(phase==='apply')await apply(client,read('manifest.json'));else if(phase==='verify')await verify(client,read('manifest.json'));else throw new Error('unknown_phase');}
  finally{await client.close();}
})().catch(e=>{atomic('error.json',{phase,name:e.name,message:/^[a-z_]+$/.test(e.message)?e.message:'operation_failed',at:new Date().toISOString()});console.log(JSON.stringify({phase,event:'stopped',name:e.name}));process.exitCode=1;});
