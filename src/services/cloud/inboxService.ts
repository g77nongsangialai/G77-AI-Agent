import {
  generateUuid,
  getInMemorySeedStore,
  getSqliteClient,
  nowIsoUtc,
  runInTransaction,
} from "@/db/client";
import { SEED_IDS } from "@/db/seed";
import type {
  PendingEntry,
  PendingEntryPayload,
  PendingEntryStatus,
  PendingEntryType,
} from "@/types/cloud";
import type { UUID } from "@/types/common";
import type { Account, FinancialTransaction } from "@/types/domain";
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
  note?: string;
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

/**
 * Cloud Inbox Service (`pending_entries` trên Supabase).
 * - Kéo các bản ghi `pending` từ Supabase về app Windows.
 * - Gửi mới từ Mobile Quick Entry (`submitQuickEntry`).
 * - Chỉ khi Admin bấm "Duyệt & Ghi sổ" (`approveAndImportEntry`), dữ liệu mới được ghi
 *   vào SQLite sổ gốc kèm `audit_log` và cập nhật trạng thái `imported` trên Cloud.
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

    // Fallback đọc từ SQLite cache cục bộ hoặc in-memory store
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

  /**
   * Dùng cho trang Mobile Quick Entry: gửi nhanh Thu / Chi / Ứng tiền / Đơn mới
   * lên bảng tạm `pending_entries` (KHÔNG ghi trực tiếp vào sổ gốc).
   */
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
      // Khớp đúng 7 cột trên bảng public.pending_entries của Supabase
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

    // Lưu vào cache cục bộ khi chạy thử nghiệm offline / chưa cấu hình Supabase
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
   * Admin bấm "Duyệt & Ghi sổ":
   * 1. Ghi giao dịch chính thức vào SQLite sổ gốc (`financial_transactions` + cập nhật số dư `accounts`).
   * 2. Ghi nhật ký kiểm toán (`audit_log` với action = 'import_inbox').
   * 3. Đánh dấu `pending_entries.status = 'imported'` trên Supabase và cache cục bộ.
   */
  async approveAndImportEntry(
    input: ApprovePendingEntryInput
  ): Promise<FinancialTransaction> {
    const amount = Math.round(Number(input.amount));
    const title = input.title.trim();

    if (!title) throw new Error("Nội dung ghi sổ không được để trống.");
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Số tiền ghi sổ phải lớn hơn 0.");
    }
    if (!input.account_id) {
      throw new Error("Vui lòng chọn tài khoản tiền mặt/ngân hàng.");
    }

    // Kiểm tra trước kết nối & Sync PIN nếu đang dùng Cloud Supabase để tránh ghi cục bộ nửa chừng rồi lỗi
    const supabase = getSupabaseClient();
    if (supabase) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error(
          "Thiết bị đang ngoại tuyến nên chưa thể duyệt đồng bộ lên Cloud Inbox."
        );
      }
      if (!getAdminSyncPin()) {
        throw new Error(
          "Chưa nhập Mã bí mật đồng bộ Admin (Sync PIN) trong trang Cài đặt → Đồng bộ Cloud."
        );
      }
    }

    const now = nowIsoUtc();
    const txType: FinancialTransaction["type"] =
      input.entry_type === "income" || input.entry_type === "order"
        ? "income"
        : input.entry_type === "advance"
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
      input.entry_type === "order"
        ? "Thu tiền bán lẻ gạo sát dối (từ Hộp thư từ xa)"
        : txType === "income"
          ? "Thu tiền bán lẻ gạo sát dối"
          : txType === "advance"
            ? "Nhân viên chi hộ (duyệt từ Hộp thư từ xa)"
            : "Chi phí phát sinh (duyệt từ Hộp thư từ xa)";

    // Khoản 'advance' gửi từ Mobile là 'Nhân viên chi hộ' -> Shop nợ nhân viên, chưa trừ quỹ shop
    const refType =
      txType === "advance" ? "staff_paid_for_shop" : "pending_entry";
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

    const balanceDelta =
      txType === "income" ? amount : txType === "advance" ? 0 : -amount;

    let finalTx: FinancialTransaction = createdTx;

    await runInTransaction(async (db, store) => {
      if (db) {
        const existingTxs = await db.select<FinancialTransaction[]>(
          "SELECT * FROM financial_transactions WHERE reference_id = $1 AND reference_type IN ('pending_entry', 'staff_paid_for_shop')",
          [input.entry_id]
        );
        if (existingTxs.length > 0) {
          finalTx = existingTxs[0];
          await db.execute(
            "UPDATE pending_entries_cache SET status = 'imported', updated_at = $1, sync_status = 'synced' WHERE id = $2",
            [now, input.entry_id]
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
          "UPDATE pending_entries_cache SET status = 'imported', updated_at = $1, sync_status = 'synced' WHERE id = $2",
          [now, input.entry_id]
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
          const cached = store.pendingEntries.find((e) => e.id === input.entry_id);
          if (cached) {
            cached.status = "imported";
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
          cached.updated_at = now;
          cached.sync_status = "synced";
        }
      }
    });

    await this.markEntryStatus(input.entry_id, "imported");
    return finalTx;
  },

  async rejectEntry(entryId: UUID, reason = "Admin từ chối bản ghi nhập từ xa"): Promise<void> {
    const supabase = getSupabaseClient();
    if (supabase) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error(
          "Thiết bị đang ngoại tuyến nên chưa thể từ chối đồng bộ trên Cloud Inbox."
        );
      }
      if (!getAdminSyncPin()) {
        throw new Error(
          "Chưa nhập Mã bí mật đồng bộ Admin (Sync PIN) trong trang Cài đặt → Đồng bộ Cloud."
        );
      }
    }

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
    nextStatus: Extract<PendingEntryStatus, "imported" | "rejected">
  ): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error(
        "Thiết bị đang ngoại tuyến nên chưa cập nhật được trạng thái trên Cloud Inbox."
      );
    }

    const adminPin = getAdminSyncPin();
    if (!adminPin) {
      throw new Error(
        "Chưa nhập Mã bí mật đồng bộ Admin (Sync PIN) trong trang Cài đặt → Cloud Sync."
      );
    }

    const { error } = await supabase.rpc("mark_pending_entry_status", {
      p_admin_pin: adminPin,
      p_entry_id: entryId,
      p_status: nextStatus,
    });

    if (error) {
      throw new Error(
        `Không thể cập nhật trạng thái '${nextStatus}' trên Supabase: ${error.message}`
      );
    }
  },
};
