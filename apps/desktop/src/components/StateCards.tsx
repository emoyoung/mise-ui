export function LoadingCard() {
  return (
    <section className="card centered">
      <span className="spinner" />
      <b>正在读取 mise…</b>
      <p>执行只读命令：版本、doctor --json 与 ls --json。</p>
    </section>
  );
}

export function BrowserCard() {
  return (
    <section className="card centered">
      <span className="card-kicker">浏览器预览</span>
      <h2>需要桌面壳才能检测本机</h2>
      <p>这里不提供假数据。请使用 Tauri 启动，检测与工具列表来自真实 mise CLI。</p>
      <code>pnpm tauri dev</code>
      <p className="muted">桌面壳需要 Rust 与 Tauri 前置；本项目通过 mise 管理 Rust 工具链。</p>
    </section>
  );
}

export function MissingCard({ message }: { message: string }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">未检测到 mise</span>
          <h2>先安装 mise，再管理工具</h2>
        </div>
        <span className="pill amber">需要安装</span>
      </div>
      <p className="muted">{message}</p>
      <p>Windows 推荐使用 WinGet。确认后会调用系统包管理器；当前阶段不自动执行。</p>
      <div className="command">
        <code>winget install --id jdx.mise -e</code>
      </div>
      <p className="muted">M4 会把这条命令接入一键安装，并在执行前展示权限与影响范围。</p>
    </section>
  );
}

export function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">检测失败</span>
          <h2>无法读取 mise</h2>
        </div>
        <span className="pill red">错误</span>
      </div>
      <p className="error-text">{message}</p>
      <button className="btn primary" onClick={onRetry}>重试</button>
    </section>
  );
}

