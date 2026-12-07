const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const accountSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    accountType: {
      type: String,
      required: true,
      enum: [
        'BANK_SAVINGS',
        'BANK_CURRENT',
        'CREDIT_CARD',
        'UPI_WALLET',
        'CASH',
        'LOAN',
        'INVESTMENT',
        'OTHER',
      ],
    },
    providerCode: { type: String, required: true, trim: true },
    externalAccountRef: { type: String, required: true, trim: true },
    maskedNumber: { type: String, default: null },
    currency: { type: String, default: 'INR', uppercase: true },
    isOwnedByUser: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
  },
  baseSchemaOptions('accounts', true),
);
accountSchema.index({ userId: 1, externalAccountRef: 1 }, { unique: true });

const accountRelationshipSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    sourceAccountId: { type: String, required: true },
    targetAccountId: { type: String, required: true },
    relationshipType: {
      type: String,
      required: true,
      enum: [
        'UPI_LINKED_BANK',
        'CREDIT_CARD_AUTOPAY_BANK',
        'LOAN_SERVICING_BANK',
        'SWEEP_LINKED',
        'JOINT_OR_SAME_OWNER',
      ],
    },
    isConfirmed: { type: Boolean, default: true },
  },
  baseSchemaOptions('account_relationships', true),
);
accountRelationshipSchema.index(
  { sourceAccountId: 1, targetAccountId: 1, relationshipType: 1 },
  { unique: true },
);

const userPreferenceSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true },
    preferenceKey: { type: String, required: true },
    preferenceValue: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  baseSchemaOptions('user_preferences', true),
);
userPreferenceSchema.index({ userId: 1, preferenceKey: 1 }, { unique: true });

module.exports = {
  Account: mongoose.model('Account', accountSchema),
  AccountRelationship: mongoose.model('AccountRelationship', accountRelationshipSchema),
  UserPreference: mongoose.model('UserPreference', userPreferenceSchema),
};
