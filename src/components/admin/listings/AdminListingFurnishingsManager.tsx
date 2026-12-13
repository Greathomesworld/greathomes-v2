'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Armchair, Check, Loader2, Save, AlertTriangle, Lock } from 'lucide-react';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import { safeFetchJson } from '@/src/lib/safeApiFetch';
import type { PropertyType } from '@/src/domain/projects/entities';
import type {
  AdminListingFurnishingDto,
  FurnishingCatalogueItemDto,
} from '@/src/domain/furnishings/dto';
import type {
  FurnishingCondition,
  FurnishingUnit,
} from '@/src/domain/furnishings/furnishingTaxonomy';

interface AdminListingFurnishingsManagerProps {
  listingType: 'resale' | 'rent';
  listingId: string;
  propertyType: PropertyType;
  accent?: 'emerald' | 'blue';
}

interface SelectedItemState {
  selected: boolean;
  quantity: string;
  unit: FurnishingUnit;
  brand: string;
  condition: FurnishingCondition | null;
  specification: string;
  internalNotes: string;
}

export function AdminListingFurnishingsManager({
  listingType,
  listingId,
  propertyType,
  accent = 'emerald',
}: AdminListingFurnishingsManagerProps) {
  const [catalogue, setCatalogue] = useState<FurnishingCatalogueItemDto[]>([]);
  const [itemsState, setItemsState] = useState<Record<string, SelectedItemState>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isPlot = propertyType === 'PLOT';
  const endpoint = `/api/${listingType}/${listingId}/furnishings`;

  useEffect(() => {
    if (isPlot || !listingId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      setPermissionDenied(false);
      try {
        const headers = getAdminHeaders();
        const [catRes, curRes] = await Promise.all([
          safeFetchJson<any>('/api/admin/furnishings?activeOnly=true', { headers }),
          safeFetchJson<any>(`${endpoint}?scope=admin`, { headers }),
        ]);

        if (cancelled) return;

        if (
          catRes.status === 401 ||
          catRes.status === 403 ||
          curRes.status === 401 ||
          curRes.status === 403
        ) {
          setPermissionDenied(true);
          setLoading(false);
          return;
        }

        const catItems: FurnishingCatalogueItemDto[] = Array.isArray(catRes.data?.data)
          ? catRes.data.data
          : Array.isArray(catRes.data)
            ? catRes.data
            : [];
        const currentItems: AdminListingFurnishingDto[] = Array.isArray(curRes.data?.data)
          ? curRes.data.data
          : Array.isArray(curRes.data)
            ? curRes.data
            : [];

        // Preserve any already-assigned inactive catalogue items so saving never drops them silently.
        const mergedCatalogue: FurnishingCatalogueItemDto[] = [...catItems];
        const existingIds = new Set(catItems.map((c) => c.id));
        for (const assigned of currentItems) {
          if (!existingIds.has(assigned.furnishingItemId)) {
            existingIds.add(assigned.furnishingItemId);
            mergedCatalogue.push({
              id: assigned.furnishingItemId,
              name: assigned.name,
              slug: assigned.slug,
              category: assigned.category,
              defaultUnit: assigned.defaultUnit,
              allowedUnits: assigned.allowedUnits,
              icon: assigned.icon,
              description: null,
              sortOrder: assigned.sortOrder,
              isActive: assigned.isItemActive,
            });
          }
        }

        setCatalogue(mergedCatalogue);

        const nextState: Record<string, SelectedItemState> = {};
        for (const item of mergedCatalogue) {
          nextState[item.id] = {
            selected: false,
            quantity: '1',
            unit: item.defaultUnit,
            brand: '',
            condition: null,
            specification: '',
            internalNotes: '',
          };
        }
        for (const assigned of currentItems) {
          nextState[assigned.furnishingItemId] = {
            selected: true,
            quantity:
              assigned.quantity !== null && assigned.quantity !== undefined
                ? String(assigned.quantity)
                : '1',
            unit: assigned.unit || assigned.defaultUnit,
            brand: assigned.brand || '',
            condition: assigned.condition ?? null,
            specification: assigned.specification || '',
            internalNotes: assigned.internalNotes || '',
          };
        }
        setItemsState(nextState);
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Failed to load furnishing inventory.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [endpoint, isPlot, listingId]);

  const groupedCatalogue = useMemo(() => {
    const groups: Record<string, FurnishingCatalogueItemDto[]> = {};
    for (const item of catalogue) {
      const cat = item.category || 'GENERAL';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(item);
    }
    return Object.entries(groups);
  }, [catalogue]);

  const selectedCount = useMemo(
    () => Object.values(itemsState).filter((s) => s.selected).length,
    [itemsState]
  );

  if (isPlot) {
    return null;
  }

  const toggleItem = (item: FurnishingCatalogueItemDto) => {
    setSuccessMsg(null);
    setItemsState((prev) => {
      const cur = prev[item.id] || {
        selected: false,
        quantity: '1',
        unit: item.defaultUnit,
        brand: '',
        condition: null,
        specification: '',
        internalNotes: '',
      };
      return {
        ...prev,
        [item.id]: { ...cur, selected: !cur.selected },
      };
    });
  };

  const updateItemField = (
    item: FurnishingCatalogueItemDto,
    field: 'quantity' | 'unit' | 'specification' | 'internalNotes',
    val: string
  ) => {
    setSuccessMsg(null);
    setItemsState((prev) => {
      const cur = prev[item.id] || {
        selected: true,
        quantity: '1',
        unit: item.defaultUnit,
        brand: '',
        condition: null,
        specification: '',
        internalNotes: '',
      };
      return {
        ...prev,
        [item.id]: {
          ...cur,
          [field]: field === 'unit' ? (val as FurnishingUnit) : val,
        },
      };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const payloadItems: Array<{
        furnishingItemId: string;
        quantity: number;
        unit: FurnishingUnit;
        brand: string | null;
        condition: FurnishingCondition | null;
        specification: string | null;
        internalNotes: string | null;
      }> = [];

      for (const item of catalogue) {
        const st = itemsState[item.id];
        if (!st?.selected) continue;

        const trimmedQty = st.quantity.trim();
        if (!/^\d+$/.test(trimmedQty)) {
          throw new Error(`Quantity for ${item.name} must be a positive whole number.`);
        }
        const parsedQty = Number(trimmedQty);
        if (!Number.isSafeInteger(parsedQty) || parsedQty < 1 || parsedQty > 99) {
          throw new Error(`Quantity for ${item.name} must be between 1 and 99.`);
        }

        const trimmedSpec = st.specification.trim();
        const trimmedBrand = st.brand.trim();
        const trimmedInternalNotes = st.internalNotes.trim();
        payloadItems.push({
          furnishingItemId: item.id,
          quantity: parsedQty,
          unit: st.unit || item.defaultUnit,
          brand: trimmedBrand.length > 0 ? trimmedBrand : null,
          condition: st.condition ?? null,
          specification: trimmedSpec.length > 0 ? trimmedSpec : null,
          internalNotes: trimmedInternalNotes.length > 0 ? trimmedInternalNotes : null,
        });
      }

      const res = await safeFetchJson<any>(endpoint, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminHeaders(),
        },
        body: JSON.stringify({ items: payloadItems }),
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setPermissionDenied(true);
          return;
        }
        throw new Error(res.error || 'Failed to save furnishing inventory.');
      }

      setSuccessMsg(
        `Saved ${payloadItems.length} furnishing item${payloadItems.length === 1 ? '' : 's'}.`
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to save furnishing inventory.');
    } finally {
      setSaving(false);
    }
  };

  const iconColor = accent === 'blue' ? 'text-blue-600' : 'text-emerald-600';
  const btnBg =
    accent === 'blue'
      ? 'bg-blue-600 hover:bg-blue-700'
      : 'bg-emerald-600 hover:bg-emerald-700';

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Armchair className={`w-5 h-5 ${iconColor}`} />
            <h2 className="font-display text-lg font-bold text-slate-900">
              In-Unit Furnishing Inventory
            </h2>
            <span className="font-display text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
              {selectedCount} selected
            </span>
          </div>
          <p className="font-body text-xs text-slate-500 mt-1">
            Managed independently from building/society Amenities. Saves directly via the listing
            furnishings API.
          </p>
        </div>

        {!loading && !permissionDenied && catalogue.length > 0 && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-display text-xs font-bold text-white transition-colors ${btnBg} disabled:opacity-50`}
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            {saving ? 'Saving Inventory...' : 'Save Furnishing Inventory'}
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-slate-500 font-body text-sm">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading furnishing inventory...
        </div>
      ) : permissionDenied ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-start gap-3">
          <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
          <p className="font-body text-xs text-slate-600">
            Your staff role does not have permission to edit furnishing inventory. You can continue
            editing and saving all core listing fields normally.
          </p>
        </div>
      ) : catalogue.length === 0 ? (
        <p className="font-body text-sm text-slate-500">
          No active furnishing catalogue items are currently configured.
        </p>
      ) : (
        <div className="space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-700 font-body text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800 font-body text-xs flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {groupedCatalogue.map(([category, items]) => (
            <div key={category} className="space-y-2.5">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500">
                {category.replace(/_/g, ' ')}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {items.map((item) => {
                  const st = itemsState[item.id] || {
                    selected: false,
                    quantity: '1',
                    unit: item.defaultUnit,
                    brand: '',
                    condition: null,
                    specification: '',
                    internalNotes: '',
                  };
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-3 transition-colors ${
                        st.selected
                          ? 'border-slate-300 bg-slate-50/90'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={st.selected}
                          onChange={() => toggleItem(item)}
                          className="rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                        />
                        <span className="font-display text-sm font-semibold text-slate-800">
                          {item.name}
                        </span>
                        {!item.isActive && (
                          <span className="font-display text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            Inactive
                          </span>
                        )}
                      </label>

                      {st.selected && (
                        <div className="mt-2.5 pl-6 flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-body text-xs text-slate-500">Qty:</span>
                            <input
                              type="number"
                              min={1}
                              max={99}
                              step={1}
                              value={st.quantity}
                              onChange={(e) => updateItemField(item, 'quantity', e.target.value)}
                              className="w-16 rounded-lg border border-slate-300 px-2 py-1 font-body text-xs text-slate-900 bg-white"
                            />
                          </div>
                          {item.allowedUnits.length > 1 && (
                            <select
                              value={st.unit}
                              onChange={(e) => updateItemField(item, 'unit', e.target.value)}
                              className="rounded-lg border border-slate-300 px-2 py-1 font-body text-xs text-slate-900 bg-white"
                            >
                              {item.allowedUnits.map((u) => (
                                <option key={u} value={u}>
                                  {u.replace(/_/g, ' ')}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            maxLength={120}
                            value={st.specification}
                            onChange={(e) =>
                              updateItemField(item, 'specification', e.target.value)
                            }
                            placeholder="Optional spec (e.g. Split AC, King bed)"
                            className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-2.5 py-1 font-body text-xs text-slate-900 bg-white"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
