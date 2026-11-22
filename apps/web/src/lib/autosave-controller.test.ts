import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOSAVE_DEBOUNCE_MS,
  AutosaveController,
  type AutosaveConfig,
  type AutosaveSnapshot,
} from './autosave-controller';

interface Form {
  amount: string;
  note: string;
}

interface Call {
  url: string;
  ifMatch: string;
  body: Record<string, unknown>;
  respond: (response: Response) => void;
  fail: (error: Error) => void;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A request double whose responses the test resolves explicitly, in any order. */
function harness(overrides: Partial<AutosaveConfig<Form>> = {}) {
  const calls: Call[] = [];
  const states: AutosaveSnapshot[] = [];
  let current: Form = { amount: '100.00', note: '' };
  let saved = 0;
  const config: AutosaveConfig<Form> = {
    url: '/api/v1/tax-cases/c1/income-items/i1',
    version: 1,
    saved: { amount: '100.00', note: '' },
    getValues: () => current,
    parse: (values) =>
      /^\d+(\.\d{1,2})?$/.test(values.amount)
        ? { success: true, data: values }
        : { success: false },
    patchFor: (previous, next) => {
      const patch: Record<string, unknown> = {};
      if (next.amount !== previous.amount) patch['amount'] = next.amount;
      if (next.note !== previous.note) patch['note'] = next.note === '' ? null : next.note;
      return Object.keys(patch).length > 0 ? patch : null;
    },
    request: (url, init) =>
      new Promise<Response>((resolve, reject) => {
        const headers = init.headers as Record<string, string>;
        expect(init.method).toBe('PATCH');
        expect(headers['content-type']).toBe('application/merge-patch+json');
        calls.push({
          url,
          ifMatch: headers['if-match'] as string,
          body: JSON.parse(init.body as string) as Record<string, unknown>,
          respond: resolve,
          fail: reject,
        });
      }),
    readProblem: async (response) => {
      const body = (await response.json()) as { detail?: string };
      return body.detail ?? `Request failed with ${response.status}`;
    },
    onChange: (snapshot) => states.push(snapshot),
    onSaved: () => {
      saved += 1;
    },
    messages: { conflict: 'Changed elsewhere.', locked: 'Case locked.' },
    ...overrides,
  };
  const controller = new AutosaveController<Form>(config);
  return {
    controller,
    calls,
    states,
    saves: () => saved,
    set: (next: Partial<Form>) => {
      current = { ...current, ...next };
      controller.notifyChange();
    },
    last: () => states[states.length - 1],
  };
}

/** Lets awaited promise continuations run without advancing timers. */
const settleMicrotasks = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('debounce', () => {
  it('sends one request after the preparer stops typing, not on every keystroke', async () => {
    const h = harness();
    h.set({ amount: '1' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 1);
    h.set({ amount: '12' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 1);
    h.set({ amount: '125.00' });
    expect(h.calls).toHaveLength(0);
    expect(h.last()?.status).toBe('pending');

    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 1);
    expect(h.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]?.body).toEqual({ amount: '125.00' });
    expect(h.last()?.status).toBe('saving');
  });

  it('sends nothing when the value is changed back to what the server holds', async () => {
    const h = harness();
    h.set({ amount: '200.00' });
    h.set({ amount: '100.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls).toHaveLength(0);
    expect(h.last()?.status).toBe('saved');
  });
});

describe('ETag concurrency', () => {
  it('sends only changed fields with the current version and adopts the returned one', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls[0]).toMatchObject({
      url: '/api/v1/tax-cases/c1/income-items/i1',
      ifMatch: '"1"',
      body: { amount: '150.00' },
    });
    h.calls[0]?.respond(json(200, { version: 2 }));
    await settleMicrotasks();
    expect(h.last()).toEqual({ status: 'saved', message: null, version: 2 });
    expect(h.saves()).toBe(1);

    h.set({ note: 'checked' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls[1]?.ifMatch).toBe('"2"');
    expect(h.calls[1]?.body).toEqual({ note: 'checked' });
  });

  it('serialises: a change during a request waits and is sent against the new version', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls).toHaveLength(1);

    h.set({ amount: '175.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 3);
    expect(h.calls).toHaveLength(1); // still waiting for the first response

    h.calls[0]?.respond(json(200, { version: 2 }));
    await settleMicrotasks();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]).toMatchObject({ ifMatch: '"2"', body: { amount: '175.00' } });
    h.calls[1]?.respond(json(200, { version: 3 }));
    await settleMicrotasks();
    expect(h.last()).toEqual({ status: 'saved', message: null, version: 3 });
  });
});

