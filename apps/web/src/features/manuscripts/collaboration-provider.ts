import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import type { ManuscriptSyncState } from "@trend/shared-types";
import { api, API_BASE_URL } from "@/services/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { manuscriptRecovery, type PendingSourceUpdate } from "./manuscript-recovery";

export const encodeBytes = (bytes: Uint8Array) => { let value = ""; for (const byte of bytes) value += String.fromCharCode(byte); return btoa(value); };
export const decodeBytes = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
type Pending = PendingSourceUpdate;
type State = { status: ManuscriptSyncState; canWrite: boolean; ready: boolean; pending: number; sequence: number; fileVersion: number; error: string | null; recoveryError?: boolean };

/** A Yjs provider with application-level PostgreSQL receipts, independent of awareness/sync. */
export class ManuscriptProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  readonly text = this.doc.getText("source");
  readonly undoManager = new Y.UndoManager(this.text, { trackedOrigins: new Set() });
  readonly clientSessionId = crypto.randomUUID();
  private socket: WebSocket | null = null;
  private queue: Pending[] = [];
  private nextSequence = 1;
  private sent = false;
  private stopped = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private renewal: ReturnType<typeof setTimeout> | undefined;
  private responseTimer: ReturnType<typeof setTimeout> | undefined;
  private livenessTimer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private listeners = new Set<() => void>();
  private controller = new AbortController();
  private unsubscribeAuth: () => void;
  private recoveryRecords: Awaited<ReturnType<typeof manuscriptRecovery.load>> = [];
  private recoveryWork: Promise<unknown> = Promise.resolve();
  private recoveryRevision = 0;
  private get recoveryScope() { return `${this.userId}:${this.projectId}:${this.manuscriptId}:${this.fileId}`; }
  private state: State = { status: "CONNECTING", canWrite: false, ready: false, pending: 0, sequence: 0, fileVersion: 1, error: null };
  constructor(readonly projectId: string, readonly manuscriptId: string, readonly fileId: string, readonly userId: string, private metadata: () => void) {
    this.doc.on("update", this.onUpdate);
    this.awareness.on("update", this.onAwareness);
    this.unsubscribeAuth = useAuthStore.subscribe(state => { if (state.user?.id !== userId) { this.destroy(); void this.recoveryWork.finally(() => manuscriptRecovery.clearUser(userId)).catch(() => {}); } });
    void this.restoreAndConnect();
  }
  private async restoreAndConnect() {
    try {
      const recovered = await manuscriptRecovery.load(this.recoveryScope);
      if (this.stopped || useAuthStore.getState().user?.id !== this.userId) return;
      const receipts = new Set<string>();
      for (const record of recovered) {
        Y.applyUpdate(this.doc, decodeBytes(record.state), this);
        for (const update of record.queue) {
          const receipt = `${update.clientSessionId}:${update.clientSequence}`;
          if (!receipts.has(receipt)) { receipts.add(receipt); this.queue.push(update); }
        }
        this.recoveryRecords.push(record);
      }
      this.set({});
    } catch { if (!this.stopped) this.set({ recoveryError: true }); }
    await this.connect();
  }
  private persistRecovery() {
    const revision = ++this.recoveryRevision;
    const queue = this.queue.map(update => ({ ...update }));
    const recovered = [...this.recoveryRecords];
    const record = queue.length ? { id: this.clientSessionId, scope: this.recoveryScope, user: this.userId, updated: Date.now(), state: encodeBytes(Y.encodeStateAsUpdate(this.doc)), queue } : null;
    this.recoveryWork = this.recoveryWork.then(async () => {
      // A newer complete checkpoint supersedes a queued local write. Keep the
      // IndexedDB queue bounded when typing is faster than disk transactions.
      if (revision !== this.recoveryRevision) return;
      if (record) await manuscriptRecovery.save(record);
      else { await manuscriptRecovery.remove(this.clientSessionId); await Promise.all(recovered.map(record => manuscriptRecovery.removeIfUnchanged(record))); }
    }).catch(() => { if (!this.stopped) this.set({ recoveryError: true }); });
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.state;
  private set(change: Partial<State>) { this.state = { ...this.state, ...change, pending: this.queue.length }; for (const listener of this.listeners) listener(); }
  private onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this || this.stopped) return;
    this.queue.push({ type: "update", clientSessionId: this.clientSessionId, clientSequence: this.nextSequence++, update: encodeBytes(update) });
    this.persistRecovery();
    this.set({ status: this.socket?.readyState === WebSocket.OPEN ? "SYNCING" : "OFFLINE" }); this.flush();
  };
  private onAwareness = ({ added, updated }: { added: number[]; updated: number[] }, origin: unknown) => {
    if (origin === this || ![...added, ...updated].includes(this.doc.clientID)) return;
    if (this.socket?.readyState === WebSocket.OPEN && this.state.ready) this.socket.send(JSON.stringify({ type: "presence", clock: this.awareness.meta.get(this.doc.clientID)?.clock ?? 0, cursor: this.awareness.getLocalState()?.cursor ?? null }));
  };
  private flush() {
    if (this.sent || !this.state.ready || !this.state.canWrite || this.socket?.readyState !== WebSocket.OPEN || !this.queue.length || this.stopped) return;
    this.sent = true; this.socket.send(JSON.stringify(this.queue[0])); this.expectResponse(this.socket);
  }
  private expectResponse(socket: WebSocket) {
    clearTimeout(this.responseTimer);
    this.responseTimer = setTimeout(() => {
      if (this.stopped || this.socket !== socket) return;
      this.set({ ready: false, error: "NETWORK_INTERRUPTED" });
      // Replay the same receipt after reconnect; a missing reply is not proof
      // that the transaction failed or permission to discard the local edit.
      socket.close(4000, "Synchronization response timed out");
    }, 10000);
  }
  private watchConnection(socket: WebSocket) {
    clearTimeout(this.livenessTimer);
    // The gateway sends permission heartbeats every five seconds. An idle
    // connection must also recover when it silently stops receiving updates.
    this.livenessTimer = setTimeout(() => {
      if (this.stopped || this.socket !== socket) return;
      this.set({ ready: false, error: "NETWORK_INTERRUPTED" });
      socket.close(4000, "Collaboration heartbeat timed out");
    }, 15000);
  }
  private async connect() {
    if (this.stopped || useAuthStore.getState().user?.id !== this.userId) return;
    this.set({ status: this.failures ? "RECONNECTING" : "CONNECTING", ready: false });
    try {
      const response = await api.post<{ data: { ticket: string } }>(`/projects/${this.projectId}/manuscripts/${this.manuscriptId}/files/${this.fileId}/ticket`, {}, { expectedUserId: this.userId, signal: this.controller.signal });
      if (this.stopped) return;
      const base = new URL(API_BASE_URL, window.location.origin);
      const url = new URL(`${base.pathname.replace(/\/$/, "")}/manuscript-collaboration`, base.origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(url); this.socket = socket;
      this.expectResponse(socket);
      socket.onopen = () => socket.send(JSON.stringify({ type: "hello", ticket: response.data.data.ticket, clientId: this.doc.clientID }));
      socket.onmessage = event => {
        if (this.stopped || this.socket !== socket) return;
        try {
          const frame = JSON.parse(String(event.data));
          this.watchConnection(socket);
          if (frame.type === "state") {
            clearTimeout(this.responseTimer);
            Y.applyUpdate(this.doc, decodeBytes(frame.update), this);
            this.sent = false; this.failures = 0;
            this.awareness.setLocalStateField("user", frame.user);
            this.set({ ready: true, canWrite: frame.canWrite, sequence: Math.max(this.state.sequence, frame.sequence), fileVersion: Math.max(this.state.fileVersion, frame.fileVersion), status: !frame.canWrite ? "READ_ONLY" : this.queue.length ? "SYNCING" : "SAVED", error: null });
            this.onAwareness({ added: [], updated: [this.doc.clientID] }, null); this.flush();
          } else if (frame.type === "receipt") {
            if (frame.clientSessionId !== this.queue[0]?.clientSessionId || frame.clientSequence !== this.queue[0]?.clientSequence) return;
            clearTimeout(this.responseTimer);
            Y.applyUpdate(this.doc, decodeBytes(frame.update), this);
            this.queue.shift(); this.sent = false;
            this.persistRecovery();
            this.set({ sequence: Math.max(this.state.sequence, frame.sequence), fileVersion: Math.max(this.state.fileVersion, frame.fileVersion), status: !this.state.canWrite ? "READ_ONLY" : this.queue.length ? "SYNCING" : "SAVED", error: null }); this.flush();
          } else if (frame.type === "update") {
            Y.applyUpdate(this.doc, decodeBytes(frame.update), this); this.set({ sequence: Math.max(this.state.sequence, frame.sequence), fileVersion: Math.max(this.state.fileVersion, frame.fileVersion) });
          } else if (frame.type === "presence") {
            const encoder = encoding.createEncoder(); encoding.writeVarUint(encoder, frame.entries.length);
            for (const entry of frame.entries) { encoding.writeVarUint(encoder, entry.clientId); encoding.writeVarUint(encoder, entry.clock); encoding.writeVarString(encoder, JSON.stringify(entry.state)); }
            applyAwarenessUpdate(this.awareness, encoding.toUint8Array(encoder), this); this.set({});
          } else if (frame.type === "metadata") this.metadata();
          else if (frame.type === "permission") { this.set({ canWrite: frame.canWrite, status: !frame.canWrite ? "READ_ONLY" : this.queue.length ? "SYNCING" : "SAVED" }); this.flush(); }
          else if (frame.type === "error") this.set({ status: "SYNC_ERROR", error: frame.code });
        } catch { this.set({ status: "SYNC_ERROR", error: "SYNC_ERROR" }); socket.close(); }
      };
      socket.onclose = event => {
        if (this.socket !== socket || this.stopped) return;
        clearTimeout(this.renewal); clearTimeout(this.responseTimer); clearTimeout(this.livenessTimer); this.sent = false;
        removeAwarenessStates(this.awareness, [...this.awareness.getStates().keys()].filter(id => id !== this.doc.clientID), this);
        if (event?.code === 4401 || event?.code === 4403) {
          this.set({ ready: false, canWrite: false, status: "SYNC_ERROR", error: "ACCESS_REVOKED" });
          return;
        }
        this.set({ ready: false, status: navigator.onLine ? "RECONNECTING" : "OFFLINE" });
        this.retry = setTimeout(() => void this.connect(), Math.min(1000 * 2 ** this.failures++, 10000));
      };
      socket.onerror = () => this.set({ error: "NETWORK_INTERRUPTED" });
      this.renewal = setTimeout(() => socket.close(1000, "Renew authentication"), 240000);
    } catch (error) {
      if (this.stopped) return;
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 401 || status === 403 || status === 404 || status === 409) { this.set({ status: "SYNC_ERROR", canWrite: false, ready: false, error: "ACCESS_REVOKED" }); return; }
      this.set({ status: "OFFLINE", error: "NETWORK_INTERRUPTED" });
      this.retry = setTimeout(() => void this.connect(), Math.min(1000 * 2 ** this.failures++, 10000));
    }
  }
  async waitForSaved() {
    if (!this.queue.length && this.state.ready) return;
    await new Promise<void>((resolve, reject) => {
      const stop = this.subscribe(() => { if (!this.queue.length && this.state.ready) { clearTimeout(timeout); stop(); resolve(); } });
      const timeout = setTimeout(() => { stop(); reject(new Error("SOURCE_NOT_SAVED")); }, 10000);
    });
  }
  destroy() {
    if (this.stopped) return; this.stopped = true; this.controller.abort(); clearTimeout(this.retry); clearTimeout(this.renewal); clearTimeout(this.responseTimer); clearTimeout(this.livenessTimer); this.socket?.close(); this.unsubscribeAuth(); this.doc.off("update", this.onUpdate); this.awareness.off("update", this.onAwareness); this.undoManager.destroy(); this.awareness.destroy(); this.doc.destroy(); this.listeners.clear();
  }
}
