import gulocordLogo from "../assets/gulocord-logo.png";

type LogoProps = {
  className?: string;
};

export default function Logo({ className = "" }: LogoProps) {
  return (
    <img
      src={gulocordLogo}
      alt="GuloCord"
      draggable={false}
      className={`block h-auto w-full max-w-[224px] select-none object-contain ${className}`}
    />
  );
}
