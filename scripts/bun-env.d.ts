interface ImportMeta {
  readonly dir: string;
}

declare namespace Bun {
  interface SpawnOptions {
    cwd?: string;
    stdout?: 'pipe' | 'inherit' | 'ignore';
    stderr?: 'pipe' | 'inherit' | 'ignore';
  }

  interface Subprocess {
    readonly stdout: ReadableStream<Uint8Array>;
    readonly stderr: ReadableStream<Uint8Array>;
    readonly exited: Promise<number>;
  }

  function spawn(cmd: string[], options?: SpawnOptions): Subprocess;
}
