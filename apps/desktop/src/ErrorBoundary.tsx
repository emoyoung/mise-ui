import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null; copied: boolean };

/**
 * 渲染错误边界：桌面壳里出现渲染异常时，白屏是最糟的结果——
 * 用户既看不到原因，也没有恢复入口。这里把异常降级成一张卡片：
 * 说明发生了什么、可以复制诊断信息、可以重新加载。
 *
 * 只接住渲染期异常；命令失败仍由各页面自己的错误态处理（不在此吞掉）。
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 只留在本机控制台：不引入遥测，也不上报（ADR-0011 的同一原则）。
    console.error("render failed", error, info.componentStack);
  }

  private detail(): string {
    const error = this.state.error;
    if (!error) return "";
    return [error.message, error.stack ?? "", `ua: ${navigator.userAgent}`].filter(Boolean).join("\n\n");
  }

  private copy = () => {
    const text = this.detail();
    if (!text) return;
    void navigator.clipboard
      .writeText(text)
      .then(() => this.setState({ copied: true }))
      .catch(() => this.setState({ copied: false }));
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="app" data-error-boundary="active">
        <main className="main">
          <div className="content">
            <section className="card">
              <div className="card-head">
                <div>
                  <span className="card-kicker">界面出错</span>
                  <h2>这个页面没能渲染出来</h2>
                </div>
                <span className="pill red">异常</span>
              </div>
              <p className="muted">
                数据与配置没有被修改。可以先重新加载；如果仍然失败，请复制诊断信息后再反馈。
              </p>
              <p className="error-text">{error.message}</p>
              <div className="actions">
                <button className="btn primary" onClick={() => window.location.reload()}>
                  重新加载
                </button>
                <button className="btn" onClick={this.copy}>
                  {this.state.copied ? "已复制" : "复制诊断信息"}
                </button>
              </div>
            </section>
          </div>
        </main>
      </div>
    );
  }
}
