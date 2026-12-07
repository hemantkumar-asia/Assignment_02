export type AccountType =
  | 'BANK_SAVINGS'
  | 'BANK_CURRENT'
  | 'CREDIT_CARD'
  | 'UPI_WALLET'
  | 'CASH'
  | 'LOAN'
  | 'INVESTMENT'
  | 'OTHER';

export type AccountRelationshipType =
  | 'UPI_LINKED_BANK'
  | 'CREDIT_CARD_AUTOPAY_BANK'
  | 'LOAN_SERVICING_BANK'
  | 'SWEEP_LINKED'
  | 'JOINT_OR_SAME_OWNER';

export type SourceType =
  | 'BANK_CSV'
  | 'BANK_API'
  | 'UPI_EXPORT'
  | 'CREDIT_CARD_STATEMENT'
  | 'MANUAL_ENTRY'
  | 'JSON_FEED';

export type TransactionDirection = 'DEBIT' | 'CREDIT';

export type PaymentMethod =
  | 'UPI'
  | 'CARD'
  | 'NEFT'
  | 'IMPS'
  | 'RTGS'
  | 'ATM'
  | 'CASH'
  | 'WALLET'
  | 'AUTO_DEBIT'
  | 'BANK_TRANSFER'
  | 'OTHER'
  | 'UNKNOWN';

export type TransactionLifecycleStatus = 'PENDING' | 'POSTED' | 'REVERSED' | 'CANCELLED';

export type IdentificationDecision =
  | 'EXISTING_TRANSACTION'
  | 'POTENTIAL_DUPLICATE'
  | 'NEW_TRANSACTION'
  | 'NEEDS_MANUAL_REVIEW';

export type SourceLinkStatus = 'LINKED' | 'PENDING_REVIEW' | 'REJECTED';

export type EntityType = 'MERCHANT' | 'INDIVIDUAL' | 'ORGANIZATION' | 'BANK' | 'PAYMENT_PROVIDER';

export type AliasMatchType = 'EXACT' | 'NORMALIZED' | 'VPA' | 'PATTERN';

export type EventType =
  | 'INCOME'
  | 'EXPENSE'
  | 'INTERNAL_TRANSFER'
  | 'LOAN_RECEIVED'
  | 'LOAN_REPAYMENT'
  | 'REFUND'
  | 'REIMBURSEMENT'
  | 'CASH_WITHDRAWAL'
  | 'CREDIT_CARD_SETTLEMENT'
  | 'REVERSAL'
  | 'UNKNOWN';

export type DecisionStatus = 'VERIFIED' | 'MATCHED' | 'SUGGESTED' | 'NEEDS_REVIEW' | 'UNKNOWN';

export type DecisionStage =
  | 'IDENTIFICATION'
  | 'ENTITY_RECOGNITION'
  | 'EVENT_CLASSIFICATION'
  | 'CATEGORY_CLASSIFICATION'
  | 'RECONCILIATION'
  | 'LIFECYCLE_UPDATE';

export type TransactionRelationshipType =
  | 'INTERNAL_TRANSFER'
  | 'BANK_TO_UPI'
  | 'CREDIT_CARD_SETTLEMENT'
  | 'REFUND'
  | 'REVERSAL'
  | 'PARTIAL_SETTLEMENT'
  | 'SPLIT_PAYMENT';

export type RuleScope =
  | 'TRANSACTION_SPECIFIC'
  | 'USER_SPECIFIC'
  | 'USER_MERCHANT'
  | 'SYSTEM_MERCHANT'
  | 'SYSTEM_GENERAL';

export type ProcessingJobStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'PARTIAL_FAILURE'
  | 'FAILED';

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorPayload;
}

