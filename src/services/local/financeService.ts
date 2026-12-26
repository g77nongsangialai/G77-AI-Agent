import {
  generateUuid,
  getInMemorySeedStore,
  getSqliteClient,
  nowIsoUtc,
  runInTransaction,
} from "@/db/client";
import { SEED_IDS } from "@/db/seed";
import type {
  Account,
  AccountOwnerType,
  AccountType,
  AuditLog,
  CategoryFlowType,
  Customer,
  FinancialTransaction,
  FinancialTxType,
  TransactionCategory,
} from "@/types/domain";
import type { UUID } from "@/types/common";

export interface CreateAccountInput {
  code: string;
  name: string;
  account_type: AccountType;
  owner_type?: AccountOwnerType;
  bank_name?: string | null;
  account_number?: string | null;
  opening_balance: number;
}

export interface UpdateAccountInput {
  id: UUID;
  name: string;
  account_type?: AccountType;
  owner_type?: AccountOwnerType;
  bank_name?: string | null;
  account_number?: string | null;
  opening_balance?: number;
  is_active: number;
}

export interface CreateCategoryInput {
  code: string;
  name: string;
  flow_type: CategoryFlowType;
  description?: string | null;
}

export interface CreateFinanceTxInput {
  type: FinancialTxType;
  account_id: UUID;
  to_account_id?: UUID | null;
  category_id?: UUID | null;
  category: string;
  amount: number;
  related_person?: string | null;
  reference_type?: string | null;
  tx_date: string;
  note?: string | null;
}

export interface CreateAdjustmentInput {
  original_tx_id: UUID;
  /** Số tiền đúng mới sau điều chỉnh (> 0) */
  corrected_amount: number;
  reason: string;
  tx_date: string;
}

export interface TransactionFilter {
  fromDate?: string;
  toDate?: string;
  type?: FinancialTxType | "all";
  accountId?: UUID | "all";
  relatedPerson?: string;
  search?: string;
}

export interface StaffAdvanceSummary {
  related_person: string;
  staff_account_id?: UUID | null;
  staff_account_code?: string | null;
  /** Tổng tiền nhân viên tự bỏ túi chi hộ cho shop */
  total_staff_paid: number;
  /** Tổng tiền shop đã chuyển trả lại cho nhân viên */
  total_shop_repaid: number;
  /** Shop còn đang thiếu nhân viên (> 0 là shop cần trả lại) */
  shop_owes_staff: number;
  /** Tổng tiền nhân viên tạm ứng từ quỹ shop */
  total_advanced: number;
  /** Tổng tiền nhân viên đã hoàn trả về quỹ shop */
  total_reimbursed: number;
  /** Nhân viên còn đang giữ của shop (> 0 là nhân viên cần nộp lại) */
  staff_owes_shop: number;
  /** Tổng số còn tồn đọng (tương thích ngược) */
  outstanding: number;
  tx_count: number;
  last_tx_date: string;
}

export interface DebtOverview {
  staffSummaries: StaffAdvanceSummary[];
  debtCustomers: Customer[];
  totalShopOwesStaff: number;
  totalStaffOwesShop: number;
  totalCustomersOweShop: number;
}

export interface AccountReconciliationRow {
  accountId: UUID;
  code: string;
  name: string;
  openingBalance: number;
  computedBalance: number;
  storedBalance: number;
  diff: number;
  isMatched: boolean;
}

function buildTxCode(type: FinancialTxType, isAdjustment = false): string {
  const map: Record<FinancialTxType, string> = {
    income: "PT",
    expense: "PC",
    transfer: "CK",
    advance: "TU",
    reimbursement: "HU",
  };
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(10000 + Math.random() * 90000));
  return `${isAdjustment ? "DC-" : ""}${map[type]}-${yy}${mm}-${rand}`;
}

/**
 * Giao dịch có ghi có (+amount) vào tài khoản đích `to_account_id`:
 * - Chuyển tiền nội bộ (`transfer`)
 * - Shop trả lại tiền chi hộ từ TK Công ty sang TK Nhân viên (`reimbursement` + `shop_repay_staff`)
 */
export function hasDestinationCredit(
  type: FinancialTxType,
  referenceType?: string | null
): boolean {
  return (
    type === "transfer" ||
    (type === "reimbursement" && referenceType === "shop_repay_staff")
  );
}

/**
 * Quy ước biến động số dư tài khoản nguồn (`account_id`) cho từng loại giao dịch:
 * - income: +amount
 * - expense: -amount
 * - transfer: -amount ở account_id và +amount ở to_account_id
 * - advance (bao gồm `staff_paid_for_shop` trên TK nhân viên): -amount (TK nhân viên âm xuống để biết đang thiếu tiền)
 * - reimbursement + `shop_repay_staff`: -amount ở TK nguồn (Công ty) và +amount ở TK đích (Nhân viên)
 * - reimbursement khác: +amount
 */
export function getSourceAccountDelta(
  type: FinancialTxType,
  amount: number,
  referenceType?: string | null
): number {
  if (type === "income") return amount;
  if (type === "expense" || type === "transfer" || type === "advance") {
    return -amount;
  }
  if (type === "reimbursement") {
    if (referenceType === "shop_repay_staff") return -amount;
    return amount;
  }
  return 0;
}

