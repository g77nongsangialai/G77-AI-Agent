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
  Customer,
  CustomerType,
  Order,
  OrderDeliveryStatus,
  OrderItem,
  OrderPaymentStatus,
  ProductSKU,
} from "@/types/domain";
import type { UUID } from "@/types/common";

export interface OrderItemView extends OrderItem {
  sku_code: string;
  product_name: string;
  weight_kg: number;
}

export interface OrderView extends Order {
  customer_code: string;
  customer_name: string;
  customer_phone: string | null;
  customer_type: CustomerType;
  items: OrderItemView[];
}

export interface CreateCustomerInput {
  name: string;
  customer_type: CustomerType;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
}

export interface CreateOrderLineInput {
  product_sku_id: UUID;
  quantity: number;
  unit_price: number;
}

export interface CreateOrderInput {
  customer_id: UUID;
  order_date: string;
  items: CreateOrderLineInput[];
  /** Số tiền khách thực sự trả ngay khi tạo đơn (0 = ghi nợ/pending) */
  paid_amount: number;
  account_id?: UUID | null;
  delivery_status: OrderDeliveryStatus;
  note?: string | null;
}

export interface RecordOrderPaymentInput {
  order_id: UUID;
  amount: number;
  account_id: UUID;
  tx_date: string;
  note?: string | null;
}

function buildCode(prefix: string): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(10000 + Math.random() * 90000));
  return `${prefix}-${yy}${mm}-${rand}`;
}

function derivePaymentStatus(
  totalAmount: number,
  paidAmount: number
): OrderPaymentStatus {
  if (totalAmount <= 0 || paidAmount >= totalAmount) return "paid";
  if (paidAmount <= 0) return "pending";
  return "partial";
}

