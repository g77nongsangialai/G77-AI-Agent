const vndFormatter = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 2,
});

export function formatMoneyInput(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function parseMoneyInput(formatted: string | number | null | undefined): number {
  if (formatted === null || formatted === undefined) return 0;
  const digits = String(formatted).replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

export function formatVND(amount: number): string {
  return vndFormatter.format(amount);
}

export function formatKg(weightKg: number): string {
  return `${numberFormatter.format(weightKg)} kg`;
}

export function formatCount(count: number, unit = "túi"): string {
  return `${numberFormatter.format(count)} ${unit}`;
}

export function todayLocalYmd(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function translateDatabaseError(raw: string): string {
  const msg = raw.trim();
  if (!msg) return "Đã xảy ra lỗi cơ sở dữ liệu.";

  if (/UNIQUE constraint failed:\s*accounts\.code/i.test(msg)) {
    return "Mã tài khoản đã tồn tại. Vui lòng nhập mã khác (ví dụ: TCB-MINH, TCB-BAO).";
  }
  if (/UNIQUE constraint failed:\s*transaction_categories\.code/i.test(msg)) {
    return "Mã danh mục thu chi đã tồn tại. Vui lòng chọn mã khác.";
  }
  if (/UNIQUE constraint failed:\s*rice_batches\.batch_code/i.test(msg)) {
    return "Mã lô gạo đã tồn tại trong sổ. Vui lòng kiểm tra lại.";
  }
  if (/UNIQUE constraint failed:\s*packaging_inventory\.sku_code/i.test(msg)) {
    return "Mã bao bì đã tồn tại trong kho.";
  }
  if (/UNIQUE constraint failed:\s*product_skus\.sku_code/i.test(msg)) {
    return "Mã thành phẩm (SKU) đã tồn tại. Vui lòng đặt mã khác.";
  }
  if (/UNIQUE constraint failed:\s*customers\.customer_code/i.test(msg)) {
    return "Mã khách hàng bị trùng, vui lòng thử lưu lại.";
  }
  if (/UNIQUE constraint failed:\s*orders\.order_code/i.test(msg)) {
    return "Mã đơn hàng bị trùng, vui lòng bấm lưu lại.";
  }
  if (/UNIQUE constraint failed:\s*financial_transactions\.tx_code/i.test(msg)) {
    return "Mã phiếu thu/chi bị trùng, vui lòng bấm lưu lại.";
  }
  if (/UNIQUE constraint failed:\s*packaging_logs\.log_code/i.test(msg)) {
    return "Mã nhật ký đóng gói bị trùng, vui lòng bấm lưu lại.";
  }
  if (/FOREIGN KEY constraint failed/i.test(msg)) {
    return "Dữ liệu đang được liên kết với bản ghi khác hoặc thiếu tài khoản/danh mục hợp lệ.";
  }
  if (/CHECK constraint failed/i.test(msg)) {
    return "Giá trị nhập vào không hợp lệ (số tiền hoặc số lượng vượt ngoài giới hạn cho phép).";
  }
  if (/database is locked|SQLITE_BUSY/i.test(msg)) {
    return "Sổ dữ liệu đang bận ghi thao tác trước đó, vui lòng thử lại sau giây lát.";
  }
  return msg;
}

export function getErrorMessage(
  err: unknown,
  fallback = "Đã xảy ra lỗi không xác định. Vui lòng thử lại."
): string {
  if (typeof err === "string") {
    return err.trim() ? translateDatabaseError(err) : fallback;
  }
  if (err instanceof Error) {
    return err.message.trim() ? translateDatabaseError(err.message) : fallback;
  }
  if (err && typeof err === "object") {
    const maybeMsg = (err as { message?: unknown; error?: unknown }).message;
    if (typeof maybeMsg === "string" && maybeMsg.trim()) {
      return translateDatabaseError(maybeMsg);
    }
    const maybeErr = (err as { error?: unknown }).error;
    if (typeof maybeErr === "string" && maybeErr.trim()) {
      return translateDatabaseError(maybeErr);
    }
  }
  return fallback;
}

export function formatDateVN(isoString: string | null): string {
  if (!isoString) return "";
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(isoString)
    ? `${isoString}T00:00:00`
    : isoString;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function formatDateTimeVN(isoString: string | null): string {
  if (!isoString) return "Chưa đồng bộ";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
