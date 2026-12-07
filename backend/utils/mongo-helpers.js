function toApiDoc(doc) {
  if (!doc) return null;
  if (typeof doc.toJSON === 'function') {
    return doc.toJSON();
  }
  const { _id, __v, ...rest } = doc;
  return _id !== undefined ? { id: _id, ...rest } : rest;
}

function toApiDocs(docs) {
  return Array.isArray(docs) ? docs.map(toApiDoc) : [];
}

function toSafeUser(user) {
  if (!user) return null;
  const plain = toApiDoc(user);
  const { passwordHash: _omitted, ...safe } = plain;
  return safe;
}

module.exports = { toApiDoc, toApiDocs, toSafeUser };
