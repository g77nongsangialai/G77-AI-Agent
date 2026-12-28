import {
  generateUuid,
  getInMemorySeedStore,
  getSqliteClient,
  nowIsoUtc,
  runInTransaction,
} from "@/db/client";
import { SEED_IDS } from "@/db/seed";
import {
  orderService,
  type CreateOrderLineInput,
} from "@/services/local/orderService";
import type {
  PendingEntry,
  PendingEntryPayload,
  PendingEntryStatus,
  PendingEntryType,
} from "@/types/cloud";
import type { UUID } from "@/types/common";
import type {
  Account,
  Customer,
  CustomerType,
  FinancialTransaction,
  Order,
  OrderDeliveryStatus,
} from "@/types/domain";
import { getAdminSyncPin, getSupabaseClient } from "./supabaseClient";

interface RawCachedPendingRow {
  id: string;
  entry_type: PendingEntryType;
  payload: string;
  source: PendingEntry["source"];
  status: PendingEntryStatus;
  remote_created_at: string;
  created_at: string;
  updated_at: string;
  created_by: string;
  sync_status: PendingEntry["sync_status"];
}

export interface SubmitQuickEntryInput {
  entry_type: PendingEntryType;
  amount: number;
  title: string;
  related_person?: string;
  customer_name?: string;
  customer_phone?: string;
  note?: string;
}

export interface ApproveOrderDetailInput {
  /** Nếu chọn khách đã có trong sổ thì truyền customer_id; nếu tạo mới thì để trống */
  customer_id?: UUID | null;
  customer_name?: string;
  customer_phone?: string;
  customer_type?: CustomerType;
  items: CreateOrderLineInput[];
  paid_amount: number;
  delivery_status: OrderDeliveryStatus;
}

export interface ApprovePendingEntryInput {
  entry_id: UUID;
  entry_type: PendingEntryType;
  amount: number;
  title: string;
  account_id: UUID;
  related_person?: string;
  note?: string;
  tx_date: string;
  /** Thông tin tạo Khách hàng + Đơn hàng SKU khi entry_type === "order" */
  order_approval?: ApproveOrderDetailInput;
  /** Payload hiện có để giữ lại metadata (SĐT, ghi chú...) khi cập nhật Cloud */
  base_payload?: PendingEntryPayload;
}

export interface ApprovePendingEntryResult {
  kind: "transaction" | "order";
  tx?: FinancialTransaction;
  order?: Order;
  customer?: Customer;
  summaryMessage: string;
}

export interface UpdateImportedEntryInput {
  entry: PendingEntry;
  entry_type: Exclude<PendingEntryType, "order">;
  amount: number;
  title: string;
  account_id: UUID;
  related_person?: string;
  note?: string;
  tx_date: string;
}

function buildCode(prefix: string): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(10000 + Math.random() * 90000));
  return `${prefix}-${yy}${mm}-${rand}`;
}

function safeParsePayload(raw: string): PendingEntryPayload {
  try {
    return JSON.parse(raw) as PendingEntryPayload;
  } catch {
    return { title: raw };
  }
}

function ensureSupabaseReadyForAdminWrite(actionLabel: string): string | null {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error(
      `Thiết bị đang ngoại tuyến nên chưa thể ${actionLabel} trên Cloud Inbox.`
    );
  }
  const pin = getAdminSyncPin();
  if (!pin) {
    throw new Error(
      "Chưa nhập Mã bí mật đồng bộ Admin (Sync PIN) trong trang Cài đặt → Đồng bộ Cloud."
    );
  }
  return pin;
}

function resolveTxMeta(entryType: PendingEntryType): {
  txType: FinancialTransaction["type"];
  txPrefix: string;
  categoryId: string;
  categoryName: string;
  refType: string;
} {
  const txType: FinancialTransaction["type"] =
    entryType === "income" || entryType === "order"
      ? "income"
      : entryType === "advance"
        ? "advance"
        : "expense";

  const txPrefix =
    txType === "income" ? "PT" : txType === "advance" ? "TU" : "PC";
  const categoryId =
    txType === "income"
      ? SEED_IDS.CAT_SALE_RETAIL
      : txType === "advance"
        ? SEED_IDS.CAT_STAFF_ADVANCE
        : SEED_IDS.CAT_SHIPPING;
  const categoryName =
    entryType === "order"
      ? "Thu tiền bán lẻ gạo sát dối (từ Hộp thư từ xa)"
      : txType === "income"
        ? "Thu tiền bán lẻ gạo sát dối"
        : txType === "advance"
          ? "Nhân viên chi hộ (duyệt từ Hộp thư từ xa)"
          : "Chi phí phát sinh (duyệt từ Hộp thư từ xa)";
  const refType = txType === "advance" ? "staff_paid_for_shop" : "pending_entry";

  return { txType, txPrefix, categoryId, categoryName, refType };
}

/**
 * Cloud Inbox Service (`pending_entries` trên Supabase).
 * - Kéo các bản ghi từ Supabase về app Windows.
 * - Gửi mới từ Mobile Quick Entry (`submitQuickEntry`).
 * - Duyệt & Ghi sổ (`approveAndImportEntry`):
 *    + Với Thu/Chi/NV chi hộ -> ghi vào `financial_transactions` + cập nhật số dư `accounts`.
 *    + Với Đơn mới (`order`) -> tự động tạo Mã KH (`KH-xxx`) nếu chưa có + tạo Đơn hàng (`DH-...`) trừ tồn kho SKU, ghi công nợ & phiếu thu.
 * - Hỗ trợ Sửa bản ghi đã duyệt (`updateImportedEntry`), Đưa lại Chờ duyệt (`reopenEntry`) và Xóa & Hoàn sổ (`deleteEntry`) kèm `audit_log`.
 */
