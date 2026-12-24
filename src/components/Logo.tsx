import Image from "next/image";

/** Özgün logonun geyik bölümü: küçük boyutta yazılı hali okunmuyordu; ad yanına metin olarak yazılır. */
const MARK = "/logo-deer.png";

export function LogoMark({ className = "w-12 h-12" }: { className?: string }) {
  return (
    <Image
      src={MARK}
      alt="ABYS"
      width={360}
      height={335}
      className={`object-contain dark:invert ${className}`}
      priority
    />
  );
}

export function LogoBox({
  subLabel,
  large = false,
}: {
  subLabel?: string;
  large?: boolean;
}) {
  return (
    <div className="flex flex-col items-center justify-center border border-abys-ink/15 bg-white/70 rounded-lg px-3 py-2">
      <LogoMark className={large ? "w-40 h-28" : "w-20 h-12"} />
      {subLabel && (
        <span className="mt-1 text-[9px] font-sans font-semibold text-abys-muted leading-tight">
          {subLabel}
        </span>
      )}
    </div>
  );
}
