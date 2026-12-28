import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  matchVietnameseQuery,
  normalizeVietnameseText,
  stripVietnameseDiacritics,
} from "../src/lib/vietnamese.ts";
import {
  buildNoteSuggestionIndex,
  queryNoteSuggestions,
  type AutocompleteTransactionRecord,
} from "../src/lib/smartAutocomplete.ts";

const SAMPLE_TXS: AutocompleteTransactionRecord[] = [
  {
    id: "1",
    type: "expense",
    category_id: "cat-ship",
    category: "Cước vận chuyển",
    note: "Ship nhập gạo đợt 1",
    tx_date: "2026-12-26",
    created_at: "2026-12-26T08:00:00Z",
    is_confirmed: 1,
  },
  {
    id: "2",
    type: "expense",
    category_id: "cat-ship",
    category: "Cước vận chuyển",
    note: "Ship nhập gạo đợt 1",
    tx_date: "2026-12-27",
    created_at: "2026-12-27T08:00:00Z",
    is_confirmed: 1,
  },
  {
    id: "3",
    type: "expense",
    category_id: "cat-bag",
    category: "Bao bì PA/PE",
    note: "Ship túi hút chân không 5kg",
    tx_date: "2026-12-27",
    created_at: "2026-12-27T09:00:00Z",
    is_confirmed: 1,
  },
  {
    id: "4",
    type: "expense",
    category_id: "cat-ship",
    category: "Cước vận chuyển",
    note: "Đổ xăng xe giao hàng",
    tx_date: "2026-12-20",
    created_at: "2026-12-20T09:00:00Z",
    is_confirmed: 1,
  },
  {
    id: "5",
    type: "expense",
    category_id: "cat-ship",
    category: "Cước vận chuyển",
    note: "Giao dịch chưa xác nhận",
    tx_date: "2026-12-28",
    created_at: "2026-12-28T09:00:00Z",
    is_confirmed: 0,
  },
];

describe("Vietnamese Unicode Normalization", () => {
  it("normalizes whitespace and Unicode NFC", () => {
    assert.equal(normalizeVietnameseText("  Ship   nhập   gạo  "), "Ship nhập gạo");
  });

  it("strips all Vietnamese diacritics including đ/Đ", () => {
    assert.equal(stripVietnameseDiacritics("Đổ xăng xe đợt 1"), "do xang xe dot 1");
    assert.equal(stripVietnameseDiacritics("GẠO SÁT DỐI ĐẶC SẢN"), "gao sat doi dac san");
  });

  it("matches case-insensitive, diacritic-insensitive and multi-token queries", () => {
    assert.equal(matchVietnameseQuery("Đổ xăng xe giao hàng", "do xang"), "prefix");
    assert.equal(matchVietnameseQuery("Đổ xăng xe giao hàng", "đổ xăng"), "prefix");
    assert.equal(matchVietnameseQuery("Ship nhập gạo đợt 1", "ship dot 1"), "substring");
    assert.equal(matchVietnameseQuery("Đổ xăng xe giao hàng", "đồ ăn"), null);
  });
});

describe("Smart Note Autocomplete", () => {
  it("returns empty list when query is empty or whitespace", () => {
    const idx = buildNoteSuggestionIndex(SAMPLE_TXS, { currentCategoryId: "cat-ship" });
    assert.deepEqual(queryNoteSuggestions(idx, ""), []);
    assert.deepEqual(queryNoteSuggestions(idx, "   "), []);
  });

  it("ignores unconfirmed transactions and deduplicates normalized notes", () => {
    const idx = buildNoteSuggestionIndex(SAMPLE_TXS, { currentCategoryId: "cat-ship" });
    const unconfirmedRes = queryNoteSuggestions(idx, "chua xac nhan");
    assert.equal(unconfirmedRes.length, 0);

    const shipRes = queryNoteSuggestions(idx, "ship nhap gao");
    assert.equal(shipRes.length, 1);
    assert.equal(shipRes[0].frequency, 2);
    assert.equal(shipRes[0].text, "Ship nhập gạo đợt 1");
  });

  it("prioritizes suggestions matching the currently selected category", () => {
    const refDate = new Date("2026-12-28T12:00:00Z");

    const idxBag = buildNoteSuggestionIndex(SAMPLE_TXS, {
      currentType: "expense",
      currentCategoryId: "cat-bag",
    });
    const bagSuggestions = queryNoteSuggestions(idxBag, "ship", 7, refDate);
    assert.equal(bagSuggestions[0].text, "Ship túi hút chân không 5kg");

    const idxShip = buildNoteSuggestionIndex(SAMPLE_TXS, {
      currentType: "expense",
      currentCategoryId: "cat-ship",
    });
    const shipSuggestions = queryNoteSuggestions(idxShip, "ship", 7, refDate);
    assert.equal(shipSuggestions[0].text, "Ship nhập gạo đợt 1");
  });

  it("supports searching đ/Đ without diacritics", () => {
    const idx = buildNoteSuggestionIndex(SAMPLE_TXS, { currentCategoryId: "cat-ship" });
    const res = queryNoteSuggestions(idx, "do xang");
    assert.equal(res.length, 1);
    assert.equal(res[0].text, "Đổ xăng xe giao hàng");
  });

  it("never exposes amount property on suggestion items", () => {
    const idx = buildNoteSuggestionIndex(SAMPLE_TXS);
    const res = queryNoteSuggestions(idx, "ship");
    assert.ok(res.length > 0);
    assert.equal("amount" in res[0], false);
  });
});
