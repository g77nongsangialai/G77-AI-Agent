export const MAX_SAFE_VND_AMOUNT = 999_999_999_999; // < 1 nghìn tỷ VNĐ

export interface SmartMoneyParseResult {
  amount: number | null;
  isEmpty: boolean;
  isValid: boolean;
  isShorthand: boolean;
  /** Người dùng đang gõ dở cú pháp thập phân (VD: "1." hoặc "1.5" trước khi gõ "m") */
  isIncomplete: boolean;
  error: string | null;
}

/**
 * Nhân chuỗi thập phân dương với 10^power bằng số học chuỗi để tránh tuyệt đối
 * sai số dấu phẩy động (VD: "1.15" * 10^6 -> chính xác 1150000).
 */
function scaleDecimalStringToInt(numStr: string, power: number): number {
  const normalized = numStr.replace(",", ".");
  const [rawInt, rawFrac = ""] = normalized.split(".");
  const intPart = rawInt.replace(/^0+(?=\d)/, "") || "0";

  if (rawFrac.length <= power) {
    const padded = intPart + rawFrac.padEnd(power, "0");
    return Number(padded);
  }

  const head = intPart + rawFrac.slice(0, power);
  const nextDigit = Number(rawFrac[power] ?? "0");
  return Number(head) + (nextDigit >= 5 ? 1 : 0);
}

/**
 * Phân tích chuỗi nhập số tiền thông minh chuẩn Việt Nam:
 * - Số thường có/không dấu chấm hoặc dấu phẩy phân cách hàng nghìn: "40000", "40.000", "1,500,000"
 * - Cú pháp viết tắt: "40k", "1.5k", "1m", "1.5m", "1,5m", "2tr", "1.2tr", "1b", "1ty"
 * - Luôn trả về số nguyên VNĐ chính xác (integer), không lỗi làm tròn.
 */
export function parseSmartMoneyInput(raw: string): SmartMoneyParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      amount: null,
      isEmpty: true,
      isValid: false,
      isShorthand: false,
      isIncomplete: false,
      error: null,
    };
  }

  if (trimmed.startsWith("-")) {
    return {
      amount: null,
      isEmpty: false,
      isValid: false,
      isShorthand: false,
      isIncomplete: false,
      error: "Số tiền không được là số âm.",
    };
  }

  // Bỏ khoảng trắng và đơn vị tiền cuối chuỗi (đ, vnd, vnđ, đồng)
  const clean = trimmed
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/(vnđ|vnd|đồng|dong|đ)$/i, "");

  if (!clean) {
    return {
      amount: null,
      isEmpty: false,
      isValid: false,
      isShorthand: false,
      isIncomplete: false,
      error: "Vui lòng nhập số tiền hợp lệ.",
    };
  }

  // 1. Cú pháp viết tắt: 40k, 1.5k, 1m, 1.5m, 1,5m, 2tr, 1b, 1ty
  const shorthandMatch = clean.match(
    /^(\d+(?:[.,]\d+)?)(k|nghìn|nghin|m|tr|triệu|trieu|b|tỷ|ty)$/
  );
  if (shorthandMatch) {
    const numPart = shorthandMatch[1];
    const unit = shorthandMatch[2];
    const power =
      unit === "k" || unit === "nghìn" || unit === "nghin"
        ? 3
        : unit === "m" || unit === "tr" || unit === "triệu" || unit === "trieu"
          ? 6
          : 9;

    const amount = scaleDecimalStringToInt(numPart, power);
    if (!Number.isSafeInteger(amount) || amount > MAX_SAFE_VND_AMOUNT) {
      return {
        amount: null,
        isEmpty: false,
        isValid: false,
        isShorthand: true,
        isIncomplete: false,
        error: "Số tiền vượt quá giới hạn cho phép.",
      };
    }
    if (amount <= 0) {
      return {
        amount: 0,
        isEmpty: false,
        isValid: false,
        isShorthand: true,
        isIncomplete: false,
        error: "Số tiền phải lớn hơn 0 đ.",
      };
    }
    return {
      amount,
      isEmpty: false,
      isValid: true,
      isShorthand: true,
      isIncomplete: false,
      error: null,
    };
  }

  // 2. Đang gõ dở phần thập phân để chuẩn bị bấm k/m/tr (VD: "1.", "1.5", "1,5")
  if (/^\d+[.,]\d{0,2}$/.test(clean)) {
    return {
      amount: null,
      isEmpty: false,
      isValid: false,
      isShorthand: false,
      isIncomplete: true,
      error: "Hãy thêm đơn vị k hoặc m (VD: 1.5m = 1.500.000 đ) hoặc nhập số nguyên.",
    };
  }

  // 3. Số nguyên thuần hoặc có dấu chấm/phẩy phân cách hàng nghìn (40000, 40.000, 1.500.000)
  const isPureDigits = /^\d+$/.test(clean);
  const isGroupedNumber = /^\d{1,3}(?:[.,]\d{3})+$/.test(clean);

  if (isPureDigits || isGroupedNumber) {
    const digitsOnly = clean.replace(/[.,]/g, "");
    const amount = Number(digitsOnly);
    if (!Number.isSafeInteger(amount) || amount > MAX_SAFE_VND_AMOUNT) {
      return {
        amount: null,
        isEmpty: false,
        isValid: false,
        isShorthand: false,
        isIncomplete: false,
        error: "Số tiền vượt quá giới hạn cho phép.",
      };
    }
    return {
      amount,
      isEmpty: false,
      isValid: amount >= 0,
      isShorthand: false,
      isIncomplete: false,
      error: null,
    };
  }

  // 4. Trường hợp người dùng đang xóa bớt chữ số trong chuỗi đã có dấu chấm (VD: "40.00" từ "40.000")
  if (/^[\d.]+$/.test(clean) && !clean.endsWith(".") && !clean.startsWith(".")) {
    const parts = clean.split(".");
    // Nếu có >=2 dấu chấm hoặc phần sau dấu chấm > 2 chữ số (không phải thập phân 1.5) -> xem như chỉnh sửa số có dấu chấm hàng nghìn
    if (parts.length > 2 || (parts.length === 2 && parts[1].length >= 3)) {
      const digitsOnly = clean.replace(/\./g, "");
      const amount = Number(digitsOnly);
      if (Number.isSafeInteger(amount) && amount <= MAX_SAFE_VND_AMOUNT) {
        return {
          amount,
          isEmpty: false,
          isValid: true,
          isShorthand: false,
          isIncomplete: false,
          error: null,
        };
      }
    }
  }

  return {
    amount: null,
    isEmpty: false,
    isValid: false,
    isShorthand: false,
    isIncomplete: false,
    error: "Cú pháp số tiền không hợp lệ (VD: 40.000, 40k, 1.5m).",
  };
}

