import { MindmapBranch, Submission } from '../types';

/**
 * Unwrap nested JSON strings (e.g. double-encoded JSON from Google Apps Script / Sheets)
 * up to 3 levels until we reach an array/object or non-JSON scalar.
 */
export function unwrapJsonValue<T = unknown>(raw: unknown, fallback: T): T {
  let current: unknown = raw;
  for (let depth = 0; depth < 3; depth++) {
    if (current === null || current === undefined) return fallback;
    if (typeof current !== 'string') {
      return current as T;
    }
    const trimmed = current.trim();
    if (!trimmed) return fallback;
    try {
      current = JSON.parse(trimmed);
    } catch {
      return fallback;
    }
  }
  return (current ?? fallback) as T;
}

function splitKeywordString(raw: string): string[] {
  return raw
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractNodeLabel(node: Record<string, unknown>): string {
  const data =
    node.data && typeof node.data === 'object' ? (node.data as Record<string, unknown>) : null;
  const candidate =
    node.title ??
    node.label ??
    node.text ??
    node.name ??
    node.content ??
    node.branch ??
    node.topic ??
    data?.title ??
    data?.label ??
    data?.text ??
    data?.name ??
    data?.content ??
    '';
  return String(candidate || '').trim();
}

function extractNodeKeywords(node: Record<string, unknown>): string[] {
  const data =
    node.data && typeof node.data === 'object' ? (node.data as Record<string, unknown>) : null;
  const rawList =
    node.keywords ??
    node.items ??
    node.ideas ??
    node.points ??
    node.notes ??
    node.subBranches ??
    node.children ??
    data?.keywords ??
    data?.items ??
    data?.ideas;

  if (Array.isArray(rawList)) {
    const out: string[] = [];
    for (const entry of rawList) {
      if (typeof entry === 'string' || typeof entry === 'number') {
        const s = String(entry).trim();
        if (s) out.push(s);
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const lbl = extractNodeLabel(obj);
        if (lbl) out.push(lbl);
        const nested = extractNodeKeywords(obj);
        for (const n of nested) {
          if (n && n !== lbl) out.push(n);
        }
      }
    }
    return out;
  }

  if (typeof rawList === 'string') {
    return splitKeywordString(rawList);
  }
  return [];
}

function normalizeGraphNodesEdgesToBranches(
  rawNodes: unknown[],
  rawEdges: unknown[],
): MindmapBranch[] {
  interface GraphNode {
    id: string;
    label: string;
    keywords: string[];
    isRootHint: boolean;
  }

  const nodeMap = new Map<string, GraphNode>();
  const orderedIds: string[] = [];

  rawNodes.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id ?? obj.nodeId ?? obj.key ?? `n_${idx + 1}`).trim();
    const label = extractNodeLabel(obj);
    const keywords = extractNodeKeywords(obj);
    const rawType = String(obj.type ?? obj.kind ?? obj.role ?? '').toLowerCase();
    const isRootHint = rawType === 'root' || rawType === 'center' || obj.isRoot === true;
    if (!label && keywords.length === 0) return;
    nodeMap.set(id, { id, label, keywords, isRootHint });
    orderedIds.push(id);
  });

  if (nodeMap.size === 0) return [];

  const childrenByParent = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of orderedIds) {
    childrenByParent.set(id, []);
    inDegree.set(id, 0);
  }

  for (const edge of rawEdges) {
    if (!edge || typeof edge !== 'object') continue;
    const obj = edge as Record<string, unknown>;
    const source = String(obj.source ?? obj.from ?? obj.parent ?? obj.sourceId ?? '').trim();
    const target = String(obj.target ?? obj.to ?? obj.child ?? obj.targetId ?? '').trim();
    if (!source || !target || source === target) continue;
    if (!nodeMap.has(source) || !nodeMap.has(target)) continue;
    childrenByParent.get(source)!.push(target);
    inDegree.set(target, (inDegree.get(target) || 0) + 1);
  }

  const hasValidEdges = Array.from(childrenByParent.values()).some((arr) => arr.length > 0);
  if (!hasValidEdges) {
    return orderedIds.map((id, idx) => {
      const n = nodeMap.get(id)!;
      return {
        id: n.id || `b_${idx + 1}`,
        title: n.label || `Nhánh ${idx + 1}`,
        keywords: n.keywords,
      };
    });
  }

  const rootId =
    orderedIds.find((id) => nodeMap.get(id)?.isRootHint) ||
    orderedIds.find((id) => (inDegree.get(id) || 0) === 0) ||
    orderedIds[0];

  const collectDescendants = (startId: string, visited: Set<string>): string[] => {
    const out: string[] = [];
    const queue = [...(childrenByParent.get(startId) || [])];
    while (queue.length > 0) {
      const cid = queue.shift()!;
      if (visited.has(cid)) continue;
      visited.add(cid);
      const node = nodeMap.get(cid);
      if (node) {
        if (node.label) out.push(node.label);
        out.push(...node.keywords);
      }
      for (const grand of childrenByParent.get(cid) || []) {
        queue.push(grand);
      }
    }
    return out;
  };

  const directChildren = childrenByParent.get(rootId) || [];
  if (directChildren.length > 0) {
    const visited = new Set<string>([rootId]);
    const branches: MindmapBranch[] = [];
    directChildren.forEach((childId, idx) => {
      visited.add(childId);
      const childNode = nodeMap.get(childId);
      if (!childNode) return;
      const descendantLabels = collectDescendants(childId, visited);
      const allKeywords = Array.from(
        new Set([...childNode.keywords, ...descendantLabels].map((s) => s.trim()).filter(Boolean)),
      );
      if (childNode.label || allKeywords.length > 0) {
        branches.push({
          id: childNode.id || `b_${idx + 1}`,
          title: childNode.label || `Nhánh ${idx + 1}`,
          keywords: allKeywords,
        });
      }
    });
    // Include any disconnected nodes that were never visited
    for (const id of orderedIds) {
      if (visited.has(id)) continue;
      visited.add(id);
      const node = nodeMap.get(id)!;
      branches.push({
        id: node.id,
        title: node.label || `Nhánh ${branches.length + 1}`,
        keywords: node.keywords,
      });
    }
    if (branches.length > 0) return branches;
  }

  // Fallback if root had no direct children
  return orderedIds.map((id, idx) => {
    const n = nodeMap.get(id)!;
    return {
      id: n.id || `b_${idx + 1}`,
      title: n.label || `Nhánh ${idx + 1}`,
      keywords: n.keywords,
    };
  });
}

