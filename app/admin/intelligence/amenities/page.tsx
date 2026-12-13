'use client';

import React, { useEffect, useState } from 'react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminLoadingState } from '@/src/components/admin/AdminLoadingState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import { AmenityIconPicker } from '@/src/components/admin/amenities/AmenityIconPicker';
import { AmenityBulkImportModal } from '@/src/components/admin/amenities/AmenityBulkImportModal';
import { getLucideIconByKey } from '@/src/components/amenities/amenityIconRegistry';
import {
  CANONICAL_AMENITY_CATEGORIES,
  CANONICAL_AMENITY_CATEGORY_LABELS,
  normalizeAmenitySlug,
} from '@/src/domain/amenities/amenityTaxonomy';
import { isRoleAllowedForAmenityBulkImport } from '@/src/domain/amenities/amenityBulkImport';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import {
  Trees,
  Plus,
  Search,
  Filter,
  Edit3,
  Trash2,
  X,
  Loader2,
  AlertCircle,
  Upload,
  CheckCircle2,
  Lock,
} from 'lucide-react';

const CATEGORY_FILTER_OPTIONS = [
  { id: 'ALL', label: 'All Categories' },
  ...CANONICAL_AMENITY_CATEGORIES.map((cat) => ({
    id: cat,
    label: CANONICAL_AMENITY_CATEGORY_LABELS[cat],
  })),
];

function renderAmenityIcon(iconName?: string | null, className = 'h-4 w-4') {
  const IconComp = getLucideIconByKey(iconName) ?? CheckCircle2;
  return <IconComp className={className} />;
}

interface AmenityRecord {
  id: string;
  name: string;
  slug: string;
  category: string;
  icon?: string | null;
  projectAssociationCount?: number;
  resaleAssociationCount?: number;
  rentalAssociationCount?: number;
  totalAssociationCount?: number;
  associationCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export default function AdminAmenitiesPage() {
  const { authenticated, role } = useAdminAuth();
  const [amenities, setAmenities] = useState<AmenityRecord[]>([]);
  const [serverCanBulkImport, setServerCanBulkImport] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const hasBulkImportRole = authenticated && isRoleAllowedForAmenityBulkImport(role);
  const canBulkImport = hasBulkImportRole && serverCanBulkImport !== false;

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');

  // Bulk Import Modal
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);

  // Create Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newCategory, setNewCategory] = useState('GENERAL');
  const [newIcon, setNewIcon] = useState('check-circle-2');
  const [savingCreate, setSavingCreate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit Modal
  const [editingAmenity, setEditingAmenity] = useState<AmenityRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('GENERAL');
  const [editIcon, setEditIcon] = useState('check-circle-2');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete Dialog
  const [deletingAmenity, setDeletingAmenity] = useState<AmenityRecord | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fetchAmenities = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch('/api/admin/amenities', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: getAdminHeaders(),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || 'Failed to load amenities directory.');
      }
      setAmenities(json.data || []);
      if (typeof json.meta?.canBulkImport === 'boolean') {
        setServerCanBulkImport(json.meta.canBulkImport);
      } else {
        setServerCanBulkImport(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error loading amenities taxonomy');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAmenities();
  }, []);