export const orderService = {
  async listCustomers(): Promise<Customer[]> {
    const db = await getSqliteClient();
    if (!db) {
      return [...getInMemorySeedStore().customers].sort((a, b) =>
        a.customer_code.localeCompare(b.customer_code)
      );
    }
    return db.select<Customer[]>(
      "SELECT * FROM customers ORDER BY customer_code ASC, created_at DESC"
    );
  },

  async createCustomer(input: CreateCustomerInput): Promise<Customer> {
    const name = input.name.trim();
    if (!name) throw new Error("Vui lòng nhập tên khách hàng / đại lý.");

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      const existingCodes = db
        ? (
            await db.select<Array<{ customer_code: string }>>(
              "SELECT customer_code FROM customers"
            )
          ).map((r) => r.customer_code)
        : store.customers.map((c) => c.customer_code);

      let maxNum = 0;
      for (const code of existingCodes) {
        const match = code.match(/(\d+)$/);
        if (match) {
          const parsed = Number(match[1]);
          if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
        }
      }

      const customer: Customer = {
        id: generateUuid(),
        customer_code: `KH-${String(maxNum + 1).padStart(3, "0")}`,
        name,
        customer_type: input.customer_type,
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        receivable_balance: 0,
        notes: input.notes?.trim() || null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      };

      if (db) {
        await db.execute(
          `INSERT INTO customers
            (id, customer_code, name, customer_type, phone, address, receivable_balance, notes, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, 'admin', 'local')`,
          [
            customer.id,
            customer.customer_code,
            customer.name,
            customer.customer_type,
            customer.phone,
            customer.address,
            customer.notes,
            now,
            now,
          ]
        );
      } else {
        store.customers.push(customer);
      }

      return customer;
    });
  },

  async listOrders(): Promise<OrderView[]> {
    const db = await getSqliteClient();

    if (!db) {
      const store = getInMemorySeedStore();
      return [...store.orders]
        .sort((a, b) => b.order_date.localeCompare(a.order_date))
        .map((ord) => {
          const customer = store.customers.find((c) => c.id === ord.customer_id);
          const items: OrderItemView[] = store.orderItems
            .filter((i) => i.order_id === ord.id)
            .map((item) => {
              const sku = store.productSkus.find(
                (s) => s.id === item.product_sku_id
              );
              return {
                ...item,
                sku_code: sku?.sku_code ?? "—",
                product_name: sku?.name ?? "—",
                weight_kg: sku?.weight_kg ?? 0,
              };
            });

          return {
            ...ord,
            customer_code: customer?.customer_code ?? "—",
            customer_name: customer?.name ?? "Khách lẻ",
            customer_phone: customer?.phone ?? null,
            customer_type: customer?.customer_type ?? "retail",
            items,
          };
        });
    }

    const orders = await db.select<
      Array<
        Order & {
          customer_code: string;
          customer_name: string;
          customer_phone: string | null;
          customer_type: CustomerType;
        }
      >
    >(
      `SELECT o.*, c.customer_code, c.name AS customer_name, c.phone AS customer_phone, c.customer_type
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       ORDER BY o.order_date DESC, o.created_at DESC`
    );

    const allItems = await db.select<OrderItemView[]>(
      `SELECT oi.*, ps.sku_code, ps.name AS product_name, ps.weight_kg
       FROM order_items oi
       JOIN product_skus ps ON ps.id = oi.product_sku_id`
    );

    return orders.map((ord) => ({
      ...ord,
      items: allItems.filter((i) => i.order_id === ord.id),
    }));
  },

  /**
   * Xác nhận đơn hàng trong 1 SQLite Transaction:
   * 1. Gộp số lượng theo từng SKU và kiểm tra KHÔNG cho xuất kho âm.
   * 2. Tự động trừ tồn kho `product_skus`.
   * 3. Tách bạch: Doanh thu ghi nhận (`total_amount`), Thực thu (`paid_amount`), Công nợ phải thu (`debt_amount`).
   * 4. Chỉ ghi phiếu thu (`income`) & cộng số dư tài khoản khi `paid_amount > 0`.
   */
  async createOrder(input: CreateOrderInput): Promise<Order> {
    if (!input.items.length) {
      throw new Error("Đơn hàng cần ít nhất 1 sản phẩm thành phẩm.");
    }

    const normalizedItems = input.items.map((line) => ({
      product_sku_id: line.product_sku_id,
      quantity: Math.round(Number(line.quantity)),
      unit_price: Math.round(Number(line.unit_price)),
    }));

    for (const line of normalizedItems) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new Error("Số lượng bán mỗi dòng phải lớn hơn 0.");
      }
      if (!Number.isFinite(line.unit_price) || line.unit_price < 0) {
        throw new Error("Đơn giá bán không hợp lệ.");
      }
    }

    const totalAmount = normalizedItems.reduce(
      (sum, line) => sum + line.quantity * line.unit_price,
      0
    );
    const paidAmount = Math.round(Number(input.paid_amount ?? 0));

    if (!Number.isFinite(paidAmount) || paidAmount < 0 || paidAmount > totalAmount) {
      throw new Error(
        "Số tiền khách thực trả phải nằm trong khoảng từ 0 đến tổng giá trị đơn hàng."
      );
    }
    if (paidAmount > 0 && !input.account_id) {
      throw new Error("Vui lòng chọn tài khoản nhận tiền cho khoản thực thu.");
    }

    const debtAmount = totalAmount - paidAmount;
    const paymentStatus = derivePaymentStatus(totalAmount, paidAmount);
    const now = nowIsoUtc();

    // Gộp tổng số lượng cần xuất theo từng SKU để chống xuất kho âm
    const requiredBySku = new Map<UUID, number>();
    for (const line of normalizedItems) {
      requiredBySku.set(
        line.product_sku_id,
        (requiredBySku.get(line.product_sku_id) ?? 0) + line.quantity
      );
    }

    return runInTransaction(async (db, store) => {
      const order: Order = {
        id: generateUuid(),
        order_code: buildCode("DH"),
        customer_id: input.customer_id,
        order_date: input.order_date,
        total_amount: totalAmount,
        paid_amount: paidAmount,
        debt_amount: debtAmount,
        payment_status: paymentStatus,
        delivery_status: input.delivery_status,
        note: input.note?.trim() || null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      };

      if (db) {
        const custRows = await db.select<Customer[]>(
          "SELECT * FROM customers WHERE id = $1",
          [input.customer_id]
        );
        const customer = custRows[0];
        if (!customer) throw new Error("Khách hàng không tồn tại.");

        // 0. Kiểm tra trước tài khoản nhận tiền và toàn bộ tồn kho thành phẩm trước khi ghi bất kỳ bảng nào
        if (paidAmount > 0) {
          if (!input.account_id) {
            throw new Error("Vui lòng chọn tài khoản nhận tiền.");
          }
          const accRows = await db.select<Account[]>(
            "SELECT * FROM accounts WHERE id = $1",
            [input.account_id]
          );
          if (!accRows[0]) throw new Error("Tài khoản nhận tiền không tồn tại.");
        }

        const verifiedSkus: Array<{ sku: ProductSKU; neededQty: number }> = [];
        for (const [skuId, neededQty] of requiredBySku.entries()) {
          const skuRows = await db.select<ProductSKU[]>(
            "SELECT * FROM product_skus WHERE id = $1",
            [skuId]
          );
          const sku = skuRows[0];
          if (!sku) throw new Error("Thành phẩm không tồn tại.");
          if (sku.stock_quantity < neededQty) {
            throw new Error(
              `Không đủ tồn kho thành phẩm ${sku.sku_code}: còn ${sku.stock_quantity} túi, cần xuất ${neededQty} túi.`
            );
          }
          verifiedSkus.push({ sku, neededQty });
        }

        // 1. Trừ tồn kho thành phẩm sau khi đã xác thực đủ hết
        for (const { sku, neededQty } of verifiedSkus) {
          const upd = await db.execute(
            `UPDATE product_skus
             SET stock_quantity = stock_quantity - $1, updated_at = $2
             WHERE id = $3 AND stock_quantity >= $4`,
            [neededQty, now, sku.id, neededQty]
          );
          if (upd.rowsAffected === 0) {
            throw new Error(`Xuất kho ${sku.sku_code} thất bại do tồn kho không đủ.`);
          }
        }

        // 2. Tạo đơn hàng & chi tiết dòng hàng
        await db.execute(
          `INSERT INTO orders
            (id, order_code, customer_id, order_date, total_amount, paid_amount, debt_amount, payment_status, delivery_status, note, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'admin', 'local')`,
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
            now,
            now,
          ]
        );

        for (const line of normalizedItems) {
          await db.execute(
            `INSERT INTO order_items
              (id, order_id, product_sku_id, quantity, unit_price, line_total, created_at, updated_at, created_by, sync_status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'admin', 'local')`,
            [
              generateUuid(),
              order.id,
              line.product_sku_id,
              line.quantity,
              line.unit_price,
              line.quantity * line.unit_price,
              now,
              now,
            ]
          );
        }

        // 3. Cập nhật công nợ phải thu khách hàng nếu còn nợ
        if (debtAmount > 0) {
          await db.execute(
            "UPDATE customers SET receivable_balance = receivable_balance + $1, updated_at = $2 WHERE id = $3",
            [debtAmount, now, customer.id]
          );
        }

        // 4. Chỉ ghi phiếu thực thu nếu paidAmount > 0
        if (paidAmount > 0 && input.account_id) {
          const accRows = await db.select<Account[]>(
            "SELECT * FROM accounts WHERE id = $1",
            [input.account_id]
          );
          if (!accRows[0]) throw new Error("Tài khoản nhận tiền không tồn tại.");

          await db.execute(
            "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
            [paidAmount, now, input.account_id]
          );

          const categoryId =
            customer.customer_type === "wholesale"
              ? SEED_IDS.CAT_SALE_WHOLESALE
              : SEED_IDS.CAT_SALE_RETAIL;
          const categoryName =
            customer.customer_type === "wholesale"
              ? "Thu công nợ / đơn đại lý sỉ"
              : "Thu tiền bán lẻ gạo sát dối";

          await db.execute(
            `INSERT INTO financial_transactions
              (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
             VALUES ($1, $2, 'income', $3, NULL, $4, $5, $6, NULL, 'order', $7, $8, 1, NULL, $9, $10, $11, 'admin', 'local')`,
            [
              generateUuid(),
              buildCode("PT"),
              input.account_id,
              categoryId,
              categoryName,
              paidAmount,
              order.id,
              order.order_date,
              `Thực thu đơn ${order.order_code} — ${customer.name}`,
              now,
              now,
            ]
          );
        }

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'order', $2, 'create', $3, NULL, $4, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            order.id,
            `Xác nhận đơn ${order.order_code} (${customer.name}) — Doanh thu: ${totalAmount}đ, Thực thu: ${paidAmount}đ, Công nợ: ${debtAmount}đ`,
            JSON.stringify({
              total_amount: totalAmount,
              paid_amount: paidAmount,
              debt_amount: debtAmount,
            }),
            now,
            now,
          ]
        );

        return order;
      }

      // Browser in-memory transactional path
      const customer = store.customers.find((c) => c.id === input.customer_id);
      if (!customer) throw new Error("Khách hàng không tồn tại.");

      for (const [skuId, neededQty] of requiredBySku.entries()) {
        const sku = store.productSkus.find((s) => s.id === skuId);
        if (!sku) throw new Error("Thành phẩm SKU không tồn tại.");
        if (sku.stock_quantity < neededQty) {
          throw new Error(
            `Không đủ tồn kho thành phẩm ${sku.sku_code}: còn ${sku.stock_quantity} túi, cần xuất ${neededQty} túi.`
          );
        }
      }

      for (const [skuId, neededQty] of requiredBySku.entries()) {
        const sku = store.productSkus.find((s) => s.id === skuId)!;
        sku.stock_quantity -= neededQty;
        sku.updated_at = now;
      }

      store.orders.unshift(order);

      for (const line of normalizedItems) {
        store.orderItems.push({
          id: generateUuid(),
          order_id: order.id,
          product_sku_id: line.product_sku_id,
          quantity: line.quantity,
          unit_price: line.unit_price,
          line_total: line.quantity * line.unit_price,
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "local",
        });
      }

      if (debtAmount > 0) {
        customer.receivable_balance += debtAmount;
        customer.updated_at = now;
      }

      if (paidAmount > 0 && input.account_id) {
        const acc = store.accounts.find((a) => a.id === input.account_id);
        if (!acc) throw new Error("Tài khoản nhận tiền không tồn tại.");
        acc.current_balance += paidAmount;
        acc.updated_at = now;

        store.financialTransactions.unshift({
          id: generateUuid(),
          tx_code: buildCode("PT"),
          type: "income",
          account_id: acc.id,
          to_account_id: null,
          category_id:
            customer.customer_type === "wholesale"
              ? SEED_IDS.CAT_SALE_WHOLESALE
              : SEED_IDS.CAT_SALE_RETAIL,
          category:
            customer.customer_type === "wholesale"
              ? "Thu công nợ / đơn đại lý sỉ"
              : "Thu tiền bán lẻ gạo sát dối",
          amount: paidAmount,
          related_person: null,
          reference_type: "order",
          reference_id: order.id,
          tx_date: order.order_date,
          is_confirmed: 1,
          adjustment_of_id: null,
          note: `Thực thu đơn ${order.order_code} — ${customer.name}`,
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "local",
        });
      }

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "order",
        entity_id: order.id,
        action: "create",
        reason: `Xác nhận đơn ${order.order_code} (${customer.name}) — Doanh thu: ${totalAmount}đ, Thực thu: ${paidAmount}đ, Công nợ: ${debtAmount}đ`,
        before_snapshot: null,
        after_snapshot: JSON.stringify({
          total_amount: totalAmount,
          paid_amount: paidAmount,
          debt_amount: debtAmount,
        }),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return order;
    });
  },

  /**
   * Thu tiền công nợ bổ sung cho đơn hàng đang ở trạng thái `pending` hoặc `partial`.
   */
  async recordOrderPayment(input: RecordOrderPaymentInput): Promise<Order> {
    const payAmount = Math.round(Number(input.amount));
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      throw new Error("Số tiền thu nợ phải lớn hơn 0.");
    }
    if (!input.account_id) {
      throw new Error("Vui lòng chọn tài khoản nhận tiền.");
    }

    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const orderRows = await db.select<Order[]>(
          "SELECT * FROM orders WHERE id = $1",
          [input.order_id]
        );
        const order = orderRows[0];
        if (!order) throw new Error("Không tìm thấy đơn hàng.");
        if (order.debt_amount <= 0) {
          throw new Error("Đơn hàng này đã thu đủ công nợ.");
        }
        if (payAmount > order.debt_amount) {
          throw new Error(
            `Số tiền thu (${payAmount.toLocaleString("vi-VN")}đ) vượt quá công nợ còn lại (${order.debt_amount.toLocaleString("vi-VN")}đ).`
          );
        }

        const accRows = await db.select<Account[]>(
          "SELECT * FROM accounts WHERE id = $1",
          [input.account_id]
        );
        if (!accRows[0]) {
          throw new Error("Tài khoản nhận tiền không tồn tại.");
        }

        const custRows = await db.select<Customer[]>(
          "SELECT * FROM customers WHERE id = $1",
          [order.customer_id]
        );
        const customer = custRows[0];
        const categoryId =
          customer?.customer_type === "retail"
            ? SEED_IDS.CAT_SALE_RETAIL
            : SEED_IDS.CAT_SALE_WHOLESALE;
        const categoryName =
          customer?.customer_type === "retail"
            ? "Thu tiền bán lẻ gạo sát dối"
            : "Thu công nợ / đơn đại lý sỉ";

        const nextPaid = order.paid_amount + payAmount;
        const nextDebt = order.debt_amount - payAmount;
        const nextStatus = derivePaymentStatus(order.total_amount, nextPaid);

        await db.execute(
          `UPDATE orders
           SET paid_amount = $1, debt_amount = $2, payment_status = $3, updated_at = $4
           WHERE id = $5`,
          [nextPaid, nextDebt, nextStatus, now, order.id]
        );

        await db.execute(
          `UPDATE customers
           SET receivable_balance = MAX(0, receivable_balance - $1), updated_at = $2
           WHERE id = $3`,
          [payAmount, now, order.customer_id]
        );

        await db.execute(
          "UPDATE accounts SET current_balance = current_balance + $1, updated_at = $2 WHERE id = $3",
          [payAmount, now, input.account_id]
        );

        await db.execute(
          `INSERT INTO financial_transactions
            (id, tx_code, type, account_id, to_account_id, category_id, category, amount, related_person, reference_type, reference_id, tx_date, is_confirmed, adjustment_of_id, note, created_at, updated_at, created_by, sync_status)
           VALUES ($1, $2, 'income', $3, NULL, $4, $5, $6, NULL, 'order', $7, $8, 1, NULL, $9, $10, $11, 'admin', 'local')`,
          [
            generateUuid(),
            buildCode("PT"),
            input.account_id,
            categoryId,
            categoryName,
            payAmount,
            order.id,
            input.tx_date,
            input.note?.trim() || `Thu nợ bổ sung đơn ${order.order_code}`,
            now,
            now,
          ]
        );

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'order', $2, 'status_change', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            order.id,
            `Thu nợ bổ sung ${payAmount}đ cho đơn ${order.order_code}`,
            JSON.stringify({
              paid_amount: order.paid_amount,
              debt_amount: order.debt_amount,
            }),
            JSON.stringify({ paid_amount: nextPaid, debt_amount: nextDebt }),
            now,
            now,
          ]
        );

        return {
          ...order,
          paid_amount: nextPaid,
          debt_amount: nextDebt,
          payment_status: nextStatus,
          updated_at: now,
        };
      }

      const order = store.orders.find((o) => o.id === input.order_id);
      if (!order) throw new Error("Không tìm thấy đơn hàng.");
      if (order.debt_amount <= 0) {
        throw new Error("Đơn hàng này đã thu đủ công nợ.");
      }
      if (payAmount > order.debt_amount) {
        throw new Error(
          `Số tiền thu (${payAmount}đ) vượt quá công nợ còn lại (${order.debt_amount}đ).`
        );
      }

      const acc = store.accounts.find((a) => a.id === input.account_id);
      if (!acc) throw new Error("Tài khoản nhận tiền không tồn tại.");

      const beforeSnapshot = {
        paid_amount: order.paid_amount,
        debt_amount: order.debt_amount,
      };

      order.paid_amount += payAmount;
      order.debt_amount -= payAmount;
      order.payment_status = derivePaymentStatus(
        order.total_amount,
        order.paid_amount
      );
      order.updated_at = now;

      const customer = store.customers.find((c) => c.id === order.customer_id);
      if (customer) {
        customer.receivable_balance = Math.max(
          0,
          customer.receivable_balance - payAmount
        );
        customer.updated_at = now;
      }

      acc.current_balance += payAmount;
      acc.updated_at = now;

      const memCategoryId =
        customer?.customer_type === "retail"
          ? SEED_IDS.CAT_SALE_RETAIL
          : SEED_IDS.CAT_SALE_WHOLESALE;
      const memCategoryName =
        customer?.customer_type === "retail"
          ? "Thu tiền bán lẻ gạo sát dối"
          : "Thu công nợ / đơn đại lý sỉ";

      store.financialTransactions.unshift({
        id: generateUuid(),
        tx_code: buildCode("PT"),
        type: "income",
        account_id: acc.id,
        to_account_id: null,
        category_id: memCategoryId,
        category: memCategoryName,
        amount: payAmount,
        related_person: null,
        reference_type: "order",
        reference_id: order.id,
        tx_date: input.tx_date,
        is_confirmed: 1,
        adjustment_of_id: null,
        note: input.note?.trim() || `Thu nợ bổ sung đơn ${order.order_code}`,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "order",
        entity_id: order.id,
        action: "status_change",
        reason: `Thu nợ bổ sung ${payAmount}đ cho đơn ${order.order_code}`,
        before_snapshot: JSON.stringify(beforeSnapshot),
        after_snapshot: JSON.stringify({
          paid_amount: order.paid_amount,
          debt_amount: order.debt_amount,
        }),
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });

      return { ...order };
    });
  },

  async updateDeliveryStatus(
    orderId: UUID,
    nextStatus: OrderDeliveryStatus
  ): Promise<void> {
    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        const existing = (
          await db.select<Order[]>("SELECT * FROM orders WHERE id = $1", [orderId])
        )[0];
        if (!existing) throw new Error("Không tìm thấy đơn hàng.");
        await db.execute(
          "UPDATE orders SET delivery_status = $1, updated_at = $2 WHERE id = $3",
          [nextStatus, now, orderId]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'order', $2, 'status_change', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            orderId,
            `Đổi trạng thái giao đơn ${existing.order_code}: ${existing.delivery_status} → ${nextStatus}`,
            JSON.stringify({ delivery_status: existing.delivery_status }),
            JSON.stringify({ delivery_status: nextStatus }),
            now,
            now,
          ]
        );
      } else {
        const ord = store.orders.find((o) => o.id === orderId);
        if (!ord) throw new Error("Không tìm thấy đơn hàng.");
        const prev = ord.delivery_status;
        ord.delivery_status = nextStatus;
        ord.updated_at = now;
        store.auditLogs.unshift({
          id: generateUuid(),
          entity_type: "order",
          entity_id: orderId,
          action: "status_change",
          reason: `Đổi trạng thái giao đơn ${ord.order_code}: ${prev} → ${nextStatus}`,
          before_snapshot: JSON.stringify({ delivery_status: prev }),
          after_snapshot: JSON.stringify({ delivery_status: nextStatus }),
          created_at: now,
          updated_at: now,
          created_by: "admin",
          sync_status: "local",
        });
      }
    });
  },

  async updateOrder(
    orderId: UUID,
    patch: {
      order_date: string;
      delivery_status: OrderDeliveryStatus;
      note?: string | null;
    }
  ): Promise<Order> {
    const now = nowIsoUtc();
    return runInTransaction(async (db, store) => {
      if (db) {
        const existing = (
          await db.select<Order[]>("SELECT * FROM orders WHERE id = $1", [orderId])
        )[0];
        if (!existing) throw new Error("Không tìm thấy đơn hàng.");
        const updated: Order = {
          ...existing,
          order_date: patch.order_date,
          delivery_status: patch.delivery_status,
          note: patch.note?.trim() || null,
          updated_at: now,
        };
        await db.execute(
          "UPDATE orders SET order_date = $1, delivery_status = $2, note = $3, updated_at = $4 WHERE id = $5",
          [updated.order_date, updated.delivery_status, updated.note, now, orderId]
        );
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'order', $2, 'adjust', $3, $4, $5, $6, $7, 'admin', 'local')`,
          [
            generateUuid(),
            orderId,
            `Cập nhật thông tin đơn hàng ${existing.order_code}`,
            JSON.stringify(existing),
            JSON.stringify(updated),
            now,
            now,
          ]
        );
        return updated;
      }

      const idx = store.orders.findIndex((o) => o.id === orderId);
      if (idx === -1) throw new Error("Không tìm thấy đơn hàng.");
      const existing = { ...store.orders[idx] };
      const updated: Order = {
        ...existing,
        order_date: patch.order_date,
        delivery_status: patch.delivery_status,
        note: patch.note?.trim() || null,
        updated_at: now,
      };
      store.orders[idx] = updated;
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "order",
        entity_id: orderId,
        action: "adjust",
        reason: `Cập nhật thông tin đơn hàng ${existing.order_code}`,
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
   * Xóa đơn hàng (Admin Full CRUD):
   * Hoàn lại tồn kho thành phẩm, trừ lại công nợ khách hàng, hoàn lại số dư tài khoản
   * từ các phiếu thu liên kết và ghi đầy đủ vào AuditLog.
   */
  async deleteOrder(orderId: UUID): Promise<void> {
    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        const order = (
          await db.select<Order[]>("SELECT * FROM orders WHERE id = $1", [orderId])
        )[0];
        if (!order) throw new Error("Không tìm thấy đơn hàng.");

        const items = await db.select<OrderItem[]>(
          "SELECT * FROM order_items WHERE order_id = $1",
          [orderId]
        );
        for (const item of items) {
          await db.execute(
            "UPDATE product_skus SET stock_quantity = stock_quantity + $1, updated_at = $2 WHERE id = $3",
            [item.quantity, now, item.product_sku_id]
          );
        }

        if (order.debt_amount > 0) {
          await db.execute(
            "UPDATE customers SET receivable_balance = MAX(0, receivable_balance - $1), updated_at = $2 WHERE id = $3",
            [order.debt_amount, now, order.customer_id]
          );
        }

        const linkedTxs = await db.select<
          Array<{ id: UUID; account_id: UUID; amount: number }>
        >(
          "SELECT id, account_id, amount FROM financial_transactions WHERE reference_type = 'order' AND reference_id = $1 AND type = 'income'",
          [orderId]
        );
        for (const tx of linkedTxs) {
          await db.execute(
            "UPDATE accounts SET current_balance = current_balance - $1, updated_at = $2 WHERE id = $3",
            [tx.amount, now, tx.account_id]
          );
          await db.execute(
            "UPDATE financial_transactions SET adjustment_of_id = NULL WHERE adjustment_of_id = $1",
            [tx.id]
          );
          await db.execute("DELETE FROM financial_transactions WHERE id = $1", [
            tx.id,
          ]);
        }

        await db.execute("DELETE FROM order_items WHERE order_id = $1", [orderId]);
        await db.execute("DELETE FROM orders WHERE id = $1", [orderId]);

        const remDebtRow = await db.select<Array<{ total_debt: number | null }>>(
          "SELECT COALESCE(SUM(debt_amount), 0) as total_debt FROM orders WHERE customer_id = $1 AND delivery_status != 'cancelled'",
          [order.customer_id]
        );
        await db.execute(
          "UPDATE customers SET receivable_balance = $1, updated_at = $2 WHERE id = $3",
          [Math.round(Number(remDebtRow[0]?.total_debt ?? 0)), now, order.customer_id]
        );

        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'order', $2, 'adjust', $3, $4, NULL, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            orderId,
            `Xóa đơn hàng ${order.order_code} & tự động hoàn tồn kho, công nợ, số dư quỹ`,
            JSON.stringify(order),
            now,
            now,
          ]
        );
        return;
      }

      const ordIdx = store.orders.findIndex((o) => o.id === orderId);
      if (ordIdx === -1) throw new Error("Không tìm thấy đơn hàng.");
      const order = store.orders[ordIdx];

      const items = store.orderItems.filter((i) => i.order_id === orderId);
      for (const item of items) {
        const sku = store.productSkus.find((s) => s.id === item.product_sku_id);
        if (sku) {
          sku.stock_quantity += item.quantity;
          sku.updated_at = now;
        }
      }
      store.orderItems = store.orderItems.filter((i) => i.order_id !== orderId);

      if (order.debt_amount > 0) {
        const cust = store.customers.find((c) => c.id === order.customer_id);
        if (cust) {
          cust.receivable_balance = Math.max(
            0,
            cust.receivable_balance - order.debt_amount
          );
          cust.updated_at = now;
        }
      }

      const linkedTxs = store.financialTransactions.filter(
        (tx) =>
          tx.reference_type === "order" &&
          tx.reference_id === orderId &&
          tx.type === "income"
      );
      const deletedTxIds = new Set(linkedTxs.map((t) => t.id));
      for (const tx of linkedTxs) {
        const acc = store.accounts.find((a) => a.id === tx.account_id);
        if (acc) {
          acc.current_balance -= tx.amount;
          acc.updated_at = now;
        }
      }
      for (const tx of store.financialTransactions) {
        if (tx.adjustment_of_id && deletedTxIds.has(tx.adjustment_of_id)) {
          tx.adjustment_of_id = null;
        }
      }
      store.financialTransactions = store.financialTransactions.filter(
        (tx) => !deletedTxIds.has(tx.id)
      );

      store.orders.splice(ordIdx, 1);

      const cust = store.customers.find((c) => c.id === order.customer_id);
      if (cust) {
        cust.receivable_balance = store.orders
          .filter(
            (o) => o.customer_id === cust.id && o.delivery_status !== "cancelled"
          )
          .reduce((sum, o) => sum + o.debt_amount, 0);
        cust.updated_at = now;
      }

      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "order",
        entity_id: orderId,
        action: "adjust",
        reason: `Xóa đơn hàng ${order.order_code} & tự động hoàn tồn kho, công nợ, số dư quỹ`,
        before_snapshot: JSON.stringify(order),
        after_snapshot: null,
        created_at: now,
        updated_at: now,
        created_by: "admin",
        sync_status: "local",
      });
    });
  },

  async updateCustomer(
    id: UUID,
    patch: {
      name: string;
      customer_type: CustomerType;
      phone?: string | null;
      address?: string | null;
      notes?: string | null;
    }
  ): Promise<Customer> {
    const name = patch.name.trim();
    if (!name) throw new Error("Tên khách hàng không được để trống.");
    const now = nowIsoUtc();

    return runInTransaction(async (db, store) => {
      if (db) {
        const existing = (
          await db.select<Customer[]>("SELECT * FROM customers WHERE id = $1", [id])
        )[0];
        if (!existing) throw new Error("Không tìm thấy khách hàng.");
        const updated: Customer = {
          ...existing,
          name,
          customer_type: patch.customer_type,
          phone: patch.phone?.trim() || null,
          address: patch.address?.trim() || null,
          notes: patch.notes?.trim() || null,
          updated_at: now,
        };
        await db.execute(
          "UPDATE customers SET name = $1, customer_type = $2, phone = $3, address = $4, notes = $5, updated_at = $6 WHERE id = $7",
          [
            updated.name,
            updated.customer_type,
            updated.phone,
            updated.address,
            updated.notes,
            now,
            id,
          ]
        );
        return updated;
      }

      const idx = store.customers.findIndex((c) => c.id === id);
      if (idx === -1) throw new Error("Không tìm thấy khách hàng.");
      const updated: Customer = {
        ...store.customers[idx],
        name,
        customer_type: patch.customer_type,
        phone: patch.phone?.trim() || null,
        address: patch.address?.trim() || null,
        notes: patch.notes?.trim() || null,
        updated_at: now,
      };
      store.customers[idx] = updated;
      return { ...updated };
    });
  },

  async deleteCustomer(id: UUID): Promise<void> {
    const now = nowIsoUtc();
    await runInTransaction(async (db, store) => {
      if (db) {
        const used = await db.select<Array<{ total: number }>>(
          "SELECT COUNT(*) as total FROM orders WHERE customer_id = $1",
          [id]
        );
        if ((used[0]?.total ?? 0) > 0) {
          throw new Error("Không thể xóa khách hàng đã có đơn hàng trong hệ thống.");
        }
        const existing = (
          await db.select<Customer[]>(
            "SELECT * FROM customers WHERE id = $1",
            [id]
          )
        )[0];
        if (!existing) throw new Error("Không tìm thấy khách hàng.");
        await db.execute("DELETE FROM customers WHERE id = $1", [id]);
        await db.execute(
          `INSERT INTO audit_log
            (id, entity_type, entity_id, action, reason, before_snapshot, after_snapshot, created_at, updated_at, created_by, sync_status)
           VALUES ($1, 'customer', $2, 'adjust', $3, $4, NULL, $5, $6, 'admin', 'local')`,
          [
            generateUuid(),
            id,
            `Xóa khách hàng ${existing.customer_code} — ${existing.name}`,
            JSON.stringify(existing),
            now,
            now,
          ]
        );
        return;
      }

      if (store.orders.some((o) => o.customer_id === id)) {
        throw new Error("Không thể xóa khách hàng đã có đơn hàng trong hệ thống.");
      }
      const idx = store.customers.findIndex((c) => c.id === id);
      if (idx === -1) throw new Error("Không tìm thấy khách hàng.");
      const existing = store.customers[idx];
      store.customers.splice(idx, 1);
      store.auditLogs.unshift({
        id: generateUuid(),
        entity_type: "customer",
        entity_id: id,
        action: "adjust",
        reason: `Xóa khách hàng ${existing.customer_code} — ${existing.name}`,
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
   * Tạo khách hàng mới (tự động sinh mã KH-xxx) và tạo đơn hàng ngay trong một thao tác.
   * Tự động hoàn tác khách hàng nếu tạo đơn thất bại (VD: không đủ tồn kho).
   */
  async createOrderWithNewCustomer(
    customerInput: CreateCustomerInput,
    orderInput: Omit<CreateOrderInput, "customer_id">
  ): Promise<{ order: Order; customer: Customer }> {
    const name = customerInput.name.trim();
    if (!name) throw new Error("Vui lòng nhập tên khách hàng mới.");
    if (!orderInput.items.length) {
      throw new Error("Đơn hàng cần ít nhất 1 sản phẩm thành phẩm.");
    }

    const customer = await this.createCustomer(customerInput);
    try {
      const order = await this.createOrder({
        ...orderInput,
        customer_id: customer.id,
      });
      return { order, customer };
    } catch (err) {
      try {
        await this.deleteCustomer(customer.id);
      } catch {
        // Bỏ qua nếu không thể hoàn tác
      }
      throw err;
    }
  },
};
