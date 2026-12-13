/** Kiểm tra cập nhật theo lô bằng Mongo giả; không mạng, không đọc .env thật. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const crypto = require('node:crypto');
const { EJSON } = require('bson');
const { ObjectId } = require('mongodb');
const clone = value => EJSON.parse(EJSON.stringify(value));
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const at = (doc, key) => key.split('.').reduce((value, part) => value?.[part], doc);
const equal = (a, b) => EJSON.stringify(a) === EJSON.stringify(b);
const matches = (doc, filter) => Object.entries(filter).every(([key, value]) => {
  const actual = at(doc, key);
  if (value && Object.hasOwn(value, '$in')) return value.$in.some(v => equal(actual, v));
  if (value && Object.hasOwn(value, '$exists')) return (actual !== undefined) === value.$exists;
  return equal(actual, value);
});

function fixture() {
  const root = path.resolve('label-review-test');
  const files = new Map();
  const dbs = new Map();
  let raceId;
  const coll = (db, name) => {
    const key = `${db}/${name}`;
    if (!dbs.has(key)) dbs.set(key, []);
    const rows = dbs.get(key);
    const write = async (filter, update, options = {}) => {
      let row = rows.find(d => matches(d, filter));
      const found = !!row;
      if (!row && options.upsert) { row = clone(filter); rows.push(row); Object.assign(row, clone(update.$setOnInsert || {})); }
      if (!row) return { matchedCount: 0 };
      Object.assign(row, clone(update.$set || {}));
      for (const key of Object.keys(update.$unset || {})) delete row[key];
      for (const [key, value] of Object.entries(update.$inc || {})) row[key] = (row[key] || 0) + value;
      return { matchedCount: found ? 1 : 0 };
    };
    return {
      find: filter => ({ toArray: async () => clone(rows.filter(d => matches(d, filter))) }),
      findOne: async filter => clone(rows.find(d => matches(d, filter)) || null),
      countDocuments: async filter => rows.filter(d => matches(d, filter)).length,
      updateOne: write,
      updateMany: async (filter, update) => { for (const row of rows.filter(d => matches(d, filter))) await write({ _id: row._id }, update); },
      bulkWrite: async operations => {
        if (name === 'feedbacks' && raceId && operations.some(o => String(o.updateOne.filter._id) === raceId)) {
          rows.find(r => String(r._id) === raceId).rating = 1;
          raceId = null;
        }
        let matchedCount = 0;
        for (const { updateOne: o } of operations) matchedCount += (await write(o.filter, o.update, o)).matchedCount;
        return { matchedCount };
      }
    };
  };
  const source = fs.readFileSync(path.join(__dirname, '../scripts/review_real_labels.js'), 'utf8');
  const context = vm.createContext({
    __dirname: path.join(__dirname, '../scripts'),
    console: { log() {}, error() {} },
    process: { argv: ['node', 'test', `--out=${root}`], env: { MONGODB_DB: 'demo_test', MONGODB_REAL_DB: 'real_test', MONGODB_AUTH_DB: 'auth_test' } },
    require: name => {
      if (name === 'fs') return {
        readFileSync: filename => files.get(filename),
        writeFileSync: (filename, value) => files.set(filename, value),
        renameSync: (from, to) => { files.set(to, files.get(from)); files.delete(from); },
        appendFileSync: (filename, value) => files.set(filename, (files.get(filename) || '') + value)
      };
      if (name === 'dotenv') return { config() {} };
      if (name === '../services/ai_analyzer') return {};
      return require(name);
    }
  });
  vm.runInContext(source.slice(0, source.lastIndexOf('(async()=>{')) + '\nglobalThis.subject = {apply, verify, fingerprint};', context);
  const feedback = Array.from({ length: 155 }, (_, i) => ({
    _id: new ObjectId(i.toString(16).padStart(24, '0')),
    originalText: 'Nội dung kiểm thử tự viết', rating: 5, productName: 'Sản phẩm kiểm thử',
    sentiment: 'Neutral', category: 'Other', subCategory: null, rootCauses: [], labelledBy: 'rules', labelVotes: { old: true }
  }));
  const manifest = { real: 'real_test', auth: 'auth_test', demo: 'demo_test', createdAt: '2026-12-12T00:00:00Z', scopes: [{ scope: 'real-0', db: 'real_test', sha256: hash(feedback) }] };
  const decisions = feedback.map(f => ({ scope: 'real-0', id: String(f._id), fingerprint: context.subject.fingerprint(f), status: 'reviewed', issues: [], apply: true, proposal: { sentiment: 'Positive', category: 'Other', subCategory: null, rootCauses: [], rootEvidence: [], labelledBy: 'llm', labelProvenance: { provider: 'gemini', model: 'test' } } }));
  decisions[150].apply = false;
  decisions[154] = { ...decisions[154], apply: false, status: 'needs_review', issues: ['llm_disagreement'] };
  files.set(path.join(root, 'real-0-feedback.ejson'), EJSON.stringify(feedback));
  files.set(path.join(root, 'decisions.json'), JSON.stringify(decisions));
  dbs.set('real_test/feedbacks', clone(feedback));
  dbs.get('real_test/feedbacks')[152].sentiment = 'Negative';
  raceId = String(feedback[153]._id);
  const audits = [150, 151].map(i => ({ _id: `audit-${i}`, feedbackId: String(feedback[i]._id), correctSentiment: 'Negative', at: new Date(i === 150 ? '2026-12-11' : '2026-12-13') }));
  dbs.set('real_test/audit_labels', clone(audits));
  files.set(path.join(root, 'real-0-audit.ejson'), EJSON.stringify(audits));
  const client = { db: name => ({ collection: collection => coll(name, collection), listCollections: () => ({ toArray: async () => [...dbs.keys()].filter(k => k.startsWith(`${name}/`)).map(k => ({ name: k.split('/')[1] })) }) }) };
  return { manifest, decisions, files, dbs, audits, root, apply: () => context.subject.apply(client, manifest), verify: () => context.subject.verify(client, manifest) };
}

test('Áp dụng theo lô: giữ nhãn người, chặn thay đổi đồng thời, lưu lịch sử và chạy lại an toàn', async () => {
  const f = fixture();
  await f.apply();
  const rows = f.dbs.get('real_test/feedbacks');
  assert.equal(rows.filter(r => r.labelledBy === 'llm').length, 150);
  assert.equal(rows[150].sentiment, 'Neutral');
  assert.equal(rows[151].analysisReview.status, 'needs_review');
  assert.equal(rows[152].sentiment, 'Negative');
  assert.equal(rows[153].rating, 1);
  assert.equal(rows[153].analysisReview, undefined);
  assert.equal(rows[154].needsReview, true);
  assert.deepEqual(f.dbs.get('real_test/audit_labels'), f.audits);
  assert.equal(rows[0].labelVotes, undefined);
  assert.equal(rows[0].labelProvenance.provider, 'gemini');
  assert.equal(f.dbs.get('real_test/label_history').filter(h => h.state === 'applied').length, 150);
  assert.equal(f.dbs.get('real_test/meta')[0].version, 1);
  const previous = clone(rows);
  await f.apply();
  assert.deepEqual(rows, previous);
  assert.equal(f.dbs.get('real_test/label_history').length, 151);
  const summary = JSON.parse(f.files.get(path.join(f.root, 'apply-summary.json')));
  assert.equal(summary.updated, 150);
  assert.equal(summary.humanProtected, 2);
  await f.verify();
  const verified = JSON.parse(f.files.get(path.join(f.root, 'verification.json')));
  assert.equal(verified.ok, false, 'không báo hoàn tất khi còn bản ghi bị sửa đồng thời');
  assert.equal(verified.scopes[0].notRecorded, 2);
  assert.equal(verified.scopes[0].originalContentChanged, 1);
  assert.equal(verified.scopes[0].auditsUnchanged, true);
});

test('Từ chối toàn bộ trước khi ghi nếu kho, snapshot hoặc danh sách quyết định sai', async () => {
  for (const mutation of [
    f => { f.manifest.scopes[0].db = 'demo_test'; },
    f => { f.manifest.scopes[0].sha256 = 'bad'; },
    f => { f.decisions.pop(); f.files.set(path.join(f.root, 'decisions.json'), JSON.stringify(f.decisions)); }
  ]) {
    const f = fixture();
    mutation(f);
    await assert.rejects(f.apply());
    assert.equal(f.dbs.has('real_test/label_history'), false);
    assert.equal(f.dbs.has('real_test/meta'), false);
  }
});
