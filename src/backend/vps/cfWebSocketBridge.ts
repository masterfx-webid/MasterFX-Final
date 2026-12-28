import type { ExecutionContext } from '../types';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_HANDSHAKE_BYTES = 16 * 1024;
const MAX_WS_MESSAGE_BYTES = 16 * 1024 * 1024;

export interface CloudflareByteSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close: () => Promise<void>;
}

export interface WsReassemblyState {
  fragmentOpcode: number | null;
  fragmentChunks: Uint8Array[];
  fragmentBytes: number;
}

export type DecodedWsFrame =
  | { kind: 'text'; payload: Uint8Array }
  | { kind: 'binary'; payload: Uint8Array }
  | { kind: 'ping'; payload: Uint8Array }
  | { kind: 'pong'; payload: Uint8Array }
  | { kind: 'close'; code: number; reason: string };

export function createWsReassemblyState(): WsReassemblyState {
  return {
    fragmentOpcode: null,
    fragmentChunks: [],
    fragmentBytes: 0,
  };
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 0) return new Uint8Array(0);
  if (parts.length === 1) return parts[0];
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function generateWebSocketKey(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return toBase64(bytes);
}

export async function computeWebSocketAccept(secWebSocketKey: string): Promise<string> {
  const input = new TextEncoder().encode(`${secWebSocketKey.trim()}${WS_GUID}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-1', input);
  return toBase64(new Uint8Array(digest));
}

export function sanitizeWsCloseCode(code?: number): number {
  if (
    typeof code !== 'number' ||
    !Number.isInteger(code) ||
    code < 1000 ||
    code > 4999 ||
    code === 1004 ||
    code === 1005 ||
    code === 1006 ||
    code === 1015
  ) {
    return 1000;
  }
  return code;
}

export function buildWsClosePayload(code?: number, reason?: string): Uint8Array {
  const safeCode = sanitizeWsCloseCode(code);
  const rawReason = reason ? new TextEncoder().encode(reason) : new Uint8Array(0);
  const clampedReason = rawReason.byteLength > 123 ? rawReason.subarray(0, 123) : rawReason;
  const out = new Uint8Array(2 + clampedReason.byteLength);
  out[0] = (safeCode >> 8) & 0xff;
  out[1] = safeCode & 0xff;
  if (clampedReason.byteLength > 0) {
    out.set(clampedReason, 2);
  }
  return out;
}

export function encodeMaskedClientFrame(opcode: number, payload: Uint8Array): Uint8Array {
  const len = payload.byteLength;
  let extLenBytes = 0;
  let lenByte = len;
  if (len >= 65536) {
    lenByte = 127;
    extLenBytes = 8;
  } else if (len >= 126) {
    lenByte = 126;
    extLenBytes = 2;
  }

  const headerSize = 2 + extLenBytes + 4;
  const out = new Uint8Array(headerSize + len);
  out[0] = 0x80 | (opcode & 0x0f);
  out[1] = 0x80 | lenByte;

  let offset = 2;
  if (extLenBytes === 2) {
    out[offset++] = (len >> 8) & 0xff;
    out[offset++] = len & 0xff;
  } else if (extLenBytes === 8) {
    const hi = Math.floor(len / 0x100000000);
    const lo = len >>> 0;
    out[offset++] = (hi >>> 24) & 0xff;
    out[offset++] = (hi >>> 16) & 0xff;
    out[offset++] = (hi >>> 8) & 0xff;
    out[offset++] = hi & 0xff;
    out[offset++] = (lo >>> 24) & 0xff;
    out[offset++] = (lo >>> 16) & 0xff;
    out[offset++] = (lo >>> 8) & 0xff;
    out[offset++] = lo & 0xff;
  }

  const maskKey = new Uint8Array(4);
  globalThis.crypto.getRandomValues(maskKey);
  out.set(maskKey, offset);
  offset += 4;

  for (let i = 0; i < len; i++) {
    out[offset + i] = payload[i] ^ maskKey[i & 3];
  }
  return out;
}

export function decodeWsFrames(
  buffer: Uint8Array,
  state: WsReassemblyState
): { frames: DecodedWsFrame[]; remaining: Uint8Array; protocolError?: string } {
  const frames: DecodedWsFrame[] = [];
  let offset = 0;

  while (offset + 2 <= buffer.byteLength) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const fin = (b0 & 0x80) !== 0;
    const rsv = b0 & 0x70;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;

    if (rsv !== 0) {
      return {
        frames,
        remaining: new Uint8Array(0),
        protocolError: 'Unsupported WebSocket RSV bits from upstream',
      };
    }

    let pos = offset + 2;
    if (payloadLen === 126) {
      if (pos + 2 > buffer.byteLength) break;
      payloadLen = (buffer[pos] << 8) | buffer[pos + 1];
      pos += 2;
    } else if (payloadLen === 127) {
      if (pos + 8 > buffer.byteLength) break;
      const hi =
        ((buffer[pos] << 24) |
          (buffer[pos + 1] << 16) |
          (buffer[pos + 2] << 8) |
          buffer[pos + 3]) >>>
        0;
      const lo =
        ((buffer[pos + 4] << 24) |
          (buffer[pos + 5] << 16) |
          (buffer[pos + 6] << 8) |
          buffer[pos + 7]) >>>
        0;
      payloadLen = hi * 0x100000000 + lo;
      pos += 8;
    }

    if (!Number.isFinite(payloadLen) || payloadLen < 0 || payloadLen > MAX_WS_MESSAGE_BYTES) {
      return {
        frames,
        remaining: new Uint8Array(0),
        protocolError: 'WebSocket frame exceeded maximum size limit',
      };
    }

    const isControl = (opcode & 0x08) !== 0;
    if (isControl && (!fin || payloadLen > 125)) {
      return {
        frames,
        remaining: new Uint8Array(0),
        protocolError: 'Invalid WebSocket control frame',
      };
    }

    let maskKey: Uint8Array | null = null;
    if (masked) {
      if (pos + 4 > buffer.byteLength) break;
      maskKey = buffer.subarray(pos, pos + 4);
      pos += 4;
    }

    if (pos + payloadLen > buffer.byteLength) break;

    let payload = buffer.slice(pos, pos + payloadLen);
    if (maskKey) {
      for (let i = 0; i < payload.byteLength; i++) {
        payload[i] ^= maskKey[i & 3];
      }
    }
    offset = pos + payloadLen;

    if (opcode === 0x8) {
      let code = 1000;
      let reason = '';
      if (payload.byteLength >= 2) {
        code = (payload[0] << 8) | payload[1];
        if (payload.byteLength > 2) {
          reason = new TextDecoder().decode(payload.subarray(2));
        }
      }
      frames.push({ kind: 'close', code, reason });
      continue;
    }
    if (opcode === 0x9) {
      frames.push({ kind: 'ping', payload });
      continue;
    }
    if (opcode === 0xA) {
      frames.push({ kind: 'pong', payload });
      continue;
    }

    if (opcode === 0x1 || opcode === 0x2) {
      if (state.fragmentOpcode !== null) {
        return {
          frames,
          remaining: new Uint8Array(0),
          protocolError: 'Unexpected new data frame while fragmented message in progress',
        };
      }
      if (fin) {
        frames.push({ kind: opcode === 0x1 ? 'text' : 'binary', payload });
      } else {
        state.fragmentOpcode = opcode;
        state.fragmentChunks = [payload];
        state.fragmentBytes = payload.byteLength;
      }
      continue;
    }

    if (opcode === 0x0) {
      if (state.fragmentOpcode === null) {
        return {
          frames,
          remaining: new Uint8Array(0),
          protocolError: 'Unexpected continuation frame without initial data frame',
        };
      }
      state.fragmentBytes += payload.byteLength;
      if (state.fragmentBytes > MAX_WS_MESSAGE_BYTES) {
        return {
          frames,
          remaining: new Uint8Array(0),
          protocolError: 'Fragmented WebSocket message exceeded limit',
        };
      }
      state.fragmentChunks.push(payload);
      if (fin) {
        const merged = concatBytes(state.fragmentChunks);
        const kind = state.fragmentOpcode === 0x1 ? 'text' : 'binary';
        state.fragmentOpcode = null;
        state.fragmentChunks = [];
        state.fragmentBytes = 0;
        frames.push({ kind, payload: merged });
      }
      continue;
    }

    return {
      frames,
      remaining: new Uint8Array(0),
      protocolError: `Unsupported WebSocket opcode 0x${opcode.toString(16)}`,
    };
  }

  const remaining = offset < buffer.byteLength ? buffer.slice(offset) : new Uint8Array(0);
  return { frames, remaining };
}

function findHeaderTerminator(raw: Uint8Array): number {
  for (let i = 0; i + 3 < raw.byteLength; i++) {
    if (raw[i] === 13 && raw[i + 1] === 10 && raw[i + 2] === 13 && raw[i + 3] === 10) {
      return i;
    }
  }
  return -1;
}

export async function connectAndBridgeCfWebSocket(params: {
  host: string;
  port: number;
  pathWithQuery: string;
  agentToken: string;
  ctx?: ExecutionContext;
  openSocket: (host: string, port: number, timeoutMs: number) => Promise<CloudflareByteSocket>;
}): Promise<Response> {
  const WebSocketPairCtor = (globalThis as any).WebSocketPair;
  if (typeof WebSocketPairCtor !== 'function') {
    return new Response(
      JSON.stringify({ success: false, error: 'WebSocketPair tidak tersedia pada runtime ini.' }),
      {
        status: 501,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  let tcpSocket: CloudflareByteSocket | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;

  const cleanupBeforeUpgrade = async () => {
    try {
      writer?.releaseLock();
    } catch {}
    writer = null;
    if (reader) {
      await reader.cancel().catch(() => {});
      try {
        reader.releaseLock();
      } catch {}
      reader = null;
    }
    if (tcpSocket) {
      await tcpSocket.close().catch(() => {});
      tcpSocket = null;
    }
  };

  try {
    tcpSocket = await params.openSocket(params.host, params.port, 10_000);
    reader = tcpSocket.readable.getReader();
    writer = tcpSocket.writable.getWriter();

    const wsKey = generateWebSocketKey();
    const expectedAccept = await computeWebSocketAccept(wsKey);

    // Intentionally omit Sec-WebSocket-Extensions so VPS responds with uncompressed frames
    const reqLines = [
      `GET ${params.pathWithQuery} HTTP/1.1`,
      `Host: ${params.host}:${params.port}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${wsKey}`,
      'Sec-WebSocket-Version: 13',
      `Authorization: Bearer ${params.agentToken}`,
      '',
      '',
    ];
    await writer.write(new TextEncoder().encode(reqLines.join('\r\n')));

    const deadlineAt = Date.now() + 10_000;
    let handshakeRaw: Uint8Array = new Uint8Array(0);
    let headerEnd = -1;

    while (headerEnd === -1) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        await cleanupBeforeUpgrade();
        return new Response(
          JSON.stringify({ success: false, error: 'Timeout handshake WebSocket ke VPS.' }),
          {
            status: 504,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          }
        );
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      const readRes = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Handshake WebSocket timeout')), remainingMs);
        }),
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });

      if (readRes.value && readRes.value.byteLength > 0) {
        handshakeRaw = concatBytes([handshakeRaw, readRes.value]);
        if (handshakeRaw.byteLength > MAX_HANDSHAKE_BYTES) {
          headerEnd = findHeaderTerminator(handshakeRaw);
          if (headerEnd === -1) {
            await cleanupBeforeUpgrade();
            return new Response(
              JSON.stringify({ success: false, error: 'Header handshake WebSocket VPS terlalu besar.' }),
              {
                status: 502,
                headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
              }
            );
          }
        } else {
          headerEnd = findHeaderTerminator(handshakeRaw);
        }
      }

      if (readRes.done && headerEnd === -1) {
        await cleanupBeforeUpgrade();
        return new Response(
          JSON.stringify({ success: false, error: 'Agen VPS menutup koneksi saat handshake WebSocket.' }),
          {
            status: 502,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          }
        );
      }
    }

    const headerText = new TextDecoder().decode(handshakeRaw.subarray(0, headerEnd));
    const lines = headerText.split('\r\n');
    const statusMatch = lines[0]?.match(/^HTTP\/\d+(?:\.\d+)?\s+(\d{3})/);
    const statusCode = statusMatch ? Number(statusMatch[1]) : 502;
    const headersMap = new Map<string, string>();
    for (let i = 1; i < lines.length; i++) {
      const idx = lines[i].indexOf(':');
      if (idx > 0) {
        headersMap.set(lines[i].slice(0, idx).trim().toLowerCase(), lines[i].slice(idx + 1).trim());
      }
    }

    if (statusCode !== 101) {
      await cleanupBeforeUpgrade();
      return new Response(
        JSON.stringify({
          success: false,
          error:
            statusCode === 401
              ? 'Token Agen VPS ditolak saat membuka WebSocket.'
              : `Agen VPS menolak upgrade WebSocket (status ${statusCode}).`,
        }),
        {
          status: statusCode === 401 ? 401 : 502,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        }
      );
    }

    const acceptHeader = (headersMap.get('sec-websocket-accept') || '').trim();
    if (acceptHeader !== expectedAccept) {
      await cleanupBeforeUpgrade();
      return new Response(
        JSON.stringify({ success: false, error: 'Sec-WebSocket-Accept dari VPS tidak valid.' }),
        {
          status: 502,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        }
      );
    }

    // Extract any WS frames (such as initial hello/status) bundled in the 101 packet
    const leftover = handshakeRaw.slice(headerEnd + 4);
    const reassembly = createWsReassemblyState();
    let pendingTcpBuffer: Uint8Array = new Uint8Array(0);
    const initialDecoded = leftover.byteLength > 0 ? decodeWsFrames(leftover, reassembly) : null;
    if (initialDecoded?.protocolError) {
      await cleanupBeforeUpgrade();
      return new Response(
        JSON.stringify({ success: false, error: initialDecoded.protocolError }),
        {
          status: 502,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        }
      );
    }
    if (initialDecoded) {
      pendingTcpBuffer = initialDecoded.remaining;
    }

    const pair = new WebSocketPairCtor();
    const clientWs = pair[0];
    const serverWs = pair[1];
    serverWs.accept();

    let closed = false;
    let closeFrameSent = false;
    let writeChain: Promise<void> = Promise.resolve();
    const activeWriter = writer;
    const activeReader = reader;
    const activeSocket = tcpSocket;
    const textDecoder = new TextDecoder();
    const textEncoder = new TextEncoder();

    const enqueueTcpWrite = (chunk: Uint8Array) => {
      if (closed) return;
      writeChain = writeChain
        .then(async () => {
          if (!closed) {
            await activeWriter.write(chunk);
          }
        })
        .catch(() => {
          void closeBridge(1011, 'Upstream write error');
        });
    };

    const closeBridge = async (code = 1000, reason = '') => {
      if (closed) return;
      closed = true;
      if (!closeFrameSent) {
        closeFrameSent = true;
        try {
          const frame = encodeMaskedClientFrame(0x8, buildWsClosePayload(code, reason));
          await activeWriter.write(frame).catch(() => {});
        } catch {}
      }
      try {
        activeWriter.releaseLock();
      } catch {}
      await activeReader.cancel().catch(() => {});
      try {
        activeReader.releaseLock();
      } catch {}
      await activeSocket.close().catch(() => {});
      try {
        serverWs.close(sanitizeWsCloseCode(code), reason.slice(0, 120));
      } catch {}
    };

    const handleUpstreamFrame = (frame: DecodedWsFrame) => {
      if (closed) return;
      if (frame.kind === 'text') {
        serverWs.send(textDecoder.decode(frame.payload));
        return;
      }
      if (frame.kind === 'binary') {
        serverWs.send(frame.payload);
        return;
      }
      if (frame.kind === 'ping') {
        enqueueTcpWrite(encodeMaskedClientFrame(0xA, frame.payload));
        return;
      }
      if (frame.kind === 'pong') {
        return;
      }
      if (frame.kind === 'close') {
        void closeBridge(frame.code, frame.reason);
      }
    };

    serverWs.addEventListener('message', (ev: MessageEvent) => {
      if (closed) return;
      if (typeof ev.data === 'string') {
        enqueueTcpWrite(encodeMaskedClientFrame(0x1, textEncoder.encode(ev.data)));
      } else if (ev.data instanceof ArrayBuffer) {
        enqueueTcpWrite(encodeMaskedClientFrame(0x2, new Uint8Array(ev.data)));
      } else if (ArrayBuffer.isView(ev.data)) {
        enqueueTcpWrite(
          encodeMaskedClientFrame(
            0x2,
            new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength)
          )
        );
      }
    });

    serverWs.addEventListener('close', (ev: CloseEvent) => {
      void closeBridge(ev.code || 1000, ev.reason || '');
    });

    serverWs.addEventListener('error', () => {
      void closeBridge(1011, 'Client WebSocket error');
    });

    // Forward any initial frames (e.g. hello / vps:status) before entering async read pump
    if (initialDecoded) {
      for (const frame of initialDecoded.frames) {
        handleUpstreamFrame(frame);
        if (closed) break;
      }
    }

    const pumpTcpToClient = (async () => {
      try {
        while (!closed) {
          const { done, value } = await activeReader.read();
          if (done) {
            await closeBridge(1000, 'Upstream closed');
            break;
          }
          if (!value || value.byteLength === 0) continue;
          pendingTcpBuffer =
            pendingTcpBuffer.byteLength > 0 ? concatBytes([pendingTcpBuffer, value]) : value;
          const decoded = decodeWsFrames(pendingTcpBuffer, reassembly);
          if (decoded.protocolError) {
            await closeBridge(1002, decoded.protocolError);
            break;
          }
          pendingTcpBuffer = decoded.remaining;
          for (const frame of decoded.frames) {
            handleUpstreamFrame(frame);
            if (closed) break;
          }
        }
      } catch {
        await closeBridge(1011, 'Upstream read error');
      }
    })();

    if (params.ctx && typeof params.ctx.waitUntil === 'function') {
      params.ctx.waitUntil(pumpTcpToClient);
    }

    return new Response(null, { status: 101, webSocket: clientWs } as any);
  } catch (err: any) {
    await cleanupBeforeUpgrade();
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Gagal menyambungkan WebSocket ke agen VPS.',
      }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }
}

export async function runCfWsClientSession(params: {
  host: string;
  port: number;
  pathWithQuery: string;
  agentToken: string;
  timeoutMs: number;
  openSocket: (host: string, port: number, timeoutMs: number) => Promise<CloudflareByteSocket>;
  onOpen: (sendText: (text: string) => void, finish: () => void) => void;
  onMessage: (text: string, sendText: (text: string) => void, finish: () => void) => void;
}): Promise<void> {
  const tcpSocket = await params.openSocket(params.host, params.port, Math.min(params.timeoutMs, 6000));
  const reader = tcpSocket.readable.getReader();
  const writer = tcpSocket.writable.getWriter();
  const deadlineAt = Date.now() + params.timeoutMs;
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  let closed = false;
  let writeChain: Promise<void> = Promise.resolve();
  let resolveDone: (() => void) | null = null;
  const donePromise = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const cleanup = async () => {
    if (closed) return;
    closed = true;
    try {
      await writer.write(encodeMaskedClientFrame(0x8, buildWsClosePayload(1000, 'done'))).catch(() => {});
    } catch {}
    try {
      writer.releaseLock();
    } catch {}
    await reader.cancel().catch(() => {});
    try {
      reader.releaseLock();
    } catch {}
    await tcpSocket.close().catch(() => {});
    resolveDone?.();
  };

  const sendText = (text: string) => {
    if (closed) return;
    writeChain = writeChain
      .then(async () => {
        if (!closed) {
          await writer.write(encodeMaskedClientFrame(0x1, textEncoder.encode(text)));
        }
      })
      .catch(() => {
        void cleanup();
      });
  };

  try {
    const wsKey = generateWebSocketKey();
    const expectedAccept = await computeWebSocketAccept(wsKey);
    const reqLines = [
      `GET ${params.pathWithQuery} HTTP/1.1`,
      `Host: ${params.host}:${params.port}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${wsKey}`,
      'Sec-WebSocket-Version: 13',
      `Authorization: Bearer ${params.agentToken}`,
      '',
      '',
    ];
    await writer.write(textEncoder.encode(reqLines.join('\r\n')));

    let handshakeRaw: Uint8Array = new Uint8Array(0);
    let headerEnd = -1;
    while (headerEnd === -1 && !closed) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        await cleanup();
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const readRes = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('WS handshake timeout')), remainingMs);
        }),
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });
      if (readRes.value && readRes.value.byteLength > 0) {
        handshakeRaw = concatBytes([handshakeRaw, readRes.value]);
        headerEnd = findHeaderTerminator(handshakeRaw);
        if (handshakeRaw.byteLength > MAX_HANDSHAKE_BYTES && headerEnd === -1) {
          await cleanup();
          return;
        }
      }
      if (readRes.done && headerEnd === -1) {
        await cleanup();
        return;
      }
    }

    const headerText = textDecoder.decode(handshakeRaw.subarray(0, headerEnd));
    const lines = headerText.split('\r\n');
    const statusMatch = lines[0]?.match(/^HTTP\/\d+(?:\.\d+)?\s+(\d{3})/);
    const statusCode = statusMatch ? Number(statusMatch[1]) : 502;
    let acceptHeader = '';
    for (let i = 1; i < lines.length; i++) {
      const idx = lines[i].indexOf(':');
      if (idx > 0 && lines[i].slice(0, idx).trim().toLowerCase() === 'sec-websocket-accept') {
        acceptHeader = lines[i].slice(idx + 1).trim();
      }
    }
    if (statusCode !== 101 || acceptHeader !== expectedAccept) {
      await cleanup();
      return;
    }

    const reassembly = createWsReassemblyState();
    let pendingTcpBuffer: Uint8Array = new Uint8Array(0);
    const leftover = handshakeRaw.slice(headerEnd + 4);
    const handleFrames = (frames: DecodedWsFrame[]) => {
      for (const frame of frames) {
        if (closed) break;
        if (frame.kind === 'text') {
          params.onMessage(textDecoder.decode(frame.payload), sendText, () => {
            void cleanup();
          });
        } else if (frame.kind === 'ping') {
          writeChain = writeChain
            .then(async () => {
              if (!closed) await writer.write(encodeMaskedClientFrame(0xA, frame.payload));
            })
            .catch(() => {});
        } else if (frame.kind === 'close') {
          void cleanup();
        }
      }
    };

    params.onOpen(sendText, () => {
      void cleanup();
    });

    if (leftover.byteLength > 0) {
      const initialDecoded = decodeWsFrames(leftover, reassembly);
      pendingTcpBuffer = initialDecoded.remaining;
      handleFrames(initialDecoded.frames);
    }

    while (!closed) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        await cleanup();
        break;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const readRes = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('WS probe timeout')), remainingMs);
        }),
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });
      if (readRes.value && readRes.value.byteLength > 0) {
        pendingTcpBuffer =
          pendingTcpBuffer.byteLength > 0 ? concatBytes([pendingTcpBuffer, readRes.value]) : readRes.value;
        const decoded = decodeWsFrames(pendingTcpBuffer, reassembly);
        if (decoded.protocolError) {
          await cleanup();
          break;
        }
        pendingTcpBuffer = decoded.remaining;
        handleFrames(decoded.frames);
      }
      if (readRes.done) {
        await cleanup();
        break;
      }
    }
    await donePromise;
  } catch {
    await cleanup();
  }
}
