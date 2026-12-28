import * as React from "react";
import { Input } from "@/components/ui/input";
import {
  formatVndInteger,
  normalizeMoneyEditingText,
  numberToVietnameseWords,
  parseSmartMoneyInput,
} from "@/lib/smartMoney";
import { cn } from "@/lib/utils";

export interface CurrencyInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange"
  > {
  /** Chuỗi chữ số thuần (VD: "40000") hoặc số (VD: 40000) */
  value: string | number;
  /** Trả về chuỗi chữ số nguyên VND thuần (VD: "40000") để tương thích Number(val) */
  onValueChange: (rawDigits: string) => void;
  /** Hiển thị số tiền bằng chữ tiếng Việt ngay bên dưới ô nhập */
  showWords?: boolean;
  /** Thông báo lỗi cú pháp (VD: đang gõ "1.5" chưa có "m" hoặc chuỗi không hợp lệ) */
  onParseErrorChange?: (error: string | null) => void;
}

function formatExternalValue(val: string | number): string {
  if (val === "" || val === null || val === undefined) return "";
  const digits = String(val).replace(/\D/g, "");
  if (!digits) return "";
  return formatVndInteger(Number(digits));
}

export const CurrencyInput = React.forwardRef<
  HTMLInputElement,
  CurrencyInputProps
>(
  (
    {
      value,
      onValueChange,
      showWords = false,
      onParseErrorChange,
      className,
      onBlur,
      onKeyDown,
      ...props
    },
    ref
  ) => {
    const [draftText, setDraftText] = React.useState<string>(() =>
      formatExternalValue(value)
    );
    const [inlineError, setInlineError] = React.useState<string | null>(null);
    const lastEmittedRef = React.useRef<string>(
      value === "" || value === null || value === undefined
        ? ""
        : String(value).replace(/\D/g, "")
    );

    // Đồng bộ khi state cha thay đổi từ bên ngoài (reset "", preset 39k, bấm Trả tiền...)
    React.useEffect(() => {
      const normalizedProp =
        value === "" || value === null || value === undefined
          ? ""
          : String(value).replace(/\D/g, "");
      if (normalizedProp !== lastEmittedRef.current) {
        lastEmittedRef.current = normalizedProp;
        setDraftText(formatExternalValue(normalizedProp));
        setInlineError(null);
        onParseErrorChange?.(null);
      }
    }, [value, onParseErrorChange]);

    const parsed = React.useMemo(
      () => parseSmartMoneyInput(draftText),
      [draftText]
    );

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = normalizeMoneyEditingText(draftText, e.target.value);

      if (!raw.trim()) {
        setDraftText("");
        setInlineError(null);
        lastEmittedRef.current = "";
        onValueChange("");
        onParseErrorChange?.(null);
        return;
      }

      const result = parseSmartMoneyInput(raw);

      // Nếu là số nguyên bình thường không chứa chữ cái viết tắt -> định dạng dấu chấm ngay lúc gõ
      if (result.isValid && !result.isShorthand && result.amount !== null) {
        const digits = String(result.amount);
        setDraftText(formatVndInteger(result.amount));
        setInlineError(null);
        lastEmittedRef.current = digits;
        onValueChange(digits);
        onParseErrorChange?.(null);
        return;
      }

      // Nếu là cú pháp viết tắt hợp lệ (40k, 1.5m) -> giữ nguyên text đang gõ, emit ngay số nguyên VND lên cha
      if (result.isValid && result.isShorthand && result.amount !== null) {
        const digits = String(result.amount);
        setDraftText(raw);
        setInlineError(null);
        lastEmittedRef.current = digits;
        onValueChange(digits);
        onParseErrorChange?.(null);
        return;
      }

      // Nếu đang gõ dở "1." hoặc "1.5" để chuẩn bị gõ "m"/"k" -> chưa báo lỗi đỏ gắt lúc đang gõ
      setDraftText(raw);
      lastEmittedRef.current = "";
      onValueChange("");
      if (result.isIncomplete) {
        setInlineError(null);
        onParseErrorChange?.(result.error);
      } else {
        setInlineError(result.error);
        onParseErrorChange?.(result.error);
      }
    };

    const commitShorthandFormat = () => {
      if (!draftText.trim()) return;
      const result = parseSmartMoneyInput(draftText);
      if (result.isValid && result.amount !== null) {
        const digits = String(result.amount);
        setDraftText(formatVndInteger(result.amount));
        setInlineError(null);
        lastEmittedRef.current = digits;
        onValueChange(digits);
        onParseErrorChange?.(null);
      } else if (result.error) {
        setInlineError(result.error);
        onParseErrorChange?.(result.error);
      }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      commitShorthandFormat();
      onBlur?.(e);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" || e.key === "Tab") {
        commitShorthandFormat();
      }
      onKeyDown?.(e);
    };

    const activeAmount = parsed.isValid && parsed.amount !== null ? parsed.amount : null;
    const wordsText =
      activeAmount !== null && activeAmount > 0
        ? numberToVietnameseWords(activeAmount)
        : null;

    return (
      <div className="space-y-1">
        <Input
          ref={ref}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={draftText}
          onChange={handleInputChange}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          aria-invalid={Boolean(inlineError)}
          className={cn(
            "tabular-nums",
            inlineError && "border-[#DC2626] focus-visible:ring-[#DC2626]/20",
            className
          )}
          {...props}
        />

        {inlineError && (
          <p className="text-[11px] font-medium text-[#DC2626]">{inlineError}</p>
        )}

        {!inlineError && showWords && wordsText && (
          <p className="text-[11px] leading-snug text-slate-500">
            {parsed.isShorthand && activeAmount !== null && (
              <span className="mr-1.5 font-semibold text-[#15803D] tabular-nums">
                = {formatVndInteger(activeAmount)} đ ·
              </span>
            )}
            <span>{wordsText}</span>
          </p>
        )}

        {!inlineError && !showWords && parsed.isShorthand && activeAmount !== null && (
          <p className="text-[11px] font-semibold text-[#15803D] tabular-nums">
            = {formatVndInteger(activeAmount)} đ
          </p>
        )}
      </div>
    );
  }
);

CurrencyInput.displayName = "CurrencyInput";
