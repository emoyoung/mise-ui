import type { ReactNode } from "react";
import type { View } from "../appTypes";

/**
 * 侧栏导航图标（16px 线稿，24 网格）。
 *
 * 只服务于导航：几何比品牌图标更简单，笔画统一 1.8，末端圆角，
 * 保证同一列图标的光学重量一致。颜色一律 `currentColor`，
 * 由 `.nav-item` / `.nav-item.active` 决定，组件里不写颜色。
 *
 * 不用第三方图标库：整套只有 8 个图标，多一个依赖不值得；
 * 品牌图标另在 `features/tools/toolIcons.ts`（simple-icons，实心路径），两者不要混用。
 */
export type NavIconName = View | "guide";

const ICONS: Record<NavIconName, ReactNode> = {
  // 概览：四块面板，左上为大块
  overview: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.6" />
      <rect x="13.5" y="3" width="7.5" height="4.5" rx="1.6" />
      <rect x="13.5" y="10.5" width="7.5" height="10.5" rx="1.6" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6" />
    </>
  ),
  // 安装：向下落进托盘
  tools: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </>
  ),
  // 已安装：包裹箱
  installed: (
    <>
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </>
  ),
  // 组合模板：三层堆叠
  presets: (
    <>
      <path d="m12 3 9 4.5-9 4.5-9-4.5z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </>
  ),
  // 项目：文件夹
  project: (
    <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
  ),
  // 诊断：脉搏
  diagnostics: <path d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  // 设置：三条滑杆，比齿轮在小尺寸下更清楚
  settings: (
    <>
      <path d="M4 6h8" />
      <path d="M16 6h4" />
      <circle cx="14" cy="6" r="2" />
      <path d="M4 12h4" />
      <path d="M12 12h8" />
      <circle cx="10" cy="12" r="2" />
      <path d="M4 18h8" />
      <path d="M16 18h4" />
      <circle cx="14" cy="18" r="2" />
    </>
  ),
  // 引导：指南针
  guide: (
    <>
      <circle cx="12" cy="12" r="9.2" />
      <path d="m16.2 7.8-2.4 5.9-6 2.4 2.4-5.9z" />
    </>
  )
};

export function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg
      className="nav-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  );
}
