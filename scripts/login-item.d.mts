export function projectRoot(moduleUrl?: string): string;

export function xmlEscape(value: string): string;

export function renderLaunchAgent(options: {
  root: string;
  nodeBin: string;
  tsxCli: string;
  entry: string;
  logFile: string;
}): string;

export function startLaunchAgent(
  plistPath: string,
  options?: {
    uid?: number;
    spawn?: (command: string, args: string[]) => { status: number | null; stderr?: string };
  },
): { status: number | null; stderr?: string };
