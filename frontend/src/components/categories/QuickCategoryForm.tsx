import React, { useState } from 'react';
import { FolderPlus } from 'lucide-react';
import { ApiClientError } from '../../api/client';
import { categoriesService } from '../../api/services/categoriesRules';
import type { CategoryRecord, CategoryTreeNode, EventType } from '../../types/api';

interface QuickCategoryFormProps {
  categories: CategoryTreeNode[];
  onCreated: (created: CategoryRecord) => void | Promise<void>;
  onCancel?: () => void;
  defaultScope?: 'EXPENSE' | 'INCOME' | 'BOTH';
}

export const QuickCategoryForm: React.FC<QuickCategoryFormProps> = ({
  categories,
  onCreated,
  onCancel,
  defaultScope = 'EXPENSE',
}) => {
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [scope, setScope] = useState<'EXPENSE' | 'INCOME' | 'BOTH'>(defaultScope);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Category name is required');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const applicableEventTypes: EventType[] =
        scope === 'BOTH'
          ? ['EXPENSE', 'INCOME', 'REIMBURSEMENT']
          : scope === 'INCOME'
            ? ['INCOME', 'REIMBURSEMENT']
            : ['EXPENSE'];

      const created = await categoriesService.create({
        name: trimmed,
        parentId: parentId || null,
        applicableEventTypes,
      });
      setName('');
      setParentId('');
      await onCreated(created);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create category');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-stone-900">Create New Category</span>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-[11px] text-stone-500 hover:text-stone-900"
          >
            Cancel
          </button>
        )}
      </div>

      {error && <p className="text-[11px] text-rose-700">{error}</p>}

      <div className="grid gap-2 sm:grid-cols-2">
        <input
          type="text"
          aria-label="New category name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Street Food, Medical, Education"
          className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900 sm:col-span-2"
        />
        <select
          aria-label="New category parent"
          value={parentId}
          onChange={(e) => setParentId(e.target.value)}
          className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800"
        >
          <option value="">Top-level category</option>
          {categories.map((p) => (
            <option key={p.id} value={p.id}>
              Under {p.name}
            </option>
          ))}
        </select>
        <select
          aria-label="New category event scope"
          value={scope}
          onChange={(e) => setScope(e.target.value as 'EXPENSE' | 'INCOME' | 'BOTH')}
          className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800"
        >
          <option value="EXPENSE">Expense Category</option>
          <option value="INCOME">Income Category</option>
          <option value="BOTH">Expense & Income</option>
        </select>
      </div>

      <button
        type="button"
        disabled={submitting}
        onClick={(e) => void handleCreate(e)}
        className="inline-flex items-center gap-1.5 rounded bg-[#0F5E4E] px-3 py-1.5 font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-50"
      >
        <FolderPlus className="h-3.5 w-3.5" />
        {submitting ? 'Creating...' : 'Create Category'}
      </button>
    </div>
  );
};
