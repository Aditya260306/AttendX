import { Component } from 'react';
import { Button } from './ui/Button';

export class PageErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error, info) { console.error('Page failed to render', error, info); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert" className="p-10 space-y-4 max-w-xl">
      <h1 className="font-semibold text-[28px] text-ink">This page couldn’t load</h1>
      <p className="text-title text-ink-secondary">Reload to try again. If the problem continues, share the error from the browser console.</p>
      <Button variant="primary" onClick={() => window.location.reload()}>Reload page</Button>
    </div>;
  }
}
