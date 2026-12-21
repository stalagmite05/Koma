import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportCrashCode } from '../utils/crashCodes';
import { isDesktopApp, openDesktopStorageFolder } from '../utils/desktopBridge';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  code: string;
  message: string;
  copied: boolean;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    code: 'KOMA-1008',
    message: '',
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      code: 'KOMA-1008',
      message: error?.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const stack = info.componentStack ? `\n${info.componentStack}` : '';
    reportCrashCode('KOMA-1008', `${error.name}: ${error.message}${stack}`, true);
  }

  handleCopy = (): void => {
    const text = this.state.message ? `${this.state.code}: ${this.state.message}` : this.state.code;
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        this.setState({ copied: true });
        window.setTimeout(() => this.setState({ copied: false }), 1800);
      })
      .catch(() => {});
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const desktop = isDesktopApp();

    return (
      <div className="min-h-screen w-full bg-[#0C0C0E] text-[#F4F4F5] flex items-center justify-center p-6">
        <div
          role="alertdialog"
          aria-modal="true"
          className="max-w-md w-full rounded-xl border border-[#E11D48]/40 bg-[#141417] p-6 space-y-4 shadow-2xl"
        >
          <div className="space-y-1">
            <p className="text-xs font-mono font-semibold uppercase tracking-wider text-[#E11D48]">
              Crash Code: {this.state.code}
            </p>
            <h1 className="text-lg font-semibold">Koma ran into an unexpected error</h1>
            <p className="text-sm text-[#A1A1AA] break-words">
              {this.state.message}
            </p>
          </div>
          <p className="text-xs text-[#71717A]">
            Look up <span className="font-mono text-[#D4D4D8]">{this.state.code}</span> in the
            project README on GitHub for troubleshooting steps. Details were saved to{' '}
            <span className="font-mono text-[#D4D4D8]">crash.log</span> in your Koma data folder.
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-sm font-medium text-white cursor-pointer transition-colors"
            >
              Reload Koma
            </button>
            <button
              type="button"
              onClick={this.handleCopy}
              className="px-3 py-2 rounded-lg border border-[#27272A] bg-[#18181B] hover:bg-[#27272A] text-sm font-medium text-[#E4E4E7] cursor-pointer transition-colors"
            >
              {this.state.copied ? 'Copied' : 'Copy Code'}
            </button>
            {desktop && (
              <button
                type="button"
                onClick={() => void openDesktopStorageFolder()}
                className="px-3 py-2 rounded-lg border border-[#27272A] bg-[#18181B] hover:bg-[#27272A] text-sm font-medium text-[#E4E4E7] cursor-pointer transition-colors"
              >
                Open Log Folder
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
