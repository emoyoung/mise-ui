import { useEffect, useState } from "react";
import { listRegistry } from "../../api";

/**
 * 工具描述索引（M7-17）。
 *
 * 描述来自 `mise registry --json`（本机命令，不联网）。1084 条，一次读入后
 * 整个会话共用——切换页面不该重复 spawn mise。失败时返回空表，界面退化成「没有描述」，
 * 不显示错误：描述是锦上添花，不该让整页报错。
 */
let cache: Map<string, string> | null = null;
let pending: Promise<Map<string, string>> | null = null;

function load(): Promise<Map<string, string>> {
  if (!pending) {
    pending = listRegistry()
      .then((tools) => new Map(tools.map((tool) => [tool.short, tool.description ?? ""])))
      .catch(() => new Map<string, string>());
  }
  return pending;
}

export function useToolDescriptions(): Map<string, string> | null {
  const [descriptions, setDescriptions] = useState<Map<string, string> | null>(cache);

  useEffect(() => {
    if (cache) return;
    let alive = true;
    void load().then((next) => {
      cache = next;
      if (alive) setDescriptions(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  return descriptions;
}

/** 工具名 → 描述；没有就返回 null（界面不占位、不写「暂无描述」）。 */
export function toolDescription(
  descriptions: Map<string, string> | null,
  tool: string
): string | null {
  const text = descriptions?.get(tool)?.trim();
  return text ? text : null;
}
