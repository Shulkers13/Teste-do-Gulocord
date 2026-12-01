import { Bird } from "lucide-react";

export default function Logo() {
  return (
    <div className="flex select-none items-center gap-1.5">
      <Bird size={26} strokeWidth={2.5} className="text-brand" />
      <span className="bg-gradient-to-r from-[#c9a3ff] to-brand bg-clip-text font-display text-[22px] font-black tracking-tight text-transparent">
        GULOCORD
      </span>
    </div>
  );
}
