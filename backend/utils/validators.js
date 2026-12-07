const { z } = require('zod');

const sourceTypeEnum = z.enum([
  'BANK_CSV',
  'BANK_API',
  'UPI_EXPORT',
  'CREDIT_CARD_STATEMENT',
  'MANUAL_ENTRY',
  'JSON_FEED',
]);

const eventTypeEnum = z.enum([
  'INCOME',
  'EXPENSE',
  'INTERNAL_TRANSFER',
  'LOAN_RECEIVED',
  'LOAN_REPAYMENT',
  'REFUND',
  'REIMBURSEMENT',
  'CASH_WITHDRAWAL',
  'CREDIT_CARD_SETTLEMENT',
  'REVERSAL',
  'UNKNOWN',
]);

const createUserSchema = z.object({
  email: z.string().email().max(255),
  displayName: z.string().min(1).max(120),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
});

const setPreferenceSchema = z.object({
  value: z.record(z.unknown()),
});

const createAccountSchema = z.object({
  name: z.string().min(1).max(120),
  accountType: z.enum([
    'BANK_SAVINGS',
    'BANK_CURRENT',
    'CREDIT_CARD',
    'UPI_WALLET',
    'CASH',
    'LOAN',
    'INVESTMENT',
    'OTHER',
  ]),
  providerCode: z.string().min(1).max(64),
  externalAccountRef: z.string().min(1).max(128),
  maskedNumber: z.string().max(32).nullable().optional(),
  currency: z.string().length(3).optional(),
  isOwnedByUser: z.boolean().optional(),
});

const linkAccountsSchema = z.object({
  sourceAccountId: z.string().min(1),
  targetAccountId: z.string().min(1),
  relationshipType: z.enum([
    'UPI_LINKED_BANK',
    'CREDIT_CARD_AUTOPAY_BANK',
    'LOAN_SERVICING_BANK',
    'SWEEP_LINKED',
    'JOINT_OR_SAME_OWNER',
  ]),
});

const submitTransactionSchema = z.object({
  accountId: z.string().min(1),
  sourceType: sourceTypeEnum,
  sourceRowRef: z.string().optional(),
  description: z.string().optional(),
  narration: z.string().optional(),
  date: z.union([z.string(), z.number()]).optional(),
  timestamp: z.union([z.string(), z.number()]).optional(),
  amount: z.union([z.string(), z.number()]).nullable().optional(),
  debitAmount: z.union([z.string(), z.number()]).nullable().optional(),
  creditAmount: z.union([z.string(), z.number()]).nullable().optional(),
  direction: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
  paymentReference: z.string().nullable().optional(),
  utr: z.string().nullable().optional(),
  rrn: z.string().nullable().optional(),
  bankRef: z.string().nullable().optional(),
  providerTxnId: z.string().nullable().optional(),
  orderId: z.string().nullable().optional(),
  chequeNo: z.string().nullable().optional(),
  paymentMethod: z.string().nullable().optional(),
  reportedLifecycle: z.enum(['PENDING', 'POSTED', 'REVERSED', 'CANCELLED']).optional(),
  status: z.string().nullable().optional(),
  counterparty: z.string().nullable().optional(),
  counterpartyVpa: z.string().nullable().optional(),
  providerCode: z.string().nullable().optional(),
  rawPayload: z.record(z.unknown()).optional(),
});

const submitBatchSchema = z.object({
  sourceType: sourceTypeEnum,
  fileName: z.string().nullable().optional(),
  idempotencyKey: z.string().optional(),
  items: z.array(submitTransactionSchema).min(1),
});

const lifecycleUpdateSchema = z.object({
  newStatus: z.enum(['PENDING', 'POSTED', 'REVERSED', 'CANCELLED']),
  reason: z.string().min(1),
  referenceTransactionId: z.string().nullable().optional(),
});

const createEntitySchema = z.object({
  entityType: z.enum(['MERCHANT', 'INDIVIDUAL', 'ORGANIZATION', 'BANK', 'PAYMENT_PROVIDER']),
  canonicalName: z.string().min(1).max(160),
});

const createAliasSchema = z.object({
  aliasRaw: z.string().min(1).max(255),
  matchType: z.enum(['EXACT', 'NORMALIZED', 'VPA', 'PATTERN']),
});

const confirmEntitySchema = z.object({
  entityId: z.string().min(1),
  createAlias: z.boolean().optional(),
});

const rejectEntitySchema = z.object({
  replacementEntityId: z.string().nullable().optional(),
});

