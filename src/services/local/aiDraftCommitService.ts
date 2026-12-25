import {
  generateUuid,
  nowIsoUtc,
  runInTransaction,
} from "@/db/client";
import { SEED_IDS } from "@/db/seed";
import type { AiTransactionDraft } from "@/services/cloud/aiService";
import { getSourceAccountDelta } from "@/services/local/financeService";
import type { UUID } from "@/types/common";
import type { Account, FinancialTransaction } from "@/types/domain";

export interface CommitAiDraftInput {
  draft: AiTransactionDraft;
  account_id: UUID;
  to_account_id?: UUID | null;
}

function buildCode(type: FinancialTransaction["type"]): string {
  const prefixMap: Record<FinancialTransaction["type"], string> = {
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
  return `${prefixMap[type]}-${yy}${mm}-${rand}`;
}

/**
 * CHỈ được gọi khi Admin bấm nút "Xác nhận & Ghi sổ" sau khi đã kiểm tra Bản nháp từ G77 AI.
 * Ghi vào SQLite gốc trong 1 transaction kèm audit_log.
 */
export const aiDraftCommitService = {
  async commitApprovedDraft(
    input: CommitAiDraftInput
  ): Promise<FinancialTransaction> {
    const { draft, account_id, to_account_id } = input;
    const amount = Math.round(Number(draft.amount));

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Số tiền ghi sổ phải lớn hơn 0 VNĐ.");
    }
    if (!account_id) {
      throw new Error("Vui lòng chọn tài khoản tiền mặt / ngân hàng.");
    }
    if (draft.type === "transfer" && (!to_account_id || to_account_id === account_id)) {
      throw new Error("Chuyển khoản nội bộ cần chọn tài khoản đích khác tài khoản nguồn.");
    }

    const now = nowIsoUtc();
    const lowerCatAndNote = `${draft.category} ${draft.note}`.toLowerCase();
    const isRicePurchase =
      lowerCatAndNote.includes("nhập lúa") ||
      lowerCatAndNote.includes("nhập gạo") ||
      lowerCatAndNote.includes("gạo xá");
    const isPackagingPurchase =
      lowerCatAndNote.includes("bao bì") ||
      lowerCatAndNote.includes("túi hút") ||
      lowerCatAndNote.includes("pa/pe");

    const categoryId =
      draft.type === "income"
        ? SEED_IDS.CAT_SALE_RETAIL
        : draft.type === "transfer"
          ? SEED_IDS.CAT_INTERNAL_TRANSFER
          : draft.type === "advance" || draft.type === "reimbursement"
            ? SEED_IDS.CAT_STAFF_ADVANCE
            : isRicePurchase
              ? SEED_IDS.CAT_BUY_RICE
              : isPackagingPurchase
                ? SEED_IDS.CAT_BUY_PACKAGING
                : SEED_IDS.CAT_SHIPPING;

    const isStaffPaidForShop =
      draft.type === "advance" &&
      (lowerCatAndNote.includes("chi hộ") ||
        lowerCatAndNote.includes("trả hộ") ||
        lowerCatAndNote.includes("ứng tiền túi"));
    const isShopRepayStaff =
      draft.type === "reimbursement" &&
      (lowerCatAndNote.includes("trả chi hộ") ||
        lowerCatAndNote.includes("trả lại cho") ||
        lowerCatAndNote.includes("shop trả"));

    const refType = isStaffPaidForShop
      ? "staff_paid_for_shop"
      : isShopRepayStaff
        ? "shop_repay_staff"
        : "ai_draft";

    const resolvedPerson =
      draft.type === "advance" || draft.type === "reimbursement"
        ? draft.related_person?.trim() || "Nhân viên"
        : draft.related_person?.trim() || null;

    const tx: FinancialTransaction = {
      id: generateUuid(),
      tx_code: buildCode(draft.type),
      type: draft.type,
      account_id,
      to_account_id: draft.type === "transfer" ? (to_account_id ?? null) : null,
      category_id: categoryId,
      category: draft.category.trim() || "Chi phí phát sinh",
      amount,
      related_person: resolvedPerson,
      reference_type: refType,
      reference_id: null,
      tx_date: draft.tx_date,
      is_confirmed: 1,
      adjustment_of_id: null,
      note: draft.note.trim() || null,
      created_at: now,
      updated_at: now,
      created_by: "admin",
      sync_status: "local",
    };

    const sourceDelta = getSourceAccountDelta(
      tx.type,
      amount,
      tx.reference_type
    );

    return runInTransaction(async (db, store) => {
      if (db) {
        const accs = await db.select<Account[]>(
          "SELECT * FROM accounts WHERE id = $1",
          [account_id]
        );
        const srcAcc = accs[0];
        if (!srcAcc) throw new Error("Tài khoản không tồn tại.");

        if (draft.type === "transfer" && to_account_id) {
          const destAccs = await db.select<Account[]>(
            "SELECT * FROM accounts WHERE id = $1",
            [to_account_id]
          );
          if (!destAccs[0]) {
            throw new Error("Tài khoản đích không tồn tại.");
          }
        }

        if (sourceDelta !== 0) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [sourceDelta, now, account_id]
          );
        }

        if (draft.type === "transfer" && to_account_id) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [amount, now, to_account_id]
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
            `Admin xác nhận & ghi sổ bản nháp từ G77 AI (${draft.source}) → ${tx.tx_code}`,
            JSON.stringify(tx),
            now,
            now,
          ]
        );

        return tx;
      }

      const srcAcc = store.accounts.find((a) => a.id === account_id);
      if (!srcAcc) throw new Error("Tài khoản không tồn tại.");

      srcAcc.current_balance += sourceDelta;
      srcAcc.updated_at = now;

      if (draft.type === "transfer" && to_account_id) {
        const destAcc = store.accounts.find((a) => a.id === to_account_id);
        if (!destAcc) throw new Error("Tài khoản đích không tồn tại.");
        destAcc.current_balance += amount;
        destAcc.updated_at = now;
      }

      store.financialTransactions.unshift(tx);
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "financial_transaction",
        entity_id: tx.id,
        action: "create",
        reason: `Admin xác nhận & ghi sổ bản nháp từ G77 AI (${draft.source}) → ${tx.tx_code}`,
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
};
