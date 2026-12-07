const { createHash } = require('node:crypto');

function sha256Hex(input) {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function computeDocumentChecksum(content) {
  const serialized = typeof content === 'string' ? content : stableStringify(content);
  return sha256Hex(serialized);
}

function computeStrictFingerprint(params) {
  return sha256Hex(
    [
      params.userId,
      params.accountId,
      params.sourceType,
      params.postedDate,
      params.amount,
      params.currency.toUpperCase(),
      params.direction,
      params.paymentReference ?? 'NO_REF',
      params.rawDescription.trim(),
      params.sourceRowRef.trim(),
    ].join('|'),
  );
}

function computeSemanticFingerprint(params) {
  return sha256Hex(
    [
      params.userId,
      params.postedDate,
      params.amount,
      params.currency.toUpperCase(),
      params.direction,
      params.normalizedDescription,
      params.counterpartyVpa ?? 'NO_VPA',
    ].join('|'),
  );
}

module.exports = {
  sha256Hex,
  stableStringify,
  computeDocumentChecksum,
  computeStrictFingerprint,
  computeSemanticFingerprint,
};
