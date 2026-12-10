// orderId is the retry key for both ledgers. Build only one batch of write models at a time.
async function upsertOrderBatch(collection, docs, importedAt) {
  const counts = { inserted: 0, modified: 0 };
  if (!docs.length) return counts;
  await collection.createIndex({ orderId: 1 }, { unique: true });
  for (let start = 0; start < docs.length; start += 500) {
    const ops = docs.slice(start, start + 500).map((doc) => ({
      updateOne: {
        filter: { orderId: doc.orderId },
        update: {
          $set: { ...Object.fromEntries(Object.entries(doc).filter(([, value]) => value != null)), importedAt },
          $setOnInsert: { collectedVia: 'import' }
        },
        upsert: true
      }
    }));
    const result = await collection.bulkWrite(ops, { ordered: false });
    counts.inserted += result.upsertedCount;
    counts.modified += result.modifiedCount;
  }
  return counts;
}

module.exports = { upsertOrderBatch };
