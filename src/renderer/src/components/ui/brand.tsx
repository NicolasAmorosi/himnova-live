import aliveMark from "@renderer/assets/alive-mark.svg";
import { cn } from "@renderer/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return <img alt="" className={cn("size-5 shrink-0 select-none", className)} draggable={false} src={aliveMark} />;
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-[0.3em] font-semibold leading-none tracking-tight text-foreground", className)}>
      <BrandMark className="size-[1em]" />
      <span>ALIVE Presenter</span>
    </div>
  );
}