const ruleConditionsSchema = z.object({
  canonicalTransactionId: z.string().optional(),
  entityId: z.string().optional(),
  accountId: z.string().optional(),
  direction: z.enum(['DEBIT', 'CREDIT']).optional(),
  paymentMethod: z.string().optional(),
  eventType: eventTypeEnum.optional(),
  counterpartyVpa: z.string().optional(),
  descriptionIncludes: z.array(z.string()).optional(),
  descriptionRegex: z.string().optional(),
  minAmount: z.string().optional(),
  maxAmount: z.string().optional(),
  currency: z.string().optional(),
});

const correctClassificationSchema = z.object({
  mode: z.enum(['SINGLE_TRANSACTION', 'CREATE_REUSABLE_RULE']),
  categoryId: z.string().nullable().optional(),
  eventType: eventTypeEnum.optional(),
  entityId: z.string().nullable().optional(),
  ruleScope: z.enum(['USER_MERCHANT', 'USER_SPECIFIC']).optional(),
  ruleName: z.string().optional(),
  ruleConditions: ruleConditionsSchema.optional(),
  notes: z.string().optional(),
});

const bulkCorrectClassificationSchema = z.object({
  transactionIds: z.array(z.string().min(1)).min(1).max(200),
  categoryId: z.string().nullable().optional(),
  entityId: z.string().nullable().optional(),
  eventType: eventTypeEnum.optional(),
  notes: z.string().max(300).optional(),
  overrideConfirmed: z.boolean().optional(),
});

const updateTransactionDetailsSchema = z.object({
  normalizedDescription: z.string().trim().min(1).max(500).optional(),
  counterpartyRaw: z.string().trim().max(160).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const createCategorySchema = z.object({
  name: z.string().min(1).max(120),
  slug: z.string().optional(),
  parentId: z.string().nullable().optional(),
  applicableEventTypes: z.array(eventTypeEnum).optional(),
});

const updateCategorySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  isActive: z.boolean().optional(),
});

const createRuleSchema = z.object({
  name: z.string().min(1).max(160),
  scope: z.enum(['TRANSACTION_SPECIFIC', 'USER_SPECIFIC', 'USER_MERCHANT']),
  priority: z.number().int().min(1).max(10000).optional(),
  conditions: ruleConditionsSchema,
  targetEntityId: z.string().nullable().optional(),
  targetEventType: eventTypeEnum.nullable().optional(),
  targetCategoryId: z.string().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  changeNote: z.string().optional(),
});

const updateRuleSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  priority: z.number().int().min(1).max(10000).optional(),
  conditions: ruleConditionsSchema.optional(),
  targetEntityId: z.string().nullable().optional(),
  targetEventType: eventTypeEnum.nullable().optional(),
  targetCategoryId: z.string().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().optional(),
  changeNote: z.string().max(300).optional(),
});

const ruleStatusActionSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

const submitFeedbackSchema = z.object({
  canonicalTransactionId: z.string().nullable().optional(),
  actionType: z.enum([
    'CORRECT_SINGLE_TRANSACTION',
    'CREATE_REUSABLE_RULE',
    'CONFIRM_DUPLICATE_MATCH',
    'REJECT_DUPLICATE_MATCH',
    'CONFIRM_ENTITY_MATCH',
    'REJECT_ENTITY_MATCH',
    'CONFIRM_RELATIONSHIP',
    'REJECT_RELATIONSHIP',
    'RECLASSIFY_HISTORICAL',
  ]),
  previousState: z.record(z.unknown()),
  newState: z.record(z.unknown()),
  notes: z.string().optional(),
});

const resolveActionSchema = z.object({
  notes: z.string().optional(),
});

const splitRelationshipSchema = z.object({
  sourceCanonicalId: z.string().min(1),
  targetCanonicalId: z.string().min(1),
  relationshipType: z.enum([
    'INTERNAL_TRANSFER',
    'BANK_TO_UPI',
    'CREDIT_CARD_SETTLEMENT',
    'REFUND',
    'REVERSAL',
    'PARTIAL_SETTLEMENT',
    'SPLIT_PAYMENT',
  ]),
  allocatedAmount: z.string().min(1),
});

const predictCategorySchema = z.object({
  canonicalTransactionId: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  entityId: z.string().nullable().optional(),
  amount: z.string().optional(),
  direction: z.enum(['DEBIT', 'CREDIT']).optional(),
  accountId: z.string().optional(),
});

const collectiveConsentSchema = z.object({
  optedIn: z.boolean(),
  reason: z.string().max(300).optional(),
});

const generateCollectiveCandidateSchema = z.object({
  minDistinctContributors: z.number().int().min(5).max(1000).optional(),
  watermarkCutoff: z.string().datetime().optional(),
  notes: z.string().max(500).optional(),
});

const rollbackCollectiveGraphSchema = z.object({
  targetVersionId: z.string().uuid().optional(),
});

const financialProfileSegmentEnum = z.enum([
  'PERSONAL',
  'SALARIED',
  'FREELANCE',
  'BUSINESS',
  'STUDENT',
]);