/**
 * Chuẩn hóa mọi định dạng sơ đồ tư duy hợp lệ (mảng MindmapBranch[],
 * object chứa branches/children, hoặc sơ đồ { nodes, edges }, hoặc chuỗi JSON lồng nhiều lớp)
 * về danh sách `MindmapBranch[]` sạch để hiển thị & đối chiếu đồng nhất.
 */
export function parseMindmapJsonToBranches(raw: unknown): MindmapBranch[] {
  const parsed = unwrapJsonValue<unknown>(raw, null);
  if (!parsed) return [];

  if (Array.isArray(parsed)) {
    return parsed
      .map((item, idx): MindmapBranch | null => {
        if (typeof item === 'string') {
          const clean = item.trim();
          if (!clean) return null;
          return { id: `b_${idx + 1}`, title: clean, keywords: [] };
        }
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const title = extractNodeLabel(obj);
        const keywords = Array.from(new Set(extractNodeKeywords(obj)));
        if (!title && keywords.length === 0) return null;
        return {
          id: String(obj.id || `b_${idx + 1}`),
          title: title || `Nhánh ${idx + 1}`,
          keywords,
        };
      })
      .filter((x): x is MindmapBranch => x !== null);
  }

  if (typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;

    // Case A: Graph format { nodes, edges }
    if (Array.isArray(obj.nodes)) {
      const edges = Array.isArray(obj.edges)
        ? obj.edges
        : Array.isArray(obj.links)
          ? obj.links
          : Array.isArray(obj.connections)
            ? obj.connections
            : [];
      const fromGraph = normalizeGraphNodesEdgesToBranches(obj.nodes, edges);
      if (fromGraph.length > 0) return fromGraph;
    }

    // Case B: Wrapped branch arrays
    const candidateArray =
      obj.branches ??
      obj.mindmapBranches ??
      obj.mindmap ??
      obj.items ??
      obj.children ??
      obj.data;
    if (candidateArray) {
      const nested = parseMindmapJsonToBranches(candidateArray);
      if (nested.length > 0) return nested;
    }

    // Case C: Single branch object
    const singleTitle = extractNodeLabel(obj);
    const singleKeywords = extractNodeKeywords(obj);
    if (singleTitle || singleKeywords.length > 0) {
      return [
        {
          id: String(obj.id || 'b_1'),
          title: singleTitle || 'Nhánh chính',
          keywords: singleKeywords,
        },
      ];
    }
  }

  return [];
}

