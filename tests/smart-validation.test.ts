import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  findPossibleDuplicateTransaction,
  validateCashflowForm,
  type ValidationAccountInfo,
  type ValidationHistoryTx,
} from "../src/lib/smartValidation.ts";

const COMPANY_ACC: ValidationAccountInfo = {
  id: "acc-ocb",
  code: "OCB",
  name: "G77 - NongsanGiaLai",
  current_balance: 100_000,
  owner_type: "company",
};

const STAFF_ACC: ValidationAccountInfo = {
  id: "acc-minh",
  code: "TECHCOMBANK",
  name: "CHAU THAI NHAT MINH",
  current_balance: 0,
  owner_type: "staff",
};

const HISTORY: ValidationHistoryTx[] = [
  {
    id: "tx-1",
    tx_code: "PC-2612-10001",
    type: "expense",
    account_id: "acc-ocb",
    amount: 40_000,
    category_id: "cat-ship",
    category: "Cước vận chuyển",
    tx_date: "2026-12-28",
    note: "Ship nhập gạo đợt 1",
    is_confirmed: 1,
  },
  {
    id: "tx-2",
    tx_code: "PC-2612-10002",
    type: "expense",
    account_id: "acc-ocb",
    amount: 50_000,
    category_id: "cat-ship",
    category: "Cước vận chuyển",
    tx_date: "2026-12-28",
    note: "Phiếu chưa xác nhận",
    is_confirmed: 0,
  },
];

describe("Smart Validation — Duplicate Transaction Detection", () => {
  it("detects duplicate even when typed without diacritics or extra spaces", () => {
    const dup = findPossibleDuplicateTransaction(
      {
        txType: "expense",
        accountId: "acc-ocb",
        amount: 40_000,
        txDate: "2026-12-28",
        note: "  ship   nhap gao dot 1 ",
        categoryId: "cat-ship",
      },
      HISTORY
    );
    assert.ok(dup);
    assert.equal(dup.tx_code, "PC-2612-10001");
  });

  it("does not flag duplicate when date, account, amount, or note differs", () => {
    assert.equal(
      findPossibleDuplicateTransaction(
        {
          txType: "expense",
          accountId: "acc-ocb",
          amount: 40_000,
          txDate: "2026-12-27", // khác ngày
          note: "Ship nhập gạo đợt 1",
        },
        HISTORY
      ),
      null
    );

    assert.equal(
      findPossibleDuplicateTransaction(
        {
          txType: "expense",
          accountId: "acc-minh", // khác tài khoản
          amount: 40_000,
          txDate: "2026-12-28",
          note: "Ship nhập gạo đợt 1",
        },
        HISTORY
      ),
      null
    );

    assert.equal(
      findPossibleDuplicateTransaction(
        {
          txType: "expense",
          accountId: "acc-ocb",
          amount: 45_000, // khác số tiền
          txDate: "2026-12-28",
          note: "Ship nhập gạo đợt 1",
        },
        HISTORY
      ),
      null
    );

    assert.equal(
      findPossibleDuplicateTransaction(
        {
          txType: "expense",
          accountId: "acc-ocb",
          amount: 40_000,
          txDate: "2026-12-28",
          note: "Ship nhập gạo đợt 2", // khác nội dung
        },
        HISTORY
      ),
      null
    );
  });

  it("ignores unconfirmed history transactions", () => {
    const dup = findPossibleDuplicateTransaction(
      {
        txType: "expense",
        accountId: "acc-ocb",
        amount: 50_000,
        txDate: "2026-12-28",
        note: "Phiếu chưa xác nhận",
      },
      HISTORY
    );
    assert.equal(dup, null);
  });
});

describe("Smart Validation — Required Errors vs Non-Blocking Warnings", () => {
  it("blocks submit on missing required fields (account, amount, category)", () => {
    const res = validateCashflowForm({
      formMode: "expense",
      txType: "expense",
      referenceType: null,
      accountId: "",
      toAccountId: "",
      categoryId: "",
      categoryName: "",
      showCategory: true,
      amountRaw: "",
      amountParseError: null,
      txDate: "2026-12-28",
      note: "",
      sourceAccount: null,
      destAccount: null,
      transactions: HISTORY,
    });

    assert.equal(res.canSubmit, false);
    assert.ok(res.errors.some((e) => e.code === "missing_account"));
    assert.ok(res.errors.some((e) => e.code === "missing_category"));
    assert.ok(res.errors.some((e) => e.code === "invalid_amount"));
  });

  it("blocks submit on transfer when source equals destination", () => {
    const res = validateCashflowForm({
      formMode: "transfer",
      txType: "transfer",
      referenceType: null,
      accountId: "acc-ocb",
      toAccountId: "acc-ocb",
      categoryId: "",
      categoryName: "Chuyển tiền nội bộ",
      showCategory: false,
      amountRaw: "50000",
      amountParseError: null,
      txDate: "2026-12-28",
      note: "",
      sourceAccount: COMPANY_ACC,
      destAccount: COMPANY_ACC,
      transactions: HISTORY,
    });

    assert.equal(res.canSubmit, false);
    assert.ok(res.errors.some((e) => e.code === "same_source_dest"));
  });

  it("warns on overdraft while keeping canSubmit = true (negative balance supported)", () => {
    const res = validateCashflowForm({
      formMode: "expense",
      txType: "expense",
      referenceType: null,
      accountId: "acc-ocb",
      toAccountId: "",
      categoryId: "cat-ship",
      categoryName: "Cước vận chuyển",
      showCategory: true,
      amountRaw: "150000",
      amountParseError: null,
      txDate: "2026-12-28",
      note: "Chi mua bao bì",
      sourceAccount: COMPANY_ACC, // còn 100.000đ -> sau chi sẽ âm -50.000đ
      destAccount: null,
      transactions: HISTORY,
    });

    assert.equal(res.canSubmit, true);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some((w) => w.code === "overdraft_warning"));
  });

  it("emits non-blocking duplicate warning and still allows submit", () => {
    const res = validateCashflowForm({
      formMode: "expense",
      txType: "expense",
      referenceType: null,
      accountId: "acc-ocb",
      toAccountId: "",
      categoryId: "cat-ship",
      categoryName: "Cước vận chuyển",
      showCategory: true,
      amountRaw: "40000",
      amountParseError: null,
      txDate: "2026-12-28",
      note: "ship nhap gao dot 1",
      sourceAccount: COMPANY_ACC,
      destAccount: null,
      transactions: HISTORY,
    });

    assert.equal(res.canSubmit, true);
    assert.equal(res.hasDuplicateWarning, true);
    assert.equal(res.errors.length, 0);
    assert.equal(res.warnings[0].matchedTxCode, "PC-2612-10001");
  });

  it("does not emit overdraft warning on income transactions", () => {
    const res = validateCashflowForm({
      formMode: "income",
      txType: "income",
      referenceType: null,
      accountId: "acc-minh",
      toAccountId: "",
      categoryId: "cat-sale",
      categoryName: "Bán gạo",
      showCategory: true,
      amountRaw: "200000",
      amountParseError: null,
      txDate: "2026-12-28",
      note: "Thu tiền khách",
      sourceAccount: STAFF_ACC,
      destAccount: null,
      transactions: HISTORY,
    });

    assert.equal(res.canSubmit, true);
    assert.equal(res.warnings.length, 0);
  });
});
