import * as React from "react";
import { cn } from "@/utils/cn";

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("text-sm font-medium text-slate-700 leading-none", className)}
      {...props}
    />
  );
}
