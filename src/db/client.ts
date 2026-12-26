import Database from "@tauri-apps/plugin-sql";
import { getErrorMessage } from "@/lib/format";
import { DB_FILE_URI } from "./schema";
import { SEED_DATA, type SeedDataset } from "./seed";

const BROWSER_STORE_KEY = "g77_browser_local_db_v1";
const LOCAL_SNAPSHOT_CACHE_KEY = "g77_latest_dashboard_snapshot";

let sqliteInstance: Database | null = null;
let sqliteInitPromise: Promise<Database | null> | null = null;
let memoryStore: SeedDataset | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

function persistMemoryStore(store: SeedDataset): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BROWSER_STORE_KEY, JSON.stringify(store));
  } catch {
    // Bỏ qua nếu vượt quota storage
  }
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

/**
 * Kết nối SQLite thông qua tauri-plugin-sql khi chạy trên Tauri Desktop (.exe).
 * Khi chạy preview trên trình duyệt thường (chưa có Rust runtime), trả về null
 * để lớp Repository trong `src/services/local/` tự động đọc/ghi qua in-memory store.
 */
function wrapDatabaseErrors(db: Database): Database {
  const rawExecute = db.execute.bind(db);
  const rawSelect = db.select.bind(db);

  db.execute = (async (query: string, bindValues?: unknown[]) => {
    try {
      return await rawExecute(query, bindValues);
    } catch (err) {
      throw new Error(getErrorMessage(err));
    }
  }) as typeof db.execute;

  db.select = (async <T>(query: string, bindValues?: unknown[]) => {
    try {
      return await rawSelect<T>(query, bindValues);
    } catch (err) {
      throw new Error(getErrorMessage(err));
    }
  }) as typeof db.select;

  return db;
}

export async function getSqliteClient(): Promise<Database | null> {
  if (!isTauriRuntime()) {
    return null;
  }

  if (sqliteInstance) {
    return sqliteInstance;
  }

  if (!sqliteInitPromise) {
    sqliteInitPromise = (async () => {
      const rawDb = await Database.load(DB_FILE_URI);
      const db = wrapDatabaseErrors(rawDb);
      try {
        await db.execute("PRAGMA busy_timeout = 5000");
        await db.execute("PRAGMA foreign_keys = ON");
      } catch {
        // Bỏ qua nếu SQLite không hỗ trợ thay đổi pragma lúc runtime
      }
      await ensureSchemaColumns(db);
      await ensureInitialSeed(db);
      sqliteInstance = db;
      return db;
    })().catch((err) => {
      sqliteInitPromise = null;
      throw new Error(getErrorMessage(err));
    });
  }

  return sqliteInitPromise;
}

export function getInMemorySeedStore(): SeedDataset {
  if (!memoryStore) {
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem(BROWSER_STORE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as SeedDataset;
          if (Array.isArray(parsed.accounts)) {
            parsed.accounts = parsed.accounts.map((a) => ({
              ...a,
              owner_type: a.owner_type === "staff" ? "staff" : "company",
            }));
          }
          memoryStore = parsed;
          return memoryStore;
        }
      } catch {
        // Fallback về SEED_DATA nếu JSON lỗi
      }
    }
    memoryStore = structuredClone(SEED_DATA);
  }
  return memoryStore;
}

/**
 * Reset in-memory store về trạng thái SEED_DATA gốc (hữu ích cho kiểm thử).
 */
export function resetInMemorySeedStore(): void {
  memoryStore = structuredClone(SEED_DATA);
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(BROWSER_STORE_KEY);
  }
}

/**
 * Dọn sạch hoàn toàn dữ liệu mẫu (Clear Seed Data) để Admin bắt đầu sổ trắng 100%.
 * - Xóa toàn bộ đơn hàng, giao dịch, tài khoản mẫu, lô gạo, thành phẩm mẫu, đóng gói, khách hàng, hộp thư tạm & snapshot cũ.
 * - Giữ lại danh mục thu chi chuẩn và 3 khung quy cách túi PA/PE (1kg, 2kg, 5kg) với tồn = 0, ngưỡng = 0, đơn giá = 0, không tên NCC mẫu.
 * - Lưu trạng thái sổ trắng xuống localStorage để F5 không bị nạp lại dữ liệu mẫu.
 */
