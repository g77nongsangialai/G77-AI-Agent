import {
  matchVietnameseQuery,
  normalizeVietnameseText,
  stripVietnameseDiacritics,
} from "./vietnamese.ts";

export interface AutocompleteTransactionRecord {
  id: string;
  type: string;
  category_id: string | null;
  category: string;
  note: string | null;
  tx_date: string;
  created_at: string;
  is_confirmed: number;
}

export interface NoteSuggestionItem {
  /** Nội dung hiển thị đẹp nhất (bản mới nhất từ lịch sử) */
  text: string;
  /** Khóa chuẩn hóa bỏ dấu để gộp trùng */
  normalizedKey: string;
  /** Tổng số lần xuất hiện trong lịch sử */
  frequency: number;
  /** Số lần xuất hiện khớp đúng danh mục đang chọn */
  categoryFrequency: number;
  /** Ngày giao dịch gần nhất (YYYY-MM-DD) */
  lastUsedDate: string;
  /** Danh mục gần nhất gắn với nội dung này */
  lastCategory: string;
  /** Điểm xếp hạng (cao hơn đứng trên) */
  score: number;
}

export interface BuildNoteIndexOptions {
  /** Loại giao dịch hiện tại (income | expense | advance | reimbursement | transfer) */
  currentType?: string | null;
  /** ID danh mục đang chọn (nếu có) */
  currentCategoryId?: string | null;
  /** Tên danh mục đang chọn (dự phòng khi category_id null) */
  currentCategoryName?: string | null;
}

export interface AutocompleteIndexEntry {
  text: string;
  normalizedKey: string;
  frequency: number;
  categoryFrequency: number;
  typeFrequency: number;
  lastUsedDate: string;
  lastCreatedAt: string;
  lastCategory: string;
}

/**
 * Xây dựng bảng chỉ mục gợi ý gọn nhẹ (O(n)) từ lịch sử giao dịch đã ghi thành công.
 * Chỉ lấy trường `note` (nội dung), tuyệt đối không đính kèm `amount` để tránh tự điền số tiền.
 */
export function buildNoteSuggestionIndex(
  transactions: ReadonlyArray<AutocompleteTransactionRecord>,
  options: BuildNoteIndexOptions = {}
): AutocompleteIndexEntry[] {
  const { currentType, currentCategoryId, currentCategoryName } = options;
  const normCatName = currentCategoryName
    ? stripVietnameseDiacritics(currentCategoryName)
    : "";

  const grouped = new Map<string, AutocompleteIndexEntry>();

  for (const tx of transactions) {
    if (tx.is_confirmed !== 1) continue;
    const rawNote = tx.note ? normalizeVietnameseText(tx.note) : "";
    if (!rawNote) continue;

    const key = stripVietnameseDiacritics(rawNote);
    if (!key) continue;

    const matchesCategory = Boolean(
      (currentCategoryId && tx.category_id === currentCategoryId) ||
        (normCatName && stripVietnameseDiacritics(tx.category) === normCatName)
    );
    const matchesType = Boolean(currentType && tx.type === currentType);

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        text: rawNote,
        normalizedKey: key,
        frequency: 1,
        categoryFrequency: matchesCategory ? 1 : 0,
        typeFrequency: matchesType ? 1 : 0,
        lastUsedDate: tx.tx_date || "",
        lastCreatedAt: tx.created_at || "",
        lastCategory: tx.category || "",
      });
    } else {
      existing.frequency += 1;
      if (matchesCategory) existing.categoryFrequency += 1;
      if (matchesType) existing.typeFrequency += 1;

      const isNewer =
        tx.tx_date > existing.lastUsedDate ||
        (tx.tx_date === existing.lastUsedDate &&
          tx.created_at > existing.lastCreatedAt);
      if (isNewer) {
        existing.text = rawNote;
        existing.lastUsedDate = tx.tx_date || existing.lastUsedDate;
        existing.lastCreatedAt = tx.created_at || existing.lastCreatedAt;
        existing.lastCategory = tx.category || existing.lastCategory;
      }
    }
  }

  return Array.from(grouped.values());
}

/**
 * Tính điểm gần đây dựa trên số ngày cách mốc tham chiếu (mặc định hôm nay).
 */
function computeRecencyBonus(
  lastUsedDate: string,
  referenceDateMs: number
): number {
  if (!lastUsedDate) return 0;
  const ts = Date.parse(`${lastUsedDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(ts)) return 0;
  const diffDays = Math.max(0, Math.floor((referenceDateMs - ts) / 86_400_000));
  if (diffDays <= 3) return 28;
  if (diffDays <= 7) return 22;
  if (diffDays <= 14) return 16;
  if (diffDays <= 30) return 10;
  if (diffDays <= 90) return 5;
  return 1;
}

/**
 * Truy vấn danh sách gợi ý phù hợp nhất khi người dùng bắt đầu nhập.
 * Trả về [] nếu ô nhập đang trống để giữ giao diện thoáng.
 */
export function queryNoteSuggestions(
  index: ReadonlyArray<AutocompleteIndexEntry>,
  query: string,
  limit = 7,
  referenceDate = new Date()
): NoteSuggestionItem[] {
  const cleanQuery = normalizeVietnameseText(query);
  if (!cleanQuery) return [];

  const refMs = referenceDate.getTime();
  const scored: NoteSuggestionItem[] = [];

  for (const entry of index) {
    const matchKind = matchVietnameseQuery(entry.text, cleanQuery);
    if (!matchKind) continue;

    // Nếu người dùng đã gõ y hệt 100% nội dung (kể cả dấu) thì không cần lặp lại nếu chỉ có mỗi nó
    const matchWeight =
      matchKind === "exact"
        ? 120
        : matchKind === "prefix"
          ? 90
          : matchKind === "word-prefix"
            ? 65
            : 40;

    // Ưu tiên danh mục đang chọn -> tần suất -> độ gần đây
    const categoryBonus =
      entry.categoryFrequency > 0
        ? 45 + Math.min(20, entry.categoryFrequency * 4)
        : 0;
    const typeBonus = entry.typeFrequency > 0 ? 12 : 0;
    const frequencyBonus = Math.min(35, Math.round(Math.log2(entry.frequency + 1) * 14));
    const recencyBonus = computeRecencyBonus(entry.lastUsedDate, refMs);

    const score =
      matchWeight + categoryBonus + typeBonus + frequencyBonus + recencyBonus;

    scored.push({
      text: entry.text,
      normalizedKey: entry.normalizedKey,
      frequency: entry.frequency,
      categoryFrequency: entry.categoryFrequency,
      lastUsedDate: entry.lastUsedDate,
      lastCategory: entry.lastCategory,
      score,
    });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.lastUsedDate.localeCompare(a.lastUsedDate) ||
      b.frequency - a.frequency
  );

  return scored.slice(0, Math.max(1, limit));
}
