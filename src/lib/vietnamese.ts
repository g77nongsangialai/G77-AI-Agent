/**
 * Chuẩn hóa chuỗi tiếng Việt Unicode (NFC), rút gọn khoảng trắng thừa.
 */
export function normalizeVietnameseText(input: string): string {
  return input.normalize("NFC").trim().replace(/\s+/g, " ");
}

/**
 * Loại bỏ hoàn toàn dấu tiếng Việt (kể cả đ/Đ -> d) và chuyển về chữ thường
 * để tìm kiếm không phân biệt hoa/thường, có dấu hay không dấu.
 */
export function stripVietnameseDiacritics(input: string): string {
  return normalizeVietnameseText(input)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

/**
 * So khớp tìm kiếm tiếng Việt:
 * - Nếu người dùng gõ có dấu, kiểm tra khớp cả bản có dấu (lowercase) lẫn bản bỏ dấu.
 * - Trả về mức độ khớp để phục vụ xếp hạng gợi ý.
 */
export function matchVietnameseQuery(
  candidate: string,
  query: string
): "exact" | "prefix" | "word-prefix" | "substring" | null {
  const normCand = normalizeVietnameseText(candidate);
  const normQuery = normalizeVietnameseText(query);
  if (!normCand || !normQuery) return null;

  const strippedCand = stripVietnameseDiacritics(normCand);
  const strippedQuery = stripVietnameseDiacritics(normQuery);
  if (!strippedQuery) return null;

  const lowerCand = normCand.toLowerCase();
  const lowerQuery = normQuery.toLowerCase();
  const queryHasDiacritics = lowerQuery !== strippedQuery;

  // Khi người dùng gõ có dấu rõ ràng, ưu tiên kiểm tra khớp dấu; vẫn hỗ trợ tìm theo bỏ dấu nếu cần
  if (queryHasDiacritics) {
    if (lowerCand === lowerQuery) return "exact";
    if (lowerCand.startsWith(lowerQuery)) return "prefix";
    const words = lowerCand.split(" ");
    if (words.some((w) => w.startsWith(lowerQuery))) return "word-prefix";
    if (lowerCand.includes(lowerQuery)) return "substring";
    return null;
  }

  if (strippedCand === strippedQuery) return "exact";
  if (strippedCand.startsWith(strippedQuery)) return "prefix";
  const words = strippedCand.split(" ");
  if (words.some((w) => w.startsWith(strippedQuery))) return "word-prefix";
  if (strippedCand.includes(strippedQuery)) return "substring";

  // Hỗ trợ tìm nhiều từ khóa rời nhau (VD: "ship st25" khớp "Ship nhập gạo ST25 đợt 1")
  const queryTokens = strippedQuery.split(" ").filter(Boolean);
  if (
    queryTokens.length > 1 &&
    queryTokens.every((token) => strippedCand.includes(token))
  ) {
    return "substring";
  }

  return null;
}
