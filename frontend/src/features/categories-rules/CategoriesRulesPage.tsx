import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Edit3, FolderPlus, History, Play, Plus, Power, PowerOff } from 'lucide-react';
import { ApiClientError } from '../../api/client';
import { categoriesService, rulesService } from '../../api/services/categoriesRules';
import { entitiesService } from '../../api/services/entitiesPreferences';
import { transactionsService } from '../../api/services/transactions';
import { Card, EmptyState, ErrorState, LoadingState, StatusBadge } from '../../components/ui/Primitives';
import { useNotifications } from '../../contexts/NotificationContext';
import type {
  CategoryRecord,
  CategoryTreeNode,
  DecisionEvidenceRecord,
  EntityRecord,
  EventType,
  RuleRecord,
  RuleVersionRecord,
  StandardCanonicalTransaction,
} from '../../types/api';
import { inferCategoryEventType } from '../../utils/categories';

export const CategoriesRulesPage: React.FC = () => {
  const { notify } = useNotifications();
  const [categories, setCategories] = useState<CategoryTreeNode[]>([]);
  const [rules, setRules] = useState<RuleRecord[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [conflicts, setConflicts] = useState<
    Array<{ txn: StandardCanonicalTransaction; evidence: DecisionEvidenceRecord }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create custom category state
  const [newCatName, setNewCatName] = useState('');
  const [newCatParentId, setNewCatParentId] = useState('');
  const [newCatScope, setNewCatScope] = useState<'EXPENSE' | 'INCOME' | 'TRANSFER' | 'BOTH'>('EXPENSE');
  const [renamingCat, setRenamingCat] = useState<{ id: string; name: string } | null>(null);

  // Create reusable rule state
  const [ruleName, setRuleName] = useState('');
  const [ruleScope, setRuleScope] = useState<'USER_SPECIFIC' | 'USER_MERCHANT'>('USER_SPECIFIC');
  const [rulePriority, setRulePriority] = useState(100);
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [ruleEntityId, setRuleEntityId] = useState('');
  const [ruleCategoryId, setRuleCategoryId] = useState('');

  // Versions modal & Edit rule modal
  const [selectedRuleVersions, setSelectedRuleVersions] = useState<{
    rule: RuleRecord;
    versions: RuleVersionRecord[];
  } | null>(null);
  const [editingRule, setEditingRule] = useState<{
    id: string;
    name: string;
    priority: number;
    targetCategoryId: string;
    keyword: string;
    changeNote: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading((prev) => (rules.length === 0 ? true : prev));
    setError(null);
    try {
      const [catTree, ruleList, entityList, reviewTxns] = await Promise.all([
        categoriesService.getTree(),
        rulesService.list(),
        entitiesService.list(),
        transactionsService.search({ status: 'NEEDS_REVIEW' }),
      ]);
      setCategories(catTree);
      setRules(ruleList);
      setEntities(entityList);

      const loadConflictsFromReview = async () => {
        const evidences = await Promise.all(
          reviewTxns.slice(0, 20).map((t) =>
            transactionsService.getEvidence(t.id, 'CATEGORY_CLASSIFICATION').catch(() => []),
          ),
        );
        const items: Array<{ txn: StandardCanonicalTransaction; evidence: DecisionEvidenceRecord }> = [];
        reviewTxns.slice(0, 20).forEach((txn, idx) => {
          const ev = evidences[idx]?.find(
            (e) =>
              e.status === 'NEEDS_REVIEW' &&
              Array.isArray((e.evidenceUsed as { conflictingRules?: unknown[] }).conflictingRules),
          );
          if (ev) items.push({ txn, evidence: ev });
        });
        setConflicts(items);
      };

      if (reviewTxns.length === 0) {
        setConflicts([]);
      } else {
        const globalConflicts = await rulesService.listConflicts?.().catch(() => null);
        if (globalConflicts) {
          setConflicts(
            globalConflicts
              .filter(
                (row): row is { transaction: StandardCanonicalTransaction; evidence: DecisionEvidenceRecord } =>
                  Boolean(
                    row.evidence &&
                      row.evidence.status === 'NEEDS_REVIEW' &&
                      Array.isArray(
                        (row.evidence.evidenceUsed as { conflictingRules?: unknown[] }).conflictingRules,
                      ),
                  ),
              )
              .map((row) => ({ txn: row.transaction, evidence: row.evidence })),
          );
        } else {
          await loadConflictsFromReview();
        }
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load categories and rules');
    } finally {
      setLoading(false);
    }
  }, [rules.length]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const categoryById = useMemo(() => {
    const map = new Map<string, CategoryRecord>();
    for (const p of categories) {
      map.set(p.id, p);
      for (const c of p.children) {
        map.set(c.id, c);
      }
    }
    return map;
  }, [categories]);

  const flatCategories = useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    for (const p of categories) {
      out.push({ id: p.id, label: p.name });
      for (const c of p.children) {
        out.push({ id: c.id, label: `${p.name} / ${c.name}` });
      }
    }
    return out;
  }, [categories]);

  const catLabelMap = useMemo(
    () => new Map(flatCategories.map((c) => [c.id, c.label])),
    [flatCategories],
  );

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setError(null);
    try {
      const applicableEventTypes: EventType[] =
        newCatScope === 'BOTH'
          ? ['EXPENSE', 'INCOME', 'REIMBURSEMENT']
          : newCatScope === 'INCOME'
            ? ['INCOME', 'REIMBURSEMENT']
            : newCatScope === 'TRANSFER'
              ? ['INTERNAL_TRANSFER', 'CREDIT_CARD_SETTLEMENT']
              : ['EXPENSE'];
      await categoriesService.create({
        name: newCatName.trim(),
        parentId: newCatParentId || null,
        applicableEventTypes,
      });
      notify({
        type: 'success',
        title: 'Category created',
        message: `Added category "${newCatName.trim()}".`,
      });
      setNewCatName('');
      setNotice('Custom category created.');
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Category creation failed';
      setError(msg);
      notify({ type: 'error', title: 'Category creation failed', message: msg });
    }
  };

  const handleRenameCategory = async (cat: CategoryRecord) => {
    if (!renamingCat || !renamingCat.name.trim()) return;
    setError(null);
    try {
      await categoriesService.update(cat.id, { name: renamingCat.name.trim() });
      notify({
        type: 'success',
        title: 'Category renamed',
        message: `Renamed "${cat.name}" to "${renamingCat.name.trim()}".`,
      });
      setRenamingCat(null);
      setNotice('Custom category renamed.');
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Rename failed';
      setError(msg);
      notify({ type: 'error', title: 'Rename failed', message: msg });
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || !ruleCategoryId) return;
    setError(null);
    try {
      const inferredEventType = inferCategoryEventType(categoryById.get(ruleCategoryId));
      await rulesService.create({
        name: ruleName.trim(),
        scope: ruleScope,
        priority: Number(rulePriority),
        conditions: {
          ...(ruleScope === 'USER_MERCHANT' && ruleEntityId ? { entityId: ruleEntityId } : {}),
          ...(ruleKeyword.trim() ? { descriptionIncludes: [ruleKeyword.trim()] } : {}),
        },
        targetCategoryId: ruleCategoryId,
        ...(inferredEventType ? { targetEventType: inferredEventType } : {}),
      });
      notify({
        type: 'success',
        title: 'Rule created',
        message: `Created reusable rule "${ruleName.trim()}".`,
      });
      setRuleName('');
      setRuleKeyword('');
      setNotice('Reusable rule created (applies to future transactions by default).');
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Rule creation failed';
      setError(msg);
      notify({ type: 'error', title: 'Rule creation failed', message: msg });
    }
  };

  const handleToggleRule = async (rule: RuleRecord) => {
    setError(null);
    try {
      if (rule.isActive) {
        await rulesService.disable(rule.id, 'Disabled via Categories & Rules UI');
        setNotice(`Disabled rule "${rule.name}".`);
        notify({ type: 'info', title: 'Rule disabled', message: `"${rule.name}" will no longer run automatically.` });
      } else {
        await rulesService.enable(rule.id, 'Re-enabled via Categories & Rules UI');
        setNotice(`Enabled rule "${rule.name}".`);
        notify({ type: 'success', title: 'Rule enabled', message: `"${rule.name}" is active.` });
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to toggle rule';
      setError(msg);
      notify({ type: 'error', title: 'Rule update failed', message: msg });
    }
  };

  const handleSaveRuleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule || !editingRule.name.trim()) return;
    setError(null);
    try {
      const existing = rules.find((r) => r.id === editingRule.id);
      const nextConditions = { ...(existing?.conditions ?? {}) };
      if (editingRule.keyword.trim()) {
        nextConditions.descriptionIncludes = [editingRule.keyword.trim()];
      } else {
        delete nextConditions.descriptionIncludes;
      }

      const updated = await rulesService.update(editingRule.id, {
        name: editingRule.name.trim(),
        priority: Number(editingRule.priority),
        targetCategoryId: editingRule.targetCategoryId || null,
        conditions: nextConditions,
        changeNote: editingRule.changeNote.trim() || 'Updated via Categories & Rules UI',
      });
      setEditingRule(null);
      const msg = `Updated rule "${updated.name}" to version v${updated.currentVersion}.`;
      setNotice(msg);
      notify({ type: 'success', title: 'New rule version saved', message: msg });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to update rule';
      setError(msg);
      notify({ type: 'error', title: 'Rule update failed', message: msg });
    }
  };

  const handleReclassify = async (rule: RuleRecord) => {
    setError(null);
    try {
      const res = await rulesService.reclassifyHistorical(rule.id, false);
      const msg = `Historical reclassification for "${rule.name}": evaluated ${res.evaluated}, updated ${res.updated}, skipped ${res.skippedConfirmed} user-confirmed transaction(s).`;
      setNotice(msg);
      notify({ type: 'success', title: 'Reclassification complete', message: msg });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Historical reclassification failed';
      setError(msg);
      notify({ type: 'error', title: 'Reclassification failed', message: msg });
    }
  };

  const handleViewVersions = async (rule: RuleRecord) => {
    try {
      const versions = await rulesService.getVersions(rule.id);
      setSelectedRuleVersions({ rule, versions });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load rule versions');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">Categories & Rules</h1>
        <p className="mt-1 text-sm text-stone-600">
          Manage hierarchical categories, reusable user rules, version history, and rule conflicts.
        </p>
      </div>

      {/* Distinction callout */}
      <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs text-stone-700">
        <p className="font-semibold text-stone-900">Rule Priority & Exception Safety</p>
        <p className="mt-0.5 text-stone-600">
          Tier 1 (<strong className="font-semibold text-stone-800">One-time transaction corrections</strong>) always override Tier 2–5
          reusable rules. Equal-priority conflicting rules never resolve randomly—they are flagged
          as <strong className="font-semibold text-stone-800">NEEDS REVIEW</strong> below.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : (
        <>
          {/* Rule Conflicts Section */}
          {conflicts.length > 0 && (
            <Card
              title={`Rule Conflicts Detected (${conflicts.length})`}
              subtitle="Equal-priority rules proposed conflicting categories; choose an override in Transactions"
            >
              <div className="space-y-2.5 text-xs">
                {conflicts.map(({ txn, evidence }) => {
                  const list = (
                    evidence.evidenceUsed as {
                      conflictingRules: Array<{
                        ruleId: string;
                        ruleName: string;
                        targetCategoryId: string | null;
                      }>;
                    }
                  ).conflictingRules;
                  return (
                    <div
                      key={txn.id}
                      className="rounded-lg border border-rose-200 bg-rose-50/80 p-3"
                    >
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-rose-700" />
                        <span className="font-semibold text-stone-900">
                          {txn.originalDescription}
                        </span>
                        <StatusBadge status={txn.status} />
                      </div>
                      <ul className="mt-2 list-disc pl-5 text-rose-800">
                        {list.map((cr) => (
                          <li key={cr.ruleId}>
                            {cr.ruleName} →{' '}
                            {cr.targetCategoryId
                              ? catLabelMap.get(cr.targetCategoryId) ?? cr.targetCategoryId
                              : 'None'}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Hierarchical Categories */}
            <Card title="Category Hierarchy" subtitle="System & custom user categories">
              <form onSubmit={handleCreateCategory} className="mb-4 space-y-2 text-xs">
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="New expense/income category name"
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Parent category"
                    value={newCatParentId}
                    onChange={(e) => setNewCatParentId(e.target.value)}
                    className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
                  >
                    <option value="">Top-level category</option>
                    {categories.map((p) => (
                      <option key={p.id} value={p.id}>
                        Under {p.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Category event scope"
                    value={newCatScope}
                    onChange={(e) =>
                      setNewCatScope(e.target.value as 'EXPENSE' | 'INCOME' | 'TRANSFER' | 'BOTH')
                    }
                    className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
                  >
                    <option value="EXPENSE">Expense Category</option>
                    <option value="INCOME">Income Category</option>
                    <option value="TRANSFER">Transfer / Settlement</option>
                    <option value="BOTH">Expense & Income</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-[#0F5E4E] px-3 py-2 font-semibold text-white hover:bg-[#0B4A3D]"
                >
                  <FolderPlus className="h-3.5 w-3.5" /> Add Category
                </button>
              </form>

              <ul className="max-h-96 space-y-2.5 overflow-y-auto pr-1 text-xs">
                {categories.map((parent) => (
                  <li
                    key={parent.id}
                    className="rounded-lg border border-stone-200 bg-stone-50/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-stone-900">
                      {renamingCat?.id === parent.id ? (
                        <div className="flex flex-1 gap-1.5">
                          <input
                            type="text"
                            value={renamingCat.name}
                            onChange={(e) => setRenamingCat({ id: parent.id, name: e.target.value })}
                            className="flex-1 rounded border border-stone-300 bg-white px-2 py-0.5 text-xs text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRenameCategory(parent)}
                            className="rounded bg-[#0F5E4E] px-2 py-0.5 text-[10px] font-medium text-white"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <span>{parent.name}</span>
                      )}
                      <div className="flex items-center gap-1.5">
                        {parent.isCustom && (
                          <button
                            type="button"
                            aria-label={`Rename ${parent.name}`}
                            onClick={() => setRenamingCat({ id: parent.id, name: parent.name })}
                            className="text-stone-400 hover:text-[#0F5E4E]"
                          >
                            <Edit3 className="h-3 w-3" />
                          </button>
                        )}
                        <span className="text-[10px] font-medium text-stone-500">
                          {parent.isCustom ? 'Custom' : 'System'}
                        </span>
                      </div>
                    </div>
                    {parent.children.length > 0 && (
                      <ul className="mt-1.5 space-y-1 border-l border-stone-200 pl-3 text-stone-700">
                        {parent.children.map((child) => (
                          <li key={child.id} className="flex items-center justify-between gap-2">
                            {renamingCat?.id === child.id ? (
                              <div className="flex flex-1 gap-1.5">
                                <input
                                  type="text"
                                  value={renamingCat.name}
                                  onChange={(e) =>
                                    setRenamingCat({ id: child.id, name: e.target.value })
                                  }
                                  className="flex-1 rounded border border-stone-300 bg-white px-2 py-0.5 text-xs text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleRenameCategory(child)}
                                  className="rounded bg-[#0F5E4E] px-2 py-0.5 text-[10px] font-medium text-white"
                                >
                                  Save
                                </button>
                              </div>
                            ) : (
                              <span>{child.name}</span>
                            )}
                            {child.isCustom && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  aria-label={`Rename ${child.name}`}
                                  onClick={() => setRenamingCat({ id: child.id, name: child.name })}
                                  className="text-stone-400 hover:text-[#0F5E4E]"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                                <span className="text-[10px] font-medium text-[#0F5E4E]">Custom</span>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </Card>

            {/* Reusable Rules Creation & List */}
            <Card
              title="Reusable Classification Rules"
              subtitle="Versioned deterministic rules with priority tiers"
              className="lg:col-span-2"
            >
              <form
                onSubmit={handleCreateRule}
                className="mb-5 grid gap-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs sm:grid-cols-2"
              >
                <input
                  type="text"
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="Rule name (e.g., Local Kirana -> Groceries)"
                  className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                />
                <select
                  aria-label="Rule scope"
                  value={ruleScope}
                  onChange={(e) =>
                    setRuleScope(e.target.value as 'USER_SPECIFIC' | 'USER_MERCHANT')
                  }
                  className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                >
                  <option value="USER_SPECIFIC">Tier 2: User Specific Pattern</option>
                  <option value="USER_MERCHANT">Tier 3: User Merchant Rule</option>
                </select>

                {ruleScope === 'USER_MERCHANT' ? (
                  <select
                    aria-label="Target entity"
                    value={ruleEntityId}
                    onChange={(e) => setRuleEntityId(e.target.value)}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                  >
                    <option value="">Select merchant/entity...</option>
                    {entities.map((ent) => (
                      <option key={ent.id} value={ent.id}>
                        {ent.canonicalName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={ruleKeyword}
                    onChange={(e) => setRuleKeyword(e.target.value)}
                    placeholder="Description keyword (e.g., KIRANA)"
                    className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                  />
                )}

                <div className="flex gap-2">
                  <select
                    aria-label="Target category"
                    required
                    value={ruleCategoryId}
                    onChange={(e) => setRuleCategoryId(e.target.value)}
                    className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                  >
                    <option value="">Target category...</option>
                    {flatCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    aria-label="Intra-tier priority"
                    min={1}
                    max={10000}
                    value={rulePriority}
                    onChange={(e) => setRulePriority(Number(e.target.value))}
                    className="w-20 rounded-lg border border-stone-300 bg-white px-2 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                    title="Higher integer wins within the same tier"
                  />
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-3.5 py-2 font-semibold text-white hover:bg-[#0B4A3D]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Create Reusable Rule
                  </button>
                </div>
              </form>

              {rules.length === 0 ? (
                <EmptyState
                  title="No rules configured"
                  description="Create reusable rules above or promote a transaction correction."
                />
              ) : (
                <div className="space-y-2.5 text-xs">
                  {rules.map((r) => {
                    const isUserOwned = r.userId !== null;
                    return (
                      <div
                        key={r.id}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50/70 p-3 sm:flex-row sm:items-center"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-stone-900">{r.name}</span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                isUserOwned
                                  ? 'border-teal-200 bg-teal-50 text-teal-800'
                                  : 'border-stone-200 bg-white text-stone-600'
                              }`}
                            >
                              {isUserOwned ? 'User Rule' : 'System Rule'}
                            </span>
                            <span className="rounded border border-stone-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-stone-700">
                              Tier {r.priorityTier} · P{r.priority} · v{r.currentVersion}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                r.isActive
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-stone-200 bg-stone-100 text-stone-600'
                              }`}
                            >
                              {r.isActive ? 'Enabled' : 'Disabled'}
                            </span>
                          </div>
                          <p className="mt-1 text-stone-600">
                            Scope: {r.scope} →{' '}
                            {r.targetCategoryId
                              ? catLabelMap.get(r.targetCategoryId) ?? r.targetCategoryId
                              : 'No category'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleViewVersions(r)}
                            className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 font-medium text-stone-700 hover:bg-stone-50"
                          >
                            <History className="h-3 w-3" /> Versions
                          </button>
                          {isUserOwned && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRule({
                                    id: r.id,
                                    name: r.name,
                                    priority: r.priority,
                                    targetCategoryId: r.targetCategoryId ?? '',
                                    keyword: r.conditions.descriptionIncludes?.[0] ?? '',
                                    changeNote: '',
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 font-medium text-stone-700 hover:bg-stone-50"
                              >
                                <Edit3 className="h-3 w-3" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleRule(r)}
                                className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 font-medium text-stone-700 hover:bg-stone-50"
                              >
                                {r.isActive ? (
                                  <>
                                    <PowerOff className="h-3 w-3 text-amber-600" /> Disable
                                  </>
                                ) : (
                                  <>
                                    <Power className="h-3 w-3 text-emerald-700" /> Enable
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleReclassify(r)}
                                className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-1 font-medium text-[#0F5E4E] hover:bg-teal-100"
                              >
                                <Play className="h-3 w-3" /> Reclassify Unconfirmed
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {/* Rule Version History Modal */}
      {selectedRuleVersions && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="text-sm font-bold text-stone-900">
                Version History: {selectedRuleVersions.rule.name}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedRuleVersions(null)}
                className="font-medium text-stone-500 hover:text-stone-900"
              >
                Close
              </button>
            </div>
            <ul className="max-h-80 space-y-2 overflow-y-auto">
              {selectedRuleVersions.versions.map((v) => {
                const isActiveVersion =
                  v.versionNumber === selectedRuleVersions.rule.currentVersion;
                const catName = v.targetCategoryId
                  ? catLabelMap.get(v.targetCategoryId) ?? v.targetCategoryId
                  : 'None';
                return (
                  <li key={v.id} className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-[#0F5E4E]">
                        Version {v.versionNumber} · {v.scope} (Priority {v.priority})
                      </p>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          isActiveVersion
                            ? selectedRuleVersions.rule.isActive
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-stone-200 bg-white text-stone-600'
                        }`}
                      >
                        {isActiveVersion
                          ? selectedRuleVersions.rule.isActive
                            ? 'Active Version'
                            : 'Current (Disabled)'
                          : 'Historical Snapshot'}
                      </span>
                    </div>
                    <p className="mt-1 text-stone-800">Target Category: {catName}</p>
                    <p className="text-stone-500">
                      Reason: {v.changeNote ?? 'No note'} · By {v.createdBy === 'SYSTEM' ? 'SYSTEM' : 'User'}
                    </p>
                    <pre className="mt-1 overflow-x-auto rounded border border-stone-200 bg-white p-1.5 text-[11px] text-stone-700">
                      {JSON.stringify(v.conditions)}
                    </pre>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Edit Rule Modal */}
      {editingRule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveRuleEdit}
            className="w-full max-w-md space-y-3 rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="text-sm font-bold text-stone-900">Edit Rule (Creates New Version)</h3>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="font-medium text-stone-500 hover:text-stone-900"
              >
                Close
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-medium text-stone-700">Rule Name</span>
              <input
                type="text"
                required
                value={editingRule.name}
                onChange={(e) => setEditingRule({ ...editingRule, name: e.target.value })}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="font-medium text-stone-700">Target Category</span>
                <select
                  required
                  value={editingRule.targetCategoryId}
                  onChange={(e) =>
                    setEditingRule({ ...editingRule, targetCategoryId: e.target.value })
                  }
                  className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                >
                  {flatCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-stone-700">Priority</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={editingRule.priority}
                  onChange={(e) =>
                    setEditingRule({ ...editingRule, priority: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-medium text-stone-700">Description Keyword (optional)</span>
              <input
                type="text"
                value={editingRule.keyword}
                onChange={(e) => setEditingRule({ ...editingRule, keyword: e.target.value })}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-stone-700">Change Reason (Audit Note)</span>
              <input
                type="text"
                required
                placeholder="Why is this rule being updated?"
                value={editingRule.changeNote}
                onChange={(e) => setEditingRule({ ...editingRule, changeNote: e.target.value })}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-medium text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F5E4E] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0B4A3D]"
              >
                Save New Version
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
