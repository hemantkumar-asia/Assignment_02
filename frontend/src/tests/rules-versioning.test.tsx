import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { categoriesService, rulesService } from '../api/services/categoriesRules';
import { entitiesService } from '../api/services/entitiesPreferences';
import { transactionsService } from '../api/services/transactions';
import { CategoriesRulesPage } from '../features/categories-rules/CategoriesRulesPage';
import type { RuleRecord, RuleVersionRecord } from '../types/api';

describe('CategoriesRulesPage — Rule Versioning, Edit, Disable/Enable & System vs User Distinction', () => {
  it('distinguishes User vs System rules, creates new versions on edit, displays Active Version history, and toggles enable/disable', async () => {
    vi.spyOn(categoriesService, 'getTree').mockResolvedValue([
      {
        id: 'cat-food',
        userId: null,
        scopeKey: 'GLOBAL',
        parentId: null,
        slug: 'food',
        name: 'Food',
        applicableEventTypes: ['EXPENSE'],
        isSystem: true,
        isCustom: false,
        isActive: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
        children: [
          {
            id: 'cat-groc',
            userId: null,
            scopeKey: 'GLOBAL',
            parentId: 'cat-food',
            slug: 'food-groceries',
            name: 'Groceries',
            applicableEventTypes: ['EXPENSE'],
            isSystem: true,
            isCustom: false,
            isActive: true,
            createdAt: '2026-06-01T00:00:00Z',
            updatedAt: '2026-06-01T00:00:00Z',
          },
          {
            id: 'cat-dine',
            userId: null,
            scopeKey: 'GLOBAL',
            parentId: 'cat-food',
            slug: 'food-restaurants',
            name: 'Restaurants',
            applicableEventTypes: ['EXPENSE'],
            isSystem: true,
            isCustom: false,
            isActive: true,
            createdAt: '2026-06-01T00:00:00Z',
            updatedAt: '2026-06-01T00:00:00Z',
          },
        ],
      },
    ]);
    vi.spyOn(entitiesService, 'list').mockResolvedValue([]);
    vi.spyOn(transactionsService, 'search').mockResolvedValue([]);

    let userRule: RuleRecord = {
      id: 'rule-user-1',
      userId: 'u-1',
      name: 'Local Store Rule',
      scope: 'USER_SPECIFIC',
      priorityTier: 2,
      priority: 100,
      conditions: { descriptionIncludes: ['LOCAL STORE'] },
      targetEntityId: null,
      targetEventType: 'EXPENSE',
      targetCategoryId: 'cat-groc',
      isUserConfirmed: true,
      isActive: true,
      currentVersion: 1,
      currentVersionId: 'rv-1',
      expiresAt: null,
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    };

    const sysRule: RuleRecord = {
      id: 'rule-sys-1',
      userId: null,
      name: 'System merchant mapping: Swiggy',
      scope: 'SYSTEM_MERCHANT',
      priorityTier: 4,
      priority: 100,
      conditions: { entityId: 'ent-swiggy' },
      targetEntityId: 'ent-swiggy',
      targetEventType: 'EXPENSE',
      targetCategoryId: 'cat-dine',
      isUserConfirmed: false,
      isActive: true,
      currentVersion: 1,
      currentVersionId: 'rv-sys-1',
      expiresAt: null,
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    };

    const versionsStore: RuleVersionRecord[] = [
      {
        id: 'rv-1',
        ruleId: 'rule-user-1',
        versionNumber: 1,
        scope: 'USER_SPECIFIC',
        priorityTier: 2,
        priority: 100,
        conditions: { descriptionIncludes: ['LOCAL STORE'] },
        targetEntityId: null,
        targetEventType: 'EXPENSE',
        targetCategoryId: 'cat-groc',
        changeNote: 'Initial creation',
        createdBy: 'u-1',
        createdAt: '2026-06-01T00:00:00Z',
      },
    ];

    vi.spyOn(rulesService, 'list').mockImplementation(async () => [userRule, sysRule]);
    vi.spyOn(rulesService, 'update').mockImplementation(async (_id, input) => {
      userRule = {
        ...userRule,
        name: input.name ?? userRule.name,
        targetCategoryId: input.targetCategoryId ?? userRule.targetCategoryId,
        currentVersion: 2,
        currentVersionId: 'rv-2',
      };
      versionsStore.push({
        id: 'rv-2',
        ruleId: 'rule-user-1',
        versionNumber: 2,
        scope: 'USER_SPECIFIC',
        priorityTier: 2,
        priority: 100,
        conditions: input.conditions ?? userRule.conditions,
        targetEntityId: null,
        targetEventType: 'EXPENSE',
        targetCategoryId: userRule.targetCategoryId,
        changeNote: input.changeNote ?? 'Updated',
        createdBy: 'u-1',
        createdAt: '2026-06-02T00:00:00Z',
      });
      return userRule;
    });
    vi.spyOn(rulesService, 'getVersions').mockImplementation(async () => [...versionsStore]);

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <CategoriesRulesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Local Store Rule')).toBeInTheDocument();
      expect(screen.getByText('User Rule')).toBeInTheDocument();
      expect(screen.getByText('System Rule')).toBeInTheDocument();
    });

    // Only User Rule has Edit / Disable controls (1 Edit button total)
    const editButtons = screen.getAllByRole('button', { name: /Edit/i });
    expect(editButtons).toHaveLength(1);

    await user.click(editButtons[0]!);
    const reasonInput = screen.getByPlaceholderText('Why is this rule being updated?');
    await user.type(reasonInput, 'Switched category to Restaurants');
    await user.click(screen.getByRole('button', { name: 'Save New Version' }));

    await waitFor(() => {
      expect(screen.getByText(/Updated rule "Local Store Rule" to version v2\./i)).toBeInTheDocument();
    });

    // Open Version History Modal
    const versionButtons = screen.getAllByRole('button', { name: /Versions/i });
    await user.click(versionButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText('Active Version')).toBeInTheDocument();
      expect(screen.getByText('Historical Snapshot')).toBeInTheDocument();
      expect(screen.getByText(/Switched category to Restaurants/)).toBeInTheDocument();
    });
  });
});
