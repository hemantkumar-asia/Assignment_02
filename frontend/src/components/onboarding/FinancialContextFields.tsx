import React from 'react';
import type { FinancialContextValues, FinancialProfileSegment } from '../../types/api';

interface FinancialContextFieldsProps {
  segment: FinancialProfileSegment;
  currency: string;
  value: FinancialContextValues;
  onChange: (next: FinancialContextValues) => void;
}

export const SEGMENT_LABELS: Record<FinancialProfileSegment, string> = {
  PERSONAL: 'Personal Household',
  SALARIED: 'Salaried Individual',
  FREELANCE: 'Freelancer / Consultant',
  BUSINESS: 'Small Business / SaaS',
  STUDENT: 'Student',
};

const SELECT_CLASS =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 transition focus:border-[#0F5E4E] focus:outline-none focus:ring-2 focus:ring-[#0F5E4E]/15';

interface CheckCardProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  hint?: string;
}

const CheckCard: React.FC<CheckCardProps> = ({ checked, onChange, title, hint }) => (
  <label
    className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition ${
      checked
        ? 'border-[#0F5E4E] bg-[#0F5E4E]/10'
        : 'border-stone-200 bg-stone-50/70 hover:border-stone-300'
    }`}
  >
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 accent-[#0F5E4E]"
    />
    <span className="min-w-0 leading-relaxed">
      <span className="block text-xs font-medium text-stone-900">{title}</span>
      {hint && <span className="mt-0.5 block text-[11px] text-stone-500">{hint}</span>}
    </span>
  </label>
);

export const FinancialContextFields: React.FC<FinancialContextFieldsProps> = ({
  segment,
  currency,
  value,
  onChange,
}) => {
  const toggle = (key: keyof FinancialContextValues, checked: boolean) => {
    onChange({ ...value, [key]: checked });
  };

  if (segment === 'PERSONAL') {
    return (
      <div className="space-y-3 text-xs">
        <p className="text-stone-500">
          Choose which household spending patterns to surface more prominently. Every option is optional.
        </p>
        <div className="space-y-2">
          <CheckCard
            checked={Boolean(value.tracksHouseholdExpenses)}
            onChange={(checked) => toggle('tracksHouseholdExpenses', checked)}
            title="Track recurring household & grocery expenses"
            hint="Helps group regular supermarket, dairy, and pantry purchases together."
          />
          <CheckCard
            checked={Boolean(value.tracksUtilityBills)}
            onChange={(checked) => toggle('tracksUtilityBills', checked)}
            title="Prioritize utility & housing bill categorization when matching"
            hint="Highlights electricity, broadband, rent, and maintenance payments."
          />
          <CheckCard
            checked={Boolean(value.tracksSharedSpending)}
            onChange={(checked) => toggle('tracksSharedSpending', checked)}
            title="Track shared dining / split household expenses"
            hint="Keeps group dining and shared bill settlements easier to review."
          />
        </div>
        <div className="pt-1">
          <label htmlFor="ctx-household-split" className="mb-1.5 block font-medium text-stone-700">
            Shared Spending Preference (Optional)
          </label>
          <select
            id="ctx-household-split"
            value={value.householdSplitMode ?? ''}
            onChange={(e) =>
              onChange({
                ...value,
                householdSplitMode: e.target.value
                  ? (e.target.value as FinancialContextValues['householdSplitMode'])
                  : undefined,
              })
            }
            className={SELECT_CLASS}
          >
            <option value="">Not specified (Skip)</option>
            <option value="NONE">Track as individual spending only</option>
            <option value="FIFTY_FIFTY">Track shared 50/50 splits</option>
            <option value="CUSTOM_TRACKING">Custom household tracking</option>
          </select>
        </div>
      </div>
    );
  }

  if (segment === 'SALARIED') {
    return (
      <div className="space-y-3 text-xs">
        <p className="text-stone-500">
          Set your pay cycle and whether work reimbursements appear in your statements. No salary figures are asked.
        </p>
        <div>
          <label htmlFor="ctx-salary-freq" className="mb-1.5 block font-medium text-stone-700">
            Salary Pay Frequency (Optional)
          </label>
          <select
            id="ctx-salary-freq"
            value={value.salaryFrequency ?? ''}
            onChange={(e) =>
              onChange({
                ...value,
                salaryFrequency: e.target.value
                  ? (e.target.value as FinancialContextValues['salaryFrequency'])
                  : undefined,
              })
            }
            className={SELECT_CLASS}
          >
            <option value="">Not specified (Skip)</option>
            <option value="MONTHLY">Monthly</option>
            <option value="BIWEEKLY">Biweekly / Every 2 weeks</option>
            <option value="WEEKLY">Weekly</option>
          </select>
        </div>
        <div className="space-y-2 pt-1">
          <CheckCard
            checked={Boolean(value.tracksReimbursements)}
            onChange={(checked) => toggle('tracksReimbursements', checked)}
            title="Highlight expense reimbursements separately from net spend"
            hint="Prevents work travel or team claims from inflating your personal expense totals."
          />
          <CheckCard
            checked={Boolean(value.hasRegularIncome)}
            onChange={(checked) => toggle('hasRegularIncome', checked)}
            title="Track regular salary & payroll income credits"
            hint="Helps distinguish NEFT/IMPS payroll deposits from refunds and transfers."
          />
        </div>
      </div>
    );
  }

  if (segment === 'FREELANCE') {
    return (
      <div className="space-y-3 text-xs">
        <p className="text-stone-500">
          Tailor how client payouts and business tools are separated from personal spending.
        </p>
        <div className="space-y-2">
          <CheckCard
            checked={Boolean(value.tracksClientPayments)}
            onChange={(checked) => toggle('tracksClientPayments', checked)}
            title="Track client invoices & freelance income credits"
            hint="Flags incoming retainers and milestone settlements cleanly as income."
          />
          <CheckCard
            checked={Boolean(value.tracksWorkExpenses)}
            onChange={(checked) => toggle('tracksWorkExpenses', checked)}
            title="Assist categorizing software & work-tool expenses when ambiguous"
            hint="Surfaces SaaS tools, hosting, and contractor payouts for quick review."
          />
        </div>
        <div className="pt-1">
          <label htmlFor="ctx-freelance-pattern" className="mb-1.5 block font-medium text-stone-700">
            Income Pattern (Optional)
          </label>
          <select
            id="ctx-freelance-pattern"
            value={value.irregularIncomePattern ?? ''}
            onChange={(e) =>
              onChange({
                ...value,
                irregularIncomePattern: e.target.value
                  ? (e.target.value as FinancialContextValues['irregularIncomePattern'])
                  : undefined,
              })
            }
            className={SELECT_CLASS}
          >
            <option value="">Not specified (Skip)</option>
            <option value="PROJECT_BASED">Project-based / Milestone payouts</option>
            <option value="RETAINER">Monthly retainers</option>
            <option value="SEASONAL">Seasonal / Irregular payouts</option>
            <option value="MIXED">Mixed retainer & project work</option>
          </select>
        </div>
      </div>
    );
  }

  if (segment === 'BUSINESS') {
    return (
      <div className="space-y-3 text-xs">
        <p className="text-stone-500">
          Configure revenue, vendor operating costs, and recurring SaaS tracking preferences.
        </p>
        <div className="space-y-2">
          <CheckCard
            checked={Boolean(value.tracksBusinessRevenue)}
            onChange={(checked) => toggle('tracksBusinessRevenue', checked)}
            title="Track business revenue & invoice credits"
            hint="Keeps customer settlements and payout gateway credits organized under income."
          />
          <CheckCard
            checked={Boolean(value.tracksOperatingExpenses)}
            onChange={(checked) => toggle('tracksOperatingExpenses', checked)}
            title="Prioritize operating supplies & vendor expense context"
            hint="Improves suggestions for office supplies, logistics, and vendor disbursements."
          />
          <CheckCard
            checked={value.tracksSoftwareSubscriptions ?? true}
            onChange={(checked) => toggle('tracksSoftwareSubscriptions', checked)}
            title="Track SaaS & cloud software subscriptions when applicable"
            hint="Highlights recurring cloud infrastructure and seat-based software charges."
          />
        </div>
      </div>
    );
  }

  // STUDENT
  return (
    <div className="space-y-3 text-xs">
      <p className="text-stone-500">
        Optional student income sources, academic expense tracking, and monthly spending target.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <CheckCard
          checked={Boolean(value.receivesAllowance)}
          onChange={(checked) => toggle('receivesAllowance', checked)}
          title="Receives regular family allowance"
        />
        <CheckCard
          checked={Boolean(value.receivesScholarship)}
          onChange={(checked) => toggle('receivesScholarship', checked)}
          title="Receives scholarship / stipend"
        />
        <CheckCard
          checked={Boolean(value.hasPartTimeIncome)}
          onChange={(checked) => toggle('hasPartTimeIncome', checked)}
          title="Has part-time or internship income"
        />
        <CheckCard
          checked={value.tracksEducationExpenses ?? true}
          onChange={(checked) => toggle('tracksEducationExpenses', checked)}
          title="Track tuition, books & courses"
        />
      </div>
      <div className="pt-1">
        <label htmlFor="ctx-student-budget" className="mb-1.5 block font-medium text-stone-700">
          Optional Monthly Spending Budget ({currency})
        </label>
        <div className="relative">
          <input
            id="ctx-student-budget"
            type="number"
            min={1}
            max={10000000}
            step="any"
            value={value.monthlyBudget ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              onChange({
                ...value,
                monthlyBudget: raw === '' ? null : Number(raw),
              });
            }}
            placeholder="e.g. 15000 (leave blank to skip)"
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 pr-14 font-mono text-xs text-stone-900 transition focus:border-[#0F5E4E] focus:outline-none focus:ring-2 focus:ring-[#0F5E4E]/15"
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] font-semibold text-stone-400">
            {currency}
          </span>
        </div>
      </div>
    </div>
  );
};
