import {
  generateUuid,
  getInMemorySeedStore,
  getSqliteClient,
  nowIsoUtc,
  roundWeightKg,
  runInTransaction,
} from "@/db/client";
import { SEED_IDS } from "@/db/seed";
import type {
  Account,
  AuditLog,
  BagSizeKg,
  BatchPaymentStatus,
  FinancialTransaction,
  PackagingInventory,
  ProductSKU,
  RiceBatch,
} from "@/types/domain";
import type { UUID } from "@/types/common";

export interface CreateRiceBatchInput {
  batch_code?: string;
  rice_type: string;
  import_date: string;
  initial_weight_kg: number;
  cost_per_kg: number;
  supplier: string;
  payment_status: BatchPaymentStatus;
  /** Chỉ trừ tiền tài khoản khi payment_status !== 'payable' và paid_amount > 0 */
  paid_amount?: number;
  account_id?: UUID | null;
  notes?: string | null;
}

export interface RestockPackagingInput {
  packaging_id: UUID;
  added_quantity: number;
  unit_cost: number;
  supplier?: string | null;
  payment_status: BatchPaymentStatus;
  /** Ghi nợ nhà cung cấp ('payable') tuyệt đối không tự động trừ tiền mặt */
  paid_amount?: number;
  account_id?: UUID | null;
  note?: string | null;
}

export interface CreateProductSkuInput {
  sku_code: string;
  name: string;
  rice_type: string;
  weight_kg: BagSizeKg;
  retail_price: number;
  wholesale_price: number;
  min_threshold?: number;
}

