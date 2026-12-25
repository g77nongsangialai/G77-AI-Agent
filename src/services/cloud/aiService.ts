import { getErrorMessage, todayLocalYmd } from "@/lib/format";
import { analyticsService, resolveDateRange } from "@/services/local/analyticsService";
import { dashboardService } from "@/services/local/dashboardService";
import { financeService } from "@/services/local/financeService";
import { inventoryService } from "@/services/local/inventoryService";
import { orderService } from "@/services/local/orderService";
import { packagingService } from "@/services/local/packagingService";
import { inboxService } from "@/services/cloud/inboxService";
import type { FinancialTxType } from "@/types/domain";

export interface AiChatTurn {
  role: "user" | "assistant";
  content: string;
}

export type AiProvider = "gemini" | "openai";

export interface AiConfig {
  provider: AiProvider;
  apiKey: string;
  model: string;
  enabled: boolean;
}

export interface AiTransactionDraft {
  type: FinancialTxType;
  amount: number;
  category: string;
  related_person: string | null;
  tx_date: string;
  note: string;
  confidence: "high" | "medium" | "low";
  source: "gemini" | "openai" | "local-heuristic";
  warning?: string;
}

export interface AiSummaryReport {
  period: "week" | "month";
  periodLabel: string;
  generatedBy: "gemini" | "openai" | "local-engine";
  headline: string;
  bulletPoints: string[];
  lowStockAlerts: string[];
  metrics: {
    recognizedRevenue: number;
    grossProfit: number;
    estimatedNetProfit: number;
    lossWeightKg: number;
    lossRatePercent: number;
    topSkuLabel: string;
  };
  warning?: string;
}

const STORAGE_AI_CONFIG_KEY = "g77_ai_config_v1";

const DEFAULT_CONFIG: AiConfig = {
  provider: "gemini",
  apiKey: "",
  model: "gemini-2.5-flash",
  enabled: true,
};

export function getAiConfig(): AiConfig {
  if (typeof window === "undefined") return { ...DEFAULT_CONFIG };
  try {
    const raw = window.localStorage.getItem(STORAGE_AI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    return {
      provider: parsed.provider === "openai" ? "openai" : "gemini",
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model:
        typeof parsed.model === "string" && parsed.model.trim()
          ? parsed.model.trim()
          : parsed.provider === "openai"
            ? "gpt-4o-mini"
            : "gemini-2.5-flash",
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveAiConfig(next: AiConfig): void {
  const sanitized: AiConfig = {
    provider: next.provider === "openai" ? "openai" : "gemini",
    apiKey: next.apiKey.trim(),
    model:
      next.model.trim() ||
      (next.provider === "openai" ? "gpt-4o-mini" : "gemini-2.5-flash"),
    enabled: Boolean(next.enabled),
  };
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_AI_CONFIG_KEY, JSON.stringify(sanitized));
  }
}

/**
 * Parse chuỗi JSON trả về từ LLM một cách an toàn tuyệt đối (không crash app).
 */
export function safeParseAiDraftJson(
  rawText: string,
  provider: AiProvider,
  fallbackDate: string
): AiTransactionDraft | null {
  try {
    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    const jsonStart = cleaned.indexOf("{");
    const jsonEnd = cleaned.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1 || jsonEnd <= jsonStart) {
      return null;
    }

    const parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1)) as Record<
      string,
      unknown
    >;

    const allowedTypes: FinancialTxType[] = [
      "income",
      "expense",
      "transfer",
      "advance",
      "reimbursement",
    ];
    const txType = allowedTypes.includes(parsed.type as FinancialTxType)
      ? (parsed.type as FinancialTxType)
      : "expense";

    const amount = Math.round(Number(parsed.amount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return null;
    }

    const category =
      typeof parsed.category === "string" && parsed.category.trim()
        ? parsed.category.trim()
        : txType === "advance"
          ? "Nhân viên ứng trước / Hoàn ứng"
          : txType === "income"
            ? "Thu tiền bán lẻ gạo sát dối"
            : "Chi phí phát sinh";

    const relatedPerson =
      typeof parsed.related_person === "string" && parsed.related_person.trim()
        ? parsed.related_person.trim()
        : null;

    const note =
      typeof parsed.note === "string" && parsed.note.trim()
        ? parsed.note.trim()
        : category;

    const txDate =
      typeof parsed.tx_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.tx_date)
        ? parsed.tx_date
        : fallbackDate;

    return {
      type: txType,
      amount,
      category,
      related_person: relatedPerson,
      tx_date: txDate,
      note,
      confidence: "high",
      source: provider,
    };
  } catch {
    return null;
  }
}

