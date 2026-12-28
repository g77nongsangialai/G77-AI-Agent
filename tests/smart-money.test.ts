import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatVndInteger,
  normalizeMoneyEditingText,
  numberToVietnameseWords,
  parseSmartMoneyInput,
} from "../src/lib/smartMoney.ts";

describe("Smart Money Parser (Vietnamese Shorthand & Integer VND)", () => {
  it("parses plain integers and dot/comma formatted numbers", () => {
    assert.equal(parseSmartMoneyInput("40000").amount, 40000);
    assert.equal(parseSmartMoneyInput("40.000").amount, 40000);
    assert.equal(parseSmartMoneyInput("1.500.000").amount, 1500000);
    assert.equal(parseSmartMoneyInput("1,500,000").amount, 1500000);
    assert.equal(parseSmartMoneyInput("250.000đ").amount, 250000);
  });

  it("parses Vietnamese shorthand k, m, tr, b accurately without float drift", () => {
    assert.equal(parseSmartMoneyInput("40k").amount, 40000);
    assert.equal(parseSmartMoneyInput("40K").amount, 40000);
    assert.equal(parseSmartMoneyInput("1.5k").amount, 1500);
    assert.equal(parseSmartMoneyInput("1,5k").amount, 1500);
    assert.equal(parseSmartMoneyInput("1m").amount, 1000000);
    assert.equal(parseSmartMoneyInput("1.5m").amount, 1500000);
    assert.equal(parseSmartMoneyInput("1,5m").amount, 1500000);
    assert.equal(parseSmartMoneyInput("1.15m").amount, 1150000);
    assert.equal(parseSmartMoneyInput("2.35tr").amount, 2350000);
    assert.equal(parseSmartMoneyInput("0.5k").amount, 500);
    assert.equal(parseSmartMoneyInput("1.2b").amount, 1200000000);

    // Đảm bảo luôn là số nguyên an toàn
    const tricky = parseSmartMoneyInput("19.99m");
    assert.equal(tricky.amount, 19990000);
    assert.equal(Number.isSafeInteger(tricky.amount), true);
  });

  it("rejects negative, malformed, or overflow inputs cleanly", () => {
    assert.equal(parseSmartMoneyInput("-40000").isValid, false);
    assert.equal(parseSmartMoneyInput("40kk").isValid, false);
    assert.equal(parseSmartMoneyInput("abc").isValid, false);
    assert.equal(parseSmartMoneyInput("0k").isValid, false);
    assert.equal(parseSmartMoneyInput("10000b").isValid, false);
  });

  it("marks incomplete decimal shorthand while typing", () => {
    const typing = parseSmartMoneyInput("1.5");
    assert.equal(typing.isValid, false);
    assert.equal(typing.isIncomplete, true);
  });

  it("formats VND integer with dot thousand separators", () => {
    assert.equal(formatVndInteger(40000), "40.000");
    assert.equal(formatVndInteger(1500000), "1.500.000");
  });

  it("re-formats cleanly when backspacing digits from dot-formatted integers (200.000 -> 20.000)", () => {
    // 200.000 -> xóa 1 số 0 -> 200.00 -> phải thành 20.000
    const step1 = normalizeMoneyEditingText("200.000", "200.00");
    assert.equal(step1, "20000");
    const parsed1 = parseSmartMoneyInput(step1);
    assert.equal(parsed1.isValid, true);
    assert.equal(parsed1.amount, 20000);
    assert.equal(formatVndInteger(parsed1.amount!), "20.000");

    // 20.000 -> xóa 1 số 0 -> 20.00 -> phải thành 2.000
    const step2 = normalizeMoneyEditingText("20.000", "20.00");
    assert.equal(formatVndInteger(parseSmartMoneyInput(step2).amount!), "2.000");

    // 2.000 -> xóa 1 số 0 -> 2.00 -> phải thành 200
    const step3 = normalizeMoneyEditingText("2.000", "2.00");
    assert.equal(formatVndInteger(parseSmartMoneyInput(step3).amount!), "200");

    // 1.500.000 -> xóa 1 số 0 -> 1.500.00 -> phải thành 150.000
    const step4 = normalizeMoneyEditingText("1.500.000", "1.500.00");
    assert.equal(
      formatVndInteger(parseSmartMoneyInput(step4).amount!),
      "150.000"
    );

    // Không làm hỏng thao tác gõ dở thập phân 1.5m khi gõ mới hoặc xóa chữ 'm' từ '1.5m'
    assert.equal(normalizeMoneyEditingText("1", "1."), "1.");
    assert.equal(normalizeMoneyEditingText("1.", "1.5"), "1.5");
    assert.equal(normalizeMoneyEditingText("1.5m", "1.5"), "1.5");
  });
});

describe("Number to Vietnamese Words", () => {
  it("reads common amounts accurately", () => {
    assert.equal(numberToVietnameseWords(0), "Không đồng");
    assert.equal(numberToVietnameseWords(40000), "Bốn mươi nghìn đồng");
    assert.equal(numberToVietnameseWords(1000000), "Một triệu đồng");
    assert.equal(
      numberToVietnameseWords(1500000),
      "Một triệu năm trăm nghìn đồng"
    );
  });

  it("handles Vietnamese grammar rules (linh, mốt, lăm, không trăm)", () => {
    assert.equal(numberToVietnameseWords(15000), "Mười lăm nghìn đồng");
    assert.equal(numberToVietnameseWords(21000), "Hai mươi mốt nghìn đồng");
    assert.equal(numberToVietnameseWords(25000), "Hai mươi lăm nghìn đồng");
    assert.equal(
      numberToVietnameseWords(105000),
      "Một trăm linh năm nghìn đồng"
    );
    assert.equal(
      numberToVietnameseWords(1005000),
      "Một triệu không trăm linh năm nghìn đồng"
    );
    assert.equal(
      numberToVietnameseWords(1250500),
      "Một triệu hai trăm năm mươi nghìn năm trăm đồng"
    );
  });
});
