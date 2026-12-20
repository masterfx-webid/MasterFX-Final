export interface ByteSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close?(): Promise<void>;
}

export interface Challenge {
  name: string;
  instruction: string;
  prompts: Array<{ text: string; echo: boolean }>;
}

export type Authentication =
  | { kind: 'none' }
  | { kind: 'password'; password: string }
  | {
      kind: 'keyboardInteractive';
      respond(challenge: Challenge): string[] | Promise<string[]>;
    };

export interface ConnectOptions {
  socket: ByteSocket;
  username: string;
  auth: Authentication | readonly Authentication[];
  hostKeyFingerprint?: string | readonly string[];
  verifyHostKey?(key: { algorithm: string; fingerprint: string }): boolean | Promise<boolean>;
  timeoutMs?: number;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitStatus: number | null;
  exitSignal?: string;
  truncated: boolean;
}

export interface ExecOptions {
  maxOutputBytes?: number;
  stdin?: string | Uint8Array;
  signal?: AbortSignal;
}

export interface WriteStreamOptions {
  mode?: 'truncate' | 'append' | 'exclusive';
  permissions?: number;
  concurrency?: number;
}

export declare class Sftp {
  exists(path: string): Promise<boolean>;
  get(path: string, limit?: number): Promise<Uint8Array>;
  put(
    path: string,
    data: Uint8Array | ReadableStream<Uint8Array>,
    options?: WriteStreamOptions
  ): Promise<void>;
  end(): Promise<void>;
}

export declare class SshClient {
  static connect(options: ConnectOptions): Promise<SshClient>;
  exec(command: string, options?: ExecOptions): Promise<CommandResult>;
  sftp(): Promise<Sftp>;
  close(): Promise<void>;
}
