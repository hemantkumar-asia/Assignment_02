const Decimal = require('decimal.js');
const { ValidationError } = require('./errors');

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

const MONEY_STRING_REGEX = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function parseMoney(value, fieldName = 'amount') {
  if (value instanceof Decimal) {
    if (!value.isFinite()) {
      throw new ValidationError(`Invalid monetary value for ${fieldName}: non-finite decimal`);
    }
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new ValidationError(`Invalid monetary value for ${fieldName}: non-finite number`);
    }
    return new Decimal(value.toString());
  }

  if (typeof value === 'string') {
    const cleaned = value
      .trim()
      .replace(/,/g, '')
      .replace(/^(?:INR|USD|EUR|GBP|AED|SGD|RS\.?|₹|\$|€|£)\s*/i, '')
      .trim();

    if (!cleaned || !MONEY_STRING_REGEX.test(cleaned)) {
      throw new ValidationError(`Invalid monetary value for ${fieldName}: "${value}"`);
    }
    return new Decimal(cleaned);
  }

  throw new ValidationError(`Unsupported monetary input type for ${fieldName}`);
}

function formatMoney(value, scale = 4) {
  return parseMoney(value).toFixed(scale);
}

function parsePositiveMoney(value, fieldName = 'amount') {
  const dec = parseMoney(value, fieldName);
  if (dec.lte(0)) {
    throw new ValidationError(`Monetary value for ${fieldName} must be strictly positive`, {
      value: dec.toFixed(4),
    });
  }
  return dec;
}

function addMoney(a, b) {
  return parseMoney(a).plus(parseMoney(b));
}

function subtractMoney(a, b) {
  return parseMoney(a).minus(parseMoney(b));
}

function absMoney(a) {
  return parseMoney(a).abs();
}

function compareMoney(a, b) {
  const cmp = parseMoney(a).comparedTo(parseMoney(b));
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

function eqMoney(a, b) {
  return compareMoney(a, b) === 0;
}

function lteMoney(a, b) {
  return compareMoney(a, b) <= 0;
}

function ltMoney(a, b) {
  return compareMoney(a, b) < 0;
}

function gteMoney(a, b) {
  return compareMoney(a, b) >= 0;
}

function sumMoney(values) {
  return values.reduce((acc, v) => acc.plus(parseMoney(v)), new Decimal(0));
}

module.exports = {
  Decimal,
  parseMoney,
  formatMoney,
  parsePositiveMoney,
  addMoney,
  subtractMoney,
  absMoney,
  compareMoney,
  eqMoney,
  lteMoney,
  ltMoney,
  gteMoney,
  sumMoney,
};
