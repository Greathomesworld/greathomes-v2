'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Upload,
  FileSpreadsheet,
  X,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Search,
  RefreshCw,
  ShieldCheck,
  Copy,
} from 'lucide-react';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import {
  CANONICAL_AMENITY_CATEGORIES,
  CANONICAL_AMENITY_CATEGORY_LABELS,
  normalizeAmenitySlug,
} from '@/src/domain/amenities/amenityTaxonomy';
import type {
  BulkImportPreviewSummary,
  EvaluatedBulkImportRow,
} from '@/src/domain/amenities/amenityBulkImport';
import { AmenityIconPicker } from './AmenityIconPicker';

interface AmenityBulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportSuccess: () => void;
}

interface CommitResult {
  insertedCount: number;
  skippedCount: number;
  skippedSlugs: string[];
  categoryBreakdown: Record<string, number>;
  message: string;
}

type ModalStep = 'upload' | 'preview' | 'result';

export function AmenityBulkImportModal({
  isOpen,
  onClose,
  onImportSuccess,
}: AmenityBulkImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<ModalStep>('upload');
  const [csvText, setCsvText] = useState('');
  const [sourceFilename, setSourceFilename] = useState<string | null>(null);

  const [previewRows, setPreviewRows] = useState<EvaluatedBulkImportRow[]>([]);
  const [summary, setSummary] = useState<BulkImportPreviewSummary | null>(null);
  const [existingMasterCount, setExistingMasterCount] = useState<number>(0);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);

  const [confirmCommit, setConfirmCommit] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<CommitResult | null>(null);

  const resetModal = () => {
    setStep('upload');
    setCsvText('');
    setSourceFilename(null);
    setPreviewRows([]);
    setSummary(null);
    setSelectedRowIds(new Set());
    setSearchQuery('');
    setCategoryFilter('ALL');
    setStatusFilter('ALL');
    setHasUnsavedEdits(false);
    setConfirmCommit(false);
    setError(null);
    setCommitResult(null);
  };

  const handleClose = () => {
    resetModal();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv') && !file.type.includes('text')) {
      setError('Please upload a valid .csv file.');
      return;
    }
    try {
      const text = await file.text();
      setCsvText(text);
      setSourceFilename(file.name);
      setError(null);
    } catch {
      setError('Unable to read the selected CSV file.');
    }
  };

  const runPreviewRequest = async (payload: {
    csvText?: string;
    rows?: EvaluatedBulkImportRow[];
    useCleanedMasterCsv?: boolean;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/amenities/bulk-import', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'preview',
          sourceFilename: sourceFilename || undefined,
          ...payload,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || `Failed to validate CSV preview (HTTP ${res.status}).`);
      }

      const rows: EvaluatedBulkImportRow[] = json.rows || [];
      if (typeof json.sourceFilename === 'string' && json.sourceFilename) {
        setSourceFilename(json.sourceFilename);
      }
      setPreviewRows(rows);
      setSummary(json.summary || null);
      setExistingMasterCount(json.existingMasterCount ?? 0);

      const defaultSelected = new Set<string>();
      for (const row of rows) {
        if (row.selectedByDefault) {
          defaultSelected.add(row.rowId);
        }
      }
      setSelectedRowIds(defaultSelected);
      setHasUnsavedEdits(false);
      setConfirmCommit(false);
      setStep('preview');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Preview validation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRowEdit = (
    rowId: string,
    field: 'slug' | 'category' | 'icon',
    value: string
  ) => {
    setPreviewRows((prev) =>
      prev.map((row) =>
        row.rowId === rowId
          ? {
              ...row,
              [field]: field === 'slug' ? normalizeAmenitySlug(value) : value,
            }
          : row
      )
    );
    setHasUnsavedEdits(true);
    setConfirmCommit(false);
  };

  const handleRevalidateEdits = () => {
    void runPreviewRequest({ rows: previewRows });
  };

  const toggleRowSelection = (rowId: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const selectAllValid = () => {
    const next = new Set<string>();
    for (const row of previewRows) {
      if (row.status === 'READY_TO_IMPORT' || row.status === 'SEMANTIC_OVERLAP') {
        next.add(row.rowId);
      }
    }
    setSelectedRowIds(next);
  };

  const selectReadyOnly = () => {
    const next = new Set<string>();
    for (const row of previewRows) {
      if (row.status === 'READY_TO_IMPORT') {
        next.add(row.rowId);
      }
    }
    setSelectedRowIds(next);
  };

  const clearSelection = () => {
    setSelectedRowIds(new Set());
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return previewRows.filter((row) => {
      if (categoryFilter !== 'ALL' && row.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.slug.toLowerCase().includes(q) ||
        row.icon.toLowerCase().includes(q) ||
        (row.sourceNumber && row.sourceNumber.toLowerCase().includes(q))
      );
    });
  }, [previewRows, searchQuery, categoryFilter, statusFilter]);

  const selectedImportableRows = useMemo(
    () =>
      previewRows.filter(
        (row) =>
          selectedRowIds.has(row.rowId) &&
          (row.status === 'READY_TO_IMPORT' || row.status === 'SEMANTIC_OVERLAP')
      ),
    [previewRows, selectedRowIds]
  );

  const handleCommitImport = async () => {
    if (!confirmCommit || selectedImportableRows.length === 0 || hasUnsavedEdits) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/amenities/bulk-import', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'commit',
          confirmCommit: true,
          sourceFilename,
          rows: selectedImportableRows.map((r) => ({
            rowNumber: r.rowNumber,
            sourceNumber: r.sourceNumber,
            name: r.name,
            category: r.category,
            slug: r.slug,
            icon: r.icon,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || `Bulk import failed (HTTP ${res.status}).`);
      }

      setCommitResult({
        insertedCount: json.insertedCount ?? 0,
        skippedCount: json.skippedCount ?? 0,
        skippedSlugs: json.skippedSlugs ?? [],
        categoryBreakdown: json.categoryBreakdown ?? {},
        message: json.message || 'Bulk import completed.',
      });
      setStep('result');
      onImportSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to commit bulk import.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-xs font-body">
      <div className="bg-white rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl border border-neutral-200 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200/80 flex items-center justify-between bg-neutral-50/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-neutral-900 font-display">
                Bulk Import Master Amenities (CSV)
              </h2>
              <p className="text-xs text-neutral-500">
                Read-only validation, duplicate &amp; semantic overlap detection, and selective transactional import.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200/60 rounded-lg transition cursor-pointer"
            aria-label="Close bulk import modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium rounded-xl">
              <XCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: UPLOAD / PASTE CSV */}
          {step === 'upload' && (
            <div className="space-y-5">
              {/* Verified Workspace Master Catalogue Direct Preview */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/80">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span className="text-sm font-bold text-neutral-900 font-display">
                      Verified 200-Amenity Master Catalogue Ready
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600">
                    Load <span className="font-mono text-neutral-800">data/amenities/Great_Homes_200_Amenities_Cleaned.csv</span> directly into the read-only validation preview (zero database writes until explicit Commit).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void runPreviewRequest({ useCleanedMasterCsv: true })}
                  className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-neutral-300 rounded-xl transition font-display cursor-pointer shadow-xs"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading Preview...
                    </>
                  ) : (
                    <>
                      <FileSpreadsheet className="h-4 w-4" />
                      Load &amp; Preview 200-Amenity CSV
                    </>
                  )}
                </button>
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-neutral-300 hover:border-indigo-400 bg-neutral-50/70 hover:bg-indigo-50/30 rounded-2xl p-8 text-center cursor-pointer transition-colors"
              >
                <Upload className="h-9 w-9 text-indigo-500 mx-auto mb-3" />
                <p className="text-sm font-bold text-neutral-900 font-display">
                  {sourceFilename ? `Loaded: ${sourceFilename}` : 'Upload Cleaned Amenity Master CSV'}
                </p>
                <p className="text-xs text-neutral-500 mt-1 max-w-lg mx-auto">
                  Required columns: <span className="font-mono text-neutral-700">Amenity Name</span>,{' '}
                  <span className="font-mono text-neutral-700">Canonical Category</span>,{' '}
                  <span className="font-mono text-neutral-700">Proposed Icon Key</span> (optional:{' '}
                  <span className="font-mono text-neutral-700">Proposed Slug</span>). Max 2 MB / 1,000 rows.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-neutral-700 font-display">
                  Or Paste CSV Content Directly
                </label>
                <textarea
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  rows={8}
                  placeholder="Source #,Amenity Name,Canonical Category,Proposed Slug,Proposed Icon Key&#10;1,Swimming Pool,WELLNESS,swimming-pool,waves"
                  className="w-full text-xs font-mono bg-neutral-50 border border-neutral-200 rounded-xl p-3 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-neutral-100">
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>Preview step is strictly read-only. Zero database records are modified until final commit.</span>
                </div>
                <button
                  type="button"
                  disabled={!csvText.trim() || loading}
                  onClick={() => void runPreviewRequest({ csvText })}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-neutral-300 rounded-xl transition font-display cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Validating CSV...
                    </>
                  ) : (
                    'Validate & Preview Import'
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: READ-ONLY VALIDATION PREVIEW */}
          {step === 'preview' && summary && (
            <div className="space-y-5">
              {sourceFilename && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>
                      Read-Only Preview Source:{' '}
                      <strong className="font-mono">{sourceFilename}</strong>
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-700 font-display">
                    No database changes made yet
                  </span>
                </div>
              )}

              {/* Summary KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <div className="text-[11px] font-semibold text-neutral-500 font-display uppercase">Total Parsed</div>
                  <div className="text-xl font-bold text-neutral-900 font-display mt-0.5">{summary.totalRows}</div>
                  <div className="text-[11px] text-neutral-400">Existing DB: {existingMasterCount}</div>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-emerald-700 font-display uppercase">Ready to Import</div>
                  <div className="text-xl font-bold text-emerald-800 font-display mt-0.5">{summary.readyCount}</div>
                  <div className="text-[11px] text-emerald-600">Clean new records</div>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div className="text-[11px] font-semibold text-amber-800 font-display uppercase">Semantic Overlap</div>
                  <div className="text-xl font-bold text-amber-900 font-display mt-0.5">{summary.semanticOverlapCount}</div>
                  <div className="text-[11px] text-amber-700">Selectable with review</div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-600 font-display uppercase">Exact Duplicates</div>
                  <div className="text-xl font-bold text-slate-800 font-display mt-0.5">{summary.exactDuplicateCount}</div>
                  <div className="text-[11px] text-slate-500">Auto-skipped safely</div>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200">
                  <div className="text-[11px] font-semibold text-rose-700 font-display uppercase">Validation Errors</div>
                  <div className="text-xl font-bold text-rose-800 font-display mt-0.5">{summary.validationErrorCount}</div>
                  <div className="text-[11px] text-rose-600">Blocked until fixed</div>
                </div>
              </div>

              {/* Category Distribution Strip */}
              <div className="p-3.5 bg-neutral-50 border border-neutral-200/80 rounded-xl">
                <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 font-display mb-2">
                  Category Distribution Across Parsed Batch
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CANONICAL_AMENITY_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(categoryFilter === cat ? 'ALL' : cat)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors font-display cursor-pointer ${
                        categoryFilter === cat
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-neutral-700 border-neutral-200 hover:border-indigo-300'
                      }`}
                    >
                      {cat}: <span className="font-mono">{summary.categoryDistribution[cat] ?? 0}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Filter & Bulk Selection Bar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter rows by name, slug, or icon..."
                      className="text-xs pl-8 pr-3 py-2 w-64 bg-neutral-50 border border-neutral-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="text-xs font-semibold bg-neutral-50 border border-neutral-200 rounded-lg px-2.5 py-2 text-neutral-700 font-display"
                    aria-label="Filter by validation status"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="READY_TO_IMPORT">Ready to Import</option>
                    <option value="SEMANTIC_OVERLAP">Semantic Overlap</option>
                    <option value="EXACT_DUPLICATE">Exact Duplicate</option>
                    <option value="VALIDATION_ERROR">Validation Error</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={selectAllValid}
                    className="px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 font-display cursor-pointer"
                  >
                    Select All Valid ({summary.readyCount + summary.semanticOverlapCount})
                  </button>
                  <button
                    type="button"
                    onClick={selectReadyOnly}
                    className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 font-display cursor-pointer"
                  >
                    Ready Only ({summary.readyCount})
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="px-2.5 py-1.5 text-xs font-semibold text-neutral-600 bg-neutral-100 hover:bg-neutral-200 rounded-lg font-display cursor-pointer"
                  >
                    Deselect All
                  </button>
                  {hasUnsavedEdits && (
                    <button
                      type="button"
                      onClick={handleRevalidateEdits}
                      disabled={loading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg font-display cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                      Re-Validate Edits
                    </button>
                  )}
                </div>
              </div>

              {/* Preview Table */}
              <div className="border border-neutral-200 rounded-xl overflow-hidden">
                <div className="max-h-[340px] overflow-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-neutral-100 border-b border-neutral-200 text-[10px] font-bold uppercase tracking-wider text-neutral-500 font-display">
                      <tr>
                        <th className="py-2.5 px-3 w-10 text-center">Pick</th>
                        <th className="py-2.5 px-2 w-12">#</th>
                        <th className="py-2.5 px-3">Amenity Name</th>
                        <th className="py-2.5 px-3">Slug (Editable)</th>
                        <th className="py-2.5 px-3">Category</th>
                        <th className="py-2.5 px-3">Icon</th>
                        <th className="py-2.5 px-3">Validation Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {filteredRows.map((row) => {
                        const isSelectable =
                          row.status === 'READY_TO_IMPORT' || row.status === 'SEMANTIC_OVERLAP';
                        const isChecked = selectedRowIds.has(row.rowId);

                        return (
                          <tr
                            key={row.rowId}
                            className={
                              row.status === 'VALIDATION_ERROR'
                                ? 'bg-rose-50/40'
                                : row.status === 'EXACT_DUPLICATE'
                                  ? 'bg-neutral-50/80 opacity-75'
                                  : row.status === 'SEMANTIC_OVERLAP'
                                    ? 'bg-amber-50/35'
                                    : 'hover:bg-neutral-50/60'
                            }
                          >
                            <td className="py-2 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!isSelectable}
                                onChange={() => toggleRowSelection(row.rowId)}
                                className="h-4 w-4 rounded border-neutral-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-40 cursor-pointer"
                                aria-label={`Select ${row.name}`}
                              />
                            </td>
                            <td className="py-2 px-2 font-mono text-neutral-400">
                              {row.sourceNumber || row.rowNumber}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-neutral-900 font-display">{row.name}</div>
                              {row.warning && (
                                <div className="text-[11px] text-amber-700 mt-0.5">{row.warning}</div>
                              )}
                              {row.errors.length > 0 && (
                                <div className="text-[11px] text-rose-700 mt-0.5">
                                  {row.errors.join(' ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={row.slug}
                                onChange={(e) => handleRowEdit(row.rowId, 'slug', e.target.value)}
                                className="w-44 font-mono text-[11px] px-2 py-1 bg-white border border-neutral-200 rounded focus:border-indigo-500 focus:outline-hidden"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <select
                                value={row.category}
                                onChange={(e) => handleRowEdit(row.rowId, 'category', e.target.value)}
                                className="text-[11px] font-semibold px-2 py-1 bg-white border border-neutral-200 rounded font-display"
                              >
                                {CANONICAL_AMENITY_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2 px-3">
                              <AmenityIconPicker
                                compact
                                value={row.icon}
                                onChange={(iconKey) => handleRowEdit(row.rowId, 'icon', iconKey)}
                              />
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {row.status === 'READY_TO_IMPORT' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px] font-display">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Ready
                                </span>
                              )}
                              {row.status === 'SEMANTIC_OVERLAP' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold text-[10px] font-display">
                                  <AlertTriangle className="h-3 w-3" />
                                  Overlap Review
                                </span>
                              )}
                              {row.status === 'EXACT_DUPLICATE' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold text-[10px] font-display">
                                  <Copy className="h-3 w-3" />
                                  Exact Duplicate
                                </span>
                              )}
                              {row.status === 'VALIDATION_ERROR' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold text-[10px] font-display">
                                  <XCircle className="h-3 w-3" />
                                  Error
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Explicit Confirmation Footer */}
              <div className="p-4 bg-neutral-50 border border-neutral-200 rounded-xl space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmCommit}
                    disabled={hasUnsavedEdits || selectedImportableRows.length === 0}
                    onChange={(e) => setConfirmCommit(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>
                    I confirm importing{' '}
                    <strong className="font-display text-neutral-900">
                      {selectedImportableRows.length} validated master amenity record(s)
                    </strong>{' '}
                    into the active environment. Existing amenities will be preserved untouched and exact duplicates skipped idempotently.
                  </span>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setStep('upload')}
                    className="px-3.5 py-2 text-xs font-bold text-neutral-600 hover:bg-neutral-200/70 rounded-lg font-display cursor-pointer"
                  >
                    Back to Upload
                  </button>

                  <button
                    type="button"
                    disabled={
                      !confirmCommit ||
                      hasUnsavedEdits ||
                      selectedImportableRows.length === 0 ||
                      loading
                    }
                    onClick={() => void handleCommitImport()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-neutral-300 rounded-xl transition font-display cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Importing...
                      </>
                    ) : (
                      `Import ${selectedImportableRows.length} Selected Amenities`
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: RESULT SUMMARY */}
          {step === 'result' && commitResult && (
            <div className="py-6 text-center space-y-5 max-w-xl mx-auto">
              <div className="h-14 w-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-neutral-900 font-display">
                  Bulk Import Completed
                </h3>
                <p className="text-sm text-neutral-600 mt-1">{commitResult.message}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-left">
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-xs font-semibold text-emerald-700 font-display">Inserted</div>
                  <div className="text-2xl font-bold text-emerald-900 font-display">
                    {commitResult.insertedCount}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-slate-100 border border-slate-200">
                  <div className="text-xs font-semibold text-slate-600 font-display">Skipped Duplicates</div>
                  <div className="text-2xl font-bold text-slate-900 font-display">
                    {commitResult.skippedCount}
                  </div>
                </div>
              </div>

              {Object.keys(commitResult.categoryBreakdown).length > 0 && (
                <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 text-left space-y-2">
                  <div className="text-xs font-bold text-neutral-600 font-display uppercase">
                    Inserted Category Breakdown
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(commitResult.categoryBreakdown).map(([cat, count]) => (
                      <span
                        key={cat}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-neutral-200 text-neutral-800 font-display"
                      >
                        {CANONICAL_AMENITY_CATEGORY_LABELS[cat as keyof typeof CANONICAL_AMENITY_CATEGORY_LABELS] || cat}:{' '}
                        <span className="font-mono">{count}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleClose}
                className="px-6 py-2.5 text-xs font-bold text-white bg-neutral-900 hover:bg-neutral-800 rounded-xl font-display cursor-pointer"
              >
                Done &amp; Return to Amenities Directory
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
