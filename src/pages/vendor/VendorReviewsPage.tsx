import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ArrowDownWideNarrow,
  Check,
  Eye,
  EyeOff,
  MessageSquareReply,
  Search,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useWebSocket } from '../../hooks/useWebSocket';
import { Pagination } from '../../components/Pagination';
import { ConfirmDeleteModal } from '../../components/ConfirmDeleteModal';
import { Modal } from '../../components/Modal';
import type { Review, ReviewStatus } from '../../shared/types';

const PAGE_SIZE = 10;

type SortKey = 'newest' | 'oldest' | 'rating_desc' | 'rating_asc';

const STATUS_STYLES: Record<ReviewStatus, { label: string; cls: string }> = {
  pending: { label: 'Pending', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  published: { label: 'Published', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  hidden: { label: 'Hidden', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`w-3.5 h-3.5 ${n <= value ? 'text-amber-500 fill-amber-500' : 'text-slate-300'}`}
        />
      ))}
    </span>
  );
}

export default function VendorReviewsPage() {
  const { apiFetch, can, vendor: authVendor, user } = useAuth();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewStatus>('all');
  const [sort, setSort] = useState<SortKey>('newest');
  const [page, setPage] = useState(1);

  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    review: Review;
    status: ReviewStatus;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Review | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);

  const canApprove = can('reviews', 'approve');
  const canHide = can('reviews', 'hide');
  const canReply = can('reviews', 'reply');
  const canDeleteReview = can('reviews', 'delete');

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ reviews: Review[] }>('/api/vendor/reviews');
      setReviews(data.reviews || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // Live-sync: the server broadcasts `review:updated` to the vendor room when
  // a customer submits a review on the public site (or any review changes).
  // Refetch so new reviews appear without a manual reload; the shared socket
  // falls back to polling automatically on hosts without WebSocket support.
  const wsRooms = [
    user?.vendorId ? `vendor:${user.vendorId}` : '',
    authVendor?.id ? `vendor:${authVendor.id}` : '',
  ].filter(Boolean);
  useWebSocket(wsRooms, (evt) => {
    if (evt.type === 'review:updated') void load();
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = reviews.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.customerName.toLowerCase().includes(q) ||
        r.message.toLowerCase().includes(q) ||
        (r.vendorReply || '').toLowerCase().includes(q)
      );
    });
    list = [...list].sort((a, b) => {
      switch (sort) {
        case 'oldest':
          return a.createdAt.localeCompare(b.createdAt);
        case 'rating_desc':
          return b.rating - a.rating || b.createdAt.localeCompare(a.createdAt);
        case 'rating_asc':
          return a.rating - b.rating || b.createdAt.localeCompare(a.createdAt);
        default:
          return b.createdAt.localeCompare(a.createdAt);
      }
    });
    return list;
  }, [reviews, search, statusFilter, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const counts = useMemo(
    () => ({
      all: reviews.length,
      pending: reviews.filter((r) => r.status === 'pending').length,
      published: reviews.filter((r) => r.status === 'published').length,
      hidden: reviews.filter((r) => r.status === 'hidden').length,
    }),
    [reviews]
  );

  const applyStatus = async (review: Review, status: ReviewStatus) => {
    setBusyId(review.id);
    setError('');
    try {
      const data = await apiFetch<{ review: Review }>(`/api/vendor/reviews/${review.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setReviews((prev) => prev.map((r) => (r.id === review.id ? data.review : r)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
      setConfirmAction(null);
    }
  };

  const saveReply = async (review: Review) => {
    const text = (replyDraft[review.id] ?? review.vendorReply ?? '').trim();
    if (!text) return;
    setBusyId(review.id);
    setError('');
    try {
      const data = await apiFetch<{ review: Review }>(`/api/vendor/reviews/${review.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ vendorReply: text }),
      });
      setReviews((prev) => prev.map((r) => (r.id === review.id ? data.review : r)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const removeReply = async (review: Review) => {
    setBusyId(review.id);
    setError('');
    try {
      const data = await apiFetch<{ review: Review }>(`/api/vendor/reviews/${review.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ clearReply: true }),
      });
      setReviews((prev) => prev.map((r) => (r.id === review.id ? data.review : r)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const deleteReview = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await apiFetch(`/api/vendor/reviews/${deleteTarget.id}`, { method: 'DELETE' });
      setReviews((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const allFilteredSelected = filtered.length > 0 && filtered.every((r) => selectedIds.includes(r.id));

  const toggleSelectReview = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllReviews = () => {
    setSelectedIds(allFilteredSelected ? [] : filtered.map((r) => r.id));
  };

  const deleteReviewsBulk = async () => {
    if (!bulkDeleteIds) return;
    setBusyId('bulk');
    setError('');
    try {
      const results = await Promise.allSettled(
        bulkDeleteIds.map((id) => apiFetch(`/api/vendor/reviews/${id}`, { method: 'DELETE' }))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      const succeededIds = new Set(bulkDeleteIds.filter((_, i) => results[i].status === 'fulfilled'));
      setReviews((prev) => prev.filter((r) => !succeededIds.has(r.id)));
      setSelectedIds((prev) => prev.filter((id) => !succeededIds.has(id)));
      setBulkDeleteIds(null);
      if (failed > 0) {
        setError(`${failed} review(s) could not be deleted.`);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <VendorLayout moduleKey="reviews" title="Reviews & Feedback">
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950">Reviews &amp; Feedback</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Moderate customer reviews before they appear on your public website.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 font-semibold">
              {counts.pending} pending
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
              {counts.published} published
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 font-semibold">
              {counts.hidden} hidden
            </span>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
        )}

        {/* Filters */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by customer name, review, or reply..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </div>
          <div className="flex gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as typeof statusFilter);
                setPage(1);
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="all">All statuses ({counts.all})</option>
              <option value="pending">Pending ({counts.pending})</option>
              <option value="published">Published ({counts.published})</option>
              <option value="hidden">Hidden ({counts.hidden})</option>
            </select>
            <div className="relative">
              <ArrowDownWideNarrow className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm bg-white appearance-none"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="rating_desc">Highest rated</option>
                <option value="rating_asc">Lowest rated</option>
              </select>
            </div>
          </div>
        </div>

        {/* Bulk select bar */}
        {canDeleteReview && filtered.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllReviews}
                className="w-4 h-4 accent-slate-900 cursor-pointer"
              />
              Select all ({filtered.length})
            </label>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setBulkDeleteIds(selectedIds)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Selected ({selectedIds.length})
              </button>
            )}
          </div>
        )}

        {/* Review list */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500">Loading reviews...</div>
          ) : pageItems.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No reviews match the current filters.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {pageItems.map((r) => {
                const st = STATUS_STYLES[r.status];
                const busy = busyId === r.id;
                return (
                  <li
                    key={r.id}
                    className={`p-4 sm:p-5 space-y-3 rounded-lg ${
                      selectedIds.includes(r.id) ? 'bg-red-50/50 ring-1 ring-red-200' : ''
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 flex items-start gap-2.5">
                        {canDeleteReview && (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(r.id)}
                            onChange={() => toggleSelectReview(r.id)}
                            className="mt-1 w-4 h-4 accent-slate-900 cursor-pointer shrink-0"
                            aria-label={`Select review by ${r.customerName}`}
                          />
                        )}
                        <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-semibold text-slate-900 truncate">{r.customerName}</p>
                          <Stars value={r.rating} />
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${st.cls}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          {new Date(r.createdAt).toLocaleString()}
                          {r.customerPhone ? ` · ${r.customerPhone}` : ''}
                          {r.customerEmail ? ` · ${r.customerEmail}` : ''}
                        </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        {r.status !== 'published' && canApprove && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmAction({ review: r, status: 'published' })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Eye className="w-3.5 h-3.5" /> Show on Website
                          </button>
                        )}
                        {r.status !== 'hidden' && canHide && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmAction({ review: r, status: 'hidden' })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <EyeOff className="w-3.5 h-3.5" /> Don't Show
                          </button>
                        )}
                        {r.status === 'hidden' && canHide && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmAction({ review: r, status: 'pending' })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Move to Pending
                          </button>
                        )}
                        {canDeleteReview && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteTarget(r)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                            aria-label="Delete review"
                            title="Delete review permanently"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                      {r.message || <span className="text-slate-400 italic">No written feedback</span>}
                    </p>

                    {r.vendorReply && (
                      <div className="rounded-lg bg-sky-50 border border-sky-100 px-3.5 py-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">
                          Your reply{r.repliedAt ? ` · ${new Date(r.repliedAt).toLocaleDateString()}` : ''}
                        </p>
                        <p className="text-sm text-slate-700 mt-0.5 whitespace-pre-wrap">{r.vendorReply}</p>
                      </div>
                    )}

                    {canReply && (
                      <div className="flex gap-2">
                        <input
                          value={replyDraft[r.id] ?? r.vendorReply ?? ''}
                          onChange={(e) => setReplyDraft((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          placeholder={r.vendorReply ? 'Edit your public reply...' : 'Write a public reply to this customer...'}
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                        />
                        <button
                          type="button"
                          disabled={busy || !(replyDraft[r.id] ?? r.vendorReply ?? '').trim()}
                          onClick={() => saveReply(r)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          style={{ backgroundColor: authVendor?.settings.primaryColor || '#0F172A' }}
                        >
                          <Send className="w-3.5 h-3.5" /> {r.vendorReply ? 'Update' : 'Reply'}
                        </button>
                        {r.vendorReply && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => removeReply(r)}
                            className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <Pagination
            total={filtered.length}
            page={safePage}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            itemLabel="reviews"
          />
        </div>
      </div>

      {/* Confirmation for publish / hide */}
      <AnimatePresence>
      {confirmAction && (
        <Modal
          onClose={() => setConfirmAction(null)}
          panelClassName="max-w-md p-6 space-y-4"
          ariaLabel="Confirm review status change"
          disableBackdropClose={busyId === confirmAction.review.id}
        >
            <h3 className="font-display text-lg font-bold text-slate-950">
              {confirmAction.status === 'published'
                ? 'Show review on website?'
                : confirmAction.status === 'hidden'
                  ? "Don't show this review?"
                  : 'Move review back to pending?'}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {confirmAction.status === 'published'
                ? `"${confirmAction.review.customerName}"'s ${confirmAction.review.rating}-star review will become publicly visible on your restaurant page immediately.`
                : confirmAction.status === 'hidden'
                  ? `"${confirmAction.review.customerName}"'s review will be hidden from your public website. You can restore it later.`
                  : `"${confirmAction.review.customerName}"'s review will return to the pending queue and stay off your public website.`}
            </p>
            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmAction.review.id}
                onClick={() => applyStatus(confirmAction.review, confirmAction.status)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer disabled:opacity-60 ${
                  confirmAction.status === 'published' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-800 hover:bg-slate-900'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                {confirmAction.status === 'published' ? 'Publish Review' : confirmAction.status === 'hidden' ? 'Hide Review' : 'Move to Pending'}
              </button>
            </div>
        </Modal>
      )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Review"
        itemName={deleteTarget?.customerName}
        description="This permanently removes the review from your dashboard. This cannot be undone."
        confirmLabel="Delete Review"
        deleting={busyId === deleteTarget?.id}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={deleteReview}
      />

      <ConfirmDeleteModal
        open={Boolean(bulkDeleteIds)}
        title="Delete Selected Reviews"
        itemName={`${bulkDeleteIds?.length ?? 0} review(s)`}
        description="This permanently removes the selected reviews from your dashboard. This cannot be undone."
        confirmLabel="Delete Reviews"
        deleting={busyId === 'bulk'}
        onCancel={() => setBulkDeleteIds(null)}
        onConfirm={deleteReviewsBulk}
      />
    </VendorLayout>
  );
}
