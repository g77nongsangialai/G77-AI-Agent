import { stripVietnameseDiacritics } from "./vietnamese.ts";
import { formatVndInteger } from "./smartMoney.ts";

export type ValidationSeverity = "error" | "warning";

export type ValidationField =
  | "account"
  | "toAccount"
  | "category"
  | "amount"
  | "txDate"
  | "note"
  | "form";

export interface ValidationIssue {
  code:
    | "missing_account"
    | "missing_dest_account"
    | "same_source_dest"
    | "missing_category"
    | "invalid_amount"
    | "invalid_date"
    | "possible_duplicate"
    | "overdraft_warning";
  severity: ValidationSeverity;
  field: ValidationField;
  message: string;
  matchedTxCode?: string;
}

export interface ValidationAccountInfo {
  id: string;
  code: string;
  name: string;
  current_balance: number;
  owner_type?: "company" | "staff";
}

export interface ValidationHistoryTx {
  id: string;
  tx_code: string;
  type: string;
  account_id: string;
  amount: number;
  category_id: string | null;
  category: string;
  tx_date: string;
  note: string | null;
  is_confirmed: number;
}

export interface CashflowValidationInput {
  formMode:
    | "expense"
    | "income"
    | "staff_paid_for_shop"
    | "shop_repay_staff"
    | "transfer";
  txType: "income" | "expense" | "transfer" | "advance" | "reimbursement";
  referenceType: string | null;
  accountId: string;
  toAccountId: string;
  categoryId: string;
  categoryName: string;
  showCategory: boolean;
  amountRaw: string;
  amountParseError: string | null;
  txDate: string;
  note: string;
  sourceAccount: ValidationAccountInfo | null;
  destAccount: ValidationAccountInfo | null;
  transactions: ReadonlyArray<ValidationHistoryTx>;
}

export interface CashflowValidationResult {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  hasDuplicateWarning: boolean;
  canSubmit: boolean;
}

/**
 * Tìm giao dịch có khả năng trùng trong lịch sử đã xác nhận dựa trên:
 * Ngày giao dịch + Tài khoản + Số tiền + Loại giao dịch + Nội dung (chuẩn hóa tiếng Việt không dấu).
 */
export function findPossibleDuplicateTransaction(
  candidate: {
    txType: string;
    accountId: string;
    amount: number;
    txDate: string;
    note: string;
    categoryId?: string | null;
    categoryName?: string | null;
  },
  transactions: ReadonlyArray<ValidationHistoryTx>
): ValidationHistoryTx | null {
  if (!candidate.accountId || !candidate.txDate || candidate.amount <= 0) {
    return null;
  }

  const normNote = stripVietnameseDiacritics(candidate.note || "");
  const normCategory = stripVietnameseDiacritics(candidate.categoryName || "");

  for (const tx of transactions) {
    if (tx.is_confirmed !== 1) continue;
    if (tx.tx_date !== candidate.txDate) continue;
    if (tx.account_id !== candidate.accountId) continue;
    if (tx.amount !== candidate.amount) continue;
    if (tx.type !== candidate.txType) continue;

    const txNormNote = stripVietnameseDiacritics(tx.note || "");

    // Nếu cả 2 đều có nội dung -> so khớp nội dung chuẩn hóa (có dấu / không dấu)
    if (normNote && txNormNote) {
      if (normNote === txNormNote) {
        return tx;
      }
      continue;
    }

    // Nếu cả 2 đều không có nội dung -> so khớp theo danh mục
    if (!normNote && !txNormNote) {
      const sameCategory =
        (candidate.categoryId && tx.category_id === candidate.categoryId) ||
        (normCategory && stripVietnameseDiacritics(tx.category) === normCategory);
      if (sameCategory) {
        return tx;
      }
    }
  }

  return null;
}

/**
 * Kiểm tra hợp lệ toàn diện cho phiếu Thu / Chi / Chi hộ:
 * - Tách bạch hoàn toàn Lỗi bắt buộc (errors -> chặn ghi sổ)
 *   và Cảnh báo không bắt buộc (warnings -> vẫn cho phép ghi sổ).
 */
