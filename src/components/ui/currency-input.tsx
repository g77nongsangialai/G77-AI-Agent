import * as React from "react";
import { Input } from "@/components/ui/input";
import { formatMoneyInput } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface CurrencyInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange"
  > {
  /** Chuỗi chữ số thuần (VD: "40000") hoặc số (VD: 40000) */
  value: string | number;
  /** Trả về chuỗi chữ số thuần (VD: "40000") để tương thích Number(val) */
  onValueChange: (rawDigits: string) => void;
}

export const CurrencyInput = React.forwardRef<
  HTMLInputElement,
  CurrencyInputProps
>(({ value, onValueChange, className, ...props }, ref) => {
  const formatted = formatMoneyInput(value);

  return (
    <Input
      ref={ref}
      type="text"
      inputMode="numeric"
      value={formatted}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "");
        onValueChange(digits);
      }}
      className={cn("tabular-nums", className)}
      {...props}
    />
  );
});

CurrencyInput.displayName = "CurrencyInput";
