import {
  generateUuid,
  getInMemorySeedStore,
  getSqliteClient,
  nowIsoUtc,
  roundWeightKg,
  runInTransaction,
} from "@/db/client";
import type {
  PackagingInventory,
  PackagingLog,
  ProductSKU,
  RiceBatch,
} from "@/types/domain";
import type { UUID } from "@/types/common";

export interface PackagingLogView extends PackagingLog {
  batch_code: string;
  rice_type: string;
  packaging_sku_code: string;
  product_sku_code: string;
  product_name: string;
  loss_percent: number;
}

export interface CreatePackagingLogInput {
  rice_batch_id: UUID;
  packaging_inventory_id: UUID;
  product_sku_id: UUID;
  packed_date: string;
  bags_produced: number;
  /** Bắt buộc ghi nhận hao hụt thực tế (kg) */
  loss_weight_kg: number;
  note?: string | null;
}

function buildPackagingCode(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(10000 + Math.random() * 90000));
  return `PK-${yy}${mm}-${rand}`;
}

export const packagingService = {
  async listPackagingLogs(): Promise<PackagingLogView[]> {
    const db = await getSqliteClient();

    if (!db) {
      const store = getInMemorySeedStore();
      return [...store.packagingLogs]
        .sort((a, b) => b.packed_date.localeCompare(a.packed_date))
        .map((log) => {
          const batch = store.riceBatches.find((b) => b.id === log.rice_batch_id);
          const bag = store.packagingInventory.find(
            (p) => p.id === log.packaging_inventory_id
          );
          const sku = store.productSkus.find((s) => s.id === log.product_sku_id);
          const lossPercent =
            log.input_weight_kg > 0
              ? Number(((log.loss_weight_kg / log.input_weight_kg) * 100).toFixed(2))
              : 0;

          return {
            ...log,
            batch_code: batch?.batch_code ?? "—",
            rice_type: batch?.rice_type ?? "—",
            packaging_sku_code: bag?.sku_code ?? "—",
            product_sku_code: sku?.sku_code ?? "—",
            product_name: sku?.name ?? "—",
            loss_percent: lossPercent,
          };
        });
    }

    const rows = await db.select<
      Array<
        PackagingLog & {
          batch_code: string;
          rice_type: string;
          packaging_sku_code: string;
          product_sku_code: string;
          product_name: string;
        }
      >
    >(
      `SELECT
        pl.*,
        rb.batch_code,
        rb.rice_type,
        pi.sku_code AS packaging_sku_code,
        ps.sku_code AS product_sku_code,
        ps.name AS product_name
       FROM packaging_logs pl
       JOIN rice_batches rb ON rb.id = pl.rice_batch_id
       JOIN packaging_inventory pi ON pi.id = pl.packaging_inventory_id
       JOIN product_skus ps ON ps.id = pl.product_sku_id
       ORDER BY pl.packed_date DESC, pl.created_at DESC`
    );

    return rows.map((row) => ({
      ...row,
      loss_percent:
        row.input_weight_kg > 0
          ? Number(((row.loss_weight_kg / row.input_weight_kg) * 100).toFixed(2))
          : 0,
    }));
  },

  /**
   * Xác nhận nhật ký đóng gói (PackagingLog) trong 1 SQLite Transaction:
   * 1. Bắt buộc có loss_weight_kg >= 0.
   * 2. Kiểm tra quy cách túi PA/PE khớp quy cách thành phẩm SKU.
   * 3. Kiểm tra không cho xuất âm gạo xá (RiceBatch) và túi PA/PE (PackagingInventory).
   * 4. Tự động trừ RiceBatch, trừ PackagingInventory, cộng ProductSKU và ghi AuditLog.
   */
  async createPackagingLog(
    input: CreatePackagingLogInput
  ): Promise<PackagingLog> {
    const bagsProduced = Math.round(Number(input.bags_produced));
    const lossWeightKg = roundWeightKg(Number(input.loss_weight_kg));

    if (!Number.isFinite(bagsProduced) || bagsProduced <= 0) {
      throw new Error("Số túi thành phẩm phải là số nguyên lớn hơn 0.");
    }
    if (
      input.loss_weight_kg === undefined ||
      input.loss_weight_kg === null ||
      !Number.isFinite(lossWeightKg) ||
      lossWeightKg < 0
    ) {
      throw new Error(
        "Bắt buộc nhập khối lượng hao hụt thực tế (tối thiểu 0 kg)."
      );
    }

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const batches = await db.select<RiceBatch[]>(
          "SELECT * FROM rice_batches WHERE id = $1",
          [input.rice_batch_id]
        );
        const bags = await db.select<PackagingInventory[]>(
          "SELECT * FROM packaging_inventory WHERE id = $1",
          [input.packaging_inventory_id]
        );
        const skus = await db.select<ProductSKU[]>(
          "SELECT * FROM product_skus WHERE id = $1",
          [input.product_sku_id]
        );

        const batch = batches[0];
        const bag = bags[0];
        const sku = skus[0];

        if (!batch) throw new Error("Không tìm thấy lô gạo xá đã chọn.");
        if (!bag) throw new Error("Không tìm thấy vật tư túi PA/PE đã chọn.");
        if (!sku) throw new Error("Không tìm thấy thành phẩm SKU đã chọn.");

        if (bag.size_kg !== sku.weight_kg) {
          throw new Error(
            `Quy cách không khớp: Túi ${bag.sku_code} (${bag.size_kg}kg) không thể đóng cho ${sku.sku_code} (${sku.weight_kg}kg).`
          );
        }

        const outputWeightKg = roundWeightKg(bagsProduced * sku.weight_kg);
        const inputWeightKg = roundWeightKg(outputWeightKg + lossWeightKg);

        if (batch.remaining_weight_kg < inputWeightKg) {
          throw new Error(
            `Không đủ gạo xá trong lô ${batch.batch_code}: còn ${batch.remaining_weight_kg} kg, cần ${inputWeightKg} kg (gồm ${outputWeightKg} kg thành phẩm + ${lossWeightKg} kg hao hụt).`
          );
        }

        if (bag.quantity_on_hand < bagsProduced) {
          throw new Error(
            `Không đủ túi bao bì ${bag.sku_code}: còn ${bag.quantity_on_hand} túi, cần ${bagsProduced} túi.`
          );
        }

        const nextRemainingKg = roundWeightKg(
          batch.remaining_weight_kg - inputWeightKg
        );
        const nextBagQty = bag.quantity_on_hand - bagsProduced;
        const nextSkuStock = sku.stock_quantity + bagsProduced;

        // Trừ gạo xá với điều kiện chống âm trực tiếp tại SQL
        const batchRes = await db.execute(
          `UPDATE rice_batches
           SET remaining_weight_kg = $1, updated_at = $2
           WHERE id = $3 AND remaining_weight_kg >= $4`,
          [nextRemainingKg, now, batch.id, inputWeightKg]
        );
        if (batchRes.rowsAffected === 0) {
          throw new Error("Không thể trừ gạo xá (tồn kho không đủ hoặc vừa thay đổi).");
        }

        // Trừ túi PA/PE với điều kiện chống âm trực tiếp tại SQL
        const bagRes = await db.execute(
          `UPDATE packaging_inventory
           SET quantity_on_hand = $1, updated_at = $2
           WHERE id = $3 AND quantity_on_hand >= $4`,
          [nextBagQty, now, bag.id, bagsProduced]
        );
        if (bagRes.rowsAffected === 0) {
          throw new Error("Không thể trừ túi PA/PE (tồn kho không đủ).");
        }

        // Cộng tồn kho thành phẩm SKU
        await db.execute(
          `UPDATE product_skus
           SET stock_quantity = $1, updated_at = $2
           WHERE id = $3`,
          [nextSkuStock, now, sku.id]
        );

        const log: PackagingLog = {
          id: generateUuid(),
          log_code: buildPackagingCode(),
          rice_batch_id: batch.id,
          packaging_inventory_id: bag.id,
          product_sku_id: sku.id,
          packed_date: input.packed_date,
          input_weight_kg: inputWeightKg,
          bags_produced: bagsProduced,
          output_weight_kg: outputWeightKg,
          loss_weight_kg: lossWeightKg,
          note: input.note?.trim() || null,
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "local",
        };

        await db.execute(
          `INSERT INTO packaging_logs
            (id, log_code, rice_batch_id, packaging_inventory_id, product_sku_id, packed_date, input_weight_kg, bags_produced, output_weight_kg, loss_weight_kg, note, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'admin', 'local')`,
          [
            log.id,
            log.log_code,
            log.rice_batch_id,
            log.packaging_inventory_id,
            log.product_sku_id,
            log.packed_date,
            log.input_weight_kg,
            log.bags_produced,
            log.output_weight_kg,
            log.loss_weight_kg,
            log.note,
            now,
            now,
          ]
        );

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'packaging_log', $2, 'create', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            log.id,
            `Đóng gói ${bagsProduced} túi ${sku.sku_code} từ lô ${batch.batch_code} (hao hụt ${lossWeightKg} kg)`,
            JSON.stringify({
              batch_remaining_kg: batch.remaining_weight_kg,
              bag_qty: bag.quantity_on_hand,
              sku_stock: sku.stock_quantity,
            }),
            JSON.stringify({
              batch_remaining_kg: nextRemainingKg,
              bag_qty: nextBagQty,
              sku_stock: nextSkuStock,
              loss_weight_kg: lossWeightKg,
            }),
            now,
            now,
          ]
        );

        return log;
      }

      // Browser in-memory transactional path
      const batch = store.riceBatches.find((b) => b.id === input.rice_batch_id);
      const bag = store.packagingInventory.find(
        (p) => p.id === input.packaging_inventory_id
      );
      const sku = store.productSkus.find((s) => s.id === input.product_sku_id);

      if (!batch) throw new Error("Không tìm thấy lô gạo xá đã chọn.");
      if (!bag) throw new Error("Không tìm thấy vật tư túi PA/PE đã chọn.");
      if (!sku) throw new Error("Không tìm thấy thành phẩm SKU đã chọn.");

      if (bag.size_kg !== sku.weight_kg) {
        throw new Error(
          `Quy cách không khớp: Túi ${bag.sku_code} (${bag.size_kg}kg) không thể đóng cho ${sku.sku_code} (${sku.weight_kg}kg).`
        );
      }

      const outputWeightKg = roundWeightKg(bagsProduced * sku.weight_kg);
      const inputWeightKg = roundWeightKg(outputWeightKg + lossWeightKg);

      if (batch.remaining_weight_kg < inputWeightKg) {
        throw new Error(
          `Không đủ gạo xá trong lô ${batch.batch_code}: còn ${batch.remaining_weight_kg} kg, cần ${inputWeightKg} kg (gồm ${outputWeightKg} kg thành phẩm + ${lossWeightKg} kg hao hụt).`
        );
      }

      if (bag.quantity_on_hand < bagsProduced) {
        throw new Error(
          `Không đủ túi bao bì ${bag.sku_code}: còn ${bag.quantity_on_hand} túi, cần ${bagsProduced} túi.`
        );
      }

      const beforeSnapshot = {
        batch_remaining_kg: batch.remaining_weight_kg,
        bag_qty: bag.quantity_on_hand,
        sku_stock: sku.stock_quantity,
      };

      batch.remaining_weight_kg = roundWeightKg(
        batch.remaining_weight_kg - inputWeightKg
      );
      batch.updated_at = now;

      bag.quantity_on_hand -= bagsProduced;
      bag.updated_at = now;

      sku.stock_quantity += bagsProduced;
      sku.updated_at = now;

      const log: PackagingLog = {
        id: generateUuid(),
        log_code: buildPackagingCode(),
        rice_batch_id: batch.id,
        packaging_inventory_id: bag.id,
        product_sku_id: sku.id,
        packed_date: input.packed_date,
        input_weight_kg: inputWeightKg,
        bags_produced: bagsProduced,
        output_weight_kg: outputWeightKg,
        loss_weight_kg: lossWeightKg,
        note: input.note?.trim() || null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      };

      store.packagingLogs.unshift(log);

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "packaging_log",
        entity_id: log.id,
        action: "create",
        reason: `Đóng gói ${bagsProduced} túi ${sku.sku_code} từ lô ${batch.batch_code} (hao hụt ${lossWeightKg} kg)`,
        before_snapshot: JSON.stringify(beforeSnapshot),
        after_snapshot: JSON.stringify({
          batch_remaining_kg: batch.remaining_weight_kg,
          bag_qty: bag.quantity_on_hand,
          sku_stock: sku.stock_quantity,
          loss_weight_kg: lossWeightKg,
        }),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return log;
    });
  },

  /**
   * Sửa nhật ký đóng gói: hoàn lại tồn cũ rồi áp dụng số lượng mới trong 1 transaction.
   */
  async updatePackagingLog(
    id: UUID,
    patch: {
      packed_date: string;
      bags_produced: number;
      loss_weight_kg: number;
      note?: string | null;
    }
  ): Promise<PackagingLog> {
    const newBags = Math.round(Number(patch.bags_produced));
    const newLoss = roundWeightKg(Number(patch.loss_weight_kg));
    if (!Number.isFinite(newBags) || newBags <= 0) {
      throw new Error("Số túi thành phẩm phải lớn hơn 0.");
    }
    if (!Number.isFinite(newLoss) || newLoss < 0) {
      throw new Error("Hao hụt thực tế không được âm.");
    }
    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const log = (
          await db.select<PackagingLog[]>(
            "SELECT * FROM packaging_logs WHERE id = $1",
            [id]
          )
        )[0];
        if (!log) throw new Error("Không tìm thấy phiếu đóng gói.");

        const batch = (
          await db.select<RiceBatch[]>("SELECT * FROM rice_batches WHERE id = $1", [
            log.rice_batch_id,
          ])
        )[0];
        const bag = (
          await db.select<PackagingInventory[]>(
            "SELECT * FROM packaging_inventory WHERE id = $1",
            [log.packaging_inventory_id]
          )
        )[0];
        const sku = (
          await db.select<ProductSKU[]>(
            "SELECT * FROM product_skus WHERE id = $1",
            [log.product_sku_id]
          )
        )[0];
        if (!batch || !bag || !sku) throw new Error("Dữ liệu kho liên quan không tồn tại.");

        const newOutputKg = roundWeightKg(newBags * sku.weight_kg);
        const newInputKg = roundWeightKg(newOutputKg + newLoss);

        const nextBatchKg = roundWeightKg(
          batch.remaining_weight_kg + log.input_weight_kg - newInputKg
        );
        const nextBagQty = bag.quantity_on_hand + log.bags_produced - newBags;
        const nextSkuStock = sku.stock_quantity - log.bags_produced + newBags;

        if (nextBatchKg < 0) throw new Error("Không đủ gạo xá trong lô để cập nhật.");
        if (nextBagQty < 0) throw new Error("Không đủ túi PA/PE để cập nhật.");
        if (nextSkuStock < 0) throw new Error("Tồn thành phẩm không đủ để giảm số lượng đóng gói.");

        await db.execute(
          "UPDATE rice_batches SET remaining_weight_kg = $1, updated_at = $2 WHERE id = $3",
          [nextBatchKg, now, batch.id]
        );
        await db.execute(
          "UPDATE packaging_inventory SET quantity_on_hand = $1, updated_at = $2 WHERE id = $3",
          [nextBagQty, now, bag.id]
        );
        await db.execute(
          "UPDATE product_skus SET stock_quantity = $1, updated_at = $2 WHERE id = $3",
          [nextSkuStock, now, sku.id]
        );
        await db.execute(
          `UPDATE packaging_logs
           SET packed_date = $1, input_weight_kg = $2, bags_produced = $3, output_weight_kg = $4, loss_weight_kg = $5, note = $6, updated_at = $7
           WHERE id = $8`,
          [
            patch.packed_date,
            newInputKg,
            newBags,
            newOutputKg,
            newLoss,
            patch.note?.trim() || null,
            now,
            id,
          ]
        );

        const updated: PackagingLog = {
          ...log,
          packed_date: patch.packed_date,
          input_weight_kg: newInputKg,
          bags_produced: newBags,
          output_weight_kg: newOutputKg,
          loss_weight_kg: newLoss,
          note: patch.note?.trim() || null,
          updated_at: now,
        };

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'packaging_log', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Chỉnh sửa phiếu đóng gói ${log.log_code} & tự động tính lại tồn kho`,
            JSON.stringify(log),
            JSON.stringify(updated),
            now,
            now,
          ]
        );

        return updated;
      }

      const idx = store.packagingLogs.findIndex((l) => l.id === id);
      if (idx === -1) throw new Error("Không tìm thấy phiếu đóng gói.");
      const log = { ...store.packagingLogs[idx] };
      const batch = store.riceBatches.find((b) => b.id === log.rice_batch_id);
      const bag = store.packagingInventory.find(
        (p) => p.id === log.packaging_inventory_id
      );
      const sku = store.productSkus.find((s) => s.id === log.product_sku_id);
      if (!batch || !bag || !sku) throw new Error("Dữ liệu kho liên quan không tồn tại.");

      const newOutputKg = roundWeightKg(newBags * sku.weight_kg);
      const newInputKg = roundWeightKg(newOutputKg + newLoss);

      const nextBatchKg = roundWeightKg(
        batch.remaining_weight_kg + log.input_weight_kg - newInputKg
      );
      const nextBagQty = bag.quantity_on_hand + log.bags_produced - newBags;
      const nextSkuStock = sku.stock_quantity - log.bags_produced + newBags;

      if (nextBatchKg < 0) throw new Error("Không đủ gạo xá trong lô để cập nhật.");
      if (nextBagQty < 0) throw new Error("Không đủ túi PA/PE để cập nhật.");
      if (nextSkuStock < 0) throw new Error("Tồn thành phẩm không đủ để giảm số lượng đóng gói.");

      batch.remaining_weight_kg = nextBatchKg;
      batch.updated_at = now;
      bag.quantity_on_hand = nextBagQty;
      bag.updated_at = now;
      sku.stock_quantity = nextSkuStock;
      sku.updated_at = now;

      const updated: PackagingLog = {
        ...log,
        packed_date: patch.packed_date,
        input_weight_kg: newInputKg,
        bags_produced: newBags,
        output_weight_kg: newOutputKg,
        loss_weight_kg: newLoss,
        note: patch.note?.trim() || null,
        updated_at: now,
      };
      store.packagingLogs[idx] = updated;
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "packaging_log",
        entity_id: id,
        action: "adjust",
        reason: `Chỉnh sửa phiếu đóng gói ${log.log_code} & tự động tính lại tồn kho`,
        before_snapshot: JSON.stringify(log),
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
   * Xóa nhật ký đóng gói: hoàn lại gạo xá + túi PA/PE và trừ lại tồn kho thành phẩm.
   */
  async deletePackagingLog(id: UUID): Promise<void> {
    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        const log = (
          await db.select<PackagingLog[]>(
            "SELECT * FROM packaging_logs WHERE id = $1",
            [id]
          )
        )[0];
        if (!log) throw new Error("Không tìm thấy phiếu đóng gói.");
        const sku = (
          await db.select<ProductSKU[]>(
            "SELECT * FROM product_skus WHERE id = $1",
            [log.product_sku_id]
          )
        )[0];
        if (sku && sku.stock_quantity < log.bags_produced) {
          throw new Error(
            "Không thể xóa phiếu đóng gói vì thành phẩm đã được bán ra khỏi kho."
          );
        }

        await db.execute(
          "UPDATE rice_batches SET remaining_weight_kg = ROUND(remaining_weight_kg + $1, 3), updated_at = $2 WHERE id = $3",
          [log.input_weight_kg, now, log.rice_batch_id]
        );
        await db.execute(
          "UPDATE packaging_inventory SET quantity_on_hand = quantity_on_hand + $1, updated_at = $2 WHERE id = $3",
          [log.bags_produced, now, log.packaging_inventory_id]
        );
        await db.execute(
          "UPDATE product_skus SET stock_quantity = stock_quantity - $1, updated_at = $2 WHERE id = $3",
          [log.bags_produced, now, log.product_sku_id]
        );
        await db.execute("DELETE FROM packaging_logs WHERE id = $1", [id]);
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'packaging_log', $2, 'adjust', $3, $4, NULL, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Xóa phiếu đóng gói ${log.log_code} & hoàn tồn gạo xá + túi PA/PE`,
            JSON.stringify(log),
            now,
            now,
          ]
        );
        return;
      }

      const idx = store.packagingLogs.findIndex((l) => l.id === id);
      if (idx === -1) throw new Error("Không tìm thấy phiếu đóng gói.");
      const log = store.packagingLogs[idx];
      const sku = store.productSkus.find((s) => s.id === log.product_sku_id);
      if (sku && sku.stock_quantity < log.bags_produced) {
        throw new Error(
          "Không thể xóa phiếu đóng gói vì thành phẩm đã được bán ra khỏi kho."
        );
      }
      const batch = store.riceBatches.find((b) => b.id === log.rice_batch_id);
      const bag = store.packagingInventory.find(
        (p) => p.id === log.packaging_inventory_id
      );

      if (batch) {
        batch.remaining_weight_kg = roundWeightKg(
          batch.remaining_weight_kg + log.input_weight_kg
        );
        batch.updated_at = now;
      }
      if (bag) {
        bag.quantity_on_hand += log.bags_produced;
        bag.updated_at = now;
      }
      if (sku) {
        sku.stock_quantity -= log.bags_produced;
        sku.updated_at = now;
      }
      store.packagingLogs.splice(idx, 1);

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "packaging_log",
        entity_id: id,
        action: "adjust",
        reason: `Xóa phiếu đóng gói ${log.log_code} & hoàn tồn gạo xá + túi PA/PE`,
        before_snapshot: JSON.stringify(log),
        after_snapshot: null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
    });
  },
};