const personalFinancialContextSchema = z.object({
  tracksHouseholdExpenses: z.boolean().optional(),
  tracksUtilityBills: z.boolean().optional(),
  tracksSharedSpending: z.boolean().optional(),
  householdSplitMode: z.enum(['NONE', 'FIFTY_FIFTY', 'CUSTOM_TRACKING']).optional(),
});

const salariedFinancialContextSchema = z.object({
  salaryFrequency: z.enum(['MONTHLY', 'BIWEEKLY', 'WEEKLY']).optional(),
  tracksReimbursements: z.boolean().optional(),
  hasRegularIncome: z.boolean().optional(),
});

const freelanceFinancialContextSchema = z.object({
  tracksClientPayments: z.boolean().optional(),
  tracksWorkExpenses: z.boolean().optional(),
  irregularIncomePattern: z.enum(['PROJECT_BASED', 'RETAINER', 'SEASONAL', 'MIXED']).optional(),
});

const businessFinancialContextSchema = z.object({
  tracksBusinessRevenue: z.boolean().optional(),
  tracksOperatingExpenses: z.boolean().optional(),
  tracksSoftwareSubscriptions: z.boolean().optional(),
});

const studentFinancialContextSchema = z.object({
  receivesAllowance: z.boolean().optional(),
  receivesScholarship: z.boolean().optional(),
  hasPartTimeIncome: z.boolean().optional(),
  tracksEducationExpenses: z.boolean().optional(),
  monthlyBudget: z.number().positive().max(10_000_000).nullable().optional(),
});

const financialContextSchemasBySegment = {
  PERSONAL: personalFinancialContextSchema,
  SALARIED: salariedFinancialContextSchema,
  FREELANCE: freelanceFinancialContextSchema,
  BUSINESS: businessFinancialContextSchema,
  STUDENT: studentFinancialContextSchema,
};

function parseFinancialContextForSegment(segment, raw) {
  if (raw === undefined || raw === null) return {};
  return financialContextSchemasBySegment[segment].parse(raw);
}

const categoryProfilePreferenceSchema = z
  .object({
    defaultSegment: financialProfileSegmentEnum,
    financialContext: z.record(z.unknown()).optional(),
    financialContextSkipped: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.financialContext !== undefined) {
      const schema = financialContextSchemasBySegment[val.defaultSegment];
      const parsed = schema.safeParse(val.financialContext);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ['financialContext', ...issue.path],
          });
        }
      }
    }
  });

const onboardingSchema = z
  .object({
    defaultCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO-4217 code')
      .default('INR'),
    defaultSegment: financialProfileSegmentEnum.default('PERSONAL'),
    sameAccountDateWindowDays: z.number().int().min(0).max(14).default(1),
    crossSourceDateWindowDays: z.number().int().min(0).max(14).default(2),
    skipped: z.boolean().optional(),
    financialContextSkipped: z.boolean().optional(),
    financialContext: z.record(z.unknown()).optional(),
    primaryAccount: z
      .object({
        name: z.string().trim().min(1).max(120),
        accountType: z.enum([
          'BANK_SAVINGS',
          'BANK_CURRENT',
          'CREDIT_CARD',
          'UPI_WALLET',
          'CASH',
          'LOAN',
          'INVESTMENT',
          'OTHER',
        ]),
        providerCode: z.string().trim().min(1).max(64),
        externalAccountRef: z.string().trim().min(1).max(128),
        maskedNumber: z.string().trim().max(32).nullable().optional(),
        currency: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{3}$/)
          .optional(),
      })
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (val.financialContext !== undefined) {
      const schema = financialContextSchemasBySegment[val.defaultSegment];
      const parsed = schema.safeParse(val.financialContext);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ['financialContext', ...issue.path],
          });
        }
      }
    }
  });

module.exports = {
  createUserSchema,
  loginSchema,
  setPreferenceSchema,
  createAccountSchema,
  linkAccountsSchema,
  submitTransactionSchema,
  submitBatchSchema,
  lifecycleUpdateSchema,
  createEntitySchema,
  createAliasSchema,
  confirmEntitySchema,
  rejectEntitySchema,
  ruleConditionsSchema,
  correctClassificationSchema,
  bulkCorrectClassificationSchema,
  updateTransactionDetailsSchema,
  createCategorySchema,
  updateCategorySchema,
  createRuleSchema,
  updateRuleSchema,
  ruleStatusActionSchema,
  submitFeedbackSchema,
  resolveActionSchema,
  splitRelationshipSchema,
  predictCategorySchema,
  collectiveConsentSchema,
  generateCollectiveCandidateSchema,
  rollbackCollectiveGraphSchema,
  parseFinancialContextForSegment,
  categoryProfilePreferenceSchema,
  onboardingSchema,
};