export const financeService = {
  async listAccounts(): Promise<Account[]> {
    const db = await getSqliteClient();
    if (!db) {
      return [...getInMemorySeedStore().accounts]
        .map((a) => ({
          ...a,
          owner_type: (a.owner_type === "staff" ? "staff" : "company") as AccountOwnerType,
        }))
        .sort((a, b) => a.code.localeCompare(b.code));
    }
    const rows = await db.select<Account[]>(
      "SELECT * FROM accounts ORDER BY owner_type ASC, code ASC"
    );
    return rows.map((a) => ({
      ...a,
      owner_type: (a.owner_type === "staff" ? "staff" : "company") as AccountOwnerType,
    }));
  },

  async createAccount(input: CreateAccountInput): Promise<Account> {
    const rawCode = input.code.trim().toUpperCase();
    const name = input.name.trim();
    const bankName = input.bank_name?.trim() || null;
    const accNumber = input.account_number?.trim() || null;
    const openingBalance = Math.round(Number(input.opening_balance));

    if (!name) {
      throw new Error("Vui lòng nhập tên chủ tài khoản hoặc tên quỹ.");
    }
    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      throw new Error("Số dư đầu kỳ không hợp lệ.");
    }

    const baseCode =
      rawCode ||
      (bankName
        ? bankName
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-zA-Z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .toUpperCase()
            .slice(0, 14)
        : "TK");

    const resolveUniqueAccountCode = (
      existingAccounts: Array<Pick<Account, "code" | "name" | "account_number">>
    ): string => {
      if (accNumber) {
        const dupAccNum = existingAccounts.find(
          (a) => a.account_number && a.account_number.trim() === accNumber
        );
        if (dupAccNum) {
          throw new Error(
            `Số tài khoản "${accNumber}" đã tồn tại (${dupAccNum.code} — ${dupAccNum.name}).`
          );
        }
      }

      const takenCodes = new Set(
        existingAccounts.map((a) => a.code.trim().toUpperCase())
      );
      if (!takenCodes.has(baseCode)) {
        return baseCode;
      }

      // Nếu trùng cả mã, cả tên và không có STK khác biệt -> báo trùng thật sự
      const sameCodeAndName = existingAccounts.find(
        (a) =>
          a.code.trim().toUpperCase() === baseCode &&
          a.name.trim().toLowerCase() === name.toLowerCase() &&
          (a.account_number ?? null) === accNumber
      );
      if (sameCodeAndName) {
        throw new Error(
          `Tài khoản "${name}" (${baseCode}) đã tồn tại trong danh sách.`
        );
      }

      // Tự động hậu tố 4 số cuối STK (VD: TECHCOMBANK-0679) khi cùng ngân hàng khác người dùng
      const digitsOnly = (accNumber ?? "").replace(/\D/g, "");
      if (digitsOnly.length >= 3) {
        const suffix4 = digitsOnly.slice(-4);
        const candidate = `${baseCode}-${suffix4}`;
        if (!takenCodes.has(candidate)) {
          return candidate;
        }
      }

      let seq = 2;
      while (takenCodes.has(`${baseCode}-${seq}`)) {
        seq += 1;
      }
      return `${baseCode}-${seq}`;
    };

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      const ownerType: AccountOwnerType =
        input.owner_type === "staff" ? "staff" : "company";

      if (db) {
        const existingRows = await db.select<
          Array<Pick<Account, "code" | "name" | "account_number">>
        >("SELECT code, name, account_number FROM accounts");
        const finalCode = resolveUniqueAccountCode(existingRows);

        const acc: Account = {
          id: generateUuid(),
          code: finalCode,
          name,
          account_type: input.account_type,
          owner_type: ownerType,
          bank_name: bankName,
          account_number: accNumber,
          opening_balance: openingBalance,
          current_balance: openingBalance,
          is_active: 1,
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "local",
        };

        await db.execute(
          `INSERT INTO accounts
            (id, code, name, account_type, owner_type, bank_name, account_number, opening_balance, current_balance, is_active, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11, 'admin', 'local')`,
          [
            acc.id,
            acc.code,
            acc.name,
            acc.account_type,
            ownerType,
            acc.bank_name,
            acc.account_number,
            acc.opening_balance,
            acc.current_balance,
            now,
            now,
          ]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'account', $2, 'create', $3, NULL, $4, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            acc.id,
            `Tạo tài khoản ${acc.code} — ${acc.name} (${ownerType === "staff" ? "Nhân viên" : "Công ty"})`,
            JSON.stringify(acc),
            now,
            now,
          ]
        );
        return acc;
      }

      const finalCode = resolveUniqueAccountCode(store.accounts);
      const acc: Account = {
        id: generateUuid(),
        code: finalCode,
        name,
        account_type: input.account_type,
        owner_type: ownerType,
        bank_name: bankName,
        account_number: accNumber,
        opening_balance: openingBalance,
        current_balance: openingBalance,
        is_active: 1,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      };
      store.accounts.push(acc);
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "account",
        entity_id: acc.id,
        action: "create",
        reason: `Tạo tài khoản ${acc.code} — ${acc.name}`,
        before_snapshot: null,
        after_snapshot: JSON.stringify(acc),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
      return acc;
    });
  },

  async updateAccount(input: UpdateAccountInput): Promise<Account> {
    const name = input.name.trim();
    if (!name) throw new Error("Tên tài khoản không được để trống.");
    const openingBalance =
      input.opening_balance !== undefined
        ? Math.round(Number(input.opening_balance))
        : undefined;
    if (
      openingBalance !== undefined &&
      (!Number.isFinite(openingBalance) || openingBalance < 0)
    ) {
      throw new Error("Số dư đầu kỳ không được âm.");
    }
    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const existing = (
          await db.select<Account[]>("SELECT * FROM accounts WHERE id = $1", [
            input.id,
          ])
        )[0];
        if (!existing) throw new Error("Không tìm thấy tài khoản.");

        const nextType = input.account_type ?? existing.account_type;
        const nextOwnerType: AccountOwnerType =
          input.owner_type ??
          (existing.owner_type === "staff" ? "staff" : "company");
        const nextOpening = openingBalance ?? existing.opening_balance;

        await db.execute(
          `UPDATE accounts
           SET name = $1, account_type = $2, owner_type = $3, bank_name = $4, account_number = $5, opening_balance = $6, is_active = $7, updated_at = $8
           WHERE id = $9`,
          [
            name,
            nextType,
            nextOwnerType,
            input.bank_name?.trim() || null,
            input.account_number?.trim() || null,
            nextOpening,
            input.is_active,
            now,
            input.id,
          ]
        );
        await recalculateAllAccountBalancesSqlite(db, now);

        const updated = (
          await db.select<Account[]>("SELECT * FROM accounts WHERE id = $1", [
            input.id,
          ])
        )[0];

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'account', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            input.id,
            `Cập nhật tài khoản ${existing.code} — ${name}`,
            JSON.stringify(existing),
            JSON.stringify(updated),
            now,
            now,
          ]
        );
        return updated;
      }

      const acc = store.accounts.find((a) => a.id === input.id);
      if (!acc) throw new Error("Không tìm thấy tài khoản.");
      const before = { ...acc };
      acc.name = name;
      if (input.account_type) acc.account_type = input.account_type;
      if (input.owner_type) acc.owner_type = input.owner_type;
      acc.bank_name = input.bank_name?.trim() || null;
      acc.account_number = input.account_number?.trim() || null;
      if (openingBalance !== undefined) acc.opening_balance = openingBalance;
      acc.is_active = input.is_active;
      acc.updated_at = now;

      recalculateAllAccountBalancesMemory(store, now);

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "account",
        entity_id: input.id,
        action: "adjust",
        reason: `Cập nhật tài khoản ${before.code} — ${name}`,
        before_snapshot: JSON.stringify(before),
        after_snapshot: JSON.stringify(acc),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
      return { ...acc };
    });
  },

  async deleteAccount(id: UUID): Promise<void> {
    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        const used = await db.select<Array<{ total: number }>>(
          "SELECT COUNT(*) as total FROM financial_transactions WHERE account_id = $1 OR to_account_id = $2",
          [id, id]
        );
        if ((used[0]?.total ?? 0) > 0) {
          throw new Error(
            "Không thể xóa tài khoản đã phát sinh giao dịch thu chi. Hãy xóa hoặc chuyển các giao dịch liên quan trước."
          );
        }
        const existing = (
          await db.select<Account[]>("SELECT * FROM accounts WHERE id = $1", [id])
        )[0];
        if (!existing) throw new Error("Không tìm thấy tài khoản.");
        await db.execute("DELETE FROM accounts WHERE id = $1", [id]);
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'account', $2, 'adjust', $3, $4, NULL, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Xóa tài khoản ${existing.code} — ${existing.name}`,
            JSON.stringify(existing),
            now,
            now,
          ]
        );
        return;
      }

      if (
        store.financialTransactions.some(
          (tx) => tx.account_id === id || tx.to_account_id === id
        )
      ) {
        throw new Error(
          "Không thể xóa tài khoản đã phát sinh giao dịch thu chi. Hãy xóa hoặc chuyển các giao dịch liên quan trước."
        );
      }
      const idx = store.accounts.findIndex((a) => a.id === id);
      if (idx === -1) throw new Error("Không tìm thấy tài khoản.");
      const existing = store.accounts[idx];
      store.accounts.splice(idx, 1);
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "account",
        entity_id: id,
        action: "adjust",
        reason: `Xóa tài khoản ${existing.code} — ${existing.name}`,
        before_snapshot: JSON.stringify(existing),
        after_snapshot: null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
    });
  },

  async listCategories(): Promise<TransactionCategory[]> {
    const db = await getSqliteClient();
    if (!db) {
      return [...getInMemorySeedStore().transactionCategories].sort((a, b) =>
        a.flow_type.localeCompare(b.flow_type)
      );
    }
    return db.select<TransactionCategory[]>(
      "SELECT * FROM transaction_categories ORDER BY flow_type ASC, code ASC"
    );
  },

  async createCategory(input: CreateCategoryInput): Promise<TransactionCategory> {
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name) {
      throw new Error("Vui lòng nhập mã và tên danh mục.");
    }

    const now = nowIsoUtc();
    const cat: TransactionCategory = {
      id: generateUuid(),
      code,
      name,
      flow_type: input.flow_type,
      description: input.description?.trim() || null,
      is_active: 1,
      created_at: now,
      updated_at: now,
      created_by: "admin",
      sync_status: "local",
    };

    return runInTransaction(async (db, store) => {
      if (db) {
        const dup = await db.select<Array<{ id: UUID }>>(
          "SELECT id FROM transaction_categories WHERE UPPER(code) = $1",
          [cat.code]
        );
        if (dup.length > 0) {
          throw new Error(`Mã danh mục "${cat.code}" đã tồn tại.`);
        }
        await db.execute(
          `INSERT INTO transaction_categories
            (id, code, name, flow_type, description, is_active, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, 1, $6, $7, 'admin', 'local')`,
          [cat.id, cat.code, cat.name, cat.flow_type, cat.description, now, now]
        );
      } else {
        if (store.transactionCategories.some((c) => c.code.toUpperCase() === cat.code)) {
          throw new Error(`Mã danh mục "${cat.code}" đã tồn tại.`);
        }
        store.transactionCategories.push(cat);
      }
      return cat;
    });
  },

  async deleteCategory(id: UUID): Promise<void> {
    const builtInIds = new Set<string>(Object.values(SEED_IDS));
    if (builtInIds.has(id)) {
      throw new Error("Không thể xóa danh mục hệ thống mặc định.");
    }
    await runInTransaction(async (db, store) => {
      if (db) {
        const used = await db.select<Array<{ total: number }>>(
          "SELECT COUNT(*) as total FROM financial_transactions WHERE category_id = $1",
          [id]
        );
        if ((used[0]?.total ?? 0) > 0) {
          throw new Error("Không thể xóa danh mục đã phát sinh giao dịch thu chi.");
        }
        await db.execute("DELETE FROM transaction_categories WHERE id = $1", [id]);
        return;
      }
      if (store.financialTransactions.some((t) => t.category_id === id)) {
        throw new Error("Không thể xóa danh mục đã phát sinh giao dịch thu chi.");
      }
      const idx = store.transactionCategories.findIndex((c) => c.id === id);
      if (idx === -1) throw new Error("Không tìm thấy danh mục.");
      store.transactionCategories.splice(idx, 1);
    });
  },

  async listTransactions(
    filter: TransactionFilter = {}
  ): Promise<FinancialTransaction[]> {
    const db = await getSqliteClient();
    const all = db
      ? await db.select<FinancialTransaction[]>(
          "SELECT * FROM financial_transactions ORDER BY tx_date DESC, created_at DESC"
        )
      : [...getInMemorySeedStore().financialTransactions].sort((a, b) =>
          b.tx_date.localeCompare(a.tx_date) ||
          b.created_at.localeCompare(a.created_at)
        );

    const search = filter.search?.trim().toLowerCase() ?? "";
    const person = filter.relatedPerson?.trim().toLowerCase() ?? "";

    return all.filter((tx) => {
      if (filter.fromDate && tx.tx_date < filter.fromDate) return false;
      if (filter.toDate && tx.tx_date > filter.toDate) return false;
      if (filter.type && filter.type !== "all" && tx.type !== filter.type) {
        return false;
      }
      if (
        filter.accountId &&
        filter.accountId !== "all" &&
        tx.account_id !== filter.accountId &&
        tx.to_account_id !== filter.accountId
      ) {
        return false;
      }
      if (person && !(tx.related_person ?? "").toLowerCase().includes(person)) {
        return false;
      }
      if (search) {
        const hay = `${tx.tx_code} ${tx.category} ${tx.note ?? ""} ${tx.related_person ?? ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
  },

  async createTransaction(
    input: CreateFinanceTxInput
  ): Promise<FinancialTransaction> {
    const amount = Math.round(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Số tiền giao dịch phải lớn hơn 0 VNĐ.");
    }
    if (!input.account_id) {
      throw new Error("Vui lòng chọn tài khoản.");
    }
    const refType = input.reference_type?.trim() || null;
    const needsDestAccount = hasDestinationCredit(input.type, refType);

    if (needsDestAccount) {
      if (!input.to_account_id || input.to_account_id === input.account_id) {
        throw new Error(
          refType === "shop_repay_staff"
            ? "Vui lòng chọn Tài khoản nguồn (Công ty) và Tài khoản đích (Nhân viên) khác nhau."
            : "Chuyển tiền nội bộ yêu cầu chọn tài khoản đích khác tài khoản nguồn."
        );
      }
    }

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      const findAccount = async (accId: UUID): Promise<Account | undefined> => {
        if (db) {
          const rows = await db.select<Account[]>(
            "SELECT * FROM accounts WHERE id = $1",
            [accId]
          );
          return rows[0];
        }
        return store.accounts.find((a) => a.id === accId);
      };

      const srcAcc = await findAccount(input.account_id);
      if (!srcAcc) throw new Error("Tài khoản nguồn không tồn tại.");

      let destAcc: Account | undefined;
      if (needsDestAccount && input.to_account_id) {
        destAcc = await findAccount(input.to_account_id);
        if (!destAcc) throw new Error("Tài khoản đích không tồn tại.");
      }

      if (refType === "staff_paid_for_shop" && srcAcc.owner_type !== "staff") {
        throw new Error(
          "Giao dịch Nhân viên chi hộ cần chọn Tài khoản phân loại Nhân viên."
        );
      }
      if (refType === "shop_repay_staff") {
        if (srcAcc.owner_type === "staff") {
          throw new Error(
            "Tài khoản nguồn trả tiền chi hộ phải là Tài khoản công ty."
          );
        }
        if (!destAcc || destAcc.owner_type !== "staff") {
          throw new Error(
            "Tài khoản đích nhận tiền hoàn trả phải là Tài khoản nhân viên."
          );
        }
      }

      const resolvedPerson =
        input.related_person?.trim() ||
        (refType === "staff_paid_for_shop"
          ? srcAcc.name
          : refType === "shop_repay_staff" && destAcc
            ? destAcc.name
            : null);

      if (
        (input.type === "advance" || input.type === "reimbursement") &&
        !resolvedPerson
      ) {
        throw new Error(
          "Giao dịch Chi hộ / Hoàn trả bắt buộc có thông tin nhân viên."
        );
      }

      const resolvedCategoryId =
        input.category_id?.trim() ||
        (input.type === "advance" || input.type === "reimbursement"
          ? SEED_IDS.CAT_STAFF_ADVANCE
          : null);
      const resolvedCategoryName =
        input.category.trim() ||
        (refType === "staff_paid_for_shop"
          ? "Nhân viên chi hộ"
          : refType === "shop_repay_staff"
            ? "Shop trả lại tiền chi hộ"
            : "Giao dịch tài chính");

      const tx: FinancialTransaction = {
        id: generateUuid(),
        tx_code: buildTxCode(input.type),
        type: input.type,
        account_id: input.account_id,
        to_account_id: needsDestAccount ? (input.to_account_id ?? null) : null,
        category_id: resolvedCategoryId,
        category: resolvedCategoryName,
        amount,
        related_person: resolvedPerson,
        reference_type: refType,
        reference_id: null,
        tx_date: input.tx_date,
        is_confirmed: 1,
        adjustment_of_id: null,
        note: input.note?.trim() || null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      };

      const srcDelta = getSourceAccountDelta(tx.type, tx.amount, tx.reference_type);

      if (db) {
        if (srcDelta !== 0) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [srcDelta, now, srcAcc.id]
          );
        }

        if (needsDestAccount && tx.to_account_id) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [tx.amount, now, tx.to_account_id]
          );
        }

        await db.execute(
          `INSERT INTO financial_transactions
            (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, $11, 1, NULL, $12, $13, $14, 'admin', 'local')`,
          [
            tx.id,
            tx.tx_code,
            tx.type,
            tx.account_id,
            tx.to_account_id,
            tx.category_id,
            tx.category,
            tx.amount,
            tx.related_person,
            tx.reference_type,
            tx.tx_date,
            tx.note,
            now,
            now,
          ]
        );

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'financial_transaction', $2, 'create', $3, NULL, $4, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            tx.id,
            `Ghi nhận giao dịch ${tx.tx_code} (${tx.type}) — ${tx.amount}đ`,
            JSON.stringify(tx),
            now,
            now,
          ]
        );

        return tx;
      }

      if (needsDestAccount && destAcc) {
        destAcc.current_balance += tx.amount;
        destAcc.updated_at = now;
      }

      if (srcDelta !== 0) {
        srcAcc.current_balance += srcDelta;
        srcAcc.updated_at = now;
      }
      store.financialTransactions.unshift(tx);

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "financial_transaction",
        entity_id: tx.id,
        action: "create",
        reason: `Ghi nhận giao dịch ${tx.tx_code} (${tx.type}) — ${tx.amount}đ`,
        before_snapshot: null,
        after_snapshot: JSON.stringify(tx),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return tx;
    });
  },

  /**
   * Nguyên tắc bất di bất dịch của G77:
   * KHÔNG XÓA giao dịch đã xác nhận — chỉ tạo bút toán điều chỉnh (adjustment_of_id)
   * bù trừ phần chênh lệch và tự động ghi vào AuditLog.
   */
  async createAdjustmentEntry(
    input: CreateAdjustmentInput
  ): Promise<FinancialTransaction> {
    const corrected = Math.round(Number(input.corrected_amount));
    const reason = input.reason.trim();

    if (!Number.isFinite(corrected) || corrected <= 0) {
      throw new Error("Số tiền đúng sau điều chỉnh phải lớn hơn 0.");
    }
    if (!reason) {
      throw new Error("Bắt buộc nhập lý do tạo bút toán điều chỉnh.");
    }

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      const original = db
        ? (
            await db.select<FinancialTransaction[]>(
              "SELECT * FROM financial_transactions WHERE id = $1",
              [input.original_tx_id]
            )
          )[0]
        : store.financialTransactions.find((t) => t.id === input.original_tx_id);

      if (!original) throw new Error("Không tìm thấy giao dịch gốc cần điều chỉnh.");

      const diff = corrected - original.amount;
      if (diff === 0) {
        throw new Error("Số tiền điều chỉnh trùng với số tiền gốc.");
      }

      // Nếu diff > 0: tạo bút toán cùng chiều với original.type
      // Nếu diff < 0: tạo bút toán đảo chiều để bù trừ đúng phần dư mà vẫn giữ amount > 0 (đúng CHECK amount > 0 trong SQLite)
      const absDiff = Math.abs(diff);
      let adjType: FinancialTxType = original.type;
      let adjAccountId = original.account_id;
      let adjToAccountId = original.to_account_id;

      if (diff < 0) {
        if (original.type === "income") adjType = "expense";
        else if (original.type === "expense") adjType = "income";
        else if (original.type === "advance") adjType = "reimbursement";
        else if (original.type === "reimbursement") adjType = "advance";
        else if (original.type === "transfer" && original.to_account_id) {
          adjAccountId = original.to_account_id;
          adjToAccountId = original.account_id;
        }
      }

      const adjTx: FinancialTransaction = {
        id: generateUuid(),
        tx_code: buildTxCode(adjType, true),
        type: adjType,
        account_id: adjAccountId,
        to_account_id: adjToAccountId,
        category_id: original.category_id,
        category: `Điều chỉnh ${original.tx_code} (${original.category})`,
        amount: absDiff,
        related_person: original.related_person,
        reference_type: "adjustment",
        reference_id: original.id,
        tx_date: input.tx_date,
        is_confirmed: 1,
        adjustment_of_id: original.id,
        note: `Điều chỉnh ${original.tx_code} từ ${original.amount.toLocaleString("vi-VN")}đ → ${corrected.toLocaleString("vi-VN")}đ. Lý do: ${reason}`,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      };

      const srcDelta = getSourceAccountDelta(adjTx.type, adjTx.amount, adjTx.reference_type);

      if (db) {
        const srcAcc = (
          await db.select<Account[]>("SELECT * FROM accounts WHERE id = $1", [
            adjTx.account_id,
          ])
        )[0];
        if (!srcAcc) throw new Error("Tài khoản điều chỉnh không tồn tại.");
        if (adjTx.type === "transfer" && adjTx.to_account_id) {
          const destAcc = (
            await db.select<Account[]>("SELECT * FROM accounts WHERE id = $1", [
              adjTx.to_account_id,
            ])
          )[0];
          if (!destAcc) throw new Error("Tài khoản đích điều chỉnh không tồn tại.");
        }

        if (srcDelta !== 0) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [srcDelta, now, adjTx.account_id]
          );
        }
        if (adjTx.type === "transfer" && adjTx.to_account_id) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [adjTx.amount, now, adjTx.to_account_id]
          );
        }

        await db.execute(
          `INSERT INTO financial_transactions
            (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'adjustment', $10, $11, 1, $12, $13, $14, $15, 'admin', 'local')`,
          [
            adjTx.id,
            adjTx.tx_code,
            adjTx.type,
            adjTx.account_id,
            adjTx.to_account_id,
            adjTx.category_id,
            adjTx.category,
            adjTx.amount,
            adjTx.related_person,
            adjTx.reference_id,
            adjTx.tx_date,
            adjTx.adjustment_of_id,
            adjTx.note,
            now,
            now,
          ]
        );

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'financial_transaction', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            original.id,
            reason,
            JSON.stringify({ tx_code: original.tx_code, amount: original.amount }),
            JSON.stringify({
              adjustment_tx_code: adjTx.tx_code,
              corrected_amount: corrected,
              delta: diff,
            }),
            now,
            now,
          ]
        );

        return adjTx;
      }

      const srcAcc = store.accounts.find((a) => a.id === adjTx.account_id);
      if (!srcAcc) throw new Error("Tài khoản điều chỉnh không tồn tại.");

      if (srcDelta !== 0) {
        srcAcc.current_balance += srcDelta;
        srcAcc.updated_at = now;
      }

      if (adjTx.type === "transfer" && adjTx.to_account_id) {
        const destAcc = store.accounts.find((a) => a.id === adjTx.to_account_id);
        if (destAcc) {
          destAcc.current_balance += adjTx.amount;
          destAcc.updated_at = now;
        }
      }

      store.financialTransactions.unshift(adjTx);
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "financial_transaction",
        entity_id: original.id,
        action: "adjust",
        reason,
        before_snapshot: JSON.stringify({
          tx_code: original.tx_code,
          amount: original.amount,
        }),
        after_snapshot: JSON.stringify({
          adjustment_tx_code: adjTx.tx_code,
          corrected_amount: corrected,
          delta: diff,
        }),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return adjTx;
    });
  },

  async getStaffAdvanceSummaries(): Promise<StaffAdvanceSummary[]> {
    const [accounts, txs] = await Promise.all([
      this.listAccounts(),
      this.listTransactions(),
    ]);

    const staffAccounts = accounts.filter(
      (a) => a.owner_type === "staff" && a.is_active === 1
    );
    const staffAccountIds = new Set(staffAccounts.map((a) => a.id));
    const map = new Map<string, StaffAdvanceSummary>();

    // 1. Tổng hợp trực tiếp từ các Tài khoản phân loại Nhân viên
    for (const acc of staffAccounts) {
      const relatedTxs = txs.filter(
        (t) =>
          t.is_confirmed === 1 &&
          (t.account_id === acc.id || t.to_account_id === acc.id)
      );
      const totalPaidOut = relatedTxs
        .filter((t) => t.account_id === acc.id && t.type !== "income")
        .reduce((s, t) => s + t.amount, 0);
      const totalRepaidIn = relatedTxs
        .filter(
          (t) =>
            (t.to_account_id === acc.id &&
              hasDestinationCredit(t.type, t.reference_type)) ||
            (t.account_id === acc.id && t.type === "income")
        )
        .reduce((s, t) => s + t.amount, 0);

      const shopOwesStaff = acc.current_balance < 0 ? Math.abs(acc.current_balance) : 0;
      const staffOwesShop = acc.current_balance > 0 ? acc.current_balance : 0;
      const lastDate =
        relatedTxs[0]?.tx_date ?? acc.updated_at.slice(0, 10);

      map.set(acc.name.trim().toLowerCase(), {
        related_person: acc.name,
        staff_account_id: acc.id,
        staff_account_code: acc.code,
        total_staff_paid: totalPaidOut,
        total_shop_repaid: totalRepaidIn,
        shop_owes_staff: shopOwesStaff,
        total_advanced: 0,
        total_reimbursed: 0,
        staff_owes_shop: staffOwesShop,
        outstanding: shopOwesStaff + staffOwesShop,
        tx_count: relatedTxs.length,
        last_tx_date: lastDate,
      });
    }

    // 2. Bổ sung các phiếu ứng/chi hộ cũ chưa gắn vào Tài khoản nhân viên
    for (const tx of txs) {
      if (tx.is_confirmed !== 1) continue;
      if (tx.type !== "advance" && tx.type !== "reimbursement") continue;
      if (
        staffAccountIds.has(tx.account_id) ||
        (tx.to_account_id && staffAccountIds.has(tx.to_account_id))
      ) {
        continue;
      }

      const person = (tx.related_person || "Chưa rõ tên").trim();
      const key = person.toLowerCase();
      if (map.has(key) && map.get(key)?.staff_account_id) {
        continue;
      }

      const existing = map.get(key) ?? {
        related_person: person,
        staff_account_id: null,
        staff_account_code: null,
        total_staff_paid: 0,
        total_shop_repaid: 0,
        shop_owes_staff: 0,
        total_advanced: 0,
        total_reimbursed: 0,
        staff_owes_shop: 0,
        outstanding: 0,
        tx_count: 0,
        last_tx_date: tx.tx_date,
      };

      if (tx.type === "advance") {
        if (tx.reference_type === "staff_paid_for_shop") {
          existing.total_staff_paid += tx.amount;
        } else {
          existing.total_advanced += tx.amount;
        }
      }
      if (tx.type === "reimbursement") {
        if (tx.reference_type === "shop_repay_staff") {
          existing.total_shop_repaid += tx.amount;
        } else {
          existing.total_reimbursed += tx.amount;
        }
      }

      existing.shop_owes_staff = Math.max(
        0,
        existing.total_staff_paid - existing.total_shop_repaid
      );
      existing.staff_owes_shop = Math.max(
        0,
        existing.total_advanced - existing.total_reimbursed
      );
      existing.outstanding =
        existing.shop_owes_staff + existing.staff_owes_shop;
      existing.tx_count += 1;
      if (tx.tx_date > existing.last_tx_date) existing.last_tx_date = tx.tx_date;

      map.set(key, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.outstanding - a.outstanding);
  },

  async getDebtOverview(): Promise<DebtOverview> {
    const [staffSummaries, db] = await Promise.all([
      this.getStaffAdvanceSummaries(),
      getSqliteClient(),
    ]);

    let debtCustomers: Customer[] = [];
    if (db) {
      debtCustomers = await db.select<Customer[]>(
        "SELECT * FROM customers WHERE receivable_balance > 0 ORDER BY receivable_balance DESC"
      );
    } else {
      debtCustomers = getInMemorySeedStore()
        .customers.filter((c) => c.receivable_balance > 0)
        .sort((a, b) => b.receivable_balance - a.receivable_balance);
    }

    const totalShopOwesStaff = staffSummaries.reduce(
      (sum, item) => sum + Math.max(0, item.shop_owes_staff),
      0
    );
    const totalStaffOwesShop = staffSummaries.reduce(
      (sum, item) => sum + Math.max(0, item.staff_owes_shop),
      0
    );
    const totalCustomersOweShop = debtCustomers.reduce(
      (sum, c) => sum + c.receivable_balance,
      0
    );

    return {
      staffSummaries,
      debtCustomers,
      totalShopOwesStaff,
      totalStaffOwesShop,
      totalCustomersOweShop,
    };
  },

  async listAuditLogs(): Promise<AuditLog[]> {
    const db = await getSqliteClient();
    if (!db) {
      return [...getInMemorySeedStore().auditLogs].sort((a, b) =>
        b.created_at.localeCompare(a.created_at)
      );
    }
    return db.select<AuditLog[]>(
      "SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100"
    );
  },

  /**
   * Đối chiếu số dư từng tài khoản với tổng tất cả giao dịch nguồn.
   * Tiêu chí nghiệm thu: diff === 0 cho mọi tài khoản.
   */
  async reconcileAccountBalances(): Promise<AccountReconciliationRow[]> {
    const [accounts, txs] = await Promise.all([
      this.listAccounts(),
      this.listTransactions(),
    ]);

    return accounts.map((acc) => {
      let computed = acc.opening_balance;
      for (const tx of txs) {
        if (tx.is_confirmed !== 1) continue;
        if (tx.account_id === acc.id) {
          computed += getSourceAccountDelta(tx.type, tx.amount, tx.reference_type);
        }
        if (hasDestinationCredit(tx.type, tx.reference_type) && tx.to_account_id === acc.id) {
          computed += tx.amount;
        }
      }
      const diff = acc.current_balance - computed;
      return {
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        openingBalance: acc.opening_balance,
        computedBalance: computed,
        storedBalance: acc.current_balance,
        diff,
        isMatched: diff === 0,
      };
    });
  },

  /**
   * Sửa trực tiếp giao dịch thu chi (Admin Full CRUD):
   * Tự động tính lại chính xác số dư toàn bộ tài khoản liên quan & ghi AuditLog.
   */
  async updateTransaction(
    id: UUID,
    patch: {
      type: FinancialTxType;
      account_id: UUID;
      to_account_id?: UUID | null;
      category: string;
      amount: number;
      related_person?: string | null;
      reference_type?: string | null;
      tx_date: string;
      note?: string | null;
    }
  ): Promise<FinancialTransaction> {
    const amount = Math.round(Number(patch.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Số tiền giao dịch phải lớn hơn 0.");
    }
    if (!patch.account_id) {
      throw new Error("Vui lòng chọn tài khoản.");
    }
    const needsDest = hasDestinationCredit(patch.type, patch.reference_type);
    if (needsDest && (!patch.to_account_id || patch.to_account_id === patch.account_id)) {
      throw new Error(
        patch.reference_type === "shop_repay_staff"
          ? "Vui lòng chọn Tài khoản nguồn (Công ty) và Tài khoản đích (Nhân viên) khác nhau."
          : "Chuyển tiền nội bộ cần chọn tài khoản đích khác tài khoản nguồn."
      );
    }

    const resolveUpdatedRefType = (existing: FinancialTransaction): string | null => {
      const debtRefTypes = new Set([
        "staff_paid_for_shop",
        "shop_repay_staff",
        "shop_advance_staff",
        "staff_return_shop",
      ]);
      if (patch.reference_type !== undefined) {
        if (
          existing.reference_type &&
          !debtRefTypes.has(existing.reference_type) &&
          existing.reference_id
        ) {
          return existing.reference_type;
        }
        return patch.reference_type;
      }
      if (
        patch.type !== "advance" &&
        patch.type !== "reimbursement" &&
        existing.reference_type &&
        debtRefTypes.has(existing.reference_type)
      ) {
        return null;
      }
      return existing.reference_type;
    };

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const rows = await db.select<FinancialTransaction[]>(
          "SELECT * FROM financial_transactions WHERE id = $1",
          [id]
        );
        const existing = rows[0];
        if (!existing) throw new Error("Không tìm thấy giao dịch.");

        const srcCheck = await db.select<Account[]>(
          "SELECT * FROM accounts WHERE id = $1",
          [patch.account_id]
        );
        if (!srcCheck[0]) throw new Error("Tài khoản đã chọn không tồn tại.");
        let destCheckAcc: Account | undefined;
        if (needsDest && patch.to_account_id) {
          const destCheck = await db.select<Account[]>(
            "SELECT * FROM accounts WHERE id = $1",
            [patch.to_account_id]
          );
          destCheckAcc = destCheck[0];
          if (!destCheckAcc) throw new Error("Tài khoản đích không tồn tại.");
        }

        const nextRef = resolveUpdatedRefType(existing);
        const nextNeedsDest = hasDestinationCredit(patch.type, nextRef);
        const resolvedPerson =
          patch.type === "advance" || patch.type === "reimbursement"
            ? patch.related_person?.trim() ||
              (nextRef === "staff_paid_for_shop"
                ? srcCheck[0].name
                : nextRef === "shop_repay_staff" && destCheckAcc
                  ? destCheckAcc.name
                  : existing.related_person)
            : null;

        const updated: FinancialTransaction = {
          ...existing,
          type: patch.type,
          account_id: patch.account_id,
          to_account_id: nextNeedsDest ? (patch.to_account_id ?? null) : null,
          category: patch.category.trim() || existing.category,
          amount,
          related_person: resolvedPerson,
          reference_type: nextRef,
          tx_date: patch.tx_date,
          note: patch.note?.trim() || null,
          updated_at: now,
        };

        await db.execute(
          `UPDATE financial_transactions
           SET type = $1, account_id = $2, to_account_id = $3, category = $4, amount = $5, related_person = $6, reference_type = $7, tx_date = $8, note = $9, updated_at = $10
           WHERE id = $11`,
          [
            updated.type,
            updated.account_id,
            updated.to_account_id,
            updated.category,
            updated.amount,
            updated.related_person,
            updated.reference_type,
            updated.tx_date,
            updated.note,
            now,
            id,
          ]
        );

        await recalculateAllAccountBalancesSqlite(db, now);
        if (existing.reference_type === "order" && existing.reference_id) {
          await syncLinkedOrderPaymentSqlite(db, existing.reference_id, now);
        }

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'financial_transaction', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Admin chỉnh sửa phiếu ${existing.tx_code} (${existing.amount.toLocaleString("vi-VN")}đ → ${updated.amount.toLocaleString("vi-VN")}đ)`,
            JSON.stringify(existing),
            JSON.stringify(updated),
            now,
            now,
          ]
        );
        return updated;
      }

      const idx = store.financialTransactions.findIndex((t) => t.id === id);
      if (idx === -1) throw new Error("Không tìm thấy giao dịch.");
      const srcMem = store.accounts.find((a) => a.id === patch.account_id);
      if (!srcMem) {
        throw new Error("Tài khoản đã chọn không tồn tại.");
      }
      const destMem =
        needsDest && patch.to_account_id
          ? store.accounts.find((a) => a.id === patch.to_account_id)
          : undefined;
      if (needsDest && patch.to_account_id && !destMem) {
        throw new Error("Tài khoản đích không tồn tại.");
      }
      const existing = { ...store.financialTransactions[idx] };
      const nextRef = resolveUpdatedRefType(existing);
      const nextNeedsDest = hasDestinationCredit(patch.type, nextRef);
      const resolvedPerson =
        patch.type === "advance" || patch.type === "reimbursement"
          ? patch.related_person?.trim() ||
            (nextRef === "staff_paid_for_shop"
              ? srcMem.name
              : nextRef === "shop_repay_staff" && destMem
                ? destMem.name
                : existing.related_person)
          : null;

      const updated: FinancialTransaction = {
        ...existing,
        type: patch.type,
        account_id: patch.account_id,
        to_account_id: nextNeedsDest ? (patch.to_account_id ?? null) : null,
        category: patch.category.trim() || existing.category,
        amount,
        related_person: resolvedPerson,
        reference_type: nextRef,
        tx_date: patch.tx_date,
        note: patch.note?.trim() || null,
        updated_at: now,
      };

      store.financialTransactions[idx] = updated;
      recalculateAllAccountBalancesMemory(store, now);
      if (existing.reference_type === "order" && existing.reference_id) {
        syncLinkedOrderPaymentMemory(store, existing.reference_id, now);
      }

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "financial_transaction",
        entity_id: id,
        action: "adjust",
        reason: `Admin chỉnh sửa phiếu ${existing.tx_code} (${existing.amount.toLocaleString("vi-VN")}đ → ${updated.amount.toLocaleString("vi-VN")}đ)`,
        before_snapshot: JSON.stringify(existing),
        after_snapshot: JSON.stringify(updated),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return { ...updated };
    });
  },

  /**
   * Xóa giao dịch thu chi (Soft-delete & Auto-Recalculate):
   * Tự động tính lại số dư tất cả tài khoản và lưu đầy đủ snapshot vào AuditLog.
   */
  async deleteTransaction(id: UUID): Promise<void> {
    const now = nowIsoUtc();

    await runInTransaction(async (db, store) => {
      if (db) {
        const rows = await db.select<FinancialTransaction[]>(
          "SELECT * FROM financial_transactions WHERE id = $1",
          [id]
        );
        const existing = rows[0];
        if (!existing) throw new Error("Không tìm thấy giao dịch để xóa.");

        await db.execute(
          "UPDATE financial_transactions SET adjustment_of_id = NULL WHERE adjustment_of_id = $1",
          [id]
        );
        await db.execute("DELETE FROM financial_transactions WHERE id = $1", [id]);
        await recalculateAllAccountBalancesSqlite(db, now);
        if (existing.reference_type === "order" && existing.reference_id) {
          await syncLinkedOrderPaymentSqlite(db, existing.reference_id, now);
        }

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'financial_transaction', $2, 'adjust', $3, $4, NULL, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Admin xóa giao dịch ${existing.tx_code} (${existing.amount.toLocaleString("vi-VN")}đ) & tự động tính lại số dư quỹ`,
            JSON.stringify(existing),
            now,
            now,
          ]
        );
        return;
      }

      const idx = store.financialTransactions.findIndex((t) => t.id === id);
      if (idx === -1) throw new Error("Không tìm thấy giao dịch để xóa.");
      const existing = store.financialTransactions[idx];
      for (const tx of store.financialTransactions) {
        if (tx.adjustment_of_id === id) {
          tx.adjustment_of_id = null;
        }
      }
      store.financialTransactions.splice(idx, 1);

      recalculateAllAccountBalancesMemory(store, now);
      if (existing.reference_type === "order" && existing.reference_id) {
        syncLinkedOrderPaymentMemory(store, existing.reference_id, now);
      }

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "financial_transaction",
        entity_id: id,
        action: "adjust",
        reason: `Admin xóa giao dịch ${existing.tx_code} (${existing.amount.toLocaleString("vi-VN")}đ) & tự động tính lại số dư quỹ`,
        before_snapshot: JSON.stringify(existing),
        after_snapshot: null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
    });
  },
};

