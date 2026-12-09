import { toolIconPath, toolMonogram } from "../features/tools/toolIcons";

/**
 * 工具图标（M7-17）。
 *
 * 有收录就画单色 SVG，没有就用首字母标记——不编造图标。
 * 尺寸与底色走令牌，图标本身用 `currentColor`，因此明暗两套主题都不用额外处理。
 */
export function ToolIcon({ tool, size = 28 }: { tool: string; size?: number }) {
  const path = toolIconPath(tool);
  return (
    <span className="tool-icon" style={{ width: size, height: size }} aria-hidden="true">
      {path ? (
        <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58}>
          <path d={path} fill="currentColor" />
        </svg>
      ) : (
        <span className="tool-icon-text">{toolMonogram(tool)}</span>
      )}
    </span>
  );
}
