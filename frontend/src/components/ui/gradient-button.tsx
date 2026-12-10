import { type ButtonHTMLAttributes } from "react";

const cls =
  "gradient-btn inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2";

// Animated-gradient button. Pass className for a Link: <Link className={gradientButtonClass}>.
export const gradientButtonClass = cls;
export function GradientButton({ className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} className={`${cls} ${className}`} />;
}
