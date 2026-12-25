import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

// Git for Windows supplies Bash and the Unix commands used on GitHub's Linux runners.
export const gitExecPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
export const bashPath =
  process.platform === 'win32' ? join(gitExecPath, '..', '..', '..', 'bin', 'bash.exe') : 'bash';

export function prependExecutablePath(directory: string) {
  return [directory, process.env.PATH].filter(Boolean).join(delimiter);
}

export function stubCommandEnvironment(directory: string) {
  return {
    ...process.env,
    PATH: prependExecutablePath(directory),
    FINAPP_TEST_NODE: process.execPath,
  };
}

/** The validation runner invokes Windows commands via cmd.exe rather than Bash. */
export function writeNodeCommandStub(directory: string, name: string, source: string): void {
  const scriptName = `${name}.cjs`;
  writeFileSync(join(directory, scriptName), source, 'utf8');
  if (process.platform === 'win32') {
    const launcher = `@"%FINAPP_TEST_NODE%" "%~dp0${scriptName}" %*\r\n`;
    writeFileSync(join(directory, `${name}.cmd`), launcher, 'utf8');
  } else {
    const launcher = `#!/bin/sh\nexec "$FINAPP_TEST_NODE" "$(dirname "$0")/${scriptName}" "$@"\n`;
    const filePath = join(directory, name);
    writeFileSync(filePath, launcher, 'utf8');
    chmodSync(filePath, 0o755);
  }
}

export function writeCommandLogStub(directory: string, name: string, logFile: string): void {
  writeNodeCommandStub(
    directory,
    name,
    `require('node:fs').appendFileSync(${JSON.stringify(logFile)}, process.argv.slice(2).join(' ') + '\\n');`,
  );
}