/**
 * Bộ phân tích cục bộ (Offline Heuristic) cho câu tiếng Việt ngành gạo G77.
 * Đảm bảo app hoạt động mượt mà ngay cả khi mất mạng hoặc chưa gắn API Key.
 */
export function parseVietnameseHeuristic(
  inputText: string,
  todayYmd = todayLocalYmd()
): AiTransactionDraft {
  const text = inputText.trim();
  const lower = text.toLowerCase();

  // 1. Tách số tiền (hỗ trợ: 34.000đ, 34,000, 34k, 1.5tr, 250000)
  let amount = 0;
  const trMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:tr|triệu)\b/);
  const kMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*k\b/);
  const vndMatch = lower.match(/(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(?:đ|vnd|đồng)?/);

  if (trMatch) {
    amount = Math.round(Number(trMatch[1].replace(",", ".")) * 1_000_000);
  } else if (kMatch) {
    amount = Math.round(Number(kMatch[1].replace(",", ".")) * 1_000);
  } else if (vndMatch) {
    amount = Math.round(Number(vndMatch[1].replace(/[.,]/g, "")));
  }

  // 2. Xác định loại giao dịch theo quy tắc tách bạch tài chính G77
  let type: FinancialTxType = "expense";
  if (lower.includes("hoàn ứng")) {
    type = "reimbursement";
  } else if (lower.includes("ứng trước") || lower.includes("tạm ứng") || lower.includes("chi hộ")) {
    type = "advance";
  } else if (lower.includes("chuyển nội bộ") || lower.includes("nộp tiền mặt vào")) {
    type = "transfer";
  } else if (
    lower.includes("thu tiền") ||
    lower.includes("khách trả") ||
    lower.includes("khách ck") ||
    lower.includes("thu nợ") ||
    lower.includes("bán ")
  ) {
    type = "income";
  }

  // 3. Xác định danh mục
  let category = "Chi phí phát sinh";
  const explicitCat = text.match(/danh mục\s+([^,.;]+)/i);
  if (explicitCat && explicitCat[1].trim()) {
    category = explicitCat[1].trim();
  } else if (lower.includes("bao bì") || lower.includes("túi pa") || lower.includes("tem nhãn")) {
    category = "Mua túi hút chân không PA/PE & tem nhãn";
  } else if (lower.includes("ship") || lower.includes("ahamove") || lower.includes("giao hàng") || lower.includes("chành xe")) {
    category = "Cước giao hàng & bốc xếp";
  } else if (lower.includes("nhập gạo") || lower.includes("lúa") || lower.includes("xay xát")) {
    category = "Thanh toán tiền nhập lúa/gạo xá";
  } else if (type === "advance" || type === "reimbursement") {
    category = "Nhân viên ứng trước / Hoàn ứng";
  } else if (type === "income") {
    category = lower.includes("sỉ") || lower.includes("đại lý")
      ? "Thu công nợ / đơn đại lý sỉ"
      : "Thu tiền bán lẻ gạo sát dối";
  }

  // 4. Tách tên nhân viên ứng trước (VD: "Bảo ứng trước" -> "Bảo")
  let relatedPerson: string | null = null;
  const personMatch = text.match(
    /([A-ZÀ-Ỹ][a-zà-ỹ]+)\s+(?:ứng trước|tạm ứng|chi hộ|hoàn ứng)/i
  );
  if (personMatch && personMatch[1]) {
    relatedPerson = personMatch[1].trim();
  }

  return {
    type,
    amount,
    category,
    related_person: relatedPerson,
    tx_date: todayYmd,
    note: text,
    confidence: amount > 0 ? "medium" : "low",
    source: "local-heuristic",
  };
}