describe('412 stale-version recovery', () => {
  it('stops on a stale version, never retries, and resumes after a rebase', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    h.calls[0]?.respond(json(412, { detail: 'stale' }));
    await settleMicrotasks();
    expect(h.last()).toEqual({ status: 'conflict', message: 'Changed elsewhere.', version: 1 });
    expect(h.saves()).toBe(0);

    // Further typing while stale sends nothing and does not overwrite anything.
    h.set({ amount: '160.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 5);
    expect(h.calls).toHaveLength(1);
    expect(h.last()?.status).toBe('conflict');
    expect(await h.controller.flush()).toBe(false);

    // After a reload the record is rebased onto the server's version and values.
    h.controller.rebase(5, { amount: '155.00', note: '' });
    expect(h.last()).toEqual({ status: 'idle', message: null, version: 5 });
    h.set({ amount: '160.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls[1]).toMatchObject({ ifMatch: '"5"', body: { amount: '160.00' } });
    h.calls[1]?.respond(json(200, { version: 6 }));
    await settleMicrotasks();
    expect(h.last()).toEqual({ status: 'saved', message: null, version: 6 });
  });

  it('reports a locked case on 409 without treating it as a stale version', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    h.calls[0]?.respond(json(409, { detail: 'locked' }));
    await settleMicrotasks();
    expect(h.last()).toEqual({ status: 'error', message: 'Case locked.', version: 1 });
  });
});

describe('failed-save recovery', () => {
  it('keeps the baseline after a server error so a retry sends the same unsaved fields', async () => {
    const h = harness();
    h.set({ amount: '150.00', note: 'kept' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    h.calls[0]?.respond(json(422, { detail: 'Amount rejected' }));
    await settleMicrotasks();
    expect(h.last()).toEqual({ status: 'error', message: 'Amount rejected', version: 1 });
    expect(h.saves()).toBe(0);

    const retried = h.controller.retry();
    await settleMicrotasks();
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]?.body).toEqual(h.calls[0]?.body);
    expect(h.calls[1]?.ifMatch).toBe('"1"');
    h.calls[1]?.respond(json(200, { version: 2 }));
    expect(await retried).toBe(true);
    expect(h.last()).toEqual({ status: 'saved', message: null, version: 2 });
  });

  it('survives a network failure the same way', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    h.calls[0]?.fail(new Error('Network unreachable'));
    await settleMicrotasks();
    expect(h.last()).toEqual({ status: 'error', message: 'Network unreachable', version: 1 });
    const retried = h.controller.retry();
    await settleMicrotasks();
    h.calls[1]?.respond(json(200, { version: 2 }));
    expect(await retried).toBe(true);
  });

  it('holds an invalid value back instead of sending it', async () => {
    const h = harness();
    h.set({ amount: '12x' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls).toHaveLength(0);
    expect(h.last()).toMatchObject({ status: 'invalid' });
    h.set({ amount: '120.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls).toHaveLength(1);
  });
});

describe('unmount and pending requests', () => {
  it('cancels a pending timer on dispose so nothing is sent', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    h.controller.dispose();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 3);
    expect(h.calls).toHaveLength(0);
  });

  it('ignores the response of a request still in flight after dispose', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    const before = h.states.length;
    h.controller.dispose();
    h.calls[0]?.respond(json(200, { version: 2 }));
    await settleMicrotasks();
    expect(h.states).toHaveLength(before);
    expect(h.saves()).toBe(0);
  });

  it('does not queue or send a follow-up after dispose', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    h.set({ amount: '175.00' }); // queued behind the in-flight request
    h.controller.dispose();
    h.calls[0]?.respond(json(200, { version: 2 }));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 3);
    expect(h.calls).toHaveLength(1);
  });

  it('settle waits for the request in flight, then sends what is still unsaved', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    h.set({ note: 'late' });
    const settled = h.controller.settle();
    await settleMicrotasks();
    expect(h.calls).toHaveLength(1);
    h.calls[0]?.respond(json(200, { version: 2 }));
    await settleMicrotasks();
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]).toMatchObject({ ifMatch: '"2"', body: { note: 'late' } });
    h.calls[1]?.respond(json(200, { version: 3 }));
    expect(await settled).toBe(true);
  });

  it('settle reports that it is not safe to close when the record is stale', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    const settled = h.controller.settle();
    await settleMicrotasks();
    h.calls[0]?.respond(json(412, {}));
    expect(await settled).toBe(false);
    expect(h.last()?.status).toBe('conflict');
  });
});

