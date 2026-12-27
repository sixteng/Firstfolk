import { Status } from '@game/production';
import { describe, expect, it } from 'vitest';
import { statusText } from '../catalog';
import { isClosed, stoppedAlert, StoppedTracker } from './stoppedBuildings';

describe('stopped buildings', () => {
  it('reports a building only once it has been stopped long enough, and forgets it when it works again', () => {
    const t = new StoppedTracker();
    t.update(
      [
        { id: 1, status: Status.NoTools },
        { id: 2, status: Status.Working },
      ],
      0,
    );
    expect(t.stopped(599, 600)).toEqual([]);
    t.update(
      [
        { id: 1, status: Status.NoTools },
        { id: 2, status: Status.AtMax },
      ],
      600,
    );
    expect(t.stopped(600, 600)).toEqual([{ id: 1, status: Status.NoTools, since: 0 }]);
    // A new reason starts the wait over.
    t.update([{ id: 1, status: Status.DoorstepFull }], 700);
    expect(t.stopped(700, 600)).toEqual([]);
    t.update([{ id: 1, status: Status.Working }], 1400);
    expect(t.stopped(1400, 0)).toEqual([]);
  });

  it('calls a building closed only when the player wants no workers there', () => {
    expect(isClosed({ workersWanted: 0 })).toBe(true);
    expect(isClosed({ workersWanted: 1 })).toBe(false);
  });

  it('counts the reasons, most first, and turns red when half have stopped', () => {
    const a = stoppedAlert(
      [
        { id: 1, status: Status.NoTools },
        { id: 2, status: Status.NoResource },
        { id: 3, status: Status.NoTools },
      ],
      10,
      statusText,
    )!;
    expect(a.text).toBe('3 buildings stopped');
    expect(a.detail).toBe('2 no tools · 1 no resource nearby. Click to show them one by one.');
    expect(a.severity).toBe('warn');
    expect(a.keys).toEqual([`stopped:${Status.NoTools}`, `stopped:${Status.NoResource}`]);
    // Waiting for goods is no news, unless half the town stands still.
    const waiting = [{ id: 1, status: Status.WaitingForInputs }];
    expect(stoppedAlert(waiting, 10, statusText)!.keys).toEqual([]);
    expect(stoppedAlert(waiting, 2, statusText)!.keys).toEqual(['stopped']);
    expect(stoppedAlert([{ id: 1, status: Status.NoWorkers }], 2, statusText)!.severity).toBe('danger');
    expect(stoppedAlert([], 2, statusText)).toBeNull();
  });
});