async function callLlmChat(
  config: AiConfig,
  systemPrompt: string,
  turns: AiChatTurn[]
): Promise<string> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error("Thiết bị đang Offline — không thể kết nối máy chủ AI.");
  }

  if (config.provider === "gemini") {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.model
    )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;

    const contents = turns.map((t) => ({
      role: t.role === "assistant" ? "model" : "user",
      parts: [{ text: t.content }],
    }));

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents,
        generationConfig: {
          temperature: 0.4,
        },
      }),
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        if (errJson.error?.message) detail = errJson.error.message;
      } catch {
        // Bỏ qua nếu body không phải JSON
      }
      throw new Error(`Gemini API lỗi: ${detail}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!text.trim()) throw new Error("Gemini API trả về nội dung rỗng.");
    return text.trim();
  }

  // OpenAI Chat Completions API (Multi-turn)
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.4,
      messages: [
        { role: "system", content: systemPrompt },
        ...turns.map((t) => ({ role: t.role, content: t.content })),
      ],
    }),
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson.error?.message) detail = errJson.error.message;
    } catch {
      // Bỏ qua
    }
    throw new Error(`OpenAI API lỗi: ${detail}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new Error("OpenAI API trả về nội dung rỗng.");
  return text.trim();
}

/**
 * Gom ngữ cảnh kinh doanh sống (Live Context) của G77 Gạo Sát Dối
 * để AI hiểu chính xác tình hình tài chính, kho gạo, bao bì, đơn hàng, công nợ & nhân sự.
 */
async function buildLiveBusinessContext(): Promise<Record<string, unknown>> {
  const [
    overview,
    monthReport,
    batches,
    bags,
    skus,
    packLogs,
    customers,
    orders,
    advances,
    pendingInboxCount,
  ] = await Promise.all([
    dashboardService.getOverviewSummary(),
    analyticsService.getReport(resolveDateRange("month")),
    inventoryService.listRiceBatches(),
    inventoryService.listPackagingInventory(),
    inventoryService.listProductSkus(),
    packagingService.listPackagingLogs(),
    orderService.listCustomers(),
    orderService.listOrders(),
    financeService.getStaffAdvanceSummaries(),
    inboxService.getPendingCount(),
  ]);

  const totalInputKg = packLogs.reduce((s, l) => s + l.input_weight_kg, 0);
  const totalLossKg = packLogs.reduce((s, l) => s + l.loss_weight_kg, 0);

  return {
    ngay_hom_nay: todayLocalYmd(),
    ky_bao_cao: monthReport.range.label,
    quy_tien: {
      tong_quy_vnd: overview.totalAccountBalance,
      tai_khoan: overview.accounts.map((a) => ({
        ten: a.name,
        loai: a.account_type,
        so_du_vnd: a.current_balance,
      })),
    },
    tai_chinh_thang_nay: {
      doanh_thu_ghi_nhan_vnd: monthReport.kpis.recognizedRevenue,
      tien_thuc_thu_vnd: monthReport.kpis.cashCollected,
      tien_thuc_chi_vnd: monthReport.kpis.cashDisbursed,
      gia_von_cogs_vnd: monthReport.kpis.cogs,
      loi_nhuan_gop_vnd: monthReport.kpis.grossProfit,
      bien_loi_nhuan_gop_phan_tram: monthReport.kpis.grossMarginPercent,
      dong_tien_rong_vnd: monthReport.kpis.netCashFlow,
      cong_no_phai_thu_tong_vnd: overview.totalReceivables,
      chuyen_khoan_noi_bo_vnd: overview.internalTransferTotal,
    },
    tam_ung_nhan_vien: advances.map((a) => ({
      nhan_vien: a.related_person,
      shop_dang_no_nv_vnd: a.shop_owes_staff,
      nv_dang_giu_cua_shop_vnd: a.staff_owes_shop,
      con_phai_quyet_toan_vnd: a.outstanding,
    })),
    kho_gao_xa: {
      tong_con_lai_kg: overview.rawRiceRemainingKg,
      cac_lo: batches.slice(0, 10).map((b) => ({
        ma_lo: b.batch_code,
        giong_gao: b.rice_type,
        nha_cung_cap: b.supplier,
        con_lai_kg: b.remaining_weight_kg,
        ban_dau_kg: b.initial_weight_kg,
        gia_von_vnd_kg: b.cost_per_kg,
        trang_thai_tt_ncc: b.payment_status,
      })),
    },
    vat_tu_tui_pape: bags.map((p) => ({
      ma: p.sku_code,
      quy_cach_kg: p.size_kg,
      ton_tui: p.quantity_on_hand,
      nguong_canh_bao: p.min_threshold,
      don_gia_vnd: p.unit_cost,
      sap_het: p.quantity_on_hand < p.min_threshold,
    })),
    thanh_pham_sku: skus.map((s) => ({
      ma_sku: s.sku_code,
      ten: s.name,
      quy_cach_kg: s.weight_kg,
      ton_tui: s.stock_quantity,
      gia_le_vnd: s.retail_price,
      gia_si_vnd: s.wholesale_price,
      sap_het: s.stock_quantity < s.min_threshold,
    })),
    dong_goi_hao_hut: {
      tong_hao_hut_kg: totalLossKg,
      ty_le_hao_hut_phan_tram:
        totalInputKg > 0 ? Number(((totalLossKg / totalInputKg) * 100).toFixed(2)) : 0,
      so_me_dong_goi: packLogs.length,
    },
    hieu_qua_ban_hang_sku: monthReport.skuPerformance.map((s) => ({
      ma_sku: s.skuCode,
      sl_ban_tui: s.quantitySold,
      doanh_thu_vnd: s.revenue,
      gia_von_1_tui_vnd: s.unitCost.totalUnitCost,
      lai_gop_vnd: s.grossProfit,
      bien_ln_phan_tram: s.marginPercent,
    })),
    khach_hang_con_no: customers
      .filter((c) => c.receivable_balance > 0)
      .map((c) => ({
        ten: c.name,
        nhom: c.customer_type === "wholesale" ? "Đại lý sỉ" : "Khách lẻ",
        sdt: c.phone,
        cong_no_vnd: c.receivable_balance,
      })),
    don_hang_gan_day: orders.slice(0, 6).map((o) => ({
      ma_don: o.order_code,
      khach: o.customer_name,
      ngay: o.order_date,
      tong_vnd: o.total_amount,
      da_thu_vnd: o.paid_amount,
      con_no_vnd: o.debt_amount,
      trang_thai_tt: o.payment_status,
      giao_hang: o.delivery_status,
    })),
    hop_thu_tu_xa_cho_duyet: pendingInboxCount,
  };
}