describe('stale-response protection', () => {
  it('ignores a response that arrives after the record was rebased', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    const old = h.calls[0];
    h.controller.rebase(7, { amount: '300.00', note: '' });
    const states = h.states.length;
    old?.respond(json(200, { version: 2 }));
    await settleMicrotasks();
    expect(h.states).toHaveLength(states);
    expect(h.controller.snapshot).toEqual({ status: 'idle', message: null, version: 7 });
    expect(h.saves()).toBe(0);

    h.set({ amount: '310.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls[1]?.ifMatch).toBe('"7"');
  });

  it('ignores a late 412 from before the rebase instead of reporting a conflict', async () => {
    const h = harness();
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    const old = h.calls[0];
    h.controller.rebase(3, { amount: '150.00', note: '' });
    old?.respond(json(412, {}));
    await settleMicrotasks();
    expect(h.controller.snapshot.status).toBe('idle');
  });
});

describe('multiple schedule instances', () => {
  it('keeps versions, timers and requests independent per record', async () => {
    const a = harness({ url: '/api/v1/tax-cases/c1/income-items/a', version: 1 });
    const b = harness({
      url: '/api/v1/tax-cases/c1/deductions/b',
      version: 9,
      saved: { amount: '100.00', note: '' },
    });
    a.set({ amount: '111.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS / 2);
    b.set({ amount: '222.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS / 2);
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(0); // its own debounce has not elapsed

    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS / 2);
    expect(b.calls).toHaveLength(1);
    expect(a.calls[0]).toMatchObject({
      url: '/api/v1/tax-cases/c1/income-items/a',
      ifMatch: '"1"',
    });
    expect(b.calls[0]).toMatchObject({ url: '/api/v1/tax-cases/c1/deductions/b', ifMatch: '"9"' });

    // One record going stale does not affect the other, and responses can arrive crossed.
    b.calls[0]?.respond(json(200, { version: 10 }));
    a.calls[0]?.respond(json(412, {}));
    await settleMicrotasks();
    expect(a.last()?.status).toBe('conflict');
    expect(b.last()).toEqual({ status: 'saved', message: null, version: 10 });

    b.controller.dispose();
    a.set({ amount: '112.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 2);
    expect(a.calls).toHaveLength(1); // stale record still sends nothing
  });
});

describe('forced patch', () => {
  it('adds the forced fields once and reports when they were saved', async () => {
    let pending = true;
    const onSaved = vi.fn(() => {
      pending = false;
    });
    const h = harness({
      forcedPatch: () => (pending ? { exemptAmount: '0.00' } : null),
      onForcedPatchSaved: onSaved,
    });
    h.set({ amount: '150.00' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls[0]?.body).toEqual({ amount: '150.00', exemptAmount: '0.00' });
    h.calls[0]?.respond(json(200, { version: 2 }));
    await settleMicrotasks();
    expect(onSaved).toHaveBeenCalledTimes(1);

    h.set({ note: 'next' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(h.calls[1]?.body).toEqual({ note: 'next' });
  });
});
