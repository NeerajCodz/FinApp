import { execFileSync } from 'node:child_process';
import { delimiter, join } from 'node:path';

// Git for Windows supplies Bash and the Unix commands used on GitHub's Linux runners.
export const gitExecPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
export const bashPath =
  process.platform === 'win32' ? join(gitExecPath, '..', '..', '..', 'bin', 'bash.exe') : 'bash';

export function prependExecutablePath(directory: string) {
  return [directory, process.env.PATH].filter(Boolean).join(delimiter);
}
