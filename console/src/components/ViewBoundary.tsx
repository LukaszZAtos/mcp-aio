import { Component, type ReactNode } from 'react'

// React.lazy caches a failed import. Keep navigation alive and offer an
// explicit reload rather than discarding edits or starting a reload loop.
export class ViewBoundary extends Component<{ children: ReactNode; message: string; reload: string }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="p-4">
        <p>{this.props.message}</p>
        <button type="button" className="mt-3 underline" onClick={() => window.location.reload()}>
          {this.props.reload}
        </button>
      </div>
    )
  }
}
