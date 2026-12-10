import { isTauri } from "@tauri-apps/api/core";
import { useState } from "react";

import { errorText } from "../api";
import { directoryDialogOptions } from "../viewModel";

/**
 * 路径输入旁的「浏览…」按钮（M7-24）。
 *
 * 只负责打开系统目录选择并把选中的路径交给调用方，不接管输入框：
 * 手输仍是主路径（路径常来自文档、聊天记录或另一台机器），按钮补上
 * 「不想手打」的那条路。预览（非 Tauri）里禁用并说明原因，不假装能打开。
 */
export interface DirectoryButtonProps {
  /** 字段名：用于按钮的无障碍名称与对话框标题。 */
  label: string;
  /** 当前值；作为对话框的起始位置。 */
  value: string;
  /** 当前值为空时的起始位置。 */
  defaultPath?: string;
  disabled?: boolean;
  onPick: (path: string) => void;
}

export function DirectoryButton({
  label,
  value,
  defaultPath,
  disabled = false,
  onPick
}: DirectoryButtonProps) {
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktop = isTauri();

  async function pick() {
    if (!desktop || picking) return;
    setPicking(true);
    setError(null);
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open(directoryDialogOptions(label, value, defaultPath));
      if (typeof selected === "string" && selected.length > 0) onPick(selected);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setPicking(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn sm ghost"
        data-browse
        disabled={!desktop || disabled || picking}
        title={desktop ? "打开系统目录选择" : "目录选择仅在桌面应用中可用"}
        aria-label={`浏览${label}`}
        onClick={() => void pick()}
      >
        {picking ? "打开中…" : "浏览…"}
      </button>
      {error && (
        <span className="error-text input-row-error" role="alert">
          无法打开目录选择：{error}
        </span>
      )}
    </>
  );
}
