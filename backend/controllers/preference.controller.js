const { randomUUID } = require('node:crypto');
const { Account, UserPreference } = require('../models');
const { ConflictError, ValidationError } = require('../utils/errors');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const {
  categoryProfilePreferenceSchema,
  parseFinancialContextForSegment,
} = require('../utils/validators');
const { getRequestUserId } = require('../middleware/auth.middleware');

async function listPreferences(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const prefs = await UserPreference.find({ userId }).lean();
    res.json({ success: true, data: toApiDocs(prefs) });
  } catch (err) {
    next(err);
  }
}

async function upsertPreference(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const key = String(req.params.key).trim();
    let validatedValue = req.body.value;

    if (key === 'categoryProfile') {
      const parsed = categoryProfilePreferenceSchema.safeParse(req.body.value);
      if (!parsed.success) {
        throw new ValidationError('Invalid categoryProfile preferences', {
          issues: parsed.error.issues,
        });
      }
      validatedValue = {
        defaultSegment: parsed.data.defaultSegment,
        financialContext: parseFinancialContextForSegment(
          parsed.data.defaultSegment,
          parsed.data.financialContext,
        ),
        financialContextSkipped: Boolean(parsed.data.financialContextSkipped),
      };
    }

    const now = new Date();
    const existing = await UserPreference.findOne({ userId, preferenceKey: key });
    if (existing) {
      existing.preferenceValue = validatedValue;
      existing.updatedAt = now;
      await existing.save();
      return res.json({ success: true, data: toApiDoc(existing) });
    }

    const created = await UserPreference.create({
      _id: randomUUID(),
      userId,
      preferenceKey: key,
      preferenceValue: validatedValue,
      createdAt: now,
      updatedAt: now,
    });
    return res.status(201).json({ success: true, data: toApiDoc(created) });
  } catch (err) {
    next(err);
  }
}

async function getOnboarding(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const [prefs, accountsCount] = await Promise.all([
      UserPreference.find({ userId }).lean(),
      Account.countDocuments({ userId }),
    ]);

    const byKey = new Map(prefs.map((p) => [p.preferenceKey, p.preferenceValue || {}]));
    const enginePref = byKey.get('enginePreferences') || {};
    const catProfile = byKey.get('categoryProfile') || {};
    const onboardingPref = byKey.get('onboardingProfile') || {};

    const financialContext =
      catProfile.financialContext &&
      typeof catProfile.financialContext === 'object' &&
      !Array.isArray(catProfile.financialContext)
        ? catProfile.financialContext
        : {};

    res.json({
      success: true,
      data: {
        completed: Boolean(onboardingPref.completed),
        skipped: Boolean(onboardingPref.skipped),
        accountsCount,
        profile: {
          defaultCurrency:
            typeof enginePref.defaultCurrency === 'string' ? enginePref.defaultCurrency : 'INR',
          defaultSegment:
            typeof catProfile.defaultSegment === 'string' ? catProfile.defaultSegment : 'PERSONAL',
          sameAccountDateWindowDays:
            typeof enginePref.sameAccountDateWindowDays === 'number'
              ? enginePref.sameAccountDateWindowDays
              : 1,
          crossSourceDateWindowDays:
            typeof enginePref.crossSourceDateWindowDays === 'number'
              ? enginePref.crossSourceDateWindowDays
              : 2,
          financialContext,
          financialContextSkipped: Boolean(
            catProfile.financialContextSkipped ?? onboardingPref.financialContextSkipped,
          ),
          primaryAccountId:
            typeof onboardingPref.primaryAccountId === 'string'
              ? onboardingPref.primaryAccountId
              : null,
          completedAt:
            typeof onboardingPref.completedAt === 'string' ? onboardingPref.completedAt : null,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

async function completeOnboarding(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const now = new Date();
    const contextSkipped = Boolean(req.body.financialContextSkipped || req.body.skipped);
    const sanitizedFinancialContext = contextSkipped
      ? {}
      : parseFinancialContextForSegment(req.body.defaultSegment, req.body.financialContext);

    const upsertPref = async (key, value) => {
      await UserPreference.findOneAndUpdate(
        { userId, preferenceKey: key },
        {
          $set: { preferenceValue: value, updatedAt: now },
          $setOnInsert: { _id: randomUUID(), createdAt: now },
        },
        { upsert: true, new: true },
      );
    };

    await Promise.all([
      upsertPref('enginePreferences', {
        defaultCurrency: req.body.defaultCurrency,
        sameAccountDateWindowDays: req.body.sameAccountDateWindowDays,
        crossSourceDateWindowDays: req.body.crossSourceDateWindowDays,
      }),
      upsertPref('categoryProfile', {
        defaultSegment: req.body.defaultSegment,
        financialContext: sanitizedFinancialContext,
        financialContextSkipped: contextSkipped,
      }),
    ]);

    let createdAccount = null;
    if (req.body.primaryAccount) {
      const pa = req.body.primaryAccount;
      const dupAcc = await Account.findOne({
        userId,
        providerCode: pa.providerCode,
        externalAccountRef: pa.externalAccountRef,
      }).lean();
      if (dupAcc) {
        throw new ConflictError('An account with this providerCode and externalAccountRef already exists');
      }

      const accDoc = await Account.create({
        _id: randomUUID(),
        userId,
        name: pa.name,
        accountType: pa.accountType,
        providerCode: pa.providerCode,
        externalAccountRef: pa.externalAccountRef,
        maskedNumber: pa.maskedNumber ?? null,
        currency: pa.currency || req.body.defaultCurrency || 'INR',
        isOwnedByUser: true,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      createdAccount = toApiDoc(accDoc);
    }

    const onboardingValue = {
      completed: true,
      skipped: Boolean(req.body.skipped),
      financialContextSkipped: contextSkipped,
      defaultCurrency: req.body.defaultCurrency,
      defaultSegment: req.body.defaultSegment,
      primaryAccountId: createdAccount ? createdAccount.id : null,
      completedAt: now.toISOString(),
    };
    await upsertPref('onboardingProfile', onboardingValue);

    res.status(201).json({
      success: true,
      data: {
        completed: true,
        skipped: Boolean(req.body.skipped),
        profile: {
          defaultCurrency: req.body.defaultCurrency,
          defaultSegment: req.body.defaultSegment,
          sameAccountDateWindowDays: req.body.sameAccountDateWindowDays,
          crossSourceDateWindowDays: req.body.crossSourceDateWindowDays,
          financialContext: sanitizedFinancialContext,
          financialContextSkipped: contextSkipped,
          primaryAccountId: createdAccount ? createdAccount.id : null,
          completedAt: now.toISOString(),
        },
        createdAccount,
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listPreferences,
  upsertPreference,
  getOnboarding,
  completeOnboarding,
};