export interface SafeUserRecord {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponseData {
  user: SafeUserRecord;
  token: string;
}

export interface AccountRecord {
  id: string;
  userId: string;
  name: string;
  accountType: AccountType;
  providerCode: string;
  externalAccountRef: string;
  maskedNumber: string | null;
  currency: string;
  isOwnedByUser: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountRelationshipRecord {
  id: string;
  userId: string;
  sourceAccountId: string;
  targetAccountId: string;
  relationshipType: AccountRelationshipType;
  isConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StandardCanonicalTransaction {
  id: string;
  userId: string;
  accountId: string;
  primarySourceTransactionId: string | null;
  amount: string;
  currency: string;
  direction: TransactionDirection;
  transactionDate: string;
  postedDate: string;
  originalDescription: string;
  normalizedDescription: string;
  paymentReference: string | null;
  paymentMethod: PaymentMethod;
  entityId: string | null;
  eventType: EventType;
  categoryId: string | null;
  lifecycleStatus: TransactionLifecycleStatus;
  lifecycleUpdatedAt: string;
  status: DecisionStatus;
  isUserConfirmed: boolean;
  isExcludedFromSpend: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SourceTransactionRecord {
  id: string;
  userId: string;
  accountId: string;
  sourceDocumentId: string | null;
  sourceRowRef: string;
  sourceType: SourceType;
  rawDescription: string;
  normalizedDesc: string;
  rawDate: string;
  occurredAt: string;
  postedDate: string;
  amount: string;
  currency: string;
  direction: TransactionDirection;
  paymentMethod: PaymentMethod;
  reportedLifecycle: TransactionLifecycleStatus;
  paymentReference: string | null;
  counterpartyRaw: string | null;
  counterpartyVpa: string | null;
  providerCode: string | null;
  strictFingerprint: string;
  semanticFingerprint: string;
  rawPayload: Record<string, unknown>;
  createdAt: string;
}

export interface TransactionSourceLinkRecord {
  id: string;
  userId: string;
  sourceTransactionId: string;
  canonicalTransactionId: string;
  linkStatus: SourceLinkStatus;
  decision: IdentificationDecision;
  matchTier: number;
  confidenceScore: string;
  matchEvidence: Record<string, unknown>;
  resolvedByUser: boolean;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClassificationRecord {
  id: string;
  userId: string;
  canonicalTransactionId: string;
  eventType: EventType;
  categoryId: string | null;
  entityId: string | null;
  appliedRuleId: string | null;
  appliedRuleVersionId: string | null;
  status: DecisionStatus;
  confidenceScore: string;
  isUserConfirmed: boolean;
  isCurrent: boolean;
  version: number;
  reason: string;
  createdAt: string;
}

export interface TransactionRelationshipRecord {
  id: string;
  userId: string;
  sourceCanonicalId: string;
  targetCanonicalId: string;
  relationshipType: TransactionRelationshipType;
  allocatedAmount: string;
  currency: string;
  status: DecisionStatus;
  confidenceScore: string;
  evidenceSummary: Record<string, unknown>;
  isUserConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DecisionEvidenceRecord {
  id: string;
  userId: string;
  canonicalTransactionId: string | null;
  sourceTransactionId: string | null;
  stage: DecisionStage;
  decisionMade: string;
  status: DecisionStatus;
  evidenceUsed: Record<string, unknown>;
  matchingRuleId: string | null;
  matchingRuleVersionId: string | null;
  entityId: string | null;
  classificationResult: Record<string, unknown> | null;
  confidenceScore: string;
  requiresUserConfirmation: boolean;
  decidedAt: string;
}

export interface LifecycleHistoryRecord {
  id: string;
  userId: string;
  canonicalTransactionId: string;
  sourceTransactionId: string | null;
  referenceTransactionId: string | null;
  previousStatus: TransactionLifecycleStatus | null;
  newStatus: TransactionLifecycleStatus;
  reason: string;
  metadata: Record<string, unknown> | null;
  changedBy: string;
  changedAt: string;
}

export interface TransactionIdentifierRecord {
  id: string;
  userId: string;
  sourceTransactionId: string;
  canonicalTransactionId: string | null;
  idType: string;
  rawValue: string;
  normalizedValue: string;
  contextScope: string;
  createdAt: string;
}

export interface TransactionDetailsResponse {
  canonical: StandardCanonicalTransaction;
  links: TransactionSourceLinkRecord[];
  sources: SourceTransactionRecord[];
  identifiers: TransactionIdentifierRecord[];
  classifications: ClassificationRecord[];
  relationships: TransactionRelationshipRecord[];
  evidence: DecisionEvidenceRecord[];
  lifecycleHistory: LifecycleHistoryRecord[];
}

export interface PendingDuplicateItem {
  link: TransactionSourceLinkRecord;
  sourceTransaction: SourceTransactionRecord;
  candidateCanonical: StandardCanonicalTransaction;
}

export interface EntityRecord {
  id: string;
  userId: string | null;
  scopeKey: string;
  entityType: EntityType;
  canonicalName: string;
  normalizedName: string;
  defaultEventType: EventType | null;
  isSystem: boolean;
  isVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EntityAliasRecord {
  id: string;
  userId: string | null;
  scopeKey: string;
  entityId: string;
  aliasRaw: string;
  normalizedAlias: string;
  matchType: AliasMatchType;
  isUserConfirmed: boolean;
  isActive: boolean;
  confidenceScore: string;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryRecord {
  id: string;
  userId: string | null;
  scopeKey: string;
  parentId: string | null;
  slug: string;
  name: string;
  applicableEventTypes: EventType[];
  isSystem: boolean;
  isCustom: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryTreeNode extends CategoryRecord {
  children: CategoryRecord[];
}

export interface RuleConditions {
  canonicalTransactionId?: string;
  entityId?: string;
  accountId?: string;
  direction?: TransactionDirection;
  paymentMethod?: string;
  eventType?: EventType;
  counterpartyVpa?: string;
  descriptionIncludes?: string[];
  descriptionRegex?: string;
  minAmount?: string;
  maxAmount?: string;
  currency?: string;
}

export interface RuleRecord {
  id: string;
  userId: string | null;
  name: string;
  scope: RuleScope;
  priorityTier: number;
  priority: number;
  conditions: RuleConditions;
  targetEntityId: string | null;
  targetEventType: EventType | null;
  targetCategoryId: string | null;
  isUserConfirmed: boolean;
  isActive: boolean;
  currentVersion: number;
  currentVersionId: string;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RuleVersionRecord {
  id: string;
  ruleId: string;
  versionNumber: number;
  scope: RuleScope;
  priorityTier: number;
  priority: number;
  conditions: RuleConditions;
  targetEntityId: string | null;
  targetEventType: EventType | null;
  targetCategoryId: string | null;
  changeNote: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ProcessingJobRecord {
  id: string;
  userId: string;
  sourceDocumentId: string | null;
  idempotencyKey: string;
  status: ProcessingJobStatus;
  totalItems: number;
  processedItems: number;
  failedItems: number;
  errorDetails: { errors?: Array<{ index: number; sourceRowRef: string; error: string }> } | null;
  retryCount: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessedTransactionOutput {
  identification: {
    decision: IdentificationDecision;
    matchTier: number;
    confidenceScore: string;
    status: DecisionStatus;
    requiresUserConfirmation: boolean;
    isRepeatedUpload: boolean;
    matchedCanonicalId: string | null;
    sourceTransaction: SourceTransactionRecord;
    canonicalTransaction: StandardCanonicalTransaction | null;
    sourceLink: TransactionSourceLinkRecord;
    lifecycleTransition: {
      from: TransactionLifecycleStatus;
      to: TransactionLifecycleStatus;
      updated: boolean;
    } | null;
    evidence: Record<string, unknown>;
  };
  canonicalTransaction: StandardCanonicalTransaction | null;
  entityRecognition: {
    entity: EntityRecord | null;
    matchMethod: string;
    status: DecisionStatus;
    confidenceScore: string;
    requiresUserConfirmation: boolean;
  } | null;
  understanding: {
    eventType: EventType;
    direction: TransactionDirection;
    isExcludedFromSpend: boolean;
    status: DecisionStatus;
  } | null;
  categorization: {
    category: CategoryRecord | null;
    status: DecisionStatus;
    requiresUserConfirmation: boolean;
    conflictingRules: Array<{ ruleId: string; ruleName: string; targetCategoryId: string | null }>;
    dynamicPrediction?: {
      recommendationStatus?: string;
      selectedCategory?: { id: string; slug: string; name: string } | null;
      calibratedConfidence?: { score: string; band: string };
    } | null;
  } | null;
  reconciliation: TransactionRelationshipRecord[];
}

export interface BatchProcessResponse {
  job: ProcessingJobRecord;
  sourceDocument: {
    id: string;
    sourceType: SourceType;
    fileName: string | null;
    contentChecksum: string;
    recordCount: number;
    uploadedAt: string;
  };
  isDuplicateDocument: boolean;
  results: ProcessedTransactionOutput[];
  errors: Array<{ index: number; sourceRowRef: string; error: string }>;
  detectedFormat?: string;
  adapterId?: string;
  parsedCount?: number;
  skippedSummaryRows?: Array<{ sourceRowRef: string; description: string; reason: string }>;
  worksheetsProcessed?: string[];
}

export interface StatementPreviewRow {
  index: number;
  sourceRowRef: string;
  status: 'VALID' | 'ERROR';
  date: string | null;
  rawDate: string | null;
  description: string | null;
  amount: string | null;
  direction: TransactionDirection | null;
  currency: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  warnings: string[];
  error: string | null;
  mixImpact?: 'NEW_ENTRY' | 'EXISTING_MATCH' | 'DUPLICATE_RISK' | 'NEEDS_REVIEW';
  matchDecision?: IdentificationDecision;
  isRepeatedUpload?: boolean;
  matchedExisting?: {
    id: string;
    description: string;
    date: string;
    amount: string;
    accountName: string;
  } | null;
  predictedEntity?: string | null;
  predictedEventType?: EventType | null;
  predictedCategory?: string | null;
  suggestedCategory?: string | null;
  classificationStatus?: DecisionStatus | null;
  appliedRuleName?: string | null;
  reconciliationMatch?: {
    relationshipType: TransactionRelationshipType;
    pairedDescription: string;
    pairedDate: string;
    pairedAmount: string;
    status: DecisionStatus;
  } | null;
}

export interface StatementPreviewMixSummary {
  newCount: number;
  existingMatchCount: number;
  duplicateRiskCount: number;
  autoCategorizedCount: number;
  suggestedCount: number;
  needsReviewCount: number;
  reconciliationLinkCount: number;
}

export interface StatementPreviewResponse {
  fileName: string;
  fileSizeBytes: number;
  detectedFormat: string;
  adapterId: string;
  sourceType: SourceType;
  fileChecksum: string;
  worksheetsProcessed: string[];
  skippedSummaryRows: Array<{ sourceRowRef: string; description: string; reason: string }>;
  isDuplicateDocument: boolean;
  validCount: number;
  errorCount: number;
  mixSummary?: StatementPreviewMixSummary;
  previewRows: StatementPreviewRow[];
  commitItems: RawTransactionSubmitInput[];
}

export interface SourceDocumentSummary {
  id: string;
  sourceType: SourceType;
  fileName: string | null;
  contentChecksum: string;
  recordCount: number;
  uploadedAt: string;
  hasStoredFile: boolean;
  metadata?: Record<string, unknown> | null;
}

export interface BulkCorrectResponse {
  requestedCount: number;
  updatedCount: number;
  skippedCount: number;
  updatedIds: string[];
  skipped: Array<{ transactionId: string; reason: string }>;
}

export interface UserPreferenceRecord {
  id: string;
  userId: string;
  preferenceKey: string;
  preferenceValue: Record<string, unknown>;
  updatedAt: string;
}

export interface RawTransactionSubmitInput {
  accountId: string;
  sourceType: SourceType;
  sourceRowRef?: string;
  description?: string;
  date: string | number;
  amount?: string | number;
  debitAmount?: string | number;
  creditAmount?: string | number;
  direction?: TransactionDirection;
  currency?: string;
  utr?: string;
  rrn?: string;
  bankRef?: string;
  paymentMethod?: string;
  reportedLifecycle?: TransactionLifecycleStatus;
  counterparty?: string;
  counterpartyVpa?: string;
}

export type FinancialProfileSegment = 'PERSONAL' | 'SALARIED' | 'FREELANCE' | 'BUSINESS' | 'STUDENT';

export interface FinancialContextValues {
  // PERSONAL
  tracksHouseholdExpenses?: boolean;
  tracksUtilityBills?: boolean;
  tracksSharedSpending?: boolean;
  householdSplitMode?: 'NONE' | 'FIFTY_FIFTY' | 'CUSTOM_TRACKING';
  // SALARIED
  salaryFrequency?: 'MONTHLY' | 'BIWEEKLY' | 'WEEKLY';
  tracksReimbursements?: boolean;
  hasRegularIncome?: boolean;
  // FREELANCE
  tracksClientPayments?: boolean;
  tracksWorkExpenses?: boolean;
  irregularIncomePattern?: 'PROJECT_BASED' | 'RETAINER' | 'SEASONAL' | 'MIXED';
  // BUSINESS
  tracksBusinessRevenue?: boolean;
  tracksOperatingExpenses?: boolean;
  tracksSoftwareSubscriptions?: boolean;
  // STUDENT
  receivesAllowance?: boolean;
  receivesScholarship?: boolean;
  hasPartTimeIncome?: boolean;
  tracksEducationExpenses?: boolean;
  monthlyBudget?: number | null;
}

export interface OnboardingState {
  completed: boolean;
  skipped: boolean;
  accountsCount?: number;
  profile: {
    defaultCurrency: string;
    defaultSegment: FinancialProfileSegment;
    sameAccountDateWindowDays: number;
    crossSourceDateWindowDays: number;
    financialContext?: FinancialContextValues;
    financialContextSkipped?: boolean;
    primaryAccountId: string | null;
    completedAt: string | null;
  };
  createdAccount?: AccountRecord | null;
}

export interface OnboardingCompleteInput {
  defaultCurrency: string;
  defaultSegment: FinancialProfileSegment;
  sameAccountDateWindowDays: number;
  crossSourceDateWindowDays: number;
  skipped?: boolean;
  financialContextSkipped?: boolean;
  financialContext?: FinancialContextValues;
  primaryAccount?: {
    name: string;
    accountType: AccountType;
    providerCode: string;
    externalAccountRef: string;
    maskedNumber?: string | null;
    currency?: string;
  };
}
