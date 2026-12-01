/**
 * WebSocket client for the GuloCord server.
 * Same origin by default (Render serves dist + WS on one port); override with VITE_WS_URL.
 */
type Handler = (msg: any) => void;

class Api {
  ws: WebSocket | null = null;
  connected = false;
  private handlers = new Map<string, Set<Handler>>();
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private rid = 0;

  url() {
    const env = import.meta.env.VITE_WS_URL as string | undefined;
    if (env) return env;
    return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
  }

  connect(): Promise<void> {
    if (this.ws?.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url());
      this.ws = ws;
      const timer = window.setTimeout(() => reject(new Error("Tempo esgotado ao conectar.") ), 12_000);
      ws.onopen = () => {
        this.connected = true;
        window.clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        if (!this.connected) {
          window.clearTimeout(timer);
          reject(new Error("Não foi possível conectar ao servidor."));
        }
      };
      ws.onclose = () => {
        this.connected = false;
        this.emit("_close", {});
      };
      ws.onmessage = (ev) => {
        let m: any;
        try {
          m = JSON.parse(ev.data as string);
        } catch {
          return;
        }
        if (m.rid && this.pending.has(m.rid)) {
          const p = this.pending.get(m.rid)!;
          this.pending.delete(m.rid);
          if (m.t === "error") p.reject(new Error(m.error));
          else p.resolve(m);
          return;
        }
        this.emit(m.t, m);
      };
    });
  }

  on(type: string, fn: Handler): () => void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }

  emit(type: string, msg: any) {
    this.handlers.get(type)?.forEach((fn) => {
      try {
        fn(msg);
      } catch (e) {
        console.error(e);
      }
    });
  }

  send(obj: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  /** Sends a message and waits for the matching rid reply (hello/error/...). */
  request(obj: Record<string, unknown>): Promise<any> {
    const rid = ++this.rid;
    this.send({ ...obj, rid });
    return new Promise((resolve, reject) => {
      this.pending.set(rid, { resolve, reject });
      window.setTimeout(() => {
        if (this.pending.has(rid)) {
          this.pending.delete(rid);
          reject(new Error("Tempo esgotado aguardando o servidor."));
        }
      }, 20_000);
    });
  }
}

export const api = new Api();
