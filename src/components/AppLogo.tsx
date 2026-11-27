import { useId, type SVGProps } from "react";

/**
 * DeepUnpack 应用图标（纯矢量，与 app-icon.svg 同源）。
 * 任意 DPI 下保持锐利，不再缩放位图。
 */
export function AppLogo({ size = 22, ...props }: { size?: number } & SVGProps<SVGSVGElement>) {
  const uid = useId().replace(/:/g, "");
  const bg = `du-logo-bg-${uid}`;
  const rim = `du-logo-rim-${uid}`;
  return (
    <svg viewBox="64 64 896 896" width={size} height={size} aria-hidden="true" focusable="false" {...props}>
      <defs>
        <linearGradient id={bg} x1="0" y1="64" x2="0" y2="960" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3D95FF" />
          <stop offset="1" stopColor="#0063E0" />
        </linearGradient>
        <linearGradient id={rim} x1="0" y1="64" x2="0" y2="560" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="64" y="64" width="896" height="896" rx="208" fill={`url(#${bg})`} />
      <rect x="68" y="68" width="888" height="888" rx="204" fill="none" stroke={`url(#${rim})`} strokeWidth="8" />
      <path d="M512 166 L752 262 L512 358 L272 262 Z" fill="#FFFFFF" stroke="#FFFFFF" opacity="0.38" strokeWidth="24" strokeLinejoin="round" />
      <path d="M512 244 L752 340 L512 436 L272 340 Z" fill="#FFFFFF" stroke="#FFFFFF" opacity="0.66" strokeWidth="24" strokeLinejoin="round" />
      <path d="M512 322 L752 418 L512 514 L272 418 Z" fill="#FFFFFF" stroke="#FFFFFF" strokeWidth="24" strokeLinejoin="round" />
      <path d="M512 612 V770 M428 690 L512 774 L596 690" fill="none" stroke="#FFFFFF" strokeWidth="64" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M384 868 H640" fill="none" stroke="#FFFFFF" strokeWidth="48" strokeLinecap="round" />
    </svg>
  );
}