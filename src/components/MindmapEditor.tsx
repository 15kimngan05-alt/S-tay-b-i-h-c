import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { MindmapBranch } from '../types';

export interface MindmapEditorHandle {
  /**
   * Synchronously commits any typed-but-unsubmitted keyword inputs across all branches
   * and returns the latest MindmapBranch[] snapshot for immediate form submission.
   */
  commitPendingKeywords: () => MindmapBranch[];
}

interface MindmapEditorProps {
  branches: MindmapBranch[];
  onChange: (next: MindmapBranch[]) => void;
  titlePlaceholder?: string;
  keywordPlaceholder?: string;
}

function splitDraftKeywords(raw: string): string[] {
  return raw
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const MindmapEditor = forwardRef<MindmapEditorHandle, MindmapEditorProps>(
  (
    {
      branches,
      onChange,
      titlePlaceholder = 'Tên nhánh chính (VD: 1. Pha sáng)',
      keywordPlaceholder = 'Nhập ý ngắn / từ khóa rồi nhấn Enter...',
    },
    ref,
  ) => {
    const [draftKeywords, setDraftKeywords] = useState<Record<string, string>>({});

    // Keep synchronous refs so submit handlers always read the latest state even before re-render
    const branchesRef = useRef<MindmapBranch[]>(branches);
    branchesRef.current = branches;
    const draftKeywordsRef = useRef<Record<string, string>>(draftKeywords);
    draftKeywordsRef.current = draftKeywords;

    const commitBranches = (next: MindmapBranch[]) => {
      branchesRef.current = next;
      onChange(next);
    };

    const addBranch = () => {
      const current = branchesRef.current;
      const nextIndex = current.length + 1;
      const newBranch: MindmapBranch = {
        id: `branch_${Date.now()}_${nextIndex}`,
        title: `${nextIndex}. `,
        keywords: [],
      };
      commitBranches([...current, newBranch]);
    };

    const removeBranch = (branchId: string) => {
      commitBranches(branchesRef.current.filter((b) => b.id !== branchId));
      setDraftKeywords((prev) => {
        if (!(branchId in prev)) return prev;
        const copy = { ...prev };
        delete copy[branchId];
        draftKeywordsRef.current = copy;
        return copy;
      });
    };

    const updateBranchTitle = (branchId: string, title: string) => {
      commitBranches(
        branchesRef.current.map((b) => (b.id === branchId ? { ...b, title } : b)),
      );
    };

    const addKeywordToBranch = (branchId: string) => {
      const raw = (draftKeywordsRef.current[branchId] || '').trim();
      if (!raw) return;
      const parts = splitDraftKeywords(raw);
      if (parts.length === 0) return;
      commitBranches(
        branchesRef.current.map((b) =>
          b.id === branchId ? { ...b, keywords: [...b.keywords, ...parts] } : b,
        ),
      );
      setDraftKeywords((prev) => {
        const nextDrafts = { ...prev, [branchId]: '' };
        draftKeywordsRef.current = nextDrafts;
        return nextDrafts;
      });
    };

    const removeKeyword = (branchId: string, kIdx: number) => {
      commitBranches(
        branchesRef.current.map((b) =>
          b.id === branchId
            ? { ...b, keywords: b.keywords.filter((_, idx) => idx !== kIdx) }
            : b,
        ),
      );
    };

    useImperativeHandle(ref, () => ({
      commitPendingKeywords: () => {
        const currentBranches = branchesRef.current;
        const currentDrafts = draftKeywordsRef.current;
        let hasPending = false;

        const merged = currentBranches.map((b) => {
          const raw = (currentDrafts[b.id] || '').trim();
          if (!raw) return b;
          const parts = splitDraftKeywords(raw);
          if (parts.length === 0) return b;
          hasPending = true;
          return {
            ...b,
            keywords: [...b.keywords, ...parts],
          };
        });

        if (hasPending) {
          draftKeywordsRef.current = {};
          setDraftKeywords({});
          commitBranches(merged);
        }
        return merged;
      },
    }));

    return (
      <div className="space-y-3">
        {branches.map((branch, idx) => (
          <div
            key={branch.id}
            className="rounded-xl border border-slate-200 bg-white p-3.5 transition-colors focus-within:border-blue-300"
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-600 tabular-nums">
                {idx + 1}
              </span>
              <input
                type="text"
                value={branch.title}
                onChange={(e) => updateBranchTitle(branch.id, e.target.value)}
                placeholder={titlePlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => removeBranch(branch.id)}
                title="Xóa nhánh này"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2.5 pl-8 space-y-2">
              {branch.keywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {branch.keywords.map((kw, kIdx) => (
                    <span
                      key={kIdx}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        onClick={() => removeKeyword(branch.id, kIdx)}
                        aria-label={`Xóa từ khóa ${kw}`}
                        className="rounded text-slate-400 hover:text-rose-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draftKeywords[branch.id] || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftKeywords((prev) => {
                      const nextDrafts = { ...prev, [branch.id]: val };
                      draftKeywordsRef.current = nextDrafts;
                      return nextDrafts;
                    });
                  }}
                  onBlur={() => addKeywordToBranch(branch.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addKeywordToBranch(branch.id);
                    }
                  }}
                  placeholder={keywordPlaceholder}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => addKeywordToBranch(branch.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm ý
                </button>
              </div>
            </div>
          </div>
        ))}

        <button
          type="button"
          onClick={addBranch}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:border-blue-400 hover:bg-blue-50/50 hover:text-blue-700"
        >
          <Plus className="h-4 w-4" />
          Thêm nhánh chính
        </button>
      </div>
    );
  },
);

MindmapEditor.displayName = 'MindmapEditor';
