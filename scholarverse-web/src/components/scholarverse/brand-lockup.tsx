import Image from "next/image";

import { cn } from "@/lib/utils";

type BrandLockupProps = {
  className?: string;
  imageClassName?: string;
  priority?: boolean;
  variant?: "auth" | "header" | "sidebar";
};

function BrandMark({ className }: { className?: string }) {
  return (
    <Image
      src="/branding/scholarverse-logo-bg.png"
      alt=""
      aria-hidden
      width={240}
      height={240}
      priority
      className={cn("h-auto w-full", className)}
    />
  );
}

const markSizes: Record<NonNullable<BrandLockupProps["variant"]>, string> = {
  auth: "w-[2.6rem] sm:w-[2.8rem]",
  header: "w-[2rem] sm:w-[2.15rem]",
  sidebar: "w-[1.95rem] sm:w-[2.1rem]",
};

const textStyles: Record<NonNullable<BrandLockupProps["variant"]>, string> = {
  auth: "text-[1.5rem] sm:text-[1.72rem]",
  header: "text-[0.98rem] sm:text-[1.05rem]",
  sidebar: "text-[0.92rem] sm:text-[0.98rem]",
};

const metaStyles: Record<NonNullable<BrandLockupProps["variant"]>, string> = {
  auth: "text-[0.6rem] tracking-[0.28em]",
  header: "text-[0.52rem] tracking-[0.24em]",
  sidebar: "text-[0.45rem] tracking-[0.2em]",
};

const gapStyles: Record<NonNullable<BrandLockupProps["variant"]>, string> = {
  auth: "gap-3.5 sm:gap-4.5",
  header: "gap-3",
  sidebar: "gap-3",
};

export function BrandLockup({
  className,
  imageClassName,
  priority = false,
  variant = "header",
}: BrandLockupProps) {
  void priority;

  return (
    <div className={cn("flex items-center", gapStyles[variant], className)}>
      <div className="shrink-0">
        <BrandMark
          className={cn(
            "select-none drop-shadow-[0_10px_24px_rgba(47,197,241,0.12)]",
            markSizes[variant],
            imageClassName,
          )}
        />
      </div>
      <div
        className={cn(
          "min-w-0",
          variant === "sidebar" ? "max-w-[11.5rem]" : "",
        )}
      >
        <div
          className={cn(
            "font-[family:var(--font-heading)] leading-none tracking-[-0.02em] text-foreground",
            variant === "header" || variant === "sidebar"
              ? "truncate"
              : "text-balance",
            textStyles[variant],
          )}
        >
          ScholarVerse
        </div>
        <div
          className={cn(
            "mt-1 font-medium uppercase text-cyan-300/88",
            variant === "header" || variant === "sidebar"
              ? "truncate"
              : "text-balance",
            metaStyles[variant],
          )}
        >
          Scholarly Intelligence
        </div>
      </div>
    </div>
  );
}
