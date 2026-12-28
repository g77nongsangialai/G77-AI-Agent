import * as React from "react";
import { Clock, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  buildNoteSuggestionIndex,
  queryNoteSuggestions,
  type AutocompleteTransactionRecord,
  type NoteSuggestionItem,
} from "@/lib/smartAutocomplete";
import { formatDateVN } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface SmartNoteInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "type"
  > {
  value: string;
  onValueChange: (nextValue: string) => void;
  transactions: ReadonlyArray<AutocompleteTransactionRecord>;
  currentType?: string | null;
  currentCategoryId?: string | null;
  currentCategoryName?: string | null;
  maxSuggestions?: number;
  /** Báo cho form cha biết dropdown gợi ý có đang mở hay không */
  onOpenChange?: (open: boolean) => void;
}

export const SmartNoteInput = React.forwardRef<
  HTMLInputElement,
  SmartNoteInputProps
>(
  (
    {
      value,
      onValueChange,
      transactions,
      currentType,
      currentCategoryId,
      currentCategoryName,
      maxSuggestions = 7,
      onOpenChange,
      onKeyDown,
      onFocus,
      onBlur,
      className,
      ...props
    },
    forwardedRef
  ) => {
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const [focused, setFocused] = React.useState(false);
    const [dismissedQuery, setDismissedQuery] = React.useState<string | null>(
      null
    );
    const [activeIndex, setActiveIndex] = React.useState(-1);

    // Chỉ mục tính lại khi lịch sử giao dịch hoặc ngữ cảnh danh mục thay đổi
    const index = React.useMemo(
      () =>
        buildNoteSuggestionIndex(transactions, {
          currentType,
          currentCategoryId,
          currentCategoryName,
        }),
      [transactions, currentType, currentCategoryId, currentCategoryName]
    );

    const suggestions = React.useMemo(() => {
      if (!value.trim()) return [];
      return queryNoteSuggestions(index, value, maxSuggestions);
    }, [index, value, maxSuggestions]);

    const isOpen =
      focused &&
      value.trim().length > 0 &&
      dismissedQuery !== value &&
      suggestions.length > 0;

    React.useEffect(() => {
      onOpenChange?.(isOpen);
    }, [isOpen, onOpenChange]);

    // Reset highlight khi danh sách gợi ý thay đổi
    React.useEffect(() => {
      setActiveIndex(suggestions.length > 0 ? 0 : -1);
    }, [value, suggestions.length]);

    // Đóng khi click ra ngoài
    React.useEffect(() => {
      const handlePointerDown = (e: MouseEvent) => {
        if (
          containerRef.current &&
          !containerRef.current.contains(e.target as Node)
        ) {
          setFocused(false);
        }
      };
      document.addEventListener("mousedown", handlePointerDown);
      return () => document.removeEventListener("mousedown", handlePointerDown);
    }, []);

    const selectSuggestion = (item: NoteSuggestionItem) => {
      // Chỉ điền nội dung — tuyệt đối không sửa số tiền hay tự ghi sổ
      onValueChange(item.text);
      setDismissedQuery(item.text);
      setActiveIndex(-1);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (isOpen) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setActiveIndex((prev) =>
            prev < suggestions.length - 1 ? prev + 1 : 0
          );
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setActiveIndex((prev) =>
            prev > 0 ? prev - 1 : suggestions.length - 1
          );
          return;
        }
        if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
          if (activeIndex >= 0 && activeIndex < suggestions.length) {
            e.preventDefault();
            e.stopPropagation();
            selectSuggestion(suggestions[activeIndex]);
            return;
          }
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setDismissedQuery(value);
          setActiveIndex(-1);
          return;
        }
      }

      onKeyDown?.(e);
    };

    return (
      <div ref={containerRef} className={cn("relative w-full", className)}>
        <Input
          ref={forwardedRef}
          type="text"
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          value={value}
          onChange={(e) => {
            const next = e.target.value;
            setDismissedQuery(null);
            onValueChange(next);
          }}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            onBlur?.(e);
          }}
          onKeyDown={handleKeyDown}
          {...props}
        />

        {isOpen && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-lg border border-[#E2E8F0] bg-white shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                <Sparkles className="h-3 w-3 text-[#15803D]" />
                Gợi ý từ lịch sử giao dịch
              </span>
              <span className="hidden sm:inline text-[10px] text-slate-400">
                ↑↓ chọn · Enter điền · Esc đóng
              </span>
            </div>

            <ul className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {suggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li key={item.normalizedKey} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        // Ngăn blur trước khi chọn gợi ý
                        e.preventDefault();
                        selectSuggestion(item);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors",
                        isActive
                          ? "bg-[#15803D]/10 text-[#15803D]"
                          : "text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{item.text}</div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                          {item.lastCategory && (
                            <span className="truncate">{item.lastCategory}</span>
                          )}
                          {item.lastUsedDate && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
                              <Clock className="h-2.5 w-2.5" />
                              {formatDateVN(item.lastUsedDate)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums",
                          item.categoryFrequency > 0
                            ? "bg-emerald-50 text-[#15803D]"
                            : "bg-slate-100 text-slate-500"
                        )}
                      >
                        {item.frequency} lần
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    );
  }
);

SmartNoteInput.displayName = "SmartNoteInput";
