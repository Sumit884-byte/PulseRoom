import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/src/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default:
          "border-cyan-500/35 bg-cyan-500/12 text-cyan-200",
        emerald:
          "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
        amber:
          "border-amber-500/35 bg-amber-500/12 text-amber-300",
        rose:
          "border-rose-500/35 bg-rose-500/12 text-rose-300",
        secondary:
          "border-slate-700/60 bg-slate-800/70 text-slate-300",
        outline:
          "border-slate-700/60 text-slate-300",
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
