/**
 * Framework-independent autosave for one existing record, shared by every
 * schedule (salary, other sources, deductions, taxes paid). It holds the rules
 * that must not differ between schedules, so they are written and tested once:
 *
 * - Debounce: a change starts or restarts a short timer; nothing is sent while
 *   the preparer is still typing.
 * - Changed fields only: the PATCH body is `patchFor(lastSaved, current)`, so a
 *   save can never resend a value the preparer did not touch.
 * - Optimistic concurrency: every PATCH carries `If-Match: "<version>"`, and the
 *   version advances only from the server's response.
 * - Serialisation: at most one request is in flight; a change made meanwhile is
 *   queued and sent afterwards against the new version.
 * - 412 (stale): the controller stops. It never retries or overwrites; the
 *   record must be reloaded and `rebase()`d, which discards in-flight results.
 * - Failures keep the last-saved baseline, so a retry resends exactly the same
 *   unsaved fields.
 * - Disposal (unmount): pending timers are cancelled and any response still in
 *   flight is ignored, so a closed form never updates state or the parent.
 *
 * It decides nothing about money or tax: values pass through `parse`, `patchFor`
 * and `getValues`, which the schedule supplies. Nothing is written to browser
 * storage.
 */
export type AutosaveStatus =
  'idle' | 'pending' | 'saving' | 'saved' | 'invalid' | 'conflict' | 'error';

export interface AutosaveSnapshot {
  status: AutosaveStatus;
  message: string | null;
  version: number;
}

export interface AutosaveTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface AutosaveConfig<V> {
  /** Absolute URL of the record, for example `/api/v1/tax-cases/{id}/income-items/{itemId}`. */
  url: string;
  /** Version (ETag) the server currently holds for the record. */
  version: number;
  /** Normalised values the server currently holds. */
  saved: V;
  getValues: () => V;
  parse: (values: V) => { success: true; data: V } | { success: false };
  patchFor: (previous: V, next: V) => Record<string, unknown> | null;
  /** Extra fields forced into the next PATCH (for example resetting a legacy value). */
  forcedPatch?: () => Record<string, unknown> | null;
  onForcedPatchSaved?: () => void;
  request: (url: string, init: RequestInit) => Promise<Response>;
  readProblem: (response: Response) => Promise<string>;
  /** State listener; not called after disposal. */
  onChange: (snapshot: AutosaveSnapshot) => void;
  /** Called after each successful save so the parent can reload. */
  onSaved: () => void;
  messages: { conflict: string; locked: string };
  debounceMs?: number;
  timers?: AutosaveTimers;
}

export const AUTOSAVE_DEBOUNCE_MS = 800;

const DEFAULT_TIMERS: AutosaveTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class AutosaveController<V> {
  private readonly config: AutosaveConfig<V>;
  private readonly timers: AutosaveTimers;
  private version: number;
  private saved: V;
  private status: AutosaveStatus = 'idle';
  private message: string | null = null;
  private timer: unknown = null;
  private flight = 0;
  private flightCounter = 0;
  private flightDone: Promise<void> | null = null;
  private queued = false;
  private epoch = 0;
  private disposed = false;

  constructor(config: AutosaveConfig<V>) {
    this.config = config;
    this.timers = config.timers ?? DEFAULT_TIMERS;
    this.version = config.version;
    this.saved = config.saved;
  }

  get snapshot(): AutosaveSnapshot {
    return { status: this.status, message: this.message, version: this.version };
  }

  /** True while a change exists that the server may not hold yet. */
  get hasUnsaved(): boolean {
    return ['pending', 'saving', 'invalid', 'error', 'conflict'].includes(this.status);
  }

  /** Call whenever a field changes. */
  notifyChange(): void {
    if (this.disposed) return;
    if (this.status === 'conflict') return; // never keep writing against a stale version
    if (this.flight !== 0) {
      this.queued = true;
      return;
    }
    this.clearTimer();
    this.setState('pending', null);
    this.timer = this.timers.set(() => {
      this.timer = null;
      void this.flush();
    }, this.config.debounceMs ?? AUTOSAVE_DEBOUNCE_MS);
  }

  /** Sends any unsaved change now. Resolves true when nothing is left unsaved. */
  async flush(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.status === 'conflict') return false;
    if (this.flight !== 0) {
      this.queued = true;
      return false;
    }
    this.clearTimer();

    const parsed = this.config.parse(this.config.getValues());
    if (!parsed.success) {
      this.setState('invalid', 'Fix the highlighted fields before the change can be saved.');
      return false;
    }
    const values = parsed.data;
    let patch = this.config.patchFor(this.saved, values);
    const forced = this.config.forcedPatch?.() ?? null;
    if (forced) patch = { ...(patch ?? {}), ...forced };
    if (!patch) {
      this.setState('saved', null);
      return true;
    }

    const myFlight = ++this.flightCounter;
    const myEpoch = this.epoch;
    this.flight = myFlight;
    this.setState('saving', null);
    let finish: () => void = () => undefined;
    this.flightDone = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const stale = () => this.disposed || myEpoch !== this.epoch;

    try {
      const response = await this.config.request(this.config.url, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/merge-patch+json',
          'if-match': `"${this.version}"`,
        },
        body: JSON.stringify(patch),
      });
      if (stale()) return false;
      if (!response.ok) {
        if (response.status === 412) {
          this.setState('conflict', this.config.messages.conflict);
        } else if (response.status === 409) {
          this.setState('error', this.config.messages.locked);
        } else {
          const text = await this.config.readProblem(response);
          if (stale()) return false;
          this.setState('error', text);
        }
        return false;
      }
      const record = (await response.json()) as { version: number };
      if (stale()) return false;
      this.version = record.version;
      this.saved = values;
      if (forced) this.config.onForcedPatchSaved?.();
      this.setState('saved', null);
      this.config.onSaved();
      return true;
    } catch (failure) {
      if (stale()) return false;
      this.setState('error', failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      if (this.flight === myFlight) {
        this.flight = 0;
        this.flightDone = null;
        const again = this.queued && !this.disposed && myEpoch === this.epoch;
        this.queued = false;
        if (again) this.notifyChange();
      }
      finish();
    }
  }

  /**
   * Flushes before an editor closes: waits for a request already in flight, then
   * sends whatever is still unsaved. Resolves true when it is safe to close.
   */
  async settle(): Promise<boolean> {
    this.clearTimer();
    if (this.flightDone) await this.flightDone;
    if (this.disposed) return false;
    return this.flush();
  }

  /** Re-sends after a failed save; the baseline is unchanged, so the same fields go again. */
  retry(): Promise<boolean> {
    return this.flush();
  }

  /**
   * Adopts the server's current version and values after a reload (the recovery
   * for a 412). Results of requests started before this call are ignored.
   */
  rebase(version: number, saved: V): void {
    if (this.disposed) return;
    this.epoch += 1;
    this.flight = 0;
    this.flightDone = null;
    this.queued = false;
    this.clearTimer();
    this.version = version;
    this.saved = saved;
    this.setState('idle', null);
  }

  /** Stops everything: no timer fires and no late response touches state or the parent. */
  dispose(): void {
    this.disposed = true;
    this.epoch += 1;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
  }

  private setState(status: AutosaveStatus, message: string | null): void {
    this.status = status;
    this.message = message;
    if (!this.disposed) this.config.onChange(this.snapshot);
  }
}