export async function clearAllSeedData(): Promise<void> {
  const now = nowIsoUtc();

  if (typeof window !== "undefined") {
    window.localStorage.removeItem(LOCAL_SNAPSHOT_CACHE_KEY);
  }

  await runInTransaction(async (db, store) => {
    if (db) {
      await db.execute("DELETE FROM order_items");
      await db.execute("DELETE FROM orders");
      await db.execute("DELETE FROM packaging_logs");
      await db.execute("UPDATE financial_transactions SET adjustment_of_id = NULL");
      await db.execute("DELETE FROM financial_transactions");
      await db.execute("DELETE FROM rice_batches");
      await db.execute("DELETE FROM product_skus");
      await db.execute("DELETE FROM customers");
      await db.execute("DELETE FROM accounts");
      await db.execute("DELETE FROM pending_entries_cache");
      await db.execute("DELETE FROM audit_log");
      await db.execute(
        "UPDATE packaging_inventory SET quantity_on_hand = 0, min_threshold = 0, unit_cost = 0, supplier = NULL, notes = NULL, updated_at = $1",
        [now]
      );
      await db.execute(
        `INSERT INTO audit_log
          (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
         VALUES ($1, 'system', 'clear_seed', 'status_change', 'Admin đã xóa toàn bộ dữ liệu mẫu để bắt đầu sổ thật', NULL, NULL, $2, $3, 'admin', 'local')`,
        [generateUuid(), now, now]
      );
      return;
    }

    store.orderItems = [];
    store.orders = [];
    store.packagingLogs = [];
    store.financialTransactions = [];
    store.riceBatches = [];
    store.productSkus = [];
    store.customers = [];
    store.accounts = [];
    store.pendingEntries = [];
    store.packagingInventory.forEach((p) => {
      p.quantity_on_hand = 0;
      p.min_threshold = 0;
      p.unit_cost = 0;
      p.supplier = null;
      p.notes = null;
      p.updated_at = now;
    });
    store.auditLogs = [
      {
        id: generateUuid(),
        entity_type: "system",
        entity_id: "clear_seed",
        action: "status_change",
        reason: "Admin đã xóa toàn bộ dữ liệu mẫu để bắt đầu sổ thật",
        before_snapshot: null,
        after_snapshot: null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      },
    ];
  });
}

/**
 * Đảm bảo toàn vẹn & tuần tự hóa mọi thao tác ghi (serialized write mutex):
 * - SQLite (Tauri): tauri-plugin-sql sử dụng connection pool nhiều kết nối, nên KHÔNG dùng
 *   BEGIN/COMMIT rời rạc giữa các lệnh execute() (dễ gây SQLITE_BUSY / no transaction active).
 *   Thay vào đó tuần tự hóa mọi thao tác ghi qua writeQueue kết hợp PRAGMA busy_timeout.
 * - Browser In-Memory Store: tạo snapshot trước khi chạy, rollback nguyên trạng nếu có lỗi,
 *   và lưu xuống localStorage sau khi thành công để giữ dữ liệu qua F5.
 */
