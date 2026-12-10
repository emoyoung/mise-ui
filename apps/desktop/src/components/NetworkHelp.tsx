import { useState } from "react";

import { looksLikeNetworkError } from "../viewModel";

/**
 * 下载失败时的现场帮助（M8-02）。
 *
 * 设计取舍：**不把镜像设置做成安装前必须理解的一步**。多数用户第一次遇到的是
 * 「装到一半超时」，此时他要的是「再试一次」而不是去读一份网络配置说明。
 * 所以入口放在错误旁边，且只给两个动作：切镜像重试、打开设置。
 *
 * 文案里不写「网络错误」四个字就结束——要带上原始错误，否则用户无法判断
 * 是代理没开、镜像挂了，还是目标版本真的不存在。
 */

export function NetworkHelp({
  message,
  onOpenSettings,
  onEnableMirror
}: {
  message: string;
  onOpenSettings?: () => void;
  /** 切到国内镜像并重试；缺省时不显示该按钮（例如 mise 本体下载，镜像帮不上忙）。 */
  onEnableMirror?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!looksLikeNetworkError(message)) return null;

  const enable = async () => {
    if (!onEnableMirror) return;
    setBusy(true);
    setError(null);
    try {
      await onEnableMirror();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="network-help" data-network-help>
      <div className="network-help-text">
        <span className="dot amber" />
        <div>
          <span className="network-help-title">下载被网络中断</span>
          <span className="network-help-note">{message}</span>
          {error && <span className="network-help-note">{error}</span>}
        </div>
      </div>
      <div className="network-help-actions">
        {onEnableMirror && (
          <button className="btn sm primary" disabled={busy} onClick={() => void enable()}>
            {busy ? "切换中…" : "启用国内镜像并重试"}
          </button>
        )}
        {onOpenSettings && (
          <button className="btn sm ghost" onClick={onOpenSettings}>
            网络设置
          </button>
        )}
      </div>
    </div>
  );
}
