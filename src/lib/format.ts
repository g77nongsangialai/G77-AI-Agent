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
