const User = require('./User.model');
const { Account, AccountRelationship, UserPreference } = require('./Account.model');
const { SourceDocument, ProcessingJob, SourceTransaction } = require('./Ingestion.model');
const {
  CanonicalTransaction,
  TransactionSourceLink,
  TransactionIdentifier,
  TransactionLifecycleHistory,
  TransactionClassification,
  TransactionRelationship,
} = require('./Transaction.model');
const { Entity, EntityAlias, EntityRelationship } = require('./Entity.model');
const { TransactionCategory, TransactionRule, RuleVersion } = require('./CategoryRule.model');
const { DecisionEvidence, UserFeedback, AuditLog } = require('./Audit.model');
const {
  KnowledgeProduct,
  MerchantProductLink,
  ProductCategoryLink,
  UserCategoryPattern,
  CollectiveContribution,
  CollectiveGraphVersion,
  CollectiveGraphNode,
  CollectiveGraphEdge,
} = require('./Intelligence.model');

module.exports = {
  User,
  Account,
  AccountRelationship,
  UserPreference,
  SourceDocument,
  ProcessingJob,
  SourceTransaction,
  CanonicalTransaction,
  TransactionSourceLink,
  TransactionIdentifier,
  TransactionLifecycleHistory,
  TransactionClassification,
  TransactionRelationship,
  Entity,
  EntityAlias,
  EntityRelationship,
  TransactionCategory,
  TransactionRule,
  RuleVersion,
  DecisionEvidence,
  UserFeedback,
  AuditLog,
  KnowledgeProduct,
  MerchantProductLink,
  ProductCategoryLink,
  UserCategoryPattern,
  CollectiveContribution,
  CollectiveGraphVersion,
  CollectiveGraphNode,
  CollectiveGraphEdge,
};
