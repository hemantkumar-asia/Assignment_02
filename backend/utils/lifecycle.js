const { InvalidLifecycleTransitionError } = require('./errors');

const VALID_LIFECYCLE_TRANSITIONS = {
  PENDING: ['POSTED', 'CANCELLED', 'REVERSED'],
  POSTED: ['REVERSED'],
  REVERSED: [],
  CANCELLED: [],
};

function canTransitionLifecycle(from, to) {
  if (from === to) {
    return { allowed: true, isIdempotent: true, from, to };
  }
  const allowedTargets = VALID_LIFECYCLE_TRANSITIONS[from] || [];
  return {
    allowed: allowedTargets.includes(to),
    isIdempotent: false,
    from,
    to,
  };
}

function assertLifecycleTransition(from, to, transactionId) {
  const check = canTransitionLifecycle(from, to);
  if (!check.allowed) {
    throw new InvalidLifecycleTransitionError(from, to, transactionId);
  }
  return check;
}

module.exports = {
  VALID_LIFECYCLE_TRANSITIONS,
  canTransitionLifecycle,
  assertLifecycleTransition,
};
