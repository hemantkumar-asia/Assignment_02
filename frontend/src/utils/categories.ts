import type { CategoryRecord, CategoryTreeNode, EventType } from '../types/api';

/**
 * Determines an unambiguous primary EventType for a category from its applicableEventTypes.
 * Returns null for mixed-flow categories (e.g. Investments, P2P, Loans, Other) so callers can
 * preserve the transaction's existing eventType or prompt the user to pick one explicitly.
 */
export function inferCategoryEventType(cat?: Pick<CategoryRecord, 'applicableEventTypes'> | null): EventType | null {
  if (!cat) return null;
  const evs = cat.applicableEventTypes ?? [];
  if (evs.includes('INCOME') && !evs.includes('EXPENSE')) {
    return 'INCOME';
  }
  if (
    evs.includes('EXPENSE') &&
    !evs.includes('INCOME') &&
    !evs.includes('INTERNAL_TRANSFER') &&
    !evs.includes('LOAN_REPAYMENT')
  ) {
    return 'EXPENSE';
  }
  if (
    evs.includes('INTERNAL_TRANSFER') &&
    !evs.includes('EXPENSE') &&
    !evs.includes('INCOME') &&
    !evs.includes('LOAN_REPAYMENT')
  ) {
    return 'INTERNAL_TRANSFER';
  }
  return null;
}

/** Returns true when a category allows more than one Dashboard flow bucket (e.g. EXPENSE + INCOME or Loans). */
export function isMultiEventCategory(cat?: Pick<CategoryRecord, 'applicableEventTypes'> | null): boolean {
  if (!cat) return false;
  return inferCategoryEventType(cat) === null && (cat.applicableEventTypes?.length ?? 0) > 1;
}

/** Collects selected category ID plus any direct children when a parent category is selected. */
export function buildCategoryFilterIds(
  categories: CategoryTreeNode[],
  selectedCategoryId: string,
): Set<string> | null {
  if (!selectedCategoryId) return null;
  const ids = new Set<string>([selectedCategoryId]);
  const parentMatch = categories.find((p) => p.id === selectedCategoryId);
  if (parentMatch) {
    for (const child of parentMatch.children) {
      ids.add(child.id);
    }
  }
  return ids;
}