function buildCode(prefix: string): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}-${yy}${mm}-${rand}`;
}

export const inventoryService = {
  async listRiceBatches(): Promise<RiceBatch[]> {
    const db = await getSqliteClient();
    if (!db) {
      return [...getInMemorySeedStore().riceBatches].sort((a, b) =>
        b.import_date.localeCompare(a.import_date)
      );
    }
    return db.select<RiceBatch[]>(
      "SELECT * FROM rice_batches ORDER BY import_date DESC, created_at DESC"
    );
  },

  async listPackagingInventory(): Promise<PackagingInventory[]> {
    const db = await getSqliteClient();
    if (!db) {
      return [...getInMemorySeedStore().packagingInventory].sort(
        (a, b) => a.size_kg - b.size_kg
      );
    }
    return db.select<PackagingInventory[]>(
      "SELECT * FROM packaging_inventory ORDER BY size_kg ASC, sku_code ASC"
    );
  },

  async listProductSkus(): Promise<ProductSKU[]> {
    const db = await getSqliteClient();
    if (!db) {
      return [...getInMemorySeedStore().productSkus].sort(
        (a, b) => a.weight_kg - b.weight_kg
      );
    }
    return db.select<ProductSKU[]>(
      "SELECT * FROM product_skus WHERE is_active = 1 ORDER BY weight_kg ASC, sku_code ASC"
    );
  },

  async listAccounts(): Promise<Account[]> {
    const db = await getSqliteClient();
    if (!db) {
      return getInMemorySeedStore().accounts.filter((a) => a.is_active === 1);
    }
    return db.select<Account[]>(
      "SELECT * FROM accounts WHERE is_active = 1 ORDER BY code ASC"
    );
  },

  /**
   * Nhập lô gạo xá mới (RiceBatch).
   * Ràng buộc nghiệp vụ G77:
   * - Nhập hàng (tăng kho) tách bạch hoàn toàn với Thanh toán tiền.
   * - Nếu payment_status === 'payable' (ghi nợ NCC), KHÔNG trừ tiền mặt/ngân hàng.
   */
  async createRiceBatch(input: CreateRiceBatchInput): Promise<RiceBatch> {
    const riceType = input.rice_type.trim();
    const supplier = input.supplier.trim();
    const weightKg = roundWeightKg(Number(input.initial_weight_kg));
    const costPerKg = Math.round(Number(input.cost_per_kg));

    if (!riceType) throw new Error("Vui lòng nhập tên giống gạo sát dối.");
    if (!supplier) throw new Error("Vui lòng nhập tên nhà cung cấp / nhà máy xay xát.");
    if (!Number.isFinite(weightKg) || weightKg <= 0) {
      throw new Error("Khối lượng nhập phải lớn hơn 0 kg.");
    }
    if (!Number.isFinite(costPerKg) || costPerKg < 0) {
      throw new Error("Đơn giá nhập/kg không hợp lệ.");
    }

    const totalBatchValue = Math.round(weightKg * costPerKg);
    let effectivePaid = 0;

    if (input.payment_status === "paid") {
      effectivePaid = totalBatchValue;
    } else if (input.payment_status === "partial") {
      effectivePaid = Math.round(Number(input.paid_amount ?? 0));
      if (effectivePaid <= 0 || effectivePaid >= totalBatchValue) {
        throw new Error(
          "Thanh toán một phần phải lớn hơn 0 và nhỏ hơn tổng giá trị lô gạo."
        );
      }
    } else {
      // 'payable': ghi nợ NCC -> tuyệt đối không trừ tiền
      effectivePaid = 0;
    }

    if (effectivePaid > 0 && !input.account_id) {
      throw new Error("Vui lòng chọn tài khoản tiền mặt/ngân hàng để thanh toán.");
    }

    const now = nowIsoUtc();
    const batch: RiceBatch = {
      id: generateUuid(),
      batch_code: input.batch_code?.trim() || buildCode("LG"),
      rice_type: riceType,
      import_date: input.import_date,
      initial_weight_kg: weightKg,
      remaining_weight_kg: weightKg,
      cost_per_kg: costPerKg,
      supplier,
      payment_status: input.payment_status,
      notes: input.notes?.trim() || null,
      created_at: now,
      updated_at: now,
      created_by: "admin",
      sync_status: "local",
    };

    return runInTransaction(async (db, store) => {
      if (db) {
        await db.execute(
          `INSERT INTO rice_batches
            (id, batch_code, rice_type, import_date, initial_weight_kg, remaining_weight_kg, cost_per_kg, supplier, payment_status, notes, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            batch.id,
            batch.batch_code,
            batch.rice_type,
            batch.import_date,
            batch.initial_weight_kg,
            batch.remaining_weight_kg,
            batch.cost_per_kg,
            batch.supplier,
            batch.payment_status,
            batch.notes,
            batch.created_at,
            batch.updated_at,
            batch.created_by,
            batch.sync_status,
          ]
        );

        if (effectivePaid > 0 && input.account_id) {
          const accounts = await db.select<Account[]>(
            "SELECT * FROM accounts WHERE id = $1",
            [input.account_id]
          );
          const acc = accounts[0];
          if (!acc) throw new Error("Tài khoản thanh toán không tồn tại.");
          if (acc.current_balance < effectivePaid) {
            throw new Error(
              `Số dư tài khoản "${acc.name}" không đủ để thanh toán.`
            );
          }

          await db.execute(
            "UPDATE accounts SET current_balance = current_balance - $1, updated_at = $2 WHERE id = $3",
            [effectivePaid, now, acc.id]
          );

          const txId = generateUuid();
          await db.execute(
            `INSERT INTO financial_transactions
              (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
             VALUES ($1, $2, 'expense', $3, NULL, $4, $5, $6, NULL, 'rice_batch', $7, $8, 1, NULL, $9, $10, $11, 'admin', 'local')`,
            [
              txId,
              buildCode("PC"),
              acc.id,
              SEED_IDS.CAT_BUY_RICE,
              "Thanh toán tiền nhập lúa/gạo xá",
              effectivePaid,
              batch.id,
              batch.import_date,
              `Thanh toán lô gạo ${batch.batch_code} (${batch.supplier})`,
              now,
              now,
            ]
          );
        }

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'rice_batch', $2, 'create', $3, NULL, $4, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            batch.id,
            `Nhập lô gạo ${batch.batch_code} (${batch.initial_weight_kg} kg) — Trạng thái TT: ${batch.payment_status}, Thực chi: ${effectivePaid}đ`,
            JSON.stringify({
              batch_code: batch.batch_code,
              initial_weight_kg: batch.initial_weight_kg,
              total_value: totalBatchValue,
              paid_amount: effectivePaid,
            }),
            now,
            now,
          ]
        );
      } else {
        if (store.riceBatches.some((b) => b.batch_code === batch.batch_code)) {
          throw new Error(`Mã lô gạo "${batch.batch_code}" đã tồn tại.`);
        }

        if (effectivePaid > 0 && input.account_id) {
          const acc = store.accounts.find((a) => a.id === input.account_id);
          if (!acc) throw new Error("Tài khoản thanh toán không tồn tại.");
          if (acc.current_balance < effectivePaid) {
            throw new Error(
              `Số dư tài khoản "${acc.name}" không đủ để thanh toán.`
            );
          }
          acc.current_balance -= effectivePaid;
          acc.updated_at = now;

          const tx: FinancialTransaction = {
            id: generateUuid(),
            tx_code: buildCode("PC"),
            type: "expense",
            account_id: acc.id,
            to_account_id: null,
            category_id: SEED_IDS.CAT_BUY_RICE,
            category: "Thanh toán tiền nhập lúa/gạo xá",
            amount: effectivePaid,
            related_person: null,
            reference_type: "rice_batch",
            reference_id: batch.id,
            tx_date: batch.import_date,
            is_confirmed: 1,
            adjustment_of_id: null,
            note: `Thanh toán lô gạo ${batch.batch_code} (${batch.supplier})`,
            created_at: now,
            updated_at: now,
            created_by: "admin",
            sync_status: "local",
          };
          store.financialTransactions.unshift(tx);
        }

        store.riceBatches.unshift(batch);

        const audit: AuditLog = {
          id: generateUuid(),
          entity_type: "rice_batch",
          entity_id: batch.id,
          action: "create",
          reason: `Nhập lô gạo ${batch.batch_code} (${batch.initial_weight_kg} kg) — Trạng thái TT: ${batch.payment_status}, Thực chi: ${effectivePaid}đ`,
          before_snapshot: null,
          after_snapshot: JSON.stringify({
            batch_code: batch.batch_code,
            initial_weight_kg: batch.initial_weight_kg,
            total_value: totalBatchValue,
            paid_amount: effectivePaid,
          }),
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "local",
        };
        store.auditLogs.unshift(audit);
      }

      return batch;
    });
  },

  /**
   * Nhập thêm vật tư túi hút chân không PA/PE (1kg, 2kg, 5kg).
   * Tách bạch nhập kho và thanh toán: nếu ghi nợ NCC ('payable') không trừ tiền mặt.
   */
  async restockPackaging(
    input: RestockPackagingInput
  ): Promise<PackagingInventory> {
    const addedQty = Math.round(Number(input.added_quantity));
    const unitCost = Math.round(Number(input.unit_cost));

    if (!Number.isFinite(addedQty) || addedQty <= 0) {
      throw new Error("Số lượng túi nhập thêm phải lớn hơn 0.");
    }
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      throw new Error("Đơn giá nhập/túi không hợp lệ.");
    }

    const totalCost = addedQty * unitCost;
    let effectivePaid = 0;

    if (input.payment_status === "paid") {
      effectivePaid = totalCost;
    } else if (input.payment_status === "partial") {
      effectivePaid = Math.round(Number(input.paid_amount ?? 0));
      if (effectivePaid <= 0 || effectivePaid >= totalCost) {
        throw new Error(
          "Số tiền thanh toán một phần phải lớn hơn 0 và nhỏ hơn tổng giá trị nhập túi."
        );
      }
    }

    if (effectivePaid > 0 && !input.account_id) {
      throw new Error("Vui lòng chọn tài khoản thanh toán.");
    }

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const rows = await db.select<PackagingInventory[]>(
          "SELECT * FROM packaging_inventory WHERE id = $1",
          [input.packaging_id]
        );
        const target = rows[0];
        if (!target) throw new Error("Không tìm thấy vật tư bao bì PA/PE.");

        const beforeQty = target.quantity_on_hand;
        const newQty = beforeQty + addedQty;
        const supplier = input.supplier?.trim() || target.supplier;

        await db.execute(
          `UPDATE packaging_inventory
           SET quantity_on_hand = $1, unit_cost = $2, supplier = $3, updated_at = $4
           WHERE id = $5`,
          [newQty, unitCost, supplier, now, target.id]
        );

        if (effectivePaid > 0 && input.account_id) {
          const accs = await db.select<Account[]>(
            "SELECT * FROM accounts WHERE id = $1",
            [input.account_id]
          );
          const acc = accs[0];
          if (!acc) throw new Error("Tài khoản thanh toán không tồn tại.");
          if (acc.current_balance < effectivePaid) {
            throw new Error(`Số dư tài khoản "${acc.name}" không đủ.`);
          }
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance - $1, updated_at = $2 WHERE id = $3",
            [effectivePaid, now, acc.id]
          );
          await db.execute(
            `INSERT INTO financial_transactions
              (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
             VALUES ($1, $2, 'expense', $3, NULL, $4, $5, $6, NULL, 'packaging_inventory', $7, $8, 1, NULL, $9, $10, $11, 'admin', 'local')`,
            [
              generateUuid(),
              buildCode("PC"),
              acc.id,
              SEED_IDS.CAT_BUY_PACKAGING,
              "Mua túi hút chân không PA/PE & tem nhãn",
              effectivePaid,
              target.id,
              now.slice(0, 10),
              input.note?.trim() || `Nhập ${addedQty} túi ${target.sku_code}`,
              now,
              now,
            ]
          );
        }

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'packaging_inventory', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            target.id,
            `Nhập thêm ${addedQty} túi ${target.sku_code} (${input.payment_status})`,
            JSON.stringify({ quantity_on_hand: beforeQty }),
            JSON.stringify({ quantity_on_hand: newQty, unit_cost: unitCost }),
            now,
            now,
          ]
        );

        return {
          ...target,
          quantity_on_hand: newQty,
          unit_cost: unitCost,
          supplier,
          updated_at: now,
        };
      }

      const target = store.packagingInventory.find(
        (p) => p.id === input.packaging_id
      );
      if (!target) throw new Error("Không tìm thấy vật tư bao bì PA/PE.");

      const beforeQty = target.quantity_on_hand;

      if (effectivePaid > 0 && input.account_id) {
        const acc = store.accounts.find((a) => a.id === input.account_id);
        if (!acc) throw new Error("Tài khoản thanh toán không tồn tại.");
        if (acc.current_balance < effectivePaid) {
          throw new Error(`Số dư tài khoản "${acc.name}" không đủ.`);
        }
        acc.current_balance -= effectivePaid;
        acc.updated_at = now;

        store.financialTransactions.unshift({
          id: generateUuid(),
          tx_code: buildCode("PC"),
          type: "expense",
          account_id: acc.id,
          to_account_id: null,
          category_id: SEED_IDS.CAT_BUY_PACKAGING,
          category: "Mua túi hút chân không PA/PE & tem nhãn",
          amount: effectivePaid,
          related_person: null,
          reference_type: "packaging_inventory",
          reference_id: target.id,
          tx_date: now.slice(0, 10),
          is_confirmed: 1,
          adjustment_of_id: null,
          note: input.note?.trim() || `Nhập ${addedQty} túi ${target.sku_code}`,
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "local",
        });
      }

      target.quantity_on_hand += addedQty;
      target.unit_cost = unitCost;
      if (input.supplier?.trim()) target.supplier = input.supplier.trim();
      target.updated_at = now;

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "packaging_inventory",
        entity_id: target.id,
        action: "adjust",
        reason: `Nhập thêm ${addedQty} túi ${target.sku_code} (${input.payment_status})`,
        before_snapshot: JSON.stringify({ quantity_on_hand: beforeQty }),
        after_snapshot: JSON.stringify({
          quantity_on_hand: target.quantity_on_hand,
          unit_cost: unitCost,
        }),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return { ...target };
    });
  },

  async createProductSku(input: CreateProductSkuInput): Promise<ProductSKU> {
    const skuCode = input.sku_code.trim().toUpperCase();
    const name = input.name.trim();
    const riceType = input.rice_type.trim();
    const retailPrice = Math.round(Number(input.retail_price));
    const wholesalePrice = Math.round(Number(input.wholesale_price));
    const minThreshold = Math.round(Number(input.min_threshold ?? 15));

    if (!skuCode || !name || !riceType) {
      throw new Error("Vui lòng nhập đầy đủ mã SKU, tên thành phẩm và loại gạo.");
    }
    if (retailPrice <= 0 || wholesalePrice <= 0) {
      throw new Error("Giá bán lẻ và giá bán sỉ phải lớn hơn 0.");
    }

    const now = nowIsoUtc();
    const sku: ProductSKU = {
      id: generateUuid(),
      sku_code: skuCode,
      name,
      rice_type: riceType,
      weight_kg: input.weight_kg,
      retail_price: retailPrice,
      wholesale_price: wholesalePrice,
      stock_quantity: 0,
      min_threshold: Math.max(0, minThreshold),
      is_active: 1,
      created_at: now,
      updated_at: now,
      created_by: "admin",
      sync_status: "local",
    };

    return runInTransaction(async (db, store) => {
      if (db) {
        await db.execute(
          `INSERT INTO product_skus
            (id, sku_code, name, rice_type, weight_kg, retail_price, wholesale_price, stock_quantity, min_threshold, is_active, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, 1, $9, $10, 'admin', 'local')`,
          [
            sku.id,
            sku.sku_code,
            sku.name,
            sku.rice_type,
            sku.weight_kg,
            sku.retail_price,
            sku.wholesale_price,
            sku.min_threshold,
            now,
            now,
          ]
        );
      } else {
        if (store.productSkus.some((s) => s.sku_code === sku.sku_code)) {
          throw new Error(`Mã thành phẩm "${sku.sku_code}" đã tồn tại.`);
        }
        store.productSkus.push(sku);
      }
      return sku;
    });
  },

  async updateRiceBatch(
    id: UUID,
    patch: {
      rice_type: string;
      supplier: string;
      import_date: string;
      initial_weight_kg: number;
      remaining_weight_kg: number;
      cost_per_kg: number;
      payment_status: BatchPaymentStatus;
      notes?: string | null;
    }
  ): Promise<RiceBatch> {
    const initialKg = roundWeightKg(Number(patch.initial_weight_kg));
    const remainingKg = roundWeightKg(Number(patch.remaining_weight_kg));
    const costPerKg = Math.round(Number(patch.cost_per_kg));
    if (initialKg <= 0 || remainingKg < 0 || remainingKg > initialKg) {
      throw new Error("Khối lượng còn lại phải từ 0 đến khối lượng nhập ban đầu.");
    }
    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const rows = await db.select<RiceBatch[]>(
          "SELECT * FROM rice_batches WHERE id = $1",
          [id]
        );
        const existing = rows[0];
        if (!existing) throw new Error("Không tìm thấy lô gạo.");

        const updated: RiceBatch = {
          ...existing,
          rice_type: patch.rice_type.trim() || existing.rice_type,
          supplier: patch.supplier.trim() || existing.supplier,
          import_date: patch.import_date,
          initial_weight_kg: initialKg,
          remaining_weight_kg: remainingKg,
          cost_per_kg: costPerKg,
          payment_status: patch.payment_status,
          notes: patch.notes?.trim() || null,
          updated_at: now,
        };

        await db.execute(
          `UPDATE rice_batches
           SET rice_type = $1, supplier = $2, import_date = $3, initial_weight_kg = $4, remaining_weight_kg = $5, cost_per_kg = $6, payment_status = $7, notes = $8, updated_at = $9
           WHERE id = $10`,
          [
            updated.rice_type,
            updated.supplier,
            updated.import_date,
            updated.initial_weight_kg,
            updated.remaining_weight_kg,
            updated.cost_per_kg,
            updated.payment_status,
            updated.notes,
            now,
            id,
          ]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'rice_batch', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Cập nhật lô gạo ${existing.batch_code}`,
            JSON.stringify(existing),
            JSON.stringify(updated),
            now,
            now,
          ]
        );
        return updated;
      }

      const idx = store.riceBatches.findIndex((b) => b.id === id);
      if (idx === -1) throw new Error("Không tìm thấy lô gạo.");
      const existing = { ...store.riceBatches[idx] };
      const updated: RiceBatch = {
        ...existing,
        rice_type: patch.rice_type.trim() || existing.rice_type,
        supplier: patch.supplier.trim() || existing.supplier,
        import_date: patch.import_date,
        initial_weight_kg: initialKg,
        remaining_weight_kg: remainingKg,
        cost_per_kg: costPerKg,
        payment_status: patch.payment_status,
        notes: patch.notes?.trim() || null,
        updated_at: now,
      };
      store.riceBatches[idx] = updated;
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "rice_batch",
        entity_id: id,
        action: "adjust",
        reason: `Cập nhật lô gạo ${existing.batch_code}`,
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

  async deleteRiceBatch(id: UUID): Promise<void> {
    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        const used = await db.select<Array<{ total: number }>>(
          "SELECT COUNT(*) as total FROM packaging_logs WHERE rice_batch_id = $1",
          [id]
        );
        if ((used[0]?.total ?? 0) > 0) {
          throw new Error("Không thể xóa lô gạo đã có nhật ký đóng gói. Hãy xóa nhật ký đóng gói trước.");
        }
        const rows = await db.select<RiceBatch[]>(
          "SELECT * FROM rice_batches WHERE id = $1",
          [id]
        );
        const existing = rows[0];
        if (!existing) throw new Error("Không tìm thấy lô gạo.");
        await db.execute("DELETE FROM rice_batches WHERE id = $1", [id]);
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'rice_batch', $2, 'adjust', $3, $4, NULL, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Xóa lô gạo ${existing.batch_code}`,
            JSON.stringify(existing),
            now,
            now,
          ]
        );
        return;
      }

      if (store.packagingLogs.some((l) => l.rice_batch_id === id)) {
        throw new Error("Không thể xóa lô gạo đã có nhật ký đóng gói. Hãy xóa nhật ký đóng gói trước.");
      }
      const idx = store.riceBatches.findIndex((b) => b.id === id);
      if (idx === -1) throw new Error("Không tìm thấy lô gạo.");
      const existing = store.riceBatches[idx];
      store.riceBatches.splice(idx, 1);
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "rice_batch",
        entity_id: id,
        action: "adjust",
        reason: `Xóa lô gạo ${existing.batch_code}`,
        before_snapshot: JSON.stringify(existing),
        after_snapshot: null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
    });
  },

  async updatePackagingInventory(
    id: UUID,
    patch: {
      bag_type: string;
      quantity_on_hand: number;
      min_threshold: number;
      unit_cost: number;
      supplier?: string | null;
      notes?: string | null;
    }
  ): Promise<PackagingInventory> {
    const qty = Math.round(Number(patch.quantity_on_hand));
    const min = Math.round(Number(patch.min_threshold));
    const cost = Math.round(Number(patch.unit_cost));
    if (qty < 0 || min < 0 || cost < 0) {
      throw new Error("Số lượng tồn, ngưỡng cảnh báo và đơn giá không được âm.");
    }
    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const rows = await db.select<PackagingInventory[]>(
          "SELECT * FROM packaging_inventory WHERE id = $1",
          [id]
        );
        const existing = rows[0];
        if (!existing) throw new Error("Không tìm thấy vật tư túi.");
        const updated: PackagingInventory = {
          ...existing,
          bag_type: patch.bag_type.trim() || existing.bag_type,
          quantity_on_hand: qty,
          min_threshold: min,
          unit_cost: cost,
          supplier: patch.supplier?.trim() || null,
          notes: patch.notes?.trim() || null,
          updated_at: now,
        };
        await db.execute(
          `UPDATE packaging_inventory
           SET bag_type = $1, quantity_on_hand = $2, min_threshold = $3, unit_cost = $4, supplier = $5, notes = $6, updated_at = $7
           WHERE id = $8`,
          [
            updated.bag_type,
            updated.quantity_on_hand,
            updated.min_threshold,
            updated.unit_cost,
            updated.supplier,
            updated.notes,
            now,
            id,
          ]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'packaging_inventory', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Cập nhật vật tư ${existing.sku_code} (tồn: ${existing.quantity_on_hand} → ${qty})`,
            JSON.stringify(existing),
            JSON.stringify(updated),
            now,
            now,
          ]
        );
        return updated;
      }

      const idx = store.packagingInventory.findIndex((p) => p.id === id);
      if (idx === -1) throw new Error("Không tìm thấy vật tư túi.");
      const existing = { ...store.packagingInventory[idx] };
      const updated: PackagingInventory = {
        ...existing,
        bag_type: patch.bag_type.trim() || existing.bag_type,
        quantity_on_hand: qty,
        min_threshold: min,
        unit_cost: cost,
        supplier: patch.supplier?.trim() || null,
        notes: patch.notes?.trim() || null,
        updated_at: now,
      };
      store.packagingInventory[idx] = updated;
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "packaging_inventory",
        entity_id: id,
        action: "adjust",
        reason: `Cập nhật vật tư ${existing.sku_code} (tồn: ${existing.quantity_on_hand} → ${qty})`,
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

  async updateProductSku(
    id: UUID,
    patch: {
      name: string;
      retail_price: number;
      wholesale_price: number;
      stock_quantity: number;
      min_threshold: number;
    }
  ): Promise<ProductSKU> {
    const retail = Math.round(Number(patch.retail_price));
    const wholesale = Math.round(Number(patch.wholesale_price));
    const stock = Math.round(Number(patch.stock_quantity));
    const min = Math.round(Number(patch.min_threshold));
    if (retail <= 0 || wholesale <= 0 || stock < 0 || min < 0) {
      throw new Error("Giá bán và tồn kho không hợp lệ.");
    }
    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const rows = await db.select<ProductSKU[]>(
          "SELECT * FROM product_skus WHERE id = $1",
          [id]
        );
        const existing = rows[0];
        if (!existing) throw new Error("Không tìm thấy sản phẩm.");
        const updated: ProductSKU = {
          ...existing,
          name: patch.name.trim() || existing.name,
          retail_price: retail,
          wholesale_price: wholesale,
          stock_quantity: stock,
          min_threshold: min,
          updated_at: now,
        };
        await db.execute(
          `UPDATE product_skus
           SET name = $1, retail_price = $2, wholesale_price = $3, stock_quantity = $4, min_threshold = $5, updated_at = $6
           WHERE id = $7`,
          [
            updated.name,
            updated.retail_price,
            updated.wholesale_price,
            updated.stock_quantity,
            updated.min_threshold,
            now,
            id,
          ]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'product_sku', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Cập nhật sản phẩm ${existing.sku_code}`,
            JSON.stringify(existing),
            JSON.stringify(updated),
            now,
            now,
          ]
        );
        return updated;
      }

      const idx = store.productSkus.findIndex((s) => s.id === id);
      if (idx === -1) throw new Error("Không tìm thấy sản phẩm.");
      const existing = { ...store.productSkus[idx] };
      const updated: ProductSKU = {
        ...existing,
        name: patch.name.trim() || existing.name,
        retail_price: retail,
        wholesale_price: wholesale,
        stock_quantity: stock,
        min_threshold: min,
        updated_at: now,
      };
      store.productSkus[idx] = updated;
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "product_sku",
        entity_id: id,
        action: "adjust",
        reason: `Cập nhật sản phẩm ${existing.sku_code}`,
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

  async deleteProductSku(id: UUID): Promise<void> {
    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        const usedInOrder = await db.select<Array<{ total: number }>>(
          "SELECT COUNT(*) as total FROM order_items WHERE product_sku_id = $1",
          [id]
        );
        const usedInPack = await db.select<Array<{ total: number }>>(
          "SELECT COUNT(*) as total FROM packaging_logs WHERE product_sku_id = $1",
          [id]
        );
        if ((usedInOrder[0]?.total ?? 0) > 0 || (usedInPack[0]?.total ?? 0) > 0) {
          throw new Error("Không thể xóa sản phẩm đã có đơn bán hoặc nhật ký đóng gói.");
        }
        await db.execute("DELETE FROM product_skus WHERE id = $1", [id]);
        return;
      }

      if (
        store.orderItems.some((i) => i.product_sku_id === id) ||
        store.packagingLogs.some((l) => l.product_sku_id === id)
      ) {
        throw new Error("Không thể xóa sản phẩm đã có đơn bán hoặc nhật ký đóng gói.");
      }
      const idx = store.productSkus.findIndex((s) => s.id === id);
      if (idx === -1) throw new Error("Không tìm thấy sản phẩm.");
      const existing = store.productSkus[idx];
      store.productSkus.splice(idx, 1);
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "product_sku",
        entity_id: id,
        action: "adjust",
        reason: `Xóa sản phẩm ${existing.sku_code}`,
        before_snapshot: JSON.stringify(existing),
        after_snapshot: null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
    });
  },

  /**
   * Trả nợ nhà cung cấp trực tiếp cho lô gạo đang ghi nợ ('payable' / 'partial').
   * Tự động tạo phiếu chi, trừ số dư tài khoản, cập nhật trạng thái lô gạo & ghi AuditLog.
   */
  async payRiceBatchDebt(input: {
    batch_id: UUID;
    amount: number;
    account_id: UUID;
    tx_date: string;
    mark_as_paid: boolean;
    note?: string | null;
  }): Promise<RiceBatch> {
    const payAmount = Math.round(Number(input.amount));
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      throw new Error("Số tiền trả nợ nhà cung cấp phải lớn hơn 0.");
    }
    if (!input.account_id) {
      throw new Error("Vui lòng chọn tài khoản thanh toán.");
    }

    const now = nowIsoUtc();
    const nextStatus: BatchPaymentStatus = input.mark_as_paid
      ? "paid"
      : "partial";

    return runInTransaction(async (db, store) => {
      if (db) {
        const batch = (
          await db.select<RiceBatch[]>("SELECT * FROM rice_batches WHERE id = $1", [
            input.batch_id,
          ])
        )[0];
        if (!batch) throw new Error("Không tìm thấy lô gạo.");

        const acc = (
          await db.select<Account[]>("SELECT * FROM accounts WHERE id = $1", [
            input.account_id,
          ])
        )[0];
        if (!acc) throw new Error("Tài khoản thanh toán không tồn tại.");
        if (acc.current_balance < payAmount) {
          throw new Error(`Số dư tài khoản "${acc.name}" không đủ để trả nợ NCC.`);
        }

        await db.execute(
          "UPDATE accounts SET current_balance = current_balance - $1, updated_at = $2 WHERE id = $3",
          [payAmount, now, acc.id]
        );
        await db.execute(
          "UPDATE rice_batches SET payment_status = $1, updated_at = $2 WHERE id = $3",
          [nextStatus, now, batch.id]
        );
        await db.execute(
          `INSERT INTO financial_transactions
            (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, 'expense', $3, NULL, $4, 'Thanh toán tiền nhập lúa/gạo xá', $5, NULL, 'rice_batch', $6, $7, 1, NULL, $8, $9, $10, 'admin', 'local')`,
          [
            generateUuid(),
            buildCode("PC"),
            acc.id,
            SEED_IDS.CAT_BUY_RICE,
            payAmount,
            batch.id,
            input.tx_date,
            input.note?.trim() ||
              `Trả nợ NCC lô gạo ${batch.batch_code} (${batch.supplier})`,
            now,
            now,
          ]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'rice_batch', $2, 'status_change', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            batch.id,
            `Trả nợ NCC ${payAmount.toLocaleString("vi-VN")}đ cho lô ${batch.batch_code} → ${nextStatus}`,
            JSON.stringify({ payment_status: batch.payment_status }),
            JSON.stringify({ payment_status: nextStatus, paid_amount: payAmount }),
            now,
            now,
          ]
        );

        return { ...batch, payment_status: nextStatus, updated_at: now };
      }

      const batch = store.riceBatches.find((b) => b.id === input.batch_id);
      if (!batch) throw new Error("Không tìm thấy lô gạo.");
      const acc = store.accounts.find((a) => a.id === input.account_id);
      if (!acc) throw new Error("Tài khoản thanh toán không tồn tại.");
      if (acc.current_balance < payAmount) {
        throw new Error(`Số dư tài khoản "${acc.name}" không đủ để trả nợ NCC.`);
      }

      const prevStatus = batch.payment_status;
      acc.current_balance -= payAmount;
      acc.updated_at = now;
      batch.payment_status = nextStatus;
      batch.updated_at = now;

      store.financialTransactions.unshift({
        id: generateUuid(),
        tx_code: buildCode("PC"),
        type: "expense",
        account_id: acc.id,
        to_account_id: null,
        category_id: SEED_IDS.CAT_BUY_RICE,
        category: "Thanh toán tiền nhập lúa/gạo xá",
        amount: payAmount,
        related_person: null,
        reference_type: "rice_batch",
        reference_id: batch.id,
        tx_date: input.tx_date,
        is_confirmed: 1,
        adjustment_of_id: null,
        note:
          input.note?.trim() ||
          `Trả nợ NCC lô gạo ${batch.batch_code} (${batch.supplier})`,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "rice_batch",
        entity_id: batch.id,
        action: "status_change",
        reason: `Trả nợ NCC ${payAmount.toLocaleString("vi-VN")}đ cho lô ${batch.batch_code} → ${nextStatus}`,
        before_snapshot: JSON.stringify({ payment_status: prevStatus }),
        after_snapshot: JSON.stringify({
          payment_status: nextStatus,
          paid_amount: payAmount,
        }),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return { ...batch };
    });
  },
};