export function cleanMindmapBranches(branches: MindmapBranch[]): MindmapBranch[] {
  return (branches || [])
    .map((b, idx) => ({
      id: String(b.id || `b_${idx + 1}`),
      title: String(b.title || '').trim(),
      keywords: Array.isArray(b.keywords)
        ? b.keywords.map((k) => String(k || '').trim()).filter(Boolean)
        : [],
    }))
    .filter((b) => b.title.length > 0 || b.keywords.length > 0);
}

export function serializeMindmapBranchesToJson(branches: MindmapBranch[]): string {
  return JSON.stringify(cleanMindmapBranches(branches));
}

function isNonEmptyMindmapJsonString(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '[]' || trimmed === '{}' || trimmed === 'null') return false;
  return parseMindmapJsonToBranches(trimmed).length > 0;
}

/**
 * Hợp nhất và chuẩn hóa `mindmapBranches` + `mindmapJson` từ mọi nguồn
 * (state cục bộ, form nộp bài, hoặc bản ghi đọc từ Google Sheets `BaiNop`).
 * Không bao giờ để giá trị rỗng `[]` ở một trường ghi đè mất dữ liệu thật ở trường còn lại.
 */
export function resolveSubmissionMindmap(
  source: Record<string, unknown>,
): { branches: MindmapBranch[]; mindmapJson: string } {
  const candidates: unknown[] = [
    source.mindmapJson,
    source.mindmapBranches,
    source.mindmap,
    source.mindmapData,
    source.soDoTuDuy,
    source.nodes ? { nodes: source.nodes, edges: source.edges || source.links || [] } : undefined,
  ];

  let bestBranches: MindmapBranch[] = [];
  for (const cand of candidates) {
    if (cand === undefined || cand === null) continue;
    const parsed = parseMindmapJsonToBranches(cand);
    if (parsed.length > 0) {
      bestBranches = parsed;
      break;
    }
  }

  let mindmapJson = '[]';
  if (isNonEmptyMindmapJsonString(source.mindmapJson)) {
    // Re-serialize cleanly if it was double-encoded so mindmapJson is always single-layer valid JSON
    const unwrapped = unwrapJsonValue<unknown>(source.mindmapJson, null);
    mindmapJson = unwrapped ? JSON.stringify(unwrapped) : serializeMindmapBranchesToJson(bestBranches);
  } else if (bestBranches.length > 0) {
    mindmapJson = serializeMindmapBranchesToJson(bestBranches);
  }

  return { branches: bestBranches, mindmapJson };
}

export function getSubmissionMindmapBranches(sub?: Partial<Submission> | null): MindmapBranch[] {
  if (!sub) return [];
  if (Array.isArray(sub.mindmapBranches) && sub.mindmapBranches.length > 0) {
    const cleaned = cleanMindmapBranches(sub.mindmapBranches);
    if (cleaned.length > 0) return cleaned;
  }
  if (sub.mindmapJson) {
    return parseMindmapJsonToBranches(sub.mindmapJson);
  }
  return [];
}