export const inboxService = {
  async listPendingEntries(includeResolved = false): Promise<PendingEntry[]> {
    const supabase = getSupabaseClient();

    if (supabase && (typeof navigator === "undefined" || navigator.onLine)) {
      let query = supabase
        .from("pending_entries")
        .select("*")
        .order("created_at", { ascending: false });

      if (!includeResolved) {
        query = query.eq("status", "pending");
      }

      const { data, error } = await query;

      if (error) {
        console.warn("[G77 Cloud Inbox] Lỗi tải pending_entries:", error.message);
      } else if (Array.isArray(data)) {
        return data.map((row) => ({
          id: String(row.id),
          entry_type: row.entry_type,
          payload: (row.payload ?? { title: "" }) as PendingEntryPayload,
          source: row.source ?? "mobile_web",
          status: row.status ?? "pending",
          remote_created_at: row.created_at,
          created_at: row.created_at,
          updated_at: row.updated_at ?? row.created_at,
          created_by: row.created_by ?? "mobile_admin",
          sync_status: row.status === "pending" ? "pending" : "synced",
        }));
      }
    }

    const db = await getSqliteClient();
    if (!db) {
      const list = getInMemorySeedStore().pendingEntries;
      return (includeResolved ? list : list.filter((i) => i.status === "pending"))
        .slice()
        .sort((a, b) => b.remote_created_at.localeCompare(a.remote_created_at));
    }

    const sql = includeResolved
      ? "SELECT * FROM pending_entries_cache ORDER BY remote_created_at DESC"
      : "SELECT * FROM pending_entries_cache WHERE status = 'pending' ORDER BY remote_created_at DESC";
    const rows = await db.select<RawCachedPendingRow[]>(sql);

    return rows.map((row) => ({
      ...row,
      payload: safeParsePayload(row.payload),
    }));
  },

  async getPendingCount(): Promise<number> {
    const list = await this.listPendingEntries(false);
    return list.length;
  },

  async submitQuickEntry(
    input: SubmitQuickEntryInput
  ): Promise<{ entry: PendingEntry; target: "supabase" | "local-cache" }> {
    const title = input.title.trim();
    const amount = Math.round(Number(input.amount));

    if (!title) throw new Error("Vui lòng nhập nội dung giao dịch / đơn hàng.");
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Số tiền phải lớn hơn 0 VNĐ.");
    }

    const now = nowIsoUtc();
    const payload: PendingEntryPayload = {
      amount,
      title,
      related_person: input.related_person?.trim() || undefined,
      customer_name: input.customer_name?.trim() || undefined,
      customer_phone: input.customer_phone?.trim() || undefined,
      note: input.note?.trim() || undefined,
      captured_at: now,
    };

    const entry: PendingEntry = {
      id: generateUuid(),
      entry_type: input.entry_type,
      payload,
      source: "mobile_web",
      status: "pending",
      remote_created_at: now,
      created_at: now,
      updated_at: now,
      created_by: "mobile_admin",
      sync_status: "pending",
    };

    const supabase = getSupabaseClient();
    if (supabase && (typeof navigator === "undefined" || navigator.onLine)) {
      const { error } = await supabase.from("pending_entries").insert({
        id: entry.id,
        entry_type: entry.entry_type,
        payload: entry.payload,
        source: "mobile_web",
        status: "pending",
        created_at: now,
        updated_at: now,
      });
      if (error) {
        throw new Error(`Không thể gửi lên Cloud Inbox: ${error.message}`);
      }
      return { entry, target: "supabase" };
    }

    await runInTransaction(async (db, store) => {
      if (db) {
        await db.execute(
          `INSERT INTO pending_entries_cache
            (id, entry_type, payload, source, status, remote_created_at, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, 'mobile_web', 'pending', $4, $5, $6, 'mobile_admin', 'pending')`,
          [
            entry.id,
            entry.entry_type,
            JSON.stringify(entry.payload),
            now,
            now,
            now,
          ]
        );
      } else {
        store.pendingEntries.unshift(entry);
      }
    });

    return { entry, target: "local-cache" };
  },

  /**
   * Admin bấm "Duyệt & Ghi sổ" hoặc "Duyệt & Tạo đơn":
   * - Nếu là `order` có `order_approval`: tự tạo Khách hàng (`KH-xxx`) nếu chưa có + tạo Đơn hàng (`DH-...`)
   *   qua `orderService.createOrder` (trừ tồn kho SKU, ghi công nợ & tự tạo phiếu thu nếu có thanh toán).
   * - Nếu là `income` / `expense` / `advance`: ghi vào `financial_transactions` + cập nhật số dư `accounts`.
   */
  async approveAndImportEntry(
    input: ApprovePendingEntryInput
  ): Promise<ApprovePendingEntryResult> {
    ensureSupabaseReadyForAdminWrite("duyệt đồng bộ");

    const title = input.title.trim();
    if (!title) throw new Error("Nội dung ghi sổ không được để trống.");

    const now = nowIsoUtc();

    // =========================================================================
    // NHÁNH 1: DUYỆT ĐƠN MỚI -> TẠO MÃ KH + ĐƠN HÀNG + TRỪ KHO SKU
    // =========================================================================
    if (input.entry_type === "order" && input.order_approval) {
      const detail = input.order_approval;
      if (!detail.items.length) {
        throw new Error("Vui lòng chọn ít nhất 1 sản phẩm thành phẩm (SKU) cho đơn hàng.");
      }

      const paidAmount = Math.round(Number(detail.paid_amount || 0));
      if (paidAmount > 0 && !input.account_id) {
        throw new Error("Vui lòng chọn tài khoản nhận tiền cho khoản khách đã thanh toán.");
      }

      // 1. Xác định hoặc tự động tạo Khách hàng mới (KH-xxx)
      let resolvedCustomer: Customer | undefined;
      if (detail.customer_id) {
        const allCustomers = await orderService.listCustomers();
        resolvedCustomer = allCustomers.find((c) => c.id === detail.customer_id);
        if (!resolvedCustomer) {
          throw new Error("Khách hàng đã chọn không tồn tại.");
        }
      } else {
        const newName = detail.customer_name?.trim() || title;
        resolvedCustomer = await orderService.createCustomer({
          name: newName,
          customer_type: detail.customer_type ?? "retail",
          phone: detail.customer_phone?.trim() || null,
          notes: "Tự động tạo khi duyệt Đơn mới từ Hộp thư từ xa",
        });
      }

      // 2. Tạo đơn hàng chính thức (tự trừ tồn kho SKU, ghi công nợ & phiếu thu nếu paid_amount > 0)
      const orderNote = [
        title,
        input.note?.trim(),
        `[Inbox:${input.entry_id.slice(0, 8)}]`,
      ]
        .filter(Boolean)
        .join(" — ");

      const createdOrder = await orderService.createOrder({
        customer_id: resolvedCustomer.id,
        order_date: input.tx_date,
        items: detail.items,
        paid_amount: paidAmount,
        account_id: paidAmount > 0 ? input.account_id : null,
        delivery_status: detail.delivery_status,
        note: orderNote,
      });

      const updatedPayload: PendingEntryPayload = {
        ...(input.base_payload ?? { title }),
        title,
        amount: createdOrder.total_amount,
        customer_name: resolvedCustomer.name,
        customer_phone:
          detail.customer_phone?.trim() || resolvedCustomer.phone || undefined,
        note: input.note?.trim() || undefined,
        imported_order_id: createdOrder.id,
        imported_order_code: createdOrder.order_code,
        imported_customer_id: resolvedCustomer.id,
        imported_customer_code: resolvedCustomer.customer_code,
        imported_account_id: paidAmount > 0 ? input.account_id : undefined,
        imported_tx_date: input.tx_date,
      };

      await runInTransaction(async (db, store) => {
        if (db) {
          await db.execute(
            `INSERT INTO audit_log
              (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
             VALUES ($1, 'pending_entry', $2, 'import_inbox', $3, NULL, $4, $5, $6, 'admin', 'synced')`,
            [
              generateUuid(),
              input.entry_id,
              `Admin duyệt Đơn mới từ Hộp thư từ xa → ${resolvedCustomer.customer_code} / ${createdOrder.order_code} (${createdOrder.total_amount}đ)`,
              JSON.stringify({
                order_id: createdOrder.id,
                order_code: createdOrder.order_code,
                customer_id: resolvedCustomer.id,
                customer_code: resolvedCustomer.customer_code,
                total_amount: createdOrder.total_amount,
                paid_amount: createdOrder.paid_amount,
              }),
              now,
              now,
            ]
          );
          await db.execute(
            "UPDATE pending_entries_cache SET status = 'imported', payload = $1, updated_at = $2, sync_status = 'synced' WHERE id = $3",
            [JSON.stringify(updatedPayload), now, input.entry_id]
          );
        } else {
          store.auditLogs.unshift({
            id: generateUuid(),
            entity_type: "pending_entry",
            entity_id: input.entry_id,
            action: "import_inbox",
            reason: `Admin duyệt Đơn mới từ Hộp thư từ xa → ${resolvedCustomer.customer_code} / ${createdOrder.order_code} (${createdOrder.total_amount}đ)`,
            before_snapshot: null,
            after_snapshot: JSON.stringify({
              order_id: createdOrder.id,
              order_code: createdOrder.order_code,
              customer_id: resolvedCustomer.id,
              customer_code: resolvedCustomer.customer_code,
              total_amount: createdOrder.total_amount,
              paid_amount: createdOrder.paid_amount,
            }),
            created_at: now,
            updated_at: now,
            created_by: "admin",
            sync_status: "synced",
          });
          const cached = store.pendingEntries.find((e) => e.id === input.entry_id);
          if (cached) {
            cached.status = "imported";
            cached.payload = updatedPayload;
            cached.updated_at = now;
            cached.sync_status = "synced";
          }
        }
      });

      await this.markEntryStatus(input.entry_id, "imported");
      await this.trySyncPayloadToCloud(input.entry_id, "order", updatedPayload);

      return {
        kind: "order",
        order: createdOrder,
        customer: resolvedCustomer,
        summaryMessage: `Đã duyệt & tạo đơn ${createdOrder.order_code} cho khách ${resolvedCustomer.customer_code} — ${resolvedCustomer.name} (${createdOrder.total_amount.toLocaleString("vi-VN")} đ).`,
      };
    }

    // =========================================================================
    // NHÁNH 2: DUYỆT THU / CHI / NHÂN VIÊN CHI HỘ
    // =========================================================================
    const amount = Math.round(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Số tiền ghi sổ phải lớn hơn 0.");
    }
    if (!input.account_id) {
      throw new Error("Vui lòng chọn tài khoản tiền mặt/ngân hàng.");
    }

    const { txType, txPrefix, categoryId, categoryName, refType } =
      resolveTxMeta(input.entry_type);
    const resolvedPerson =
      txType === "advance"
        ? input.related_person?.trim() || "Nhân viên"
        : input.related_person?.trim() || null;

    const createdTx: FinancialTransaction = {
      id: generateUuid(),
      tx_code: buildCode(txPrefix),
      type: txType,
      account_id: input.account_id,
      to_account_id: null,
      category_id: categoryId,
      category: categoryName,
      amount,
      related_person: resolvedPerson,
      reference_type: refType,
      reference_id: input.entry_id,
      tx_date: input.tx_date,
      is_confirmed: 1,
      adjustment_of_id: null,
      note: [title, input.note?.trim()].filter(Boolean).join(" — "),
      created_at: now,
      updated_at: now,
      created_by: "admin",
      sync_status: "synced",
    };

    const balanceDelta = txType === "income" ? amount : -amount;
    let finalTx: FinancialTransaction = createdTx;

    const updatedPayload: PendingEntryPayload = {
      ...(input.base_payload ?? { title }),
      title,
      amount,
      related_person: resolvedPerson || undefined,
      note: input.note?.trim() || undefined,
      imported_tx_id: createdTx.id,
      imported_tx_code: createdTx.tx_code,
      imported_account_id: input.account_id,
      imported_tx_date: input.tx_date,
    };

    await runInTransaction(async (db, store) => {
      if (db) {
        const existingTxs = await db.select<FinancialTransaction[]>(
          "SELECT * FROM financial_transactions WHERE reference_id = $1 AND reference_type IN ('pending_entry', 'staff_paid_for_shop')",
          [input.entry_id]
        );
        if (existingTxs.length > 0) {
          finalTx = existingTxs[0];
          updatedPayload.imported_tx_id = finalTx.id;
          updatedPayload.imported_tx_code = finalTx.tx_code;
          await db.execute(
            "UPDATE pending_entries_cache SET status = 'imported', payload = $1, updated_at = $2, sync_status = 'synced' WHERE id = $3",
            [JSON.stringify(updatedPayload), now, input.entry_id]
          );
          return;
        }

        const accs = await db.select<Account[]>(
          "SELECT * FROM accounts WHERE id = $1",
          [input.account_id]
        );
        const acc = accs[0];
        if (!acc) throw new Error("Tài khoản đã chọn không tồn tại.");

        if (balanceDelta !== 0) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [balanceDelta, now, acc.id]
          );
        }

        await db.execute(
          `INSERT INTO financial_transactions
            (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9, $10, $11, 1, NULL, $12, $13, $14, 'admin', 'synced')`,
          [
            createdTx.id,
            createdTx.tx_code,
            createdTx.type,
            createdTx.account_id,
            createdTx.category_id,
            createdTx.category,
            createdTx.amount,
            createdTx.related_person,
            createdTx.reference_type,
            createdTx.reference_id,
            createdTx.tx_date,
            createdTx.note,
            now,
            now,
          ]
        );

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'pending_entry', $2, 'import_inbox', $3, NULL, $4, $5, $6, 'admin', 'synced')`,
          [
            generateUuid(),
            input.entry_id,
            `Admin duyệt & ghi sổ từ Hộp thư từ xa → ${createdTx.tx_code} (${amount}đ)`,
            JSON.stringify(createdTx),
            now,
            now,
          ]
        );

        await db.execute(
          "UPDATE pending_entries_cache SET status = 'imported', payload = $1, updated_at = $2, sync_status = 'synced' WHERE id = $3",
          [JSON.stringify(updatedPayload), now, input.entry_id]
        );
      } else {
        const existingMem = store.financialTransactions.find(
          (t) =>
            t.reference_id === input.entry_id &&
            (t.reference_type === "pending_entry" ||
              t.reference_type === "staff_paid_for_shop")
        );
        if (existingMem) {
          finalTx = existingMem;
          updatedPayload.imported_tx_id = finalTx.id;
          updatedPayload.imported_tx_code = finalTx.tx_code;
          const cached = store.pendingEntries.find((e) => e.id === input.entry_id);
          if (cached) {
            cached.status = "imported";
            cached.payload = updatedPayload;
            cached.updated_at = now;
            cached.sync_status = "synced";
          }
          return;
        }

        const acc = store.accounts.find((a) => a.id === input.account_id);
        if (!acc) throw new Error("Tài khoản đã chọn không tồn tại.");

        if (balanceDelta !== 0) {
          acc.current_balance += balanceDelta;
          acc.updated_at = now;
        }
        store.financialTransactions.unshift(createdTx);

        store.auditLogs.unshift({
          id: generateUuid(),
          entity_type: "pending_entry",
          entity_id: input.entry_id,
          action: "import_inbox",
          reason: `Admin duyệt & ghi sổ từ Hộp thư từ xa → ${createdTx.tx_code} (${amount}đ)`,
          before_snapshot: null,
          after_snapshot: JSON.stringify(createdTx),
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "synced",
        });

        const cached = store.pendingEntries.find((e) => e.id === input.entry_id);
        if (cached) {
          cached.status = "imported";
          cached.payload = updatedPayload;
          cached.updated_at = now;
          cached.sync_status = "synced";
        }
      }
    });

    await this.markEntryStatus(input.entry_id, "imported");
    await this.trySyncPayloadToCloud(input.entry_id, input.entry_type, updatedPayload);

    return {
      kind: "transaction",
      tx: finalTx,
      summaryMessage: `Đã duyệt & ghi sổ thành công phiếu ${finalTx.tx_code} (${finalTx.amount.toLocaleString("vi-VN")} đ).`,
    };
  },

  /**
   * Sửa lại bản ghi ĐÃ DUYỆT (Thu/Chi/NV chi hộ):
   * - Tự động hoàn lại số dư tài khoản cũ và áp dụng số tiền / tài khoản mới.
   * - Cập nhật phiếu trong `financial_transactions` + lưu `before_snapshot` & `after_snapshot` vào `audit_log`.
   * - Đồng bộ lại payload lên Cloud Inbox.
   */
  async updateImportedEntry(
    input: UpdateImportedEntryInput
  ): Promise<FinancialTransaction> {
    ensureSupabaseReadyForAdminWrite("cập nhật bản ghi đã duyệt");

    const title = input.title.trim();
    const amount = Math.round(Number(input.amount));
    if (!title) throw new Error("Nội dung ghi sổ không được để trống.");
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Số tiền phải lớn hơn 0 VNĐ.");
    }
    if (!input.account_id) {
      throw new Error("Vui lòng chọn tài khoản tiền mặt/ngân hàng.");
    }

    const now = nowIsoUtc();
    const { txType, categoryId, categoryName, refType } = resolveTxMeta(
      input.entry_type
    );
    const resolvedPerson =
      txType === "advance"
        ? input.related_person?.trim() || "Nhân viên"
        : input.related_person?.trim() || null;
    const nextNote = [title, input.note?.trim()].filter(Boolean).join(" — ");
    const nextDelta = txType === "income" ? amount : -amount;

    let updatedTx!: FinancialTransaction;

    await runInTransaction(async (db, store) => {
      if (db) {
        const rows = await db.select<FinancialTransaction[]>(
          "SELECT * FROM financial_transactions WHERE reference_id = $1 AND reference_type IN ('pending_entry', 'staff_paid_for_shop') LIMIT 1",
          [input.entry.id]
        );
        const oldTx = rows[0];
        if (!oldTx) {
          throw new Error(
            "Không tìm thấy phiếu thu/chi gốc liên kết với bản ghi Hộp thư này."
          );
        }

        const newAccs = await db.select<Account[]>(
          "SELECT * FROM accounts WHERE id = $1",
          [input.account_id]
        );
        if (!newAccs[0]) {
          throw new Error("Tài khoản mới đã chọn không tồn tại.");
        }

        const oldDelta = oldTx.type === "income" ? oldTx.amount : -oldTx.amount;
        // Hoàn lại ảnh hưởng cũ trên tài khoản cũ
        if (oldDelta !== 0) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance - $1, updated_at = $2 WHERE id = $3",
            [oldDelta, now, oldTx.account_id]
          );
        }
        // Áp dụng ảnh hưởng mới trên tài khoản mới
        if (nextDelta !== 0) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [nextDelta, now, input.account_id]
          );
        }

        updatedTx = {
          ...oldTx,
          type: txType,
          account_id: input.account_id,
          category_id: categoryId,
          category: categoryName,
          amount,
          related_person: resolvedPerson,
          reference_type: refType,
          tx_date: input.tx_date,
          note: nextNote,
          updated_at: now,
        };

        await db.execute(
          `UPDATE financial_transactions
           SET type = $1, account_id = $2, category_id = $3, category = $4, amount = $5,
               related_person = $6, reference_type = $7, tx_date = $8, note = $9, updated_at = $10
           WHERE id = $11`,
          [
            updatedTx.type,
            updatedTx.account_id,
            updatedTx.category_id,
            updatedTx.category,
            updatedTx.amount,
            updatedTx.related_person,
            updatedTx.reference_type,
            updatedTx.tx_date,
            updatedTx.note,
            now,
            oldTx.id,
          ]
        );

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'pending_entry', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'synced')`,
          [
            generateUuid(),
            input.entry.id,
            `Admin sửa lại bản ghi đã duyệt từ Hộp thư từ xa (${oldTx.tx_code}: ${oldTx.amount}đ → ${amount}đ)`,
            JSON.stringify(oldTx),
            JSON.stringify(updatedTx),
            now,
            now,
          ]
        );

        const nextPayload: PendingEntryPayload = {
          ...input.entry.payload,
          title,
          amount,
          related_person: resolvedPerson || undefined,
          note: input.note?.trim() || undefined,
          imported_tx_id: updatedTx.id,
          imported_tx_code: updatedTx.tx_code,
          imported_account_id: input.account_id,
          imported_tx_date: input.tx_date,
        };
        await db.execute(
          "UPDATE pending_entries_cache SET entry_type = $1, payload = $2, updated_at = $3 WHERE id = $4",
          [input.entry_type, JSON.stringify(nextPayload), now, input.entry.id]
        );
      } else {
        const oldTx = store.financialTransactions.find(
          (t) =>
            t.reference_id === input.entry.id &&
            (t.reference_type === "pending_entry" ||
              t.reference_type === "staff_paid_for_shop")
        );
        if (!oldTx) {
          throw new Error(
            "Không tìm thấy phiếu thu/chi gốc liên kết với bản ghi Hộp thư này."
          );
        }
        const beforeSnapshot = { ...oldTx };
        const oldAcc = store.accounts.find((a) => a.id === oldTx.account_id);
        const newAcc = store.accounts.find((a) => a.id === input.account_id);
        if (!newAcc) throw new Error("Tài khoản mới đã chọn không tồn tại.");

        const oldDelta = oldTx.type === "income" ? oldTx.amount : -oldTx.amount;
        if (oldAcc && oldDelta !== 0) {
          oldAcc.current_balance -= oldDelta;
          oldAcc.updated_at = now;
        }
        if (nextDelta !== 0) {
          newAcc.current_balance += nextDelta;
          newAcc.updated_at = now;
        }

        oldTx.type = txType;
        oldTx.account_id = input.account_id;
        oldTx.category_id = categoryId;
        oldTx.category = categoryName;
        oldTx.amount = amount;
        oldTx.related_person = resolvedPerson;
        oldTx.reference_type = refType;
        oldTx.tx_date = input.tx_date;
        oldTx.note = nextNote;
        oldTx.updated_at = now;
        updatedTx = { ...oldTx };

        store.auditLogs.unshift({
          id: generateUuid(),
          entity_type: "pending_entry",
          entity_id: input.entry.id,
          action: "adjust",
          reason: `Admin sửa lại bản ghi đã duyệt từ Hộp thư từ xa (${oldTx.tx_code}: ${beforeSnapshot.amount}đ → ${amount}đ)`,
          before_snapshot: JSON.stringify(beforeSnapshot),
          after_snapshot: JSON.stringify(updatedTx),
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "synced",
        });

        const cached = store.pendingEntries.find((e) => e.id === input.entry.id);
        if (cached) {
          cached.entry_type = input.entry_type;
          cached.payload = {
            ...cached.payload,
            title,
            amount,
            related_person: resolvedPerson || undefined,
            note: input.note?.trim() || undefined,
            imported_tx_id: updatedTx.id,
            imported_tx_code: updatedTx.tx_code,
            imported_account_id: input.account_id,
            imported_tx_date: input.tx_date,
          };
          cached.updated_at = now;
        }
      }
    });

    const syncedPayload: PendingEntryPayload = {
      ...input.entry.payload,
      title,
      amount,
      related_person: resolvedPerson || undefined,
      note: input.note?.trim() || undefined,
      imported_tx_id: updatedTx.id,
      imported_tx_code: updatedTx.tx_code,
      imported_account_id: input.account_id,
      imported_tx_date: input.tx_date,
    };
    await this.trySyncPayloadToCloud(
      input.entry.id,
      input.entry_type,
      syncedPayload,
      true
    );

    return updatedTx;
  },

  /**
   * Đưa bản ghi Đã từ chối quay lại trạng thái Chờ duyệt.
   */
  async reopenEntry(entryId: UUID): Promise<void> {
    ensureSupabaseReadyForAdminWrite("mở lại bản ghi");
    const now = nowIsoUtc();

    await runInTransaction(async (db, store) => {
      if (db) {
        await db.execute(
          "UPDATE pending_entries_cache SET status = 'pending', updated_at = $1, sync_status = 'pending' WHERE id = $2",
          [now, entryId]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'pending_entry', $2, 'status_change', 'Admin đưa bản ghi từ chối quay lại Chờ duyệt', NULL, $3, $4, $5, 'admin', 'synced')`,
          [generateUuid(), entryId, JSON.stringify({ status: "pending" }), now, now]
        );
      } else {
        const cached = store.pendingEntries.find((e) => e.id === entryId);
        if (cached) {
          cached.status = "pending";
          cached.updated_at = now;
          cached.sync_status = "pending";
        }
        store.auditLogs.unshift({
          id: generateUuid(),
          entity_type: "pending_entry",
          entity_id: entryId,
          action: "status_change",
          reason: "Admin đưa bản ghi từ chối quay lại Chờ duyệt",
          before_snapshot: null,
          after_snapshot: JSON.stringify({ status: "pending" }),
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "synced",
        });
      }
    });

    await this.markEntryStatus(entryId, "pending");
  },

  /**
   * Xóa bản ghi khỏi Hộp thư từ xa:
   * - Nếu bản ghi ĐÃ DUYỆT: tự động hoàn số dư tài khoản (hoặc xóa đơn hàng + hoàn tồn kho SKU & công nợ nếu là Đơn mới),
   *   lưu đầy đủ `before_snapshot` vào `audit_log`.
   * - Xóa bản ghi trên cache cục bộ và gọi RPC `delete_pending_entry` trên Supabase.
   */
  async deleteEntry(entry: PendingEntry): Promise<{
    reversedSummary: string;
    cloudWarning?: string;
  }> {
    const adminPin = ensureSupabaseReadyForAdminWrite("xóa bản ghi");
    const now = nowIsoUtc();
    let reversedSummary = "Đã xóa bản ghi khỏi Hộp thư từ xa.";

    if (entry.status === "imported") {
      // 1. Kiểm tra xem bản ghi này có tạo Đơn hàng không
      let linkedOrderId = entry.payload.imported_order_id;
      if (!linkedOrderId) {
        const db = await getSqliteClient();
        if (db) {
          const logs = await db.select<Array<{ after_snapshot: string | null }>>(
            "SELECT after_snapshot FROM audit_log WHERE entity_type = 'pending_entry' AND entity_id = $1 AND action = 'import_inbox' ORDER BY created_at DESC LIMIT 1",
            [entry.id]
          );
          if (logs[0]?.after_snapshot) {
            try {
              const parsed = JSON.parse(logs[0].after_snapshot) as {
                order_id?: string;
              };
              linkedOrderId = parsed.order_id;
            } catch {
              // ignore
            }
          }
        } else {
          const log = getInMemorySeedStore().auditLogs.find(
            (l) =>
              l.entity_type === "pending_entry" &&
              l.entity_id === entry.id &&
              l.action === "import_inbox"
          );
          if (log?.after_snapshot) {
            try {
              const parsed = JSON.parse(log.after_snapshot) as {
                order_id?: string;
              };
              linkedOrderId = parsed.order_id;
            } catch {
              // ignore
            }
          }
        }
      }

      if (linkedOrderId) {
        try {
          await orderService.deleteOrder(linkedOrderId);
          reversedSummary = `Đã xóa đơn hàng ${entry.payload.imported_order_code ?? ""} (tự động hoàn tồn kho, công nợ, số dư quỹ) và xóa bản ghi Hộp thư.`;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.includes("Không tìm thấy đơn hàng")) {
            throw err;
          }
        }
      }

      // 2. Hoàn & xóa phiếu Thu/Chi/Chi hộ liên kết (nếu có)
      await runInTransaction(async (db, store) => {
        if (db) {
          const linkedTxs = await db.select<FinancialTransaction[]>(
            "SELECT * FROM financial_transactions WHERE reference_id = $1 AND reference_type IN ('pending_entry', 'staff_paid_for_shop')",
            [entry.id]
          );
          for (const tx of linkedTxs) {
            const delta = tx.type === "income" ? tx.amount : -tx.amount;
            if (delta !== 0) {
              await db.execute(
                "UPDATE accounts SET current_balance = current_balance - $1, updated_at = $2 WHERE id = $3",
                [delta, now, tx.account_id]
              );
            }
            await db.execute(
              "UPDATE financial_transactions SET adjustment_of_id = NULL WHERE adjustment_of_id = $1",
              [tx.id]
            );
            await db.execute("DELETE FROM financial_transactions WHERE id = $1", [
              tx.id,
            ]);
            await db.execute(
              `INSERT INTO audit_log
                (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
               VALUES ($1, 'pending_entry', $2, 'adjust', $3, $4, NULL, $5, $6, 'admin', 'synced')`,
              [
                generateUuid(),
                entry.id,
                `Admin hủy duyệt & xóa phiếu ${tx.tx_code} (${tx.amount}đ) từ Hộp thư từ xa, tự động hoàn số dư tài khoản`,
                JSON.stringify(tx),
                now,
                now,
              ]
            );
            reversedSummary = `Đã hủy duyệt phiếu ${tx.tx_code}, hoàn số dư tài khoản và xóa khỏi Hộp thư từ xa.`;
          }
          await db.execute("DELETE FROM pending_entries_cache WHERE id = $1", [
            entry.id,
          ]);
        } else {
          const linkedTxs = store.financialTransactions.filter(
            (t) =>
              t.reference_id === entry.id &&
              (t.reference_type === "pending_entry" ||
                t.reference_type === "staff_paid_for_shop")
          );
          for (const tx of linkedTxs) {
            const delta = tx.type === "income" ? tx.amount : -tx.amount;
            const acc = store.accounts.find((a) => a.id === tx.account_id);
            if (acc && delta !== 0) {
              acc.current_balance -= delta;
              acc.updated_at = now;
            }
            store.auditLogs.unshift({
              id: generateUuid(),
              entity_type: "pending_entry",
              entity_id: entry.id,
              action: "adjust",
              reason: `Admin hủy duyệt & xóa phiếu ${tx.tx_code} (${tx.amount}đ) từ Hộp thư từ xa, tự động hoàn số dư tài khoản`,
              before_snapshot: JSON.stringify(tx),
              after_snapshot: null,
              created_at: now,
              updated_at: now,
              created_by: "admin",
              sync_status: "synced",
            });
            reversedSummary = `Đã hủy duyệt phiếu ${tx.tx_code}, hoàn số dư tài khoản và xóa khỏi Hộp thư từ xa.`;
          }
          const linkedIds = new Set(linkedTxs.map((t) => t.id));
          store.financialTransactions = store.financialTransactions.filter(
            (t) => !linkedIds.has(t.id)
          );
          store.pendingEntries = store.pendingEntries.filter(
            (e) => e.id !== entry.id
          );
        }
      });
    } else {
      // Bản ghi pending / rejected -> chỉ cần xóa ở cache + ghi audit
      await runInTransaction(async (db, store) => {
        if (db) {
          await db.execute("DELETE FROM pending_entries_cache WHERE id = $1", [
            entry.id,
          ]);
          await db.execute(
            `INSERT INTO audit_log
              (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
             VALUES ($1, 'pending_entry', $2, 'adjust', 'Admin xóa bản ghi khỏi Hộp thư từ xa', $3, NULL, $4, $5, 'admin', 'synced')`,
            [generateUuid(), entry.id, JSON.stringify(entry), now, now]
          );
        } else {
          store.pendingEntries = store.pendingEntries.filter(
            (e) => e.id !== entry.id
          );
          store.auditLogs.unshift({
            id: generateUuid(),
            entity_type: "pending_entry",
            entity_id: entry.id,
            action: "adjust",
            reason: "Admin xóa bản ghi khỏi Hộp thư từ xa",
            before_snapshot: JSON.stringify(entry),
            after_snapshot: null,
            created_at: now,
            updated_at: now,
            created_by: "admin",
            sync_status: "synced",
          });
        }
      });
    }

    // 3. Xóa bản ghi trên Supabase bằng RPC delete_pending_entry
    const supabase = getSupabaseClient();
    let cloudWarning: string | undefined;
    if (supabase && adminPin) {
      const { error } = await supabase.rpc("delete_pending_entry", {
        p_admin_pin: adminPin,
        p_entry_id: entry.id,
      });
      if (error) {
        if (
          error.message.includes("delete_pending_entry") ||
          error.code === "PGRST202"
        ) {
          cloudWarning =
            "Đã hoàn sổ gốc trên máy, nhưng Supabase chưa có hàm delete_pending_entry. Hãy chạy lại file supabase/schema.sql mới trong Supabase SQL Editor để xóa đồng bộ trên Cloud.";
        } else {
          throw new Error(
            `Đã xử lý sổ cục bộ nhưng lỗi khi xóa trên Supabase: ${error.message}`
          );
        }
      }
    }

    return { reversedSummary, cloudWarning };
  },

  async rejectEntry(
    entryId: UUID,
    reason = "Admin từ chối bản ghi nhập từ xa"
  ): Promise<void> {
    ensureSupabaseReadyForAdminWrite("từ chối đồng bộ");

    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        await db.execute(
          "UPDATE pending_entries_cache SET status = 'rejected', updated_at = $1, sync_status = 'synced' WHERE id = $2",
          [now, entryId]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'pending_entry', $2, 'status_change', $3, NULL, $4, $5, $6, 'admin', 'synced')`,
          [
            generateUuid(),
            entryId,
            reason,
            JSON.stringify({ status: "rejected" }),
            now,
            now,
          ]
        );
      } else {
        const cached = store.pendingEntries.find((e) => e.id === entryId);
        if (cached) {
          cached.status = "rejected";
          cached.updated_at = now;
          cached.sync_status = "synced";
        }
        store.auditLogs.unshift({
          id: generateUuid(),
          entity_type: "pending_entry",
          entity_id: entryId,
          action: "status_change",
          reason,
          before_snapshot: null,
          after_snapshot: JSON.stringify({ status: "rejected" }),
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "synced",
        });
      }
    });

    await this.markEntryStatus(entryId, "rejected");
  },

  async markEntryStatus(
    entryId: UUID,
    nextStatus: PendingEntryStatus
  ): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const adminPin = ensureSupabaseReadyForAdminWrite("cập nhật trạng thái");
    if (!adminPin) return;

    const { error } = await supabase.rpc("mark_pending_entry_status", {
      p_admin_pin: adminPin,
      p_entry_id: entryId,
      p_status: nextStatus,
    });

    if (error) {
      if (nextStatus === "pending" && error.message.includes("Trạng thái không hợp lệ")) {
        throw new Error(
          "Supabase chưa cập nhật RPC cho phép đưa về 'pending'. Hãy chạy lại file supabase/schema.sql mới trong Supabase SQL Editor."
        );
      }
      throw new Error(
        `Không thể cập nhật trạng thái '${nextStatus}' trên Supabase: ${error.message}`
      );
    }
  },

  async trySyncPayloadToCloud(
    entryId: UUID,
    entryType: PendingEntryType,
    payload: PendingEntryPayload,
    throwOnAuthError = false
  ): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const adminPin = getAdminSyncPin();
    if (!adminPin) return;

    const { error } = await supabase.rpc("update_pending_entry_payload", {
      p_admin_pin: adminPin,
      p_entry_id: entryId,
      p_entry_type: entryType,
      p_payload: payload,
    });

    if (error) {
      // Nếu Supabase chưa chạy schema.sql mới thì không làm vỡ luồng duyệt
      if (
        error.message.includes("update_pending_entry_payload") ||
        error.code === "PGRST202"
      ) {
        console.warn(
          "[G77 Cloud Inbox] Chưa có RPC update_pending_entry_payload trên Supabase."
        );
        return;
      }
      if (throwOnAuthError) {
        throw new Error(
          `Đã cập nhật sổ cục bộ nhưng chưa đồng bộ được nội dung lên Supabase: ${error.message}`
        );
      }
    }
  },
};
