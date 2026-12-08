import { useMemo, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import { formatDateOnly, formatInr, formatNumber } from '../../lib/formatters';
import type { CouponCode, DiscountType } from '../../types/admin';

interface CouponsViewProps {
  coupons: CouponCode[];
  isDemoMode: boolean;
  canManageCoupons: boolean;
  onSaveCoupon: (
    coupon: Omit<CouponCode, 'id' | 'createdAt' | 'updatedBy' | 'usedCount' | 'isDemoData'>,
    existingId?: string
  ) => Promise<void>;
  onToggleCouponStatus: (coupon: CouponCode) => Promise<void>;
}

interface CouponFormState {
  code: string;
  description: string;
  discountType: DiscountType;
  discountValue: string;
  applicableInterval: 'all' | 'monthly' | 'yearly';
  usageLimit: string;
  expiresAt: string;
  isActive: boolean;
}

const EMPTY_FORM: CouponFormState = {
  code: '',
  description: '',
  discountType: 'percentage',
  discountValue: '15',
  applicableInterval: 'all',
  usageLimit: '200',
  expiresAt: '2027-03-31',
  isActive: true,
};

export function CouponsView({
  coupons,
  isDemoMode,
  canManageCoupons,
  onSaveCoupon,
  onToggleCouponStatus,
}: CouponsViewProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<CouponCode | null>(null);
  const [form, setForm] = useState<CouponFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    return coupons.filter((c) => {
      if (filter === 'active') return c.isActive;
      if (filter === 'inactive') return !c.isActive;
      return true;
    });
  }, [coupons, filter]);

  const openCreate = () => {
    setEditingCoupon(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (coupon: CouponCode) => {
    setEditingCoupon(coupon);
    setForm({
      code: coupon.code,
      description: coupon.description,
      discountType: coupon.discountType,
      discountValue: String(coupon.discountValue),
      applicableInterval: coupon.applicableInterval,
      usageLimit: String(coupon.usageLimit),
      expiresAt: coupon.expiresAt,
      isActive: coupon.isActive,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = form.code.trim().toUpperCase();
    const discountNum = Number(form.discountValue);
    const limitNum = Number(form.usageLimit);

    if (!/^[A-Z0-9_-]{3,24}$/.test(cleanCode)) {
      setFormError('Coupon code must be 3–24 uppercase letters, numbers, underscores, or hyphens.');
      return;
    }
    if (!Number.isFinite(discountNum) || discountNum <= 0) {
      setFormError('Discount value must be greater than zero.');
      return;
    }
    if (form.discountType === 'percentage' && discountNum > 90) {
      setFormError('Percentage discount cannot exceed 90%.');
      return;
    }
    if (!Number.isInteger(limitNum) || limitNum < 1) {
      setFormError('Usage limit must be a positive whole number.');
      return;
    }
    if (!form.expiresAt) {
      setFormError('Expiry date is required.');
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      await onSaveCoupon(
        {
          code: cleanCode,
          description: form.description.trim() || `${cleanCode} promotional code`,
          discountType: form.discountType,
          discountValue: discountNum,
          applicableInterval: form.applicableInterval,
          usageLimit: limitNum,
          expiresAt: form.expiresAt,
          isActive: form.isActive,
        },
        editingCoupon?.id
      );
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save coupon.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Coupon Management
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Configure scholarship and promotional discount codes, redemption caps, and expiration rules.
          </p>
        </div>

        <button
          type="button"
          disabled={!canManageCoupons}
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-40 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Add Coupon</span>
        </button>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0D1322] p-1">
          {(['all', 'active', 'inactive'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                filter === item
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {item}
            </button>
          ))}
        </div>
        <span className="font-mono text-xs tabular-nums text-slate-500">
          {filtered.length} coupons
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                <th className="px-6 py-3">Code</th>
                <th className="px-4 py-3">Discount</th>
                <th className="px-4 py-3">Scope</th>
                <th className="px-4 py-3">Redemptions</th>
                <th className="px-4 py-3">Expires</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filtered.map((coupon) => {
                const ratio = Math.min(
                  100,
                  Math.round((coupon.usedCount / Math.max(coupon.usageLimit, 1)) * 100)
                );
                return (
                  <tr key={coupon.id} className="transition-colors hover:bg-white/[0.02]">
                    <td className="px-6 py-3.5">
                      <div className="font-mono text-xs font-semibold text-white">
                        {coupon.code}
                      </div>
                      <div className="max-w-xs truncate text-xs text-slate-400">
                        {coupon.description}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-blue-400 whitespace-nowrap">
                      {coupon.discountType === 'percentage'
                        ? `${coupon.discountValue}% off`
                        : `${formatInr(coupon.discountValue)} off`}
                    </td>
                    <td className="px-4 py-3.5 text-xs capitalize text-slate-300 whitespace-nowrap">
                      {coupon.applicableInterval === 'all'
                        ? 'All plans'
                        : `${coupon.applicableInterval} plans`}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="font-mono text-xs tabular-nums text-slate-200">
                        {formatNumber(coupon.usedCount)} / {formatNumber(coupon.usageLimit)}
                      </div>
                      <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full bg-blue-500"
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                      {formatDateOnly(coupon.expiresAt)}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          coupon.isActive ? 'text-emerald-400' : 'text-slate-500'
                        }
                      >
                        {coupon.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          disabled={!canManageCoupons}
                          onClick={() => onToggleCouponStatus(coupon)}
                          className="text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40"
                        >
                          {coupon.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          disabled={!canManageCoupons}
                          onClick={() => openEdit(coupon)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 disabled:opacity-40"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Coupon Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-white/10 bg-[#0D1322] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-6 py-4">
              <h3 className="font-display text-base font-semibold text-white">
                {editingCoupon ? `Edit Coupon · ${editingCoupon.code}` : 'Create New Coupon'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
                aria-label="Close coupon editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
              {isDemoMode && (
                <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-200/90">
                  Demo mode: changes update local preview state only.
                </p>
              )}

              {formError && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  {formError}
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Coupon Code
                  </label>
                  <input
                    type="text"
                    value={form.code}
                    disabled={Boolean(editingCoupon)}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        code: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="BOARD2027"
                    className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 font-mono text-sm text-white uppercase focus:border-blue-500 focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Applicable Plans
                  </label>
                  <select
                    value={form.applicableInterval}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        applicableInterval: e.target.value as 'all' | 'monthly' | 'yearly',
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="all">All Plans</option>
                    <option value="monthly">Monthly Only</option>
                    <option value="yearly">Yearly Only</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Description
                </label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Scholarship discount for CBSE/ICSE Class 12"
                  className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Discount Type
                  </label>
                  <select
                    value={form.discountType}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        discountType: e.target.value as DiscountType,
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed_inr">Fixed (INR)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Value
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.discountValue}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, discountValue: e.target.value }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 font-mono text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Usage Limit
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.usageLimit}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, usageLimit: e.target.value }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 font-mono text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    value={form.expiresAt}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, expiresAt: e.target.value }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 font-mono text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>Coupon active immediately</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-white/[0.07] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingCoupon ? 'Save Changes' : 'Create Coupon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
