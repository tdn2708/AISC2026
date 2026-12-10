// One expensive order scan per process at a time. Identical requests share
// their result; queued tasks hold closures, not Mongo cursors or order books.
const pending = new Map();
let tail = Promise.resolve();

function runOrderReport(key, build) {
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 8) {
    throw Object.assign(new Error('Đang xử lý nhiều báo cáo đơn hàng. Vui lòng thử lại sau.'), { status: 429 });
  }
  const job = tail.then(build).finally(() => pending.delete(key));
  pending.set(key, job);
  tail = job.catch(() => {});
  return job;
}

module.exports = { runOrderReport };
