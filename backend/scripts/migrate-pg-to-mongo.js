const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { connectDB, disconnectDB } = require('../config/db');
const models = require('../models');

const TABLES = [
  'users',
  'accounts',
  'account_relationships',
  'user_preferences',
  'source_documents',
  'processing_jobs',
  'source_transactions',
  'canonical_transactions',
  'transaction_source_links',
  'transaction_identifiers',
  'transaction_lifecycle_history',
  'transaction_classifications',
  'transaction_relationships',
  'entities',
  'entity_aliases',
  'entity_relationships',
  'transaction_categories',
  'transaction_rules',
  'rule_versions',
  'decision_evidence',
  'user_feedback',
  'audit_logs',
  'knowledge_products',
  'merchant_product_links',
  'product_category_links',
  'user_category_feedback_patterns',
  'collective_contributions',
  'collective_graph_versions',
  'collective_graph_nodes',
  'collective_graph_edges',
];

function exportFromDockerPostgres() {
  const selectParts = TABLES.map(
    (t) => `'${t}', COALESCE((SELECT json_agg(t) FROM "${t}" t), '[]'::json)`,
  ).join(', ');
  const sql = `SELECT json_build_object(${selectParts});`;
  const raw = execSync(
    'docker compose exec -T postgres psql -U smartspend -d smartspend -At',
    { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(raw.trim());
}

const strOrNull = (v) => (v === null || v === undefined ? null : String(v));
const dateOrNull = (v) => (v === null || v === undefined ? null : new Date(v));

async function upsertBatch(Model, docs) {
  if (!docs || docs.length === 0) return 0;
  const ops = docs.map((doc) => ({
    updateOne: {
      filter: { _id: doc._id },
      update: { $set: doc },
      upsert: true,
    },
  }));
  await Model.bulkWrite(ops, { ordered: false });
  return docs.length;
}

async function migratePgToMongo(data) {
  // Build lookup of (rule_id, version_number) -> rule_version.id so currentVersionId populates cleanly
  const ruleVersionMap = new Map();
  for (const rv of data.rule_versions || []) {
    ruleVersionMap.set(`${rv.rule_id}:${rv.version_number}`, rv.id);
  }

  const report = [];

  const run = async (table, Model, mapper) => {
    const srcRows = Array.isArray(data[table]) ? data[table] : [];
    const mapped = srcRows.map(mapper);
    await upsertBatch(Model, mapped);
    const mongoCount = await Model.countDocuments({});
    report.push({ table, pgRows: srcRows.length, mongoTotal: mongoCount });
  };

  await run('users', models.User, (r) => ({
    _id: r.id,
    email: String(r.email).toLowerCase(),
    displayName: r.display_name,
    passwordHash: r.password_hash || '',
    isActive: r.is_active !== false,
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('accounts', models.Account, (r) => ({
    _id: r.id,
    userId: r.user_id,
    name: r.name,
    accountType: r.account_type,
    providerCode: r.provider_code,
    externalAccountRef: r.external_account_ref,
    maskedNumber: r.masked_number,
    currency: r.currency || 'INR',
    isOwnedByUser: r.is_owned_by_user !== false,
    isActive: r.is_active !== false,
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('account_relationships', models.AccountRelationship, (r) => ({
    _id: r.id,
    userId: r.user_id,
    sourceAccountId: r.source_account_id,
    targetAccountId: r.target_account_id,
    relationshipType: r.relationship_type,
    isConfirmed: Boolean(r.is_confirmed),
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('user_preferences', models.UserPreference, (r) => ({
    _id: r.id,
    userId: r.user_id,
    preferenceKey: r.preference_key,
    preferenceValue: r.preference_value || {},
    createdAt: dateOrNull(r.updated_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('source_documents', models.SourceDocument, (r) => ({
    _id: r.id,
    userId: r.user_id,
    sourceType: r.source_type,
    fileName: r.file_name,
    contentChecksum: r.content_checksum,
    recordCount: Number(r.record_count || 0),
    metadata: r.metadata || null,
    uploadedAt: dateOrNull(r.uploaded_at) || new Date(),
  }));

  await run('processing_jobs', models.ProcessingJob, (r) => ({
    _id: r.id,
    userId: r.user_id,
    sourceDocumentId: r.source_document_id,
    idempotencyKey: r.idempotency_key,
    status: r.status,
    totalItems: Number(r.total_items || 0),
    processedItems: Number(r.processed_items || 0),
    failedItems: Number(r.failed_items || 0),
    errorDetails: r.error_details || null,
    retryCount: Number(r.retry_count || 0),
    startedAt: dateOrNull(r.started_at),
    completedAt: dateOrNull(r.completed_at),
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('source_transactions', models.SourceTransaction, (r) => ({
    _id: r.id,
    userId: r.user_id,
    accountId: r.account_id,
    sourceDocumentId: r.source_document_id,
    sourceRowRef: r.source_row_ref,
    sourceType: r.source_type,
    rawDescription: r.raw_description,
    normalizedDesc: r.normalized_desc,
    rawDate: r.raw_date,
    occurredAt: dateOrNull(r.occurred_at),
    postedDate: dateOrNull(r.posted_date) || new Date(),
    amount: strOrNull(r.amount),
    currency: r.currency || 'INR',
    direction: r.direction,
    paymentMethod: r.payment_method,
    reportedLifecycle: r.reported_lifecycle || 'POSTED',
    paymentReference: r.payment_reference,
    counterpartyRaw: r.counterparty_raw,
    counterpartyVpa: r.counterparty_vpa,
    providerCode: r.provider_code,
    strictFingerprint: r.strict_fingerprint,
    semanticFingerprint: r.semantic_fingerprint,
    rawPayload: r.raw_payload || {},
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('canonical_transactions', models.CanonicalTransaction, (r) => ({
    _id: r.id,
    userId: r.user_id,
    accountId: r.account_id,
    primarySourceTransactionId: r.primary_source_transaction_id,
    entityId: r.primary_entity_id,
    categoryId: r.primary_category_id,
    transactionDate: dateOrNull(r.transaction_date) || new Date(),
    postedDate: dateOrNull(r.posted_date) || new Date(),
    amount: strOrNull(r.amount),
    currency: r.currency || 'INR',
    direction: r.direction,
    originalDescription: r.original_description,
    normalizedDescription: r.normalized_description,
    paymentReference: r.payment_reference,
    paymentMethod: r.payment_method,
    eventType: r.event_type || 'UNKNOWN',
    lifecycleStatus: r.lifecycle_status || 'POSTED',
    lifecycleUpdatedAt: dateOrNull(r.lifecycle_updated_at) || new Date(),
    status: r.status || 'UNKNOWN',
    isUserConfirmed: Boolean(r.is_user_confirmed),
    isExcludedFromSpend: Boolean(r.is_excluded_from_spend),
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('transaction_source_links', models.TransactionSourceLink, (r) => ({
    _id: r.id,
    userId: r.user_id,
    sourceTransactionId: r.source_transaction_id,
    canonicalTransactionId: r.canonical_transaction_id,
    linkStatus: r.link_status,
    decision: r.decision,
    matchTier: Number(r.match_tier || 1),
    confidenceScore: strOrNull(r.confidence_score) || '1.0000',
    matchEvidence: r.match_evidence || {},
    resolvedByUser: Boolean(r.resolved_by_user),
    resolvedAt: dateOrNull(r.resolved_at),
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('transaction_identifiers', models.TransactionIdentifier, (r) => ({
    _id: r.id,
    userId: r.user_id,
    sourceTransactionId: r.source_transaction_id,
    canonicalTransactionId: r.canonical_transaction_id,
    idType: r.id_type,
    rawValue: r.raw_value,
    normalizedValue: r.normalized_value,
    contextScope: r.context_scope,
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('transaction_lifecycle_history', models.TransactionLifecycleHistory, (r) => ({
    _id: r.id,
    userId: r.user_id,
    canonicalTransactionId: r.canonical_transaction_id,
    sourceTransactionId: r.source_transaction_id,
    referenceTransactionId: r.reference_transaction_id,
    previousStatus: r.previous_status,
    newStatus: r.new_status,
    reason: r.reason,
    metadata: r.metadata || {},
    changedBy: r.changed_by || 'SYSTEM',
    changedAt: dateOrNull(r.changed_at) || new Date(),
  }));

  await run('transaction_classifications', models.TransactionClassification, (r) => ({
    _id: r.id,
    userId: r.user_id,
    canonicalTransactionId: r.canonical_transaction_id,
    eventType: r.event_type,
    categoryId: r.category_id,
    entityId: r.entity_id,
    appliedRuleId: r.applied_rule_id,
    appliedRuleVersionId: r.applied_rule_version_id,
    status: r.status,
    confidenceScore: strOrNull(r.confidence_score) || '0.0000',
    isUserConfirmed: Boolean(r.is_user_confirmed),
    isCurrent: Boolean(r.is_current),
    version: Number(r.version || 1),
    reason: r.reason || 'Migrated classification',
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('transaction_relationships', models.TransactionRelationship, (r) => ({
    _id: r.id,
    userId: r.user_id,
    sourceCanonicalId: r.source_canonical_id,
    targetCanonicalId: r.target_canonical_id,
    relationshipType: r.relationship_type,
    allocatedAmount: strOrNull(r.allocated_amount) || '0.0000',
    currency: r.currency || 'INR',
    status: r.status,
    confidenceScore: strOrNull(r.confidence_score) || '0.0000',
    evidenceSummary: r.evidence_summary || {},
    isUserConfirmed: Boolean(r.is_user_confirmed),
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('entities', models.Entity, (r) => ({
    _id: r.id,
    userId: r.user_id,
    scopeKey: r.scope_key || 'GLOBAL',
    entityType: r.entity_type,
    canonicalName: r.canonical_name,
    normalizedName: r.normalized_name,
    defaultEventType: r.default_event_type,
    isSystem: Boolean(r.is_system),
    isVerified: Boolean(r.is_verified),
    isActive: true,
    metadata: r.metadata || {},
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('entity_aliases', models.EntityAlias, (r) => ({
    _id: r.id,
    userId: r.user_id,
    scopeKey: r.scope_key || 'GLOBAL',
    entityId: r.entity_id,
    aliasRaw: r.alias_raw,
    normalizedAlias: r.normalized_alias,
    matchType: r.match_type,
    isUserConfirmed: Boolean(r.is_user_confirmed),
    isActive: r.is_active !== false,
    confidenceScore: strOrNull(r.confidence_score) || '1.0000',
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('entity_relationships', models.EntityRelationship, (r) => ({
    _id: r.id,
    userId: r.user_id,
    scopeKey: r.scope_key || 'GLOBAL',
    parentEntityId: r.parent_entity_id,
    childEntityId: r.child_entity_id,
    relationshipType: r.relationship_type,
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('transaction_categories', models.TransactionCategory, (r) => ({
    _id: r.id,
    userId: r.user_id,
    scopeKey: r.scope_key || 'GLOBAL',
    parentId: r.parent_id,
    slug: r.slug,
    name: r.name,
    applicableEventTypes: Array.isArray(r.applicable_event_types) ? r.applicable_event_types : ['EXPENSE'],
    isSystem: Boolean(r.is_system),
    isCustom: Boolean(r.is_custom),
    isActive: r.is_active !== false,
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('transaction_rules', models.TransactionRule, (r) => ({
    _id: r.id,
    userId: r.user_id,
    name: r.name,
    scope: r.scope,
    priorityTier: Number(r.priority_tier || 5),
    priority: Number(r.priority || 100),
    conditions: r.conditions || {},
    targetEntityId: r.target_entity_id,
    targetEventType: r.target_event_type,
    targetCategoryId: r.target_category_id,
    isUserConfirmed: Boolean(r.is_user_confirmed),
    isActive: r.is_active !== false,
    currentVersion: Number(r.current_version || 1),
    currentVersionId: ruleVersionMap.get(`${r.id}:${r.current_version || 1}`) || null,
    expiresAt: dateOrNull(r.expires_at),
    createdAt: dateOrNull(r.created_at) || new Date(),
    updatedAt: dateOrNull(r.updated_at) || new Date(),
  }));

  await run('rule_versions', models.RuleVersion, (r) => ({
    _id: r.id,
    ruleId: r.rule_id,
    versionNumber: Number(r.version_number || 1),
    scope: r.scope,
    priorityTier: Number(r.priority_tier || 5),
    priority: Number(r.priority || 100),
    conditions: r.conditions || {},
    targetEntityId: r.target_entity_id,
    targetEventType: r.target_event_type,
    targetCategoryId: r.target_category_id,
    changeNote: r.change_note,
    createdBy: r.created_by || 'SYSTEM',
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('decision_evidence', models.DecisionEvidence, (r) => ({
    _id: r.id,
    userId: r.user_id,
    canonicalTransactionId: r.canonical_transaction_id,
    sourceTransactionId: r.source_transaction_id,
    stage: r.stage,
    decisionMade: r.decision_made,
    status: r.status,
    evidenceUsed: r.evidence_used || {},
    matchingRuleId: r.matching_rule_id,
    matchingRuleVersionId: r.matching_rule_version_id,
    entityId: r.entity_id,
    classificationResult: r.classification_result || null,
    confidenceScore: strOrNull(r.confidence_score),
    requiresUserConfirmation: Boolean(r.requires_user_confirmation),
    decidedAt: dateOrNull(r.decided_at) || new Date(),
  }));

  await run('user_feedback', models.UserFeedback, (r) => ({
    _id: r.id,
    userId: r.user_id,
    canonicalTransactionId: r.canonical_transaction_id,
    createdRuleId: r.created_rule_id,
    actionType: r.action_type,
    previousState: r.previous_state || {},
    newState: r.new_state || {},
    notes: r.notes,
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('audit_logs', models.AuditLog, (r) => ({
    _id: r.id,
    userId: r.user_id,
    actor: r.actor,
    action: r.action,
    targetTable: r.target_table,
    targetId: r.target_id,
    beforeState: r.before_state || null,
    afterState: r.after_state || null,
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('knowledge_products', models.KnowledgeProduct, (r) => ({
    _id: r.id,
    slug: r.slug,
    name: r.name,
    normalizedName: r.normalized_name,
    keywords: Array.isArray(r.keywords) ? r.keywords : [],
    isActive: r.is_active !== false,
    version: Number(r.version || 1),
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('merchant_product_links', models.MerchantProductLink, (r) => ({
    _id: r.id,
    entityId: r.entity_id,
    productId: r.product_id,
    strength: strOrNull(r.strength) || '0.5000',
    evidenceSource: r.evidence_source || 'MERCHANT_OFFERING',
    isActive: r.is_active !== false,
    version: Number(r.version || 1),
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('product_category_links', models.ProductCategoryLink, (r) => ({
    _id: r.id,
    productId: r.product_id,
    categoryId: r.category_id,
    strength: strOrNull(r.strength) || '0.5000',
    evidenceSource: r.evidence_source || 'SYSTEM_CATALOGUE',
    isActive: r.is_active !== false,
    version: Number(r.version || 1),
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('user_category_feedback_patterns', models.UserCategoryPattern, (r) => ({
    _id: r.id,
    userId: r.user_id,
    entityId: r.entity_id,
    patternKey: r.pattern_key,
    keywords: Array.isArray(r.keywords) ? r.keywords : [],
    categoryId: r.category_id,
    eventType: r.event_type || 'EXPENSE',
    confirmationCount: Number(r.confirmation_count || 1),
    strength: strOrNull(r.strength) || '0.4500',
    lastConfirmedAt: dateOrNull(r.last_confirmed_at) || new Date(),
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('collective_contributions', models.CollectiveContribution, (r) => ({
    _id: r.id,
    eventId: r.event_id,
    contributorKey: r.contributor_key,
    contributorKeyVersion: Number(r.contributor_key_version || 1),
    entityId: r.entity_id,
    normalizedMerchantKey: r.normalized_merchant_key,
    contextKey: r.context_key,
    productSlug: r.product_slug,
    categoryId: r.category_id,
    eventType: r.event_type,
    evidenceQuality: strOrNull(r.evidence_quality) || '1.0000',
    contributionScope: r.contribution_scope,
    isExplicitConfirmation: Boolean(r.is_explicit_confirmation),
    confirmedAt: dateOrNull(r.confirmed_at) || new Date(),
    eligibilityStatus: r.eligibility_status,
    eligibilityReason: r.eligibility_reason || '',
    dedupKey: r.dedup_key,
    supersededById: r.superseded_by_id,
    withdrawnAt: dateOrNull(r.withdrawn_at),
    withdrawalReason: r.withdrawal_reason,
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('collective_graph_versions', models.CollectiveGraphVersion, (r) => ({
    _id: r.id,
    versionNumber: Number(r.version_number || 1),
    status: r.status,
    benchmarkMetrics: r.benchmark_metrics || null,
    buildConfig: r.build_config || {},
    sourceWatermark: dateOrNull(r.source_watermark),
    previousVersionId: r.previous_version_id,
    createdAt: dateOrNull(r.created_at) || new Date(),
    publishedAt: dateOrNull(r.published_at),
  }));

  await run('collective_graph_nodes', models.CollectiveGraphNode, (r) => ({
    _id: r.id,
    versionId: r.version_id,
    nodeType: r.node_type,
    nodeKey: r.node_key,
    label: r.label,
    entityId: r.entity_id,
    categoryId: r.category_id,
    productId: r.product_id,
    isActive: r.is_active !== false,
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  await run('collective_graph_edges', models.CollectiveGraphEdge, (r) => ({
    _id: r.id,
    versionId: r.version_id,
    edgeType: r.edge_type,
    sourceNodeId: r.source_node_id,
    targetNodeId: r.target_node_id,
    observationCount: Number(r.observation_count || 0),
    distinctContributorCount: Number(r.distinct_contributor_count || 0),
    categoryShare: strOrNull(r.category_share) || '0.0000',
    evidenceQuality: strOrNull(r.evidence_quality) || '0.0000',
    firstObservedAt: dateOrNull(r.first_observed_at) || new Date(),
    lastObservedAt: dateOrNull(r.last_observed_at) || new Date(),
    isActive: r.is_active !== false,
    createdAt: dateOrNull(r.created_at) || new Date(),
  }));

  return report;
}

if (require.main === module) {
  (async () => {
    const fileArg = process.argv[2] || process.env.PG_EXPORT_FILE;
    const data = fileArg
      ? JSON.parse(fs.readFileSync(path.resolve(fileArg), 'utf8'))
      : exportFromDockerPostgres();

    await connectDB();
    const report = await migratePgToMongo(data);
    console.table(report);
    const hemant = await models.User.findOne({ email: 'hemantbgs8511@gmail.com' }).lean();
    if (hemant) {
      const [accCount, txnCount] = await Promise.all([
        models.Account.countDocuments({ userId: hemant._id }),
        models.CanonicalTransaction.countDocuments({ userId: hemant._id }),
      ]);
      console.log('Verified user hemantbgs8511@gmail.com:', {
        id: hemant._id,
        accounts: accCount,
        canonicalTransactions: txnCount,
      });
    }
    await disconnectDB();
    process.exit(0);
  })().catch(async (err) => {
    console.error('Migration failed:', err);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
}

module.exports = { migratePgToMongo };