function buildG77AssistantSystemPrompt(context: Record<string, unknown>): string {
  return [
    "Bạn là Trợ lý Điều hành & Tài chính riêng của doanh nghiệp G77 Business (chuyên kinh doanh Gạo Sát Dối — đóng túi hút chân không PA/PE 1kg, 2kg, 5kg bán lẻ và giao đại lý sỉ).",
    "Phong cách giao tiếp:",
    "- Nói chuyện tự nhiên, thông minh, lịch sự và thực tế như một trợ lý điều hành am hiểu ngành gạo sát dối của chủ xưởng.",
    "- Trả lời súc tích, rõ ràng, định dạng số tiền VNĐ có dấu chấm phân cách (VD: 1.950.000đ) và đơn vị kg / túi rõ ràng.",
    "- Có thể phân tích lãi lỗ, cảnh báo tồn kho, tư vấn định giá bán lẻ/sỉ, đề xuất kế hoạch nhập gạo/túi PA/PE, hoặc soạn tin nhắn nhắc công nợ/chăm sóc khách hàng theo yêu cầu.",
    "Nguyên tắc kế toán & bảo mật bắt buộc của G77:",
    "1. Tách bạch rõ: Doanh thu ghi nhận ≠ Tiền thực thu; Nhập hàng ghi nợ NCC ≠ Thực chi; Chuyển khoản nội bộ không tính thu/chi; Nhân viên tạm ứng ≠ Hoàn ứng.",
    "2. CHỈ sử dụng đúng số liệu thật từ DỮ LIỆU SỐNG bên dưới — tuyệt đối không bịa đặt số liệu. Nếu sổ đang trống (0đ / 0 lô), hãy nói rõ sổ chưa có dữ liệu đó.",
    "3. Tuyệt đối KHÔNG khẳng định bạn đã tự ghi sổ, xóa giao dịch hay sửa số dư. Nếu chủ xưởng muốn ghi giao dịch mới, hãy gợi ý chuyển sang tab 'Nhập nhanh bản nháp' để tạo bản nháp chờ Admin xác nhận.",
    "",
    "=== DỮ LIỆU SỐNG HIỆN TẠI CỦA G77 BUSINESS (JSON) ===",
    JSON.stringify(context),
  ].join("\n");
}

async function callLlmText(
  config: AiConfig,
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  return callLlmChat(config, systemPrompt, [{ role: "user", content: userPrompt }]);
}