/**
 * Chuẩn hóa chuỗi khi người dùng đang chỉnh sửa ô nhập tiền có dấu chấm hàng nghìn.
 * Tránh nhầm lẫn giữa việc xóa bớt số 0 ("200.000" -> "200.00") với việc gõ dở thập phân ("1.5m").
 */
export function normalizeMoneyEditingText(
  prevText: string,
  nextRaw: string
): string {
  const prevTrim = prevText.trim();
  const nextTrim = nextRaw.trim();
  if (!nextTrim) return "";

  const prevWasGroupedInteger = /^\d{1,3}(?:\.\d{3})+$/.test(prevTrim);
  const isDeletion = nextRaw.length < prevText.length;

  if (prevWasGroupedInteger && isDeletion && /^[\d.]+$/.test(nextTrim)) {
    const digitsOnly = nextTrim.replace(/\./g, "");
    return digitsOnly;
  }

  return nextRaw;
}

/**
 * Định dạng số nguyên VNĐ với dấu chấm hàng nghìn (40000 -> "40.000").
 */
export function formatVndInteger(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  const intVal = Math.round(amount);
  return String(intVal).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

const DIGITS_VN = [
  "không",
  "một",
  "hai",
  "ba",
  "bốn",
  "năm",
  "sáu",
  "bảy",
  "tám",
  "chín",
];

function readThreeDigits(num: number, showZeroHundred: boolean): string {
  const hundreds = Math.floor(num / 100);
  const tens = Math.floor((num % 100) / 10);
  const units = num % 10;
  const parts: string[] = [];

  if (hundreds > 0 || showZeroHundred) {
    parts.push(`${DIGITS_VN[hundreds]} trăm`);
  }

  if (tens > 1) {
    parts.push(`${DIGITS_VN[tens]} mươi`);
    if (units === 1) parts.push("mốt");
    else if (units === 5) parts.push("lăm");
    else if (units > 0) parts.push(DIGITS_VN[units]);
  } else if (tens === 1) {
    parts.push("mười");
    if (units === 5) parts.push("lăm");
    else if (units > 0) parts.push(DIGITS_VN[units]);
  } else if (units > 0) {
    if (hundreds > 0 || showZeroHundred) {
      parts.push("linh");
    }
    parts.push(DIGITS_VN[units]);
  }

  return parts.join(" ");
}

/**
 * Đọc số tiền nguyên VNĐ thành chữ tiếng Việt chuẩn mực kế toán.
 */
export function numberToVietnameseWords(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return "";
  const intVal = Math.round(amount);
  if (intVal === 0) return "Không đồng";

  const units = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ"];
  const groups: number[] = [];
  let remaining = intVal;

  while (remaining > 0) {
    groups.push(remaining % 1000);
    remaining = Math.floor(remaining / 1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const hasHigherGroup = i < groups.length - 1;
    const text = readThreeDigits(g, hasHigherGroup);
    const unitLabel = units[i] ?? "";
    parts.push(unitLabel ? `${text} ${unitLabel}` : text);
  }

  const joined = `${parts.join(" ").trim()} đồng`;
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}