function recalculateAllAccountBalancesMemory(
  store: ReturnType<typeof getInMemorySeedStore>,
  now: string
): void {
  for (const acc of store.accounts) {
    let balance = acc.opening_balance;
    for (const tx of store.financialTransactions) {
      if (tx.is_confirmed !== 1) continue;
      if (tx.account_id === acc.id) {
        balance += getSourceAccountDelta(tx.type, tx.amount, tx.reference_type);
      }
      if (hasDestinationCredit(tx.type, tx.reference_type) && tx.to_account_id === acc.id) {
        balance += tx.amount;
      }
    }
    acc.current_balance = balance;
    acc.updated_at = now;
  }
}

async function recalculateAllAccountBalancesSqlite(
  db: NonNullable<Awaited<ReturnType<typeof getSqliteClient>>>,
  now: string
): Promise<void> {
  const accounts = await db.select<Account[]>("SELECT * FROM accounts");
  const txs = await db.select<FinancialTransaction[]>(
    "SELECT * FROM financial_transactions WHERE is_confirmed = 1"
  );
  for (const acc of accounts) {
    let balance = acc.opening_balance;
    for (const tx of txs) {
      if (tx.account_id === acc.id) {
        balance += getSourceAccountDelta(tx.type, tx.amount, tx.reference_type);
      }
      if (hasDestinationCredit(tx.type, tx.reference_type) && tx.to_account_id === acc.id) {
        balance += tx.amount;
      }
    }
    await db.execute(
      "UPDATE accounts SET current_balance = $1, updated_at = $2 WHERE id = $3",
      [balance, now, acc.id]
    );
  }
}

