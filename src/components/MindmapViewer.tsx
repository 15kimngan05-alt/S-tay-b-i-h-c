import React from 'react';
import { MindmapBranch } from '../types';
import { stripVietnameseTones } from '../utils/vietnamese';

interface MindmapViewerProps {
  centerTitle: string;
  branches: MindmapBranch[];
  highlightKeywords?: string[];
  compact?: boolean;
}

const BRANCH_PALETTES = [
  { border: 'border-blue-200', bg: 'bg-blue-50/60', dot: 'bg-blue-600', title: 'text-blue-950' },
  { border: 'border-emerald-200', bg: 'bg-emerald-50/60', dot: 'bg-emerald-600', title: 'text-emerald-950' },
  { border: 'border-amber-200', bg: 'bg-amber-50/60', dot: 'bg-amber-600', title: 'text-amber-950' },
  { border: 'border-indigo-200', bg: 'bg-indigo-50/60', dot: 'bg-indigo-600', title: 'text-indigo-950' },
  { border: 'border-teal-200', bg: 'bg-teal-50/60', dot: 'bg-teal-600', title: 'text-teal-950' },
];

export const MindmapViewer: React.FC<MindmapViewerProps> = ({
  centerTitle,
  branches,
  highlightKeywords = [],
  compact = false,
}) => {
  const normalizedHighlights = highlightKeywords.map((k) => stripVietnameseTones(k).trim()).filter(Boolean);

  const isHighlighted = (text: string) => {
    if (normalizedHighlights.length === 0) return false;
    const norm = stripVietnameseTones(text);
    return normalizedHighlights.some((h) => norm.includes(h) || h.includes(norm));
  };

  if (branches.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">
        Chưa có nhánh sơ đồ tư duy nào được thêm.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-center">
        <div className="inline-flex max-w-full items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-700 px-4 py-2.5 text-center text-sm font-semibold text-white shadow-xs">
          <span className="truncate">{centerTitle || 'Nội dung trọng tâm'}</span>
        </div>
      </div>

      <div className={`grid gap-3 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'}`}>
        {branches.map((branch, idx) => {
          const palette = BRANCH_PALETTES[idx % BRANCH_PALETTES.length];
          return (
            <div
              key={branch.id || idx}
              className={`rounded-xl border ${palette.border} ${palette.bg} p-3.5 transition-colors`}
            >
              <div className="flex items-start gap-2">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-xs ${palette.dot}`} aria-hidden="true" />
                <h4 className={`text-sm font-semibold leading-snug ${palette.title}`}>
                  {branch.title || `Nhánh ${idx + 1}`}
                </h4>
              </div>
              {branch.keywords.length > 0 && (
                <ul className="mt-2.5 space-y-1.5 pl-4">
                  {branch.keywords.map((kw, kIdx) => {
                    const matched = isHighlighted(kw);
                    return (
                      <li
                        key={kIdx}
                        className={`text-xs leading-relaxed ${
                          matched
                            ? 'rounded bg-amber-100/90 px-1.5 py-0.5 font-medium text-amber-950'
                            : 'text-slate-700'
                        }`}
                      >
                        <span className="mr-1.5 text-slate-400" aria-hidden="true">
                          —
                        </span>
                        {kw}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
