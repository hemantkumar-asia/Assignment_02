const { randomUUID } = require('node:crypto');
const { Account, CanonicalTransaction, DecisionEvidence } = require('../models');
const { eqMoney } = require('../utils/decimal');
const { NotFoundError, ForbiddenError } = require('../utils/errors');

const EXCLUDED_FROM_SPEND_EVENTS = new Set([
  'INTERNAL_TRANSFER',
  'CREDIT_CARD_SETTLEMENT',
  'REVERSAL',
  'LOAN_RECEIVED',
  'INCOME',
  'REFUND',
  'REIMBURSEMENT',
]);

async function classifyEvent(params) {
  const { userId, canonicalTransaction: txn } = params;
  const account = await Account.findById(txn.accountId).lean();
  if (!account) throw new NotFoundError('Account', txn.accountId);
  if (account.userId !== userId) throw new ForbiddenError('Account belongs to another user');

  const desc = txn.normalizedDescription;
  const direction = txn.direction;
  const now = new Date();

  const finish = async (
    eventType,
    status,
    confidenceScore,
    requiresUserConfirmation,
    evidence,
  ) => {
    const isExcludedFromSpend = EXCLUDED_FROM_SPEND_EVENTS.has(eventType);

    if (params.persistEvidence !== false) {
      await DecisionEvidence.create({
        _id: randomUUID(),
        userId,
        canonicalTransactionId: txn.id,
        sourceTransactionId: null,
        stage: 'EVENT_CLASSIFICATION',
        decisionMade: `Event type classified as ${eventType} (${direction})`,
        status,
        evidenceUsed: evidence,
        matchingRuleId: null,
        matchingRuleVersionId: null,
        entityId: params.recognizedEntity?.id ?? txn.entityId ?? null,
        classificationResult: { eventType, direction, isExcludedFromSpend },
        confidenceScore,
        requiresUserConfirmation,
        decidedAt: now,
      });
    }

    return {
      eventType,
      direction,
      isExcludedFromSpend,
      status,
      confidenceScore,
      requiresUserConfirmation,
      evidence,
    };
  };

  // 1. Reversal
  if (
    txn.lifecycleStatus === 'REVERSED' ||
    /\b(REVERSAL|REV\s+TXN|TXN\s+REVERSAL|AUTO\s*REVERSAL|AUTOREV|CHARGEBACK|FAILED\s+TXN\s+REV(?:ERSAL)?|UPI\s+REV|IMPS\s+REV)\b/.test(
      desc,
    )
  ) {
    return finish('REVERSAL', 'MATCHED', '0.9500', false, {
      signal: 'REVERSAL_INDICATOR',
      lifecycleStatus: txn.lifecycleStatus,
      direction,
    });
  }

  // 2. Refund
  if (
    direction === 'CREDIT' &&
    /\b(REFUND|RFD|RETURN\s+CREDIT|MERCHANT\s+REFUND|CREDIT\s+VOUCHER|ORDER\s+CANCELLED)\b/.test(
      desc,
    )
  ) {
    return finish('REFUND', 'MATCHED', '0.9400', false, {
      signal: 'REFUND_KEYWORD_AND_CREDIT',
      direction,
    });
  }

  if (direction === 'CREDIT' && params.recognizedEntity?.entityType === 'MERCHANT') {
    const entityId = params.recognizedEntity.id;
    const minDate = new Date(new Date(txn.transactionDate).getTime() - 14 * 86_400_000);
    const maxDate = new Date(txn.transactionDate);
    const merchantDebits = await CanonicalTransaction.find({
      userId,
      _id: { $ne: txn.id },
      direction: 'DEBIT',
      currency: txn.currency,
      entityId,
      transactionDate: { $gte: minDate, $lte: maxDate },
    }).lean();

    const matchingMerchantDebit = merchantDebits.find((other) => eqMoney(other.amount, txn.amount));
    if (matchingMerchantDebit) {
      return finish('REFUND', 'MATCHED', '0.9400', false, {
        signal: 'MATCHING_MERCHANT_DEBIT_REFUND',
        matchedDebitTransactionId: matchingMerchantDebit._id,
        merchantEntityId: entityId,
        merchantName: params.recognizedEntity.canonicalName,
        amount: txn.amount,
      });
    }
  }

  // 3. Reimbursement
  if (direction === 'CREDIT' && /\b(REIMBURSEMENT|EXPENSE\s+CLAIM|TRAVEL\s+CLAIM)\b/.test(desc)) {
    return finish('REIMBURSEMENT', 'MATCHED', '0.9200', false, {
      signal: 'REIMBURSEMENT_KEYWORD_AND_CREDIT',
      direction,
    });
  }

  // 4. Credit-card settlement
  const userCreditCards = await Account.find({
    userId,
    accountType: 'CREDIT_CARD',
    isOwnedByUser: true,
  }).lean();
  const mentionsOwnedCardLast4 = userCreditCards.some(
    (cc) =>
      (cc.maskedNumber && desc.includes(cc.maskedNumber.toUpperCase())) ||
      desc.includes(cc.externalAccountRef.toUpperCase()),
  );
  const hasCcBillCue =
    /\b(CREDIT\s*CARD\s*(?:BILL|PAY|PAYMENT|SETTLEMENT)|CC\s*BILL|CARD\s*PAYMENT|BBPS\s*CC|AUTOPAY\s*CC)\b/.test(
      desc,
    );

  if (
    (account.accountType === 'CREDIT_CARD' && direction === 'CREDIT' && !/\bREFUND\b/.test(desc)) ||
    (direction === 'DEBIT' &&
      (account.accountType === 'BANK_SAVINGS' || account.accountType === 'BANK_CURRENT') &&
      (hasCcBillCue || (mentionsOwnedCardLast4 && /\b(BILL|PAY|CARD|SETTLE)\b/.test(desc))))
  ) {
    return finish('CREDIT_CARD_SETTLEMENT', 'MATCHED', '0.9400', false, {
      signal: 'CREDIT_CARD_SETTLEMENT',
      accountType: account.accountType,
      direction,
      hasCcBillCue,
      mentionsOwnedCardLast4,
    });
  }

  // 5. Internal transfer between owned accounts
  const transferCandidateDesc = desc
    .replace(/\bPAID\s+(?:BY|TO)\s+(?:STATE\s+BANK\s+OF\s+INDIA|[A-Z\s]+BANK)\s*\d{0,6}\b/g, ' ')
    .trim();
  const hasTransferVerb =
    /\b(TRANSFER|XFER|NEFT|IMPS|RTGS|SWEEP|SELF|OWN\s*ACCOUNT|INTERNAL|TO\s+A\/C|FROM\s+A\/C)\b/.test(
      transferCandidateDesc,
    );
  const userOtherAccounts = await Account.find({
    userId,
    _id: { $ne: account._id },
    isOwnedByUser: true,
  }).lean();
  const mentionsOtherOwnedAccount =
    hasTransferVerb &&
    userOtherAccounts.some((other) => {
      const refUpper = other.externalAccountRef.toUpperCase();
      const maskedUpper = other.maskedNumber?.toUpperCase();
      return (
        (refUpper.length >= 4 && transferCandidateDesc.includes(refUpper)) ||
        (maskedUpper && maskedUpper.length >= 4 && transferCandidateDesc.includes(maskedUpper))
      );
    });
  const hasSelfTransferCue =
    /\b(SELF\s*TRANSFER|OWN\s*ACCOUNT|INTERNAL\s*TRANSFER|TO\s*SELF|FROM\s*SELF)\b/.test(
      transferCandidateDesc,
    );

  if (mentionsOtherOwnedAccount || hasSelfTransferCue) {
    return finish('INTERNAL_TRANSFER', 'MATCHED', '0.9200', false, {
      signal: 'SAME_USER_INTERNAL_TRANSFER',
      direction,
      mentionsOtherOwnedAccount,
      hasSelfTransferCue,
    });
  }

  // 6. Cash withdrawal
  if (
    direction === 'DEBIT' &&
    (txn.paymentMethod === 'ATM' ||
      /\b(ATM\s*WDL|ATM\s*WITHDRAWAL|CASH\s*WITHDRAWAL|SELF\s*CHQ\s*CASH)\b/.test(desc))
  ) {
    return finish('CASH_WITHDRAWAL', 'MATCHED', '0.9500', false, {
      signal: 'ATM_OR_CASH_WITHDRAWAL',
      paymentMethod: txn.paymentMethod,
    });
  }

  // 7. Loan received / repayment
  if (direction === 'CREDIT' && /\b(LOAN\s*DISBURS|LOAN\s*RECEIVED|DISBURSEMENT)\b/.test(desc)) {
    return finish('LOAN_RECEIVED', 'MATCHED', '0.9300', false, {
      signal: 'LOAN_DISBURSEMENT_CREDIT',
    });
  }
  if (
    direction === 'DEBIT' &&
    (account.accountType === 'LOAN' ||
      /\b(EMI|LOAN\s*REPAY|LOAN\s*INSTALLMENT|HOME\s*LOAN|CAR\s*LOAN)\b/.test(desc))
  ) {
    return finish('LOAN_REPAYMENT', 'MATCHED', '0.9200', false, {
      signal: 'LOAN_REPAYMENT_DEBIT',
    });
  }

  // 8. Income (explicit cues only)
  if (
    direction === 'CREDIT' &&
    /\b(SALARY|PAYROLL|STIPEND|FREELANCE|CONSULTING|INVOICE\s*PAY|DIVIDEND|INTEREST\s*(?:CR|CREDIT|PAID)|INT\.?\s*PD|SB\s*INT|FD\s*INT|BONUS|PENSION|RENT\s*(?:RECEIVED|INCOME)|CASHBACK|REWARD\s*CREDIT|BUSINESS\s*INCOME)\b/.test(
      desc,
    )
  ) {
    return finish('INCOME', 'MATCHED', '0.9300', false, {
      signal: 'INCOME_KEYWORD_CREDIT',
    });
  }

  // 9. Expense
  const isPurchaseMethod = new Set(['UPI', 'CARD', 'WALLET', 'AUTO_DEBIT']);
  const hasExpenseCue =
    /\b(PURCHASE|BILL|SUBSCRIPTION|ORDER|PAID\s+TO|KIRANA|PANIPURI|CHAAT|CHAT\s*HOUSE|RESTAURANT|CAFE|PHARMACY|CLINIC|HOSPITAL|RAILWAY|IRCTC|FLIGHT|HOTEL|ELECTRICITY|BROADBAND|FIBER|RECHARGE|RENT|TUITION|PETROL|DIESEL|FUEL|PREMIUM)\b/.test(
      desc,
    );
  if (
    direction === 'DEBIT' &&
    (params.recognizedEntity?.entityType === 'MERCHANT' ||
      isPurchaseMethod.has(txn.paymentMethod) ||
      hasExpenseCue)
  ) {
    return finish('EXPENSE', 'MATCHED', '0.8800', false, {
      signal: 'DEBIT_MERCHANT_OR_PURCHASE_METHOD',
      entityType: params.recognizedEntity?.entityType ?? null,
      paymentMethod: txn.paymentMethod,
      hasExpenseCue,
    });
  }

  // 10. UNKNOWN fallback
  return finish('UNKNOWN', 'UNKNOWN', '0.3000', true, {
    signal: 'INSUFFICIENT_EVIDENCE',
    direction,
    paymentMethod: txn.paymentMethod,
    reason:
      direction === 'CREDIT'
        ? 'Incoming CREDIT lacks salary, refund, reimbursement, or internal-transfer evidence; awaiting user review'
        : 'Outgoing DEBIT lacks merchant, purchase-channel, or transfer evidence; awaiting user review',
    note: 'Do not assume every credit is income or every debit is expense',
  });
}

module.exports = {
  EXCLUDED_FROM_SPEND_EVENTS,
  classifyEvent,
};