export function validateCashflowForm(
  input: CashflowValidationInput
): CashflowValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  // 1. Lỗi bắt buộc: Tài khoản nguồn
  if (!input.accountId || !input.sourceAccount) {
    errors.push({
      code: "missing_account",
      severity: "error",
      field: "account",
      message:
        input.formMode === "staff_paid_for_shop"
          ? "Vui lòng chọn Tài khoản nhân viên chi hộ."
          : input.formMode === "shop_repay_staff"
            ? "Vui lòng chọn Tài khoản nguồn (Công ty)."
            : "Vui lòng chọn tài khoản tiền mặt hoặc ngân hàng.",
    });
  }

  // 2. Lỗi bắt buộc: Tài khoản đích (Chuyển nội bộ & Shop trả tiền chi hộ)
  const needsDest =
    input.formMode === "transfer" || input.formMode === "shop_repay_staff";
  if (needsDest) {
    if (!input.toAccountId || !input.destAccount) {
      errors.push({
        code: "missing_dest_account",
        severity: "error",
        field: "toAccount",
        message:
          input.formMode === "shop_repay_staff"
            ? "Vui lòng chọn Tài khoản đích (Nhân viên)."
            : "Vui lòng chọn tài khoản đích nhận chuyển khoản.",
      });
    } else if (input.toAccountId === input.accountId) {
      errors.push({
        code: "same_source_dest",
        severity: "error",
        field: "toAccount",
        message: "Tài khoản đích phải khác tài khoản nguồn.",
      });
    }
  }

  // 3. Lỗi bắt buộc: Danh mục (chỉ áp dụng cho Thực thu / Thực chi)
  if (input.showCategory && !input.categoryId) {
    errors.push({
      code: "missing_category",
      severity: "error",
      field: "category",
      message: "Vui lòng chọn danh mục thu/chi.",
    });
  }

  // 4. Lỗi bắt buộc: Số tiền nguyên VND > 0
  const parsedAmount = Number(input.amountRaw);
  const amountValid =
    !input.amountParseError &&
    input.amountRaw.trim().length > 0 &&
    Number.isSafeInteger(parsedAmount) &&
    parsedAmount > 0;

  if (!amountValid) {
    errors.push({
      code: "invalid_amount",
      severity: "error",
      field: "amount",
      message:
        input.amountParseError ||
        "Vui lòng nhập số tiền nguyên hợp lệ lớn hơn 0 đ (VD: 40.000, 40k, 1.5m).",
    });
  }

  // 5. Lỗi bắt buộc: Ngày giao dịch
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.txDate.trim())) {
    errors.push({
      code: "invalid_date",
      severity: "error",
      field: "txDate",
      message: "Vui lòng chọn ngày giao dịch hợp lệ.",
    });
  }

  // 6. Cảnh báo KHÔNG bắt buộc (chỉ kiểm tra khi số tiền & tài khoản đã có giá trị)
  if (amountValid && input.sourceAccount) {
    // 6a. Cảnh báo chi vượt số dư (vẫn giữ cơ chế cho phép ghi số âm)
    const decreasesSource =
      input.txType === "expense" ||
      input.txType === "transfer" ||
      input.txType === "advance" ||
      (input.txType === "reimbursement" &&
        input.referenceType === "shop_repay_staff");

    if (decreasesSource) {
      const projectedBalance = input.sourceAccount.current_balance - parsedAmount;
      if (projectedBalance < 0) {
        const absProjected = formatVndInteger(Math.abs(projectedBalance));
        warnings.push({
          code: "overdraft_warning",
          severity: "warning",
          field: "amount",
          message:
            input.formMode === "staff_paid_for_shop"
              ? `Sau phiếu chi hộ này, tài khoản nhân viên "${input.sourceAccount.name}" sẽ ghi nhận âm -${absProjected} đ (Shop nợ nhân viên).`
              : `Chi vượt số dư hiện có: sau giao dịch, tài khoản "${input.sourceAccount.name}" sẽ còn -${absProjected} đ (hệ thống vẫn cho phép ghi số âm).`,
        });
      }
    }

    // 6b. Cảnh báo nghi trùng giao dịch
    if (/^\d{4}-\d{2}-\d{2}$/.test(input.txDate.trim())) {
      const dup = findPossibleDuplicateTransaction(
        {
          txType: input.txType,
          accountId: input.accountId,
          amount: parsedAmount,
          txDate: input.txDate,
          note: input.note,
          categoryId: input.showCategory ? input.categoryId : null,
          categoryName: input.categoryName,
        },
        input.transactions
      );

      if (dup) {
        warnings.push({
          code: "possible_duplicate",
          severity: "warning",
          field: "form",
          matchedTxCode: dup.tx_code,
          message: `Có khả năng trùng với phiếu ${dup.tx_code} (cùng ngày, cùng tài khoản, cùng số tiền ${formatVndInteger(dup.amount)} đ và cùng nội dung).`,
        });
      }
    }
  }

  return {
    errors,
    warnings,
    hasDuplicateWarning: warnings.some((w) => w.code === "possible_duplicate"),
    canSubmit: errors.length === 0,
  };
}
