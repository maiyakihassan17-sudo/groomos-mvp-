import React, { useEffect, useState } from 'react';
import { Check, Loader2, Star, X } from 'lucide-react';
import { ShopLocation, StudioReview } from '../types/groomos';
import { apiFetch } from '../utils/apiClient';

interface StudioReviewsModalProps {
  shop: ShopLocation | null;
  defaultAuthorName?: string;
  onClose: () => void;
  onSummaryUpdated?: (shopId: string, rating: number, reviewCount: number) => void;
  onNotify?: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

interface ReviewSummary {
  averageRating: number;
  reviewCount: number;
  verifiedCount: number;
}

export const StudioReviewsModal: React.FC<StudioReviewsModalProps> = ({
  shop,
  defaultAuthorName = '',
  onClose,
  onSummaryUpdated,
  onNotify,
}) => {
  const [reviews, setReviews] = useState<StudioReview[]>([]);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [authorName, setAuthorName] = useState(defaultAuthorName);
  const [rating, setRating] = useState(5);
  const [styleTag, setStyleTag] = useState('');
  const [comment, setComment] = useState('');
  const [beforeNote, setBeforeNote] = useState('');
  const [afterNote, setAfterNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!shop) return;
    setStyleTag(shop.featuredService || shop.services[0]?.name || 'Studio Visit');
    setAuthorName(defaultAuthorName);
    setShowForm(false);
    setError('');
    setLoading(true);
    let cancelled = false;

    fetch(`/api/studios/${encodeURIComponent(shop.id)}/reviews`)
      .then((res) => res.json())
      .then((data: { reviews?: StudioReview[]; summary?: ReviewSummary }) => {
        if (cancelled) return;
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
        if (data.summary) setSummary(data.summary);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load studio reviews right now.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shop?.id, defaultAuthorName]);

  if (!shop) return null;

  const displayRating = summary?.averageRating ?? shop.rating;
  const displayCount = summary?.reviewCount ?? shop.reviewCount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authorName.trim() || !comment.trim()) {
      setError('Enter your name and a short review comment.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/studios/${encodeURIComponent(shop.id)}/reviews`, {
        method: 'POST',
        body: JSON.stringify({
          authorName: authorName.trim(),
          rating,
          styleTag: styleTag.trim() || shop.featuredService,
          comment: comment.trim(),
          beforeNote: beforeNote.trim() || undefined,
          afterNote: afterNote.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        review?: StudioReview;
        summary?: ReviewSummary;
        error?: string;
      };
      if (!res.ok || !data.review) {
        setError(data.error || 'Could not post review. Please try again.');
        return;
      }
      setReviews((prev) => [data.review!, ...prev]);
      if (data.summary) {
        setSummary(data.summary);
        onSummaryUpdated?.(shop.id, data.summary.averageRating, data.summary.reviewCount);
      }
      setComment('');
      setBeforeNote('');
      setAfterNote('');
      setShowForm(false);
      onNotify?.(`Review added for ${shop.name}`, 'emerald');
    } catch {
      setError('Network error while posting review. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-reviews-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#E4E4E7] pb-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#71717A]">
              {shop.district}, {shop.city ?? 'Abuja'}
            </p>
            <h2 id="studio-reviews-title" className="mt-0.5 text-lg font-bold text-[#09090B] truncate">
              {shop.name}
            </h2>
            <div className="mt-1 flex items-center gap-2 text-xs text-[#52525B] tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-[#09090B]">
                <Star className="h-3.5 w-3.5 fill-[#09090B] text-[#09090B]" aria-hidden="true" />
                {displayRating.toFixed(1)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{displayCount} ratings</span>
              {summary && summary.verifiedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#059669] font-medium">
                    {summary.verifiedCount} verified visits
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close studio reviews"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] text-[#52525B] hover:bg-[#F4F4F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#09090B]">Before &amp; After Guest Notes</h3>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="min-h-[38px] rounded-xl bg-[#09090B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
          >
            {showForm ? 'Cancel' : 'Write Review'}
          </button>
        </div>

        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="mt-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="rev-author" className="block text-xs font-medium text-[#09090B]">
                  Your Name
                </label>
                <input
                  id="rev-author"
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="e.g. Amina Y."
                  className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-[#09090B]">Rating</span>
                <div className="mt-1 flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRating(n)}
                      aria-label={`Rate ${n} stars`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          n <= rating ? 'fill-[#09090B] text-[#09090B]' : 'text-[#D4D4D8]'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="rev-style" className="block text-xs font-medium text-[#09090B]">
                Style / Service
              </label>
              <input
                id="rev-style"
                type="text"
                value={styleTag}
                onChange={(e) => setStyleTag(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="rev-before" className="block text-xs font-medium text-[#09090B]">
                  Before Note (optional)
                </label>
                <input
                  id="rev-before"
                  type="text"
                  value={beforeNote}
                  onChange={(e) => setBeforeNote(e.target.value)}
                  placeholder="e.g. Overgrown taper"
                  className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
                />
              </div>
              <div>
                <label htmlFor="rev-after" className="block text-xs font-medium text-[#09090B]">
                  After Note (optional)
                </label>
                <input
                  id="rev-after"
                  type="text"
                  value={afterNote}
                  onChange={(e) => setAfterNote(e.target.value)}
                  placeholder="e.g. Crisp lineup, clean blend"
                  className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="rev-comment" className="block text-xs font-medium text-[#09090B]">
                Review
              </label>
              <textarea
                id="rev-comment"
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="How was the chair wait, finish, and longevity?"
                className="mt-1 w-full rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs text-[#09090B]"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs font-medium text-[#DC2626]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#09090B] px-4 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Posting…
                </>
              ) : (
                'Post Review'
              )}
            </button>
          </form>
        )}

        <div className="mt-4 space-y-3">
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#71717A]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading reviews…
            </div>
          ) : reviews.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#E4E4E7] p-6 text-center text-xs text-[#71717A]">
              No written before-and-after notes yet. Be the first guest to review {shop.name}.
            </p>
          ) : (
            reviews.map((rev) => (
              <article
                key={rev.id}
                className="rounded-xl border border-[#E4E4E7] bg-white p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-[#09090B]">{rev.authorName}</span>
                      {rev.verifiedBooking && (
                        <span className="inline-flex items-center gap-1 font-medium text-[#059669]">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Verified Visit
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#71717A]">{rev.styleTag}</p>
                  </div>
                  <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#09090B] tabular-nums shrink-0">
                    <Star className="h-3 w-3 fill-[#09090B] text-[#09090B]" aria-hidden="true" />
                    {rev.rating.toFixed(1)}
                  </span>
                </div>

                {(rev.beforeNote || rev.afterNote) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    {rev.beforeNote && (
                      <div className="rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5">
                        <span className="font-semibold text-[#71717A]">Before: </span>
                        <span className="text-[#09090B]">{rev.beforeNote}</span>
                      </div>
                    )}
                    {rev.afterNote && (
                      <div className="rounded-lg bg-[#059669]/5 border border-[#059669]/20 px-2.5 py-1.5">
                        <span className="font-semibold text-[#059669]">After: </span>
                        <span className="text-[#09090B]">{rev.afterNote}</span>
                      </div>
                    )}
                  </div>
                )}

                <p className="text-xs leading-relaxed text-[#52525B]">{rev.comment}</p>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
