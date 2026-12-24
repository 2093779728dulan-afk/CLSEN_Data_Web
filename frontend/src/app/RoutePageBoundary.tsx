import { Component, type ReactNode } from "react";
import { Button, StatusMessage } from "../design-system";

/** Keep navigation available if a page chunk cannot load or render. */
export class RoutePageBoundary extends Component<{ path: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  override componentDidUpdate(previous: Readonly<{ path: string; children: ReactNode }>) {
    if (this.state.failed && previous.path !== this.props.path) this.setState({ failed: false });
  }

  override render() {
    return this.state.failed ? <main className="page" id="main-content">
      <StatusMessage kind="danger" title="页面暂时无法打开" action={<Button onClick={() => window.location.reload()} variant="secondary">重新加载页面</Button>}>
        页面资源读取或显示失败，请重新加载。当前页面地址会保留。
      </StatusMessage>
    </main> : this.props.children;
  }
}
