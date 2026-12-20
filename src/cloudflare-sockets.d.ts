declare module 'cloudflare:sockets' {
  export interface CloudflareSocketOptions {
    secureTransport?: 'off' | 'on' | 'starttls';
    allowHalfOpen?: boolean;
  }

  export interface CloudflareSocketAddress {
    hostname: string;
    port: number;
  }

  export interface CloudflareTcpSocket {
    readonly readable: ReadableStream<Uint8Array>;
    readonly writable: WritableStream<Uint8Array>;
    readonly closed: Promise<void>;
    readonly opened: Promise<unknown>;
    close(): Promise<void>;
    startTls(): CloudflareTcpSocket;
  }

  export function connect(
    address: CloudflareSocketAddress | string,
    options?: CloudflareSocketOptions
  ): CloudflareTcpSocket;
}