  const filteredAmenities = amenities.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.slug.toLowerCase().includes(q) ||
      (item.icon || '').toLowerCase().includes(q);
    const matchesCategory =
      selectedCategory === 'ALL' ||
      item.category.toUpperCase() === selectedCategory.toUpperCase();
    return matchesSearch && matchesCategory;
  });

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    setSavingCreate(true);
    setCreateError(null);

    try {
      const res = await fetch('/api/admin/amenities', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: newName,
          slug: newSlug || undefined,
          category: newCategory,
          icon: newIcon,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create master amenity.');
      }

      setIsCreateOpen(false);
      setNewName('');
      setNewSlug('');
      setNewCategory('GENERAL');
      setNewIcon('check-circle-2');
      void fetchAmenities();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create master amenity.');
    } finally {
      setSavingCreate(false);
    }
  };

  const handleOpenEdit = (record: AmenityRecord) => {
    setEditingAmenity(record);
    setEditName(record.name);
    setEditCategory(record.category || 'GENERAL');
    setEditIcon(record.icon || 'check-circle-2');
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAmenity || !editName.trim()) return;

    setSavingEdit(true);
    setEditError(null);

    try {
      const res = await fetch(`/api/admin/amenities/${editingAmenity.id}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: editName,
          category: editCategory,
          icon: editIcon,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update amenity.');
      }

      setEditingAmenity(null);
      void fetchAmenities();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Failed to update amenity.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingAmenity) return;

    setDeletingLoading(true);
    setDeleteError(null);

    try {
      const res = await fetch(`/api/admin/amenities/${deletingAmenity.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: getAdminHeaders(),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete amenity.');
      }

      setDeletingAmenity(null);
      void fetchAmenities();
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete amenity.');
    } finally {
      setDeletingLoading(false);
    }
  };

  const getDeleteBlockerSummary = (item: AmenityRecord): string => {
    const parts: string[] = [];
    if (item.projectAssociationCount) parts.push(`${item.projectAssociationCount} project(s)`);
    if (item.resaleAssociationCount) parts.push(`${item.resaleAssociationCount} resale listing(s)`);
    if (item.rentalAssociationCount) parts.push(`${item.rentalAssociationCount} rental listing(s)`);
    return parts.join(', ');
  };

  if (loading) {
    return <AdminLoadingState message="Loading standardized master amenities taxonomy..." />;
  }

  if (error) {
    return (
      <AdminErrorState
        title="Failed to load Amenities Directory"
        error={error}
        onRetry={fetchAmenities}
      />
    );
  }

  return (
    <div className="space-y-6 pb-16 font-body">
      <AdminPageHeader
        title="Amenities Directory"
        description="Standardized master taxonomy for outdoor, indoor, clubhouse, fitness, security, wellness, and eco amenities."
        breadcrumbs={[
          { label: 'Project Intelligence', href: '/admin/intelligence/configurations' },
          { label: 'Amenities' },
        ]}
        secondaryActions={
          canBulkImport
            ? [
                {
                  label: 'Bulk Import CSV',
                  onClick: () => setIsBulkImportOpen(true),
                  icon: <Upload className="h-4 w-4" />,
                },
              ]
            : undefined
        }
        primaryAction={{
          label: 'Add Master Amenity',
          onClick: () => {
            setCreateError(null);
            setIsCreateOpen(true);
          },
          icon: <Plus className="h-4 w-4" />,
        }}
      />

      <div className="px-6 space-y-6">
        {deleteError && (
          <div className="flex items-center justify-between gap-3 p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium rounded-xl">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{deleteError}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeleteError(null)}
              className="text-rose-500 hover:text-rose-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Search and Filters Bar */}
        <div className="bg-white border border-neutral-200/80 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-2xs">
          <div className="relative grow max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search master amenities by name, slug, or icon key..."
              className="w-full text-sm pl-9 pr-8 py-2 bg-neutral-50 border border-neutral-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:outline-hidden transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0">
            <Filter className="h-4 w-4 text-neutral-400 shrink-0" />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="text-xs font-semibold bg-neutral-50 border border-neutral-200 rounded-lg px-3 py-2 text-neutral-700 focus:outline-hidden transition font-display"
            >
              {CATEGORY_FILTER_OPTIONS.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Directory Table */}
        <div className="bg-white border border-neutral-200/80 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-6 py-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3 bg-neutral-50/50">
            <div className="flex items-center gap-2">
              <Trees className="h-4 w-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-neutral-800 font-display">
                Master Taxonomy Registry
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {canBulkImport ? (
                <button
                  type="button"
                  onClick={() => setIsBulkImportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition font-display cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Bulk Import CSV (Preview)
                </button>
              ) : (
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-neutral-500 bg-neutral-100 border border-neutral-200 rounded-lg font-display"
                  title="Bulk CSV import is restricted to SUPER_ADMIN and ADMIN staff roles."
                >
                  <Lock className="h-3 w-3 text-neutral-400" />
                  Bulk Import CSV: Admin Only ({role})
                </span>
              )}
              <span className="text-xs font-bold px-2.5 py-1 bg-neutral-100 text-neutral-700 rounded-full font-mono border border-neutral-200">
                {filteredAmenities.length} Records Shown ({amenities.length} Total)
              </span>
            </div>
          </div>

          {filteredAmenities.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Trees className="h-10 w-10 text-neutral-300 mx-auto" />
              <p className="text-sm font-bold text-neutral-700 font-display">
                No matching master amenities found
              </p>
              <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                {searchQuery || selectedCategory !== 'ALL'
                  ? 'Try clearing search filters or selecting a different amenity category.'
                  : 'Get started by creating your first standardized master amenity taxonomy.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200/80 text-[11px] font-bold text-neutral-400 uppercase tracking-wider font-display bg-neutral-50/60">
                    <th className="py-3 px-6 w-12 text-center">Icon</th>
                    <th className="py-3 px-4">Amenity Name</th>
                    <th className="py-3 px-4">Canonical Key / Slug</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-center">Associations (P / R / L)</th>
                    <th className="py-3 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {filteredAmenities.map((item) => {
                    const projectCount = item.projectAssociationCount ?? 0;
                    const resaleCount = item.resaleAssociationCount ?? 0;
                    const rentalCount = item.rentalAssociationCount ?? 0;
                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-neutral-50/60 transition-colors"
                      >
                        <td className="py-4 px-6 text-center">
                          <div
                            className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-100"
                            title={item.icon || 'check-circle-2'}
                          >
                            {renderAmenityIcon(item.icon, 'h-4 w-4')}
                          </div>
                        </td>
                        <td className="py-4 px-4">
                          <div className="font-bold text-neutral-900 font-display">{item.name}</div>
                          <div className="text-[11px] font-mono text-neutral-400 mt-0.5">
                            {item.icon || 'check-circle-2'}
                          </div>
                        </td>
                        <td className="py-4 px-4 font-mono text-xs text-neutral-500">
                          {item.slug}
                        </td>
                        <td className="py-4 px-4">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase bg-neutral-100 text-neutral-700 border border-neutral-200/80 font-mono">
                            {item.category}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-center">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono">
                            <span
                              className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-semibold"
                              title="Linked Projects"
                            >
                              P: {projectCount}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/70 font-semibold"
                              title="Linked Resale Listings"
                            >
                              R: {resaleCount}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200/70 font-semibold"
                              title="Linked Rental Listings"
                            >
                              L: {rentalCount}
                            </span>
                          </div>
                        </td>
                        <td className="py-4 px-6 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(item)}
                              className="p-1.5 text-neutral-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                              title="Edit Master Amenity"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeletingAmenity(item);
                              }}
                              className="p-1.5 text-neutral-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="Delete Master Amenity"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* BULK IMPORT MODAL */}
      <AmenityBulkImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onImportSuccess={() => void fetchAmenities()}
      />

      {/* CREATE MODAL DIALOG */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl border border-neutral-200">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
              <div className="flex items-center gap-2">
                <Trees className="h-5 w-5 text-indigo-600" />
                <h3 className="text-base font-bold text-neutral-900 font-display">
                  Add Master Amenity
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="text-neutral-400 hover:text-neutral-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {createError && (
              <div className="flex items-start gap-2 p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-lg">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1 font-display">
                  Amenity Name *
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewName(val);
                    if (!newSlug) {
                      setNewSlug(normalizeAmenitySlug(val));
                    }
                  }}
                  placeholder="e.g. Temperature-Controlled Swimming Pool"
                  className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-lg p-2.5 focus:bg-white focus:border-indigo-500 focus:outline-hidden transition"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1 font-display">
                    Canonical Key / Slug
                  </label>
                  <input
                    type="text"
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    placeholder="e.g. heated-swimming-pool"
                    className="w-full text-sm font-mono bg-neutral-50 border border-neutral-200 rounded-lg p-2.5 focus:bg-white focus:border-indigo-500 focus:outline-hidden transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1 font-display">
                    Category *
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-lg p-2.5 focus:bg-white focus:border-indigo-500 focus:outline-hidden transition font-display"
                  >
                    {CANONICAL_AMENITY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CANONICAL_AMENITY_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <AmenityIconPicker value={newIcon} onChange={setNewIcon} />

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-neutral-600 hover:bg-neutral-100 rounded-lg transition font-display cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCreate || !newName.trim()}
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-neutral-300 rounded-lg transition font-display cursor-pointer"
                >
                  {savingCreate ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    'Save Amenity'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MODAL DIALOG */}
      {editingAmenity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl border border-neutral-200">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
              <div className="flex items-center gap-2">
                <Edit3 className="h-5 w-5 text-indigo-600" />
                <h3 className="text-base font-bold text-neutral-900 font-display">
                  Edit Master Amenity
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingAmenity(null)}
                className="text-neutral-400 hover:text-neutral-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="flex items-start gap-2 p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-lg">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1 font-display">
                  Amenity Name *
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-lg p-2.5 focus:bg-white focus:border-indigo-500 focus:outline-hidden transition"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1 font-display">
                    Canonical Slug (Preserved)
                  </label>
                  <input
                    type="text"
                    value={editingAmenity.slug}
                    disabled
                    className="w-full text-sm font-mono bg-neutral-100 text-neutral-500 border border-neutral-200 rounded-lg p-2.5 cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1 font-display">
                    Category *
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-lg p-2.5 focus:bg-white focus:border-indigo-500 focus:outline-hidden transition font-display"
                  >
                    {CANONICAL_AMENITY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CANONICAL_AMENITY_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <AmenityIconPicker value={editIcon} onChange={setEditIcon} />

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setEditingAmenity(null)}
                  className="px-4 py-2 text-xs font-bold text-neutral-600 hover:bg-neutral-100 rounded-lg transition font-display cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || !editName.trim()}
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-neutral-300 rounded-lg transition font-display cursor-pointer"
                >
                  {savingEdit ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Updating...
                    </>
                  ) : (
                    'Update Amenity'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION DIALOG */}
      {deletingAmenity && (
        <AdminConfirmDialog
          isOpen={Boolean(deletingAmenity)}
          title={`Delete "${deletingAmenity.name}"?`}
          message={
            (deletingAmenity.totalAssociationCount ?? deletingAmenity.associationCount ?? 0) > 0
              ? `Cannot delete this amenity because it is currently linked to ${getDeleteBlockerSummary(deletingAmenity) || `${deletingAmenity.associationCount} entity record(s)`}. Remove all associations first.`
              : `Are you sure you want to permanently delete "${deletingAmenity.name}" from the master taxonomy? This operation cannot be undone.`
          }
          confirmLabel={
            (deletingAmenity.totalAssociationCount ?? deletingAmenity.associationCount ?? 0) > 0
              ? 'Blocked'
              : 'Delete Permanently'
          }
          isDestructive={true}
          onConfirm={
            (deletingAmenity.totalAssociationCount ?? deletingAmenity.associationCount ?? 0) > 0
              ? () => setDeletingAmenity(null)
              : handleDeleteConfirm
          }
          onCancel={() => {
            setDeletingAmenity(null);
            setDeleteError(null);
          }}
          isLoading={deletingLoading}
        />
      )}
    </div>
  );
}
