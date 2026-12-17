// Local shadcn/ui Button pattern using Radix Slot and class-variance-authority.
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
const variants = cva(
  "inline-flex items-center justify-center gap-2 text-sm font-medium transition-colors disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-background",
        outline: "bg-transparent text-foreground",
      },
    },
    defaultVariants: { variant: "outline" },
  },
);
export function Button({
  asChild = false,
  variant = "outline",
  className,
  ...props
}: React.ComponentProps<"button"> & {
  asChild?: boolean;
  variant?: "default" | "outline";
}) {
  const C = asChild ? Slot : "button";
  return (
    <C className={twMerge(clsx(variants({ variant }), className))} {...props} />
  );
}
