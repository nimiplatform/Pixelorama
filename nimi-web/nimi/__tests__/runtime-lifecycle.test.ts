import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppSessionSnapshot, NimiShellElement } from '@nimiplatform/app-shell';
import {
  applySessionSnapshotTransition,
  getAccountEpoch,
  getActiveNimiOperationCount,
  getActiveViewKey,
  registerActiveNimiOperation,
  resetLifecycleStateForTests,
  startPassiveNimiLifecycleObserver,
} from '../runtime';

function makeSnapshot(
  overrides: {
    revoked?: boolean;
    viewKey?: string | null;
    identityStatus?: 'signed-in' | 'signed-out';
  } = {},
): Pick<NimiAppSessionSnapshot, 'revoked' | 'view' | 'identity'> {
  const viewKey = overrides.viewKey === undefined ? 'view-account-a' : overrides.viewKey;
  const identityStatus = overrides.identityStatus ?? 'signed-in';
  const ac = new AbortController();
  return {
    revoked: overrides.revoked ?? false,
    view: viewKey ? ({ viewKey, scope: null } as unknown as NimiAppSessionSnapshot['view']) : null,
    identity:
      identityStatus === 'signed-out'
        ? { status: 'signed-out' }
        : ({
            status: 'signed-in',
            user: { displayName: 'Alice', accountId: 'acc-a' },
            viewKey: viewKey ?? 'view-account-a',
            signal: ac.signal,
          } as unknown as NimiAppSessionSnapshot['identity']),
  };
}

describe('Pixelorama App Shell 0.28.0 lifecycle observer', () => {
  beforeEach(() => {
    resetLifecycleStateForTests();
  });

  it('treats snapshot.view === null during transient disconnect as non-revocation and preserves accountEpoch', () => {
    const onReset = vi.fn();
    applySessionSnapshotTransition(makeSnapshot(), { onSessionReset: onReset });
    expect(getAccountEpoch()).toBe(0);
    expect(getActiveViewKey()).toBe('view-account-a');

    const res = applySessionSnapshotTransition(
      makeSnapshot({ viewKey: null, revoked: false }),
      { onSessionReset: onReset },
    );
    expect(res).toBeNull();
    expect(getAccountEpoch()).toBe(0);
    expect(getActiveViewKey()).toBe('view-account-a');
    expect(onReset).not.toHaveBeenCalled();

    const res2 = applySessionSnapshotTransition(makeSnapshot(), { onSessionReset: onReset });
    expect(res2).toBeNull();
    expect(getAccountEpoch()).toBe(0);
    expect(onReset).not.toHaveBeenCalled();
  });

  it('increments accountEpoch, aborts in-flight AI work, and resets on snapshot.revoked === true', () => {
    const cancel = vi.fn();
    const onReset = vi.fn();
    registerActiveNimiOperation(cancel);
    applySessionSnapshotTransition(makeSnapshot(), { onSessionReset: onReset });

    const reason = applySessionSnapshotTransition(
      makeSnapshot({ revoked: true, viewKey: null }),
      { onSessionReset: onReset },
    );
    expect(reason).toBe('revoked');
    expect(getAccountEpoch()).toBe(1);
    expect(getActiveViewKey()).toBeNull();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(getActiveNimiOperationCount()).toBe(0);
    expect(onReset).toHaveBeenCalledWith('revoked', 1);
  });

  it('increments accountEpoch and isolates private AI state on cross-account view switch', () => {
    const cancel = vi.fn();
    const onReset = vi.fn();
    applySessionSnapshotTransition(makeSnapshot(), { onSessionReset: onReset });
    registerActiveNimiOperation(cancel);

    const reason = applySessionSnapshotTransition(
      makeSnapshot({ viewKey: 'view-account-b' }),
      { onSessionReset: onReset },
    );
    expect(reason).toBe('account-switched');
    expect(getAccountEpoch()).toBe(1);
    expect(getActiveViewKey()).toBe('view-account-b');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(onReset).toHaveBeenCalledWith('account-switched', 1);
  });

  it('handles passive shell events (transient-disconnect vs signed-out vs nimi:revoked)', async () => {
    const target = new EventTarget();
    const shell = Object.assign(target, { snapshot: makeSnapshot() }) as unknown as NimiShellElement;

    const onTransient = vi.fn();
    const onReset = vi.fn();
    const stop = startPassiveNimiLifecycleObserver({
      onTransientDisconnect: onTransient,
      onSessionReset: onReset,
      resolveShell: async () => shell,
    });

    await Promise.resolve();
    const cancel1 = vi.fn();
    registerActiveNimiOperation(cancel1);

    target.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'transient-disconnect', viewKey: 'view-account-a' },
      }),
    );
    expect(cancel1).toHaveBeenCalledTimes(1);
    expect(onTransient).toHaveBeenCalledTimes(1);
    expect(onReset).not.toHaveBeenCalled();
    expect(getAccountEpoch()).toBe(0);

    target.dispatchEvent(new CustomEvent('nimi:revoked'));
    expect(getAccountEpoch()).toBe(1);
    expect(onReset).toHaveBeenCalledWith('revoked', 1);
    stop();
  });
});
