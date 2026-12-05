import type { Member } from "../types";
import { STATUS_COLOR } from "../utils/format";
import { useSettings } from "../settings";

export default function Avatar({
  member,
  size = 32,
  showStatus = false,
  speaking = false,
}: {
  member: Member;
  size?: number;
  showStatus?: boolean;
  speaking?: boolean;
}) {
  const settingsPhoto = useSettings((s) => (member.id === "me" ? s.avatar : null));
  const photo = member.avatar ?? settingsPhoto;
  const initial = member.name.trim().charAt(0).toUpperCase() || "?";
  const dot = Math.max(10, Math.round(size * 0.3));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div
        className={`flex h-full w-full select-none items-center justify-center overflow-hidden rounded-full font-display font-bold text-white transition-all duration-150 ${
          speaking
            ? "scale-105 ring-[3px] ring-online shadow-[0_0_12px_rgba(35,165,90,0.75)]"
            : ""
        }`}
        style={{ backgroundColor: member.color, fontSize: Math.round(size * 0.42) }}
      >
        {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : initial}
      </div>
      {showStatus && (
        <span
          className={`absolute rounded-full border-2 border-side ${STATUS_COLOR[member.status]}`}
          style={{ width: dot, height: dot, right: -2, bottom: -2 }}
        />
      )}
    </div>
  );
}