export async function runInTransaction<T>(
  operation: (db: Database | null, store: SeedDataset) => Promise<T>
): Promise<T> {
  const executeSerialized = async (): Promise<T> => {
    const db = await getSqliteClient();

    if (db) {
      try {
        return await operation(db, getInMemorySeedStore());
      } catch (error) {
        throw error instanceof Error ? error : new Error(getErrorMessage(error));
      }
    }

    const currentStore = getInMemorySeedStore();
    const snapshot = structuredClone(currentStore);
    try {
      const result = await operation(null, currentStore);
      persistMemoryStore(currentStore);
      return result;
    } catch (error) {
      memoryStore = snapshot;
      throw error instanceof Error ? error : new Error(getErrorMessage(error));
    }
  };

  const next = writeQueue.then(executeSerialized, executeSerialized);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function nowIsoUtc(): string {
  return new Date().toISOString();
}

export function roundWeightKg(value: number): number {
  return Math.round(value * 1000) / 1000;
}

async function ensureSchemaColumns(db: Database): Promise<void> {
  const cols = await db.select<Array<{ name: string }>>(
    "PRAGMA table_info(accounts)"
  );
  const hasOwnerType = cols.some((c) => c.name === "owner_type");
  if (!hasOwnerType) {
    await db.execute(
      "ALTER TABLE accounts ADD COLUMN owner_type TEXT NOT NULL DEFAULT 'company' CHECK (owner_type IN ('company', 'staff'))"
    );
  }

  // Đồng bộ lại số dư tài khoản từ toàn bộ giao dịch đã xác nhận để đảm bảo Khớp 100% sau nâng cấp
  const accounts = await db.select<
    Array<{ id: string; opening_balance: number; current_balance: number }>
  >("SELECT id, opening_balance, current_balance FROM accounts");
  if (accounts.length > 0) {
    const txs = await db.select<
      Array<{
        type: string;
        account_id: string;
        to_account_id: string | null;
        amount: number;
        reference_type: string | null;
      }>
    >(
      "SELECT type, account_id, to_account_id, amount, reference_type FROM financial_transactions WHERE is_confirmed = 1"
    );
    for (const acc of accounts) {
      let computed = acc.opening_balance;
      for (const tx of txs) {
        if (tx.account_id === acc.id) {
          if (tx.type === "income") computed += tx.amount;
          else if (
            tx.type === "expense" ||
            tx.type === "transfer" ||
            tx.type === "advance"
          ) {
            computed -= tx.amount;
          } else if (tx.type === "reimbursement") {
            computed +=
              tx.reference_type === "shop_repay_staff" ? -tx.amount : tx.amount;
          }
        }
        if (
          tx.to_account_id === acc.id &&
          (tx.type === "transfer" ||
            (tx.type === "reimbursement" &&
              tx.reference_type === "shop_repay_staff"))
        ) {
          computed += tx.amount;
        }
      }
      if (computed !== acc.current_balance) {
        await db.execute(
          "UPDATE accounts SET current_balance = $1 WHERE id = $2",
          [computed, acc.id]
        );
      }
    }
  }
}

async function ensureInitialSeed(db: Database): Promise<void> {
  const [existingAccounts, existingCategories, existingAudit] = await Promise.all([
    db.select<Array<{ total: number }>>("SELECT COUNT(*) as total FROM accounts"),
    db.select<Array<{ total: number }>>(
      "SELECT COUNT(*) as total FROM transaction_categories"
    ),
    db.select<Array<{ total: number }>>("SELECT COUNT(*) as total FROM audit_log"),
  ]);
  if (
    (existingAccounts[0]?.total ?? 0) > 0 ||
    (existingCategories[0]?.total ?? 0) > 0 ||
    (existingAudit[0]?.total ?? 0) > 0
  ) {
    return;
  }

  for (const acc of SEED_DATA.accounts) {
    await db.execute(
      `INSERT OR IGNORE INTO accounts
        (id, code, name, account_type, owner_type, bank_name, account_number, opening_balance, current_balance, is_active, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        acc.id,
        acc.code,
        acc.name,
        acc.account_type,
        acc.owner_type ?? "company",
        acc.bank_name,
        acc.account_number,
        acc.opening_balance,
        acc.current_balance,
        acc.is_active,
        acc.created_at,
        acc.updated_at,
        acc.created_by,
        acc.sync_status,
      ]
    );
  }

  for (const cat of SEED_DATA.transactionCategories) {
    await db.execute(
      `INSERT INTO transaction_categories
        (id, code, name, flow_type, description, is_active, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        cat.id,
        cat.code,
        cat.name,
        cat.flow_type,
        cat.description,
        cat.is_active,
        cat.created_at,
        cat.updated_at,
        cat.created_by,
        cat.sync_status,
      ]
    );
  }

  for (const batch of SEED_DATA.riceBatches) {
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
  }

  for (const bag of SEED_DATA.packagingInventory) {
    await db.execute(
      `INSERT INTO packaging_inventory
        (id, sku_code, bag_type, size_kg, quantity_on_hand, min_threshold, unit_cost, supplier, notes, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        bag.id,
        bag.sku_code,
        bag.bag_type,
        bag.size_kg,
        bag.quantity_on_hand,
        bag.min_threshold,
        bag.unit_cost,
        bag.supplier,
        bag.notes,
        bag.created_at,
        bag.updated_at,
        bag.created_by,
        bag.sync_status,
      ]
    );
  }

  for (const sku of SEED_DATA.productSkus) {
    await db.execute(
      `INSERT INTO product_skus
        (id, sku_code, name, rice_type, weight_kg, retail_price, wholesale_price, stock_quantity, min_threshold, is_active, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        sku.id,
        sku.sku_code,
        sku.name,
        sku.rice_type,
        sku.weight_kg,
        sku.retail_price,
        sku.wholesale_price,
        sku.stock_quantity,
        sku.min_threshold,
        sku.is_active,
        sku.created_at,
        sku.updated_at,
        sku.created_by,
        sku.sync_status,
      ]
    );
  }

  for (const log of SEED_DATA.packagingLogs) {
    await db.execute(
      `INSERT INTO packaging_logs
        (id, log_code, rice_batch_id, packaging_inventory_id, product_sku_id, packed_date, input_weight_kg, bags_produced, output_weight_kg, loss_weight_kg, note, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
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
        log.created_at,
        log.updated_at,
        log.created_by,
        log.sync_status,
      ]
    );
  }

  for (const cust of SEED_DATA.customers) {
    await db.execute(
      `INSERT INTO customers
        (id, customer_code, name, customer_type, phone, address, receivable_balance, notes, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        cust.id,
        cust.customer_code,
        cust.name,
        cust.customer_type,
        cust.phone,
        cust.address,
        cust.receivable_balance,
        cust.notes,
        cust.created_at,
        cust.updated_at,
        cust.created_by,
        cust.sync_status,
      ]
    );
  }

  for (const order of SEED_DATA.orders) {
    await db.execute(
      `INSERT INTO orders
        (id, order_code, customer_id, order_date, total_amount, paid_amount, debt_amount, payment_status, delivery_status, note, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        order.id,
        order.order_code,
        order.customer_id,
        order.order_date,
        order.total_amount,
        order.paid_amount,
        order.debt_amount,
        order.payment_status,
        order.delivery_status,
        order.note,
        order.created_at,
        order.updated_at,
        order.created_by,
        order.sync_status,
      ]
    );
  }

  for (const item of SEED_DATA.orderItems) {
    await db.execute(
      `INSERT INTO order_items
        (id, order_id, product_sku_id, quantity, unit_price, line_total, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        item.id,
        item.order_id,
        item.product_sku_id,
        item.quantity,
        item.unit_price,
        item.line_total,
        item.created_at,
        item.updated_at,
        item.created_by,
        item.sync_status,
      ]
    );
  }

  for (const tx of SEED_DATA.financialTransactions) {
    await db.execute(
      `INSERT INTO financial_transactions
        (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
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
        tx.reference_id,
        tx.tx_date,
        tx.is_confirmed,
        tx.adjustment_of_id,
        tx.note,
        tx.created_at,
        tx.updated_at,
        tx.created_by,
        tx.sync_status,
      ]
    );
  }

  for (const log of SEED_DATA.auditLogs) {
    await db.execute(
      `INSERT INTO audit_log
        (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        log.id,
        log.entity_type,
        log.entity_id,
        log.action,
        log.reason,
        log.before_snapshot,
        log.after_snapshot,
        log.created_at,
        log.updated_at,
        log.created_by,
        log.sync_status,
      ]
    );
  }

  for (const entry of SEED_DATA.pendingEntries) {
    await db.execute(
      `INSERT INTO pending_entries_cache
        (id, entry_type, payload, source, status, remote_created_at, created_at, updated_at, created_by, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        entry.id,
        entry.entry_type,
        JSON.stringify(entry.payload),
        entry.source,
        entry.status,
        entry.remote_created_at,
        entry.created_at,
        entry.updated_at,
        entry.created_by,
        entry.sync_status,
      ]
    );
  }
}
