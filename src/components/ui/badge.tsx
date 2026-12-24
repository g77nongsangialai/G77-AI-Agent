import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[#15803D] text-white",
        secondary: "border-[#E2E8F0] bg-slate-100 text-slate-700",
        pending: "border-amber-200 bg-amber-50 text-[#D97706]",
        pendingSolid: "border-transparent bg-[#D97706] text-white",
        danger: "border-red-200 bg-red-50 text-[#DC2626]",
        harvest: "border-amber-300/60 bg-amber-50 text-[#B45309]",
        outline: "border-[#E2E8F0] bg-white text-slate-700",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