/**
 * G77 AI Service — CHỈ ĐỀ XUẤT BẢN NHÁP & TÓM TẮT.
 * Tuyệt đối KHÔNG ghi sổ, KHÔNG sửa số dư, KHÔNG xóa giao dịch.
 */
export const aiService = {
  async parseNaturalEntryToDraft(
    inputText: string
  ): Promise<AiTransactionDraft> {
    const cleaned = inputText.trim();
    if (!cleaned) {
      throw new Error("Vui lòng nhập nội dung giao dịch cần phân tích.");
    }

    const config = getAiConfig();
    const todayYmd = todayLocalYmd();

    if (!config.enabled) {
      throw new Error(
        "Tính năng G77 AI đang tắt. Hãy bật lại trong tab 'Cài đặt AI'."
      );
    }

    // Nếu chưa có API Key hoặc đang Offline -> dùng bộ phân tích cục bộ an toàn
    if (!config.apiKey || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const localDraft = parseVietnameseHeuristic(cleaned, todayYmd);
      localDraft.warning = !config.apiKey
        ? "Đang dùng bộ phân tích cục bộ (chưa nhập API Key). Kiểm tra kỹ bản nháp trước khi bấm 'Xác nhận & Ghi sổ'."
        : "Máy đang Offline — đã chuyển sang bộ phân tích cục bộ để không gián đoạn công việc.";
      return localDraft;
    }

    const systemPrompt = [
      "Bạn là trợ lý kế toán G77 Business (Gạo Sát Dối).",
      "Phân tích câu tiếng Việt thành ĐÚNG 1 JSON hợp lệ (không thêm giải thích ngoài JSON).",
      "Schema bắt buộc:",
      '{ "type": "income"|"expense"|"transfer"|"advance"|"reimbursement", "amount": number, "category": string, "related_person": string|null, "tx_date": "YYYY-MM-DD", "note": string }',
      `Ngày mặc định nếu không nêu rõ: ${todayYmd}.`,
      "Quy tắc G77: nhân viên ứng trước/chi hộ -> type='advance' và điền tên vào related_person; hoàn ứng -> type='reimbursement'.",
    ].join("\n");

    try {
      const raw = await callLlmText(config, systemPrompt, cleaned);
      const parsed = safeParseAiDraftJson(raw, config.provider, todayYmd);
      if (parsed) {
        return parsed;
      }

      // Fallback an toàn khi AI trả JSON không hợp lệ
      const fallback = parseVietnameseHeuristic(cleaned, todayYmd);
      fallback.warning =
        "AI trả về định dạng JSON chưa chuẩn — hệ thống đã tự động fallback sang bộ phân tích cục bộ an toàn.";
      return fallback;
    } catch (err) {
      const fallback = parseVietnameseHeuristic(cleaned, todayYmd);
      fallback.warning = `Không kết nối được ${config.provider.toUpperCase()} (${getErrorMessage(err)}) — đã tạo bản nháp bằng bộ phân tích cục bộ.`;
      return fallback;
    }
  },

  async generateBusinessSummary(
    period: "week" | "month"
  ): Promise<AiSummaryReport> {
    const range = resolveDateRange(period);
    const [report, overview, packLogs] = await Promise.all([
      analyticsService.getReport(range),
      dashboardService.getOverviewSummary(),
      packagingService.listPackagingLogs(),
    ]);

    const periodLogs = packLogs.filter(
      (l) => l.packed_date >= range.fromDate && l.packed_date <= range.toDate
    );
    const totalInputKg = periodLogs.reduce((s, l) => s + l.input_weight_kg, 0);
    const totalLossKg = periodLogs.reduce((s, l) => s + l.loss_weight_kg, 0);
    const lossRatePercent =
      totalInputKg > 0 ? Number(((totalLossKg / totalInputKg) * 100).toFixed(2)) : 0;

    const topSku = report.skuPerformance[0];
    const topSkuLabel = topSku
      ? `${topSku.skuCode} (${topSku.quantitySold} túi • ${topSku.revenueSharePercent}% DT)`
      : "Chưa phát sinh đơn";

    const estimatedNetProfit =
      report.kpis.grossProfit - report.kpis.operatingExpense;

    const lowStockAlerts: string[] = [];
    for (const bag of overview.lowStockPackaging) {
      lowStockAlerts.push(
        `Túi bao bì ${bag.sku_code} (${bag.size_kg}kg) chỉ còn ${bag.quantity_on_hand} túi (dưới ngưỡng ${bag.min_threshold} túi).`
      );
    }
    for (const sku of overview.lowStockSkus) {
      lowStockAlerts.push(
        `Thành phẩm ${sku.sku_code} chỉ còn ${sku.stock_quantity} túi (dưới ngưỡng ${sku.min_threshold} túi).`
      );
    }
    for (const batch of overview.riceBatches) {
      if (
        batch.initial_weight_kg > 0 &&
        batch.remaining_weight_kg / batch.initial_weight_kg < 0.25
      ) {
        lowStockAlerts.push(
          `Lô gạo xá ${batch.batch_code} (${batch.rice_type}) chỉ còn ${batch.remaining_weight_kg} kg (< 25% ban đầu).`
        );
      }
    }

    const defaultBullets = [
      `Doanh thu ghi nhận đạt ${report.kpis.recognizedRevenue.toLocaleString("vi-VN")}đ trên ${report.kpis.ordersCount} đơn hàng; tiền thực thu ${report.kpis.cashCollected.toLocaleString("vi-VN")}đ (công nợ phát sinh ${report.kpis.totalReceivablesInPeriod.toLocaleString("vi-VN")}đ).`,
      `Lợi nhuận gộp đạt ${report.kpis.grossProfit.toLocaleString("vi-VN")}đ (biên ${report.kpis.grossMarginPercent}%), lãi ròng ước tính sau chi phí vận hành: ${estimatedNetProfit.toLocaleString("vi-VN")}đ.`,
      `Hao hụt đóng gói trong kỳ: ${totalLossKg} kg (tỷ lệ ${lossRatePercent}% trên ${totalInputKg} kg gạo xuất đóng túi).`,
      `Sản phẩm bán chạy nhất: ${topSkuLabel}.`,
    ];

    const config = getAiConfig();
    if (
      config.enabled &&
      config.apiKey &&
      (typeof navigator === "undefined" || navigator.onLine)
    ) {
      try {
        const prompt = [
          `Hãy viết nhận xét ngắn gọn (3-4 gạch đầu dòng tiếng Việt) cho chủ xưởng G77 Gạo Sát Dối kỳ ${range.label} dựa trên số liệu thật sau:`,
          JSON.stringify({
            recognizedRevenue: report.kpis.recognizedRevenue,
            cashCollected: report.kpis.cashCollected,
            grossProfit: report.kpis.grossProfit,
            grossMarginPercent: report.kpis.grossMarginPercent,
            estimatedNetProfit,
            lossWeightKg: totalLossKg,
            lossRatePercent,
            topSkuLabel,
            lowStockAlerts,
          }),
        ].join("\n");

        const aiText = await callLlmText(
          config,
          "Bạn là cố vấn tài chính G77 Gạo Sát Dối. Chỉ tóm tắt số liệu được cung cấp, không bịa số.",
          prompt
        );

        const aiBullets = aiText
          .split("\n")
          .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
          .filter(Boolean)
          .slice(0, 5);

        if (aiBullets.length > 0) {
          return {
            period,
            periodLabel: range.label,
            generatedBy: config.provider,
            headline: `Tóm tắt kinh doanh G77 — ${range.label}`,
            bulletPoints: aiBullets,
            lowStockAlerts,
            metrics: {
              recognizedRevenue: report.kpis.recognizedRevenue,
              grossProfit: report.kpis.grossProfit,
              estimatedNetProfit,
              lossWeightKg: totalLossKg,
              lossRatePercent,
              topSkuLabel,
            },
          };
        }
      } catch (err) {
        return {
          period,
          periodLabel: range.label,
          generatedBy: "local-engine",
          headline: `Tóm tắt kinh doanh G77 — ${range.label}`,
          bulletPoints: defaultBullets,
          lowStockAlerts,
          metrics: {
            recognizedRevenue: report.kpis.recognizedRevenue,
            grossProfit: report.kpis.grossProfit,
            estimatedNetProfit,
            lossWeightKg: totalLossKg,
            lossRatePercent,
            topSkuLabel,
          },
          warning: `Không gọi được ${config.provider.toUpperCase()} (${getErrorMessage(err)}) — hiển thị bản tổng hợp cục bộ chính xác từ sổ gốc.`,
        };
      }
    }

    return {
      period,
      periodLabel: range.label,
      generatedBy: "local-engine",
      headline: `Tóm tắt kinh doanh G77 — ${range.label}`,
      bulletPoints: defaultBullets,
      lowStockAlerts,
      metrics: {
        recognizedRevenue: report.kpis.recognizedRevenue,
        grossProfit: report.kpis.grossProfit,
        estimatedNetProfit,
        lossWeightKg: totalLossKg,
        lossRatePercent,
        topSkuLabel,
      },
    };
  },

  /**
   * Hội thoại nhiều lượt (Multi-turn) có đầy đủ ngữ cảnh sống của doanh nghiệp gạo G77.
   * Khi đã gắn Gemini / OpenAI API Key -> AI trò chuyện tự nhiên như trợ lý thực thụ.
   * Khi chưa gắn API Key hoặc mất mạng -> fallback trả lời nhanh từ dữ liệu cục bộ.
   */
  async chatWithAssistant(
    history: AiChatTurn[],
    period: "week" | "month" = "month"
  ): Promise<{
    answer: string;
    source: "gemini" | "openai" | "local-engine";
    warning?: string;
  }> {
    const cleanTurns = history
      .map((t) => ({ role: t.role, content: t.content.trim() }))
      .filter((t) => t.content.length > 0)
      .slice(-10);

    const lastUserMsg =
      [...cleanTurns].reverse().find((t) => t.role === "user")?.content ?? "";
    if (!lastUserMsg) {
      throw new Error("Vui lòng nhập nội dung câu hỏi.");
    }

    const config = getAiConfig();
    if (!config.enabled) {
      throw new Error(
        "Tính năng G77 AI đang tắt. Hãy bật lại trong Cài đặt AI (API Key)."
      );
    }

    if (
      config.apiKey &&
      (typeof navigator === "undefined" || navigator.onLine)
    ) {
      try {
        const liveContext = await buildLiveBusinessContext();
        const systemPrompt = buildG77AssistantSystemPrompt(liveContext);
        const answer = await callLlmChat(config, systemPrompt, cleanTurns);
        return { answer, source: config.provider };
      } catch (err) {
        const fallback = await this.askBusinessQuestionFallback(
          lastUserMsg,
          period
        );
        return {
          answer: fallback,
          source: "local-engine",
          warning: `Không gọi được ${config.provider.toUpperCase()} (${getErrorMessage(err)}) — tạm trả lời từ dữ liệu cục bộ.`,
        };
      }
    }

    const fallback = await this.askBusinessQuestionFallback(lastUserMsg, period);
    return {
      answer: fallback,
      source: "local-engine",
      warning: !config.apiKey
        ? "Chưa gắn API Key (Gemini/OpenAI) nên đang dùng chế độ trả lời nhanh cục bộ. Hãy nhập API Key ở mục Cài đặt AI để trò chuyện tự nhiên đầy đủ ngữ cảnh."
        : "Máy đang ngoại tuyến — đang trả lời từ dữ liệu cục bộ.",
    };
  },

  async askBusinessQuestion(
    question: string,
    period: "week" | "month"
  ): Promise<{
    answer: string;
    source: "gemini" | "openai" | "local-engine";
    warning?: string;
  }> {
    return this.chatWithAssistant(
      [{ role: "user", content: question }],
      period
    );
  },

  async askBusinessQuestionFallback(
    question: string,
    period: "week" | "month"
  ): Promise<string> {
    const summary = await this.generateBusinessSummary(period);
    const lower = question.toLowerCase();

    if (
      lower.includes("tồn") ||
      lower.includes("túi") ||
      lower.includes("bao bì") ||
      lower.includes("hết")
    ) {
      return summary.lowStockAlerts.length > 0
        ? `Cảnh báo tồn kho hiện tại:\n- ${summary.lowStockAlerts.join("\n- ")}`
        : "Tồn kho gạo xá, túi PA/PE và thành phẩm hiện đều đang trên ngưỡng an toàn.";
    }

    if (lower.includes("hao hụt") || lower.includes("đóng gói")) {
      return `Trong ${summary.periodLabel}, tổng hao hụt đóng gói là ${summary.metrics.lossWeightKg} kg (tỷ lệ ${summary.metrics.lossRatePercent}%).`;
    }

    return `${summary.headline}:\n- ${summary.bulletPoints.join("\n- ")}`;
  },
};
