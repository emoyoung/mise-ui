export function LoadingCard() {
  return (
    <section className="card centered">
      <span className="spinner" />
      <b>正在读取 mise…</b>
      <p>正在读取版本、诊断与工具列表。</p>
    </section>
  );
}

export function BrowserCard() {
  return (
    <section className="card centered">
      <span className="card-kicker">浏览器预览</span>
      <h2>需要桌面壳才能检测本机</h2>
      <p>浏览器中无法检测本机 mise，请通过桌面应用启动。</p>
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
      <p>
        Windows 可直接一键安装 mise（GitHub 官方产物）；计划会写清下载体积、PATH 影响与失败原因，确认后执行。
        也可以按官方文档自行安装，完成后「重新检测」。
      </p>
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