function syncLinkedOrderPaymentMemory(
  store: ReturnType<typeof getInMemorySeedStore>,
  orderId: UUID,
  now: string
): void {
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) return;

  const paidSum = store.financialTransactions
    .filter(
      (tx) =>
        tx.is_confirmed === 1 &&
        tx.type === "income" &&
        tx.reference_type === "order" &&
        tx.reference_id === orderId
    )
    .reduce((sum, tx) => sum + tx.amount, 0);

  order.paid_amount = paidSum;
  order.debt_amount = Math.max(0, order.total_amount - paidSum);
  order.payment_status =
    paidSum <= 0 ? "pending" : paidSum >= order.total_amount ? "paid" : "partial";
  order.updated_at = now;

  const customer = store.customers.find((c) => c.id === order.customer_id);
  if (customer) {
    customer.receivable_balance = store.orders
      .filter(
        (o) => o.customer_id === customer.id && o.delivery_status !== "cancelled"
      )
      .reduce((sum, o) => sum + o.debt_amount, 0);
    customer.updated_at = now;
  }
}

async function syncLinkedOrderPaymentSqlite(
  db: NonNullable<Awaited<ReturnType<typeof getSqliteClient>>>,
  orderId: UUID,
  now: string
): Promise<void> {
  const orderRows = await db.select<
    Array<{ id: UUID; customer_id: UUID; total_amount: number }>
  >("SELECT id, customer_id, total_amount FROM orders WHERE id = $1", [orderId]);
  const order = orderRows[0];
  if (!order) return;

  const sumRows = await db.select<Array<{ paid_sum: number | null }>>(
    `SELECT SUM(amount) AS paid_sum
     FROM financial_transactions
     WHERE is_confirmed = 1 AND type = 'income' AND reference_type = 'order' AND reference_id = $1`,
    [orderId]
  );
  const paidSum = Math.round(Number(sumRows[0]?.paid_sum ?? 0));
  const debtAmount = Math.max(0, order.total_amount - paidSum);
  const paymentStatus =
    paidSum <= 0 ? "pending" : paidSum >= order.total_amount ? "paid" : "partial";

  await db.execute(
    "UPDATE orders SET paid_amount = $1, debt_amount = $2, payment_status = $3, updated_at = $4 WHERE id = $5",
    [paidSum, debtAmount, paymentStatus, now, orderId]
  );

  const custDebtRows = await db.select<Array<{ total_debt: number | null }>>(
    "SELECT SUM(debt_amount) AS total_debt FROM orders WHERE customer_id = $1 AND delivery_status != 'cancelled'",
    [order.customer_id]
  );
  await db.execute(
    "UPDATE customers SET receivable_balance = $1, updated_at = $2 WHERE id = $3",
    [Math.round(Number(custDebtRows[0]?.total_debt ?? 0)), now, order.customer_id]
  );
}
