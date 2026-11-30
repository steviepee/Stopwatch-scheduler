import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import RecordingsScreen from '../app/(tabs)/recordings';
import { createQueryClient } from '../services/queryClient';
import { useCreateSession } from '../services/mutations';
import { sessionAPI, taskAPI } from '../services/api';
import type { StopwatchSession, Task } from '../types';

// P8c contract: `src/app/(tabs)/recordings.tsx` lists sessions newest first
// with name/duration/date/activity name, a client-side search filter, a
// client-side date-range filter, long-press delete, and "pending" rows
// sourced from the mutation cache (not only optimistic `['sessions']` rows,
// since a mutation restored after process death carries no optimistic row).
//
// B9 contract (hand-entered Recording, D47): an "Add manually" button
// (`btn-add-manual`) opens a form (`manual-form`) with a name (`manual-name`),
// an optional Activity picker like the stopwatch save's (`manual-activity-search`,
// `manual-activity-none`, one `manual-activity-{id}` row per Activity), a
// duration in hours and minutes (`manual-hours`, `manual-minutes`), and a start
// date and time (PickerFields `manual-start-date` and `manual-start-time`). The
// start prefills to now minus the duration and follows the duration until the
// user picks a start date or time; after that it stays put. Save
// (`btn-manual-save`) calls `sessionAPI.create` directly (not the offline queue,
// so a failure is visible) with `name`, `duration` in seconds, `start_time`,
// `end_time` = start + duration, both UTC `Z`, and `task_id` only when an
// Activity is chosen. Save is disabled at zero duration. A failed save shows
// `manual-save-error` and keeps the form and its values.
//
// B30 contract: `manual-hours` and `manual-minutes` start empty (value '') with a placeholder of
// '0', so typing does not append to a 0. An empty field counts as 0.
//
// B37 contract (D78): tapping a Recording row opens `session-actions`. With no Activity:
// `action-attach` ("Attach to Activity") opens a search picker (`action-picker-search`,
// `action-picker-<task_id>` rows) that sends `PUT { task_id }`; `action-make-activity` ("Make it
// an Activity", or "Attach to <name>" when the trimmed name matches one case-insensitively)
// sends `PUT { new_activity_name }` or `PUT { task_id }` to match. With an Activity:
// `action-change` opens the same picker (current Activity's row reads "<name> (current)") and
// `action-detach` sends `PUT { task_id: null }`. On success the sheet closes and the row's
// Activity label updates.
jest.mock('../services/api', () => ({
  sessionAPI: { getAll: jest.fn(), delete: jest.fn(), create: jest.fn(), update: jest.fn() },
  taskAPI: { getAll: jest.fn() },
}));

// B77 (D140): landscape. `useWindowDimensions` is mocked via a lazy Proxy over the real
// `react-native` module (see CoachScreen.test.tsx's B71 note on why not a spread).
jest.mock('react-native', () => {
  const RNActual = jest.requireActual('react-native');
  return new Proxy(RNActual, {
    get(target, prop, receiver) {
      if (prop === 'useWindowDimensions') return () => ({ width: 844, height: 390, scale: 2, fontScale: 1 });
      return Reflect.get(target, prop, receiver);
    },
  });
});

let mockPickerValue = new Date('2026-01-01T00:00:00.000Z');
jest.mock('@react-native-community/datetimepicker', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    __esModule: true,
    default: ({ testID, onChange }: { testID: string; onChange: (e: unknown, d: Date) => void }) =>
      ReactLib.createElement(RN.Pressable, {
        testID,
        accessibilityRole: 'button',
        onPress: () => onChange({ type: 'set' }, mockPickerValue),
      }),
  };
});

const mockedGetAll = sessionAPI.getAll as jest.Mock;
const mockedDelete = sessionAPI.delete as jest.Mock;
const mockedCreate = sessionAPI.create as jest.Mock;
const mockedUpdate = sessionAPI.update as jest.Mock;
const mockedTasksGetAll = taskAPI.getAll as jest.Mock;

const GYM: Task = {
  id: 7,
  name: 'Gym',
  average_duration: 1800,
  total_recordings: 3,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const READING: Task = { ...GYM, id: 8, name: 'Reading', average_duration: 900, total_recordings: 5 };

const LAUNDRY: Task = { ...GYM, id: 9, name: 'Laundry' };

function session(overrides: Partial<StopwatchSession>): StopwatchSession {
  return {
    id: 1,
    name: 'Session',
    duration: 300,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const READING_SESSION = session({ id: 1, name: 'Reading', duration: 900, task_id: 8, created_at: '2026-01-01T10:00:00.000Z' });
const GYM_SESSION = session({ id: 2, name: 'Gym', duration: 1800, task_id: 7, created_at: '2026-01-03T10:00:00.000Z' });
const BREAK_SESSION = session({ id: 3, name: 'Quick Break', duration: 300, created_at: '2026-01-02T10:00:00.000Z' });

// B51 (D81) fixtures: a Recording with `pomodoro_work_intervals` set. Also used by the B73
// section split (D133) — these now live under the Pomodoro section, not Recordings.
const POMODORO_SESSION = session({
  id: 4,
  name: 'Gym',
  duration: 6000,
  task_id: 7,
  created_at: '2026-01-04T10:00:00.000Z',
  pomodoro_work_intervals: 4,
  pomodoro_breaks: 3,
  pomodoro_break_seconds: 900,
});

const ONE_INTERVAL_SESSION = session({
  id: 5,
  name: 'Reading',
  duration: 1500,
  task_id: 8,
  created_at: '2026-01-05T10:00:00.000Z',
  pomodoro_work_intervals: 1,
  pomodoro_breaks: 0,
  pomodoro_break_seconds: 0,
});

// B73 (D133, D135) fixtures: two Recordings in February 2026 local time, one in January 2026,
// so the month groups split 2-and-1 with February (newest) open by default and January collapsed.
const FEB_SESSION_1 = session({ id: 11, name: 'February Swim', duration: 600, created_at: '2026-02-05T10:00:00.000Z' });
const FEB_SESSION_2 = session({ id: 12, name: 'February Walk', duration: 900, created_at: '2026-02-20T10:00:00.000Z' });
const JAN_SESSION = session({ id: 10, name: 'January Run', duration: 1200, created_at: '2026-01-15T10:00:00.000Z' });

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

async function renderScreen(queryClient: QueryClient = client()) {
  const view = await render(
    <QueryClientProvider client={queryClient}>
      <RecordingsScreen />
    </QueryClientProvider>
  );
  return { view, queryClient };
}

beforeEach(() => {
  mockedGetAll.mockReset();
  mockedDelete.mockReset();
  mockedCreate.mockReset();
  mockedUpdate.mockReset();
  mockedTasksGetAll.mockReset();
  mockedTasksGetAll.mockResolvedValue([GYM, READING]);
  mockPickerValue = new Date('2026-01-01T00:00:00.000Z');
  onlineManager.setOnline(true);
});

describe('recordings list', () => {
  it('renders newest first with name, duration, date, and activity name', async () => {
    mockedGetAll.mockResolvedValue([READING_SESSION, GYM_SESSION, BREAK_SESSION]);
    await renderScreen();

    await screen.findByTestId('session-row-2');
    const rows = screen.getAllByTestId(/^session-row-\d+$/);
    expect(rows.map((r) => r.props.testID)).toEqual(['session-row-2', 'session-row-3', 'session-row-1']);

    expect(screen.getByTestId('session-name-2')).toHaveTextContent('Gym');
    expect(screen.getByTestId('session-duration-2')).toHaveTextContent('30:00');
    expect(screen.getByTestId('session-date-2')).toHaveTextContent('2026-01-03');
    expect(screen.getByTestId('session-activity-2')).toHaveTextContent('Gym');

    expect(screen.getByTestId('session-activity-3')).toHaveTextContent('—');
  });
});

describe('recordings search', () => {
  it('narrows the list by name and clearing restores it', async () => {
    mockedGetAll.mockResolvedValue([READING_SESSION, GYM_SESSION, BREAK_SESSION]);
    await renderScreen();

    await screen.findByTestId('session-row-2');
    await fireEvent.changeText(screen.getByTestId('input-search'), 'gym');

    expect(screen.getByTestId('session-row-2')).toBeTruthy();
    expect(screen.queryByTestId('session-row-1')).toBeNull();
    expect(screen.queryByTestId('session-row-3')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('input-search'), '');

    expect(screen.getAllByTestId(/^session-row-\d+$/)).toHaveLength(3);
  });
});

describe('recordings date range', () => {
  it('excludes items outside the selected date range', async () => {
    mockedGetAll.mockResolvedValue([READING_SESSION, GYM_SESSION, BREAK_SESSION]);
    await renderScreen();

    await screen.findByTestId('session-row-2');

    mockPickerValue = new Date('2026-01-02T00:00:00.000Z');
    await fireEvent.press(screen.getByTestId('picker-date-from-open'));
    await fireEvent.press(screen.getByTestId('picker-date-from'));
    mockPickerValue = new Date('2026-01-03T00:00:00.000Z');
    await fireEvent.press(screen.getByTestId('picker-date-to-open'));
    await fireEvent.press(screen.getByTestId('picker-date-to'));

    expect(screen.getByTestId('session-row-2')).toBeTruthy();
    expect(screen.getByTestId('session-row-3')).toBeTruthy();
    expect(screen.queryByTestId('session-row-1')).toBeNull();
  });
});

// B47 (D89): the long press asks first. `Alert.alert('Delete Recording',
// 'Delete "<name>"? This cannot be undone.', [Cancel (cancel), Delete
// (destructive)])`; only Delete calls `sessionAPI.delete`.
describe('recordings delete', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  function alertButtons(): { text: string; style?: string; onPress?: () => void }[] {
    return alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2];
  }

  function pressAlertButton(text: string) {
    const button = alertButtons().find((b) => b.text === text);
    if (!button) throw new Error(`No "${text}" button`);
    button.onPress?.();
  }

  it('long-press asks before deleting', async () => {
    mockedGetAll.mockResolvedValue([READING_SESSION, GYM_SESSION, BREAK_SESSION]);
    await renderScreen();

    await screen.findByTestId('session-row-2');
    await fireEvent(screen.getByTestId('session-row-2'), 'longPress');

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message] = alertSpy.mock.calls[0];
    expect(title).toBe('Delete Recording');
    expect(message).toBe('Delete "Gym"? This cannot be undone.');
    expect(alertButtons().map((b) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Delete', 'destructive'],
    ]);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  it('Cancel deletes nothing', async () => {
    mockedGetAll.mockResolvedValue([READING_SESSION, GYM_SESSION, BREAK_SESSION]);
    await renderScreen();

    await screen.findByTestId('session-row-2');
    await fireEvent(screen.getByTestId('session-row-2'), 'longPress');
    pressAlertButton('Cancel');

    expect(mockedDelete).not.toHaveBeenCalled();
    expect(screen.getByTestId('session-row-2')).toBeTruthy();
  });

  it('Delete deletes via the API and removes the row', async () => {
    mockedGetAll.mockResolvedValueOnce([READING_SESSION, GYM_SESSION, BREAK_SESSION]);
    mockedGetAll.mockResolvedValueOnce([READING_SESSION, BREAK_SESSION]);
    mockedDelete.mockResolvedValue(undefined);
    await renderScreen();

    await screen.findByTestId('session-row-2');
    await fireEvent(screen.getByTestId('session-row-2'), 'longPress');
    pressAlertButton('Delete');

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(2));
    await waitFor(() => expect(screen.queryByTestId('session-row-2')).toBeNull());
  });
});

describe('recordings pending marker', () => {
  const wrapper = ({ children, queryClient }: { children: React.ReactNode; queryClient: QueryClient }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('shows a paused createSession mutation as a pending row even with no optimistic row in the sessions cache', async () => {
    const qc = createQueryClient();
    mockedGetAll.mockResolvedValue([]);

    const hook = await renderHook(() => useCreateSession(), {
      wrapper: ({ children }) => wrapper({ children, queryClient: qc }),
    });
    onlineManager.setOnline(false);

    await act(async () => {
      hook.result.current.mutate({
        name: 'Yoga',
        duration: 600,
        start_time: '2026-01-04T08:00:00.000Z',
        end_time: '2026-01-04T08:10:00.000Z',
      });
    });
    await waitFor(() => expect(hook.result.current.isPaused).toBe(true));

    // Simulate a mutation restored after process death: no optimistic row.
    qc.setQueryData(['sessions'], []);

    await renderScreen(qc);

    await screen.findByText('Yoga');
    expect(screen.getByTestId(/^session-pending-/)).toBeTruthy();

    qc.getMutationCache().getAll().forEach((m) => m.destroy());
    qc.clear();
  });

  it('renders a live offline save once and does not crash on it', async () => {
    const qc = createQueryClient();
    mockedGetAll.mockResolvedValue([GYM_SESSION]);

    const hook = await renderHook(() => useCreateSession(), {
      wrapper: ({ children }) => wrapper({ children, queryClient: qc }),
    });
    onlineManager.setOnline(false);

    await act(async () => {
      hook.result.current.mutate({
        name: 'Deep work',
        duration: 600,
        start_time: '2026-09-08T08:00:00.000Z',
        end_time: '2026-09-08T08:10:00.000Z',
      });
    });
    await waitFor(() => expect(hook.result.current.isPaused).toBe(true));

    // The live offline state, left exactly as the mutation leaves it. An earlier
    // version wrote a partial row into ['sessions'] here, which crashed this
    // render on `created_at` and showed the recording twice.
    await renderScreen(qc);

    await screen.findByText('Deep work');
    expect(screen.getAllByText('Deep work')).toHaveLength(1);
    expect(screen.getAllByTestId(/^session-pending-/)).toHaveLength(1);

    qc.getMutationCache().getAll().forEach((m) => m.destroy());
    qc.clear();
  });
});

describe('hand-entered recording', () => {
  function manualClient() {
    return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  }

  async function openForm() {
    mockedGetAll.mockResolvedValue([]);
    await renderScreen(manualClient());
    await fireEvent.press(await screen.findByTestId('btn-add-manual'));
    await screen.findByTestId('manual-form');
  }

  async function setDuration(hours: string, minutes: string) {
    await fireEvent.changeText(screen.getByTestId('manual-hours'), hours);
    await fireEvent.changeText(screen.getByTestId('manual-minutes'), minutes);
  }

  async function pickStart(local: Date) {
    mockPickerValue = local;
    await fireEvent.press(screen.getByTestId('manual-start-date-open'));
    await fireEvent.press(screen.getByTestId('manual-start-date'));
    await fireEvent.press(screen.getByTestId('manual-start-time-open'));
    await fireEvent.press(screen.getByTestId('manual-start-time'));
  }

  function sentBody() {
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    return mockedCreate.mock.calls[0][0];
  }

  it('prefills the start to now minus the duration and tracks duration changes', async () => {
    mockedCreate.mockResolvedValue(session({ id: 50 }));
    const before = Date.now();
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Run');
    await setDuration('1', '30');
    await fireEvent.changeText(screen.getByTestId('manual-minutes'), '45');
    const after = Date.now();
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    const body = sentBody();
    const durationMs = (1 * 3600 + 45 * 60) * 1000;
    expect(body.duration).toBe(6300);
    expect(body.start_time).toMatch(/Z$/);
    expect(body.end_time).toMatch(/Z$/);
    const start = new Date(body.start_time).getTime();
    // The start may be truncated to the minute.
    expect(start).toBeGreaterThanOrEqual(before - durationMs - 60_000);
    expect(start).toBeLessThanOrEqual(after - durationMs);
    expect(new Date(body.end_time).getTime() - start).toBe(durationMs);
  });

  it('stops tracking the duration once the user edits the start', async () => {
    mockedCreate.mockResolvedValue(session({ id: 51 }));
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Run');
    await setDuration('0', '20');
    const picked = new Date(2026, 8, 27, 6, 15);
    await pickStart(picked);
    await setDuration('1', '0');
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    const body = sentBody();
    expect(body.duration).toBe(3600);
    expect(body.start_time).toBe(picked.toISOString());
    expect(body.end_time).toBe(new Date(picked.getTime() + 3600_000).toISOString());
  });

  it('sends task_id when an Activity is chosen', async () => {
    mockedCreate.mockResolvedValue(session({ id: 52 }));
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Leg day');
    await fireEvent.press(await screen.findByTestId('manual-activity-7'));
    await setDuration('0', '40');
    const picked = new Date(2026, 8, 28, 7, 0);
    await pickStart(picked);
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(sentBody()).toEqual({
      name: 'Leg day',
      duration: 2400,
      start_time: picked.toISOString(),
      end_time: new Date(picked.getTime() + 2400_000).toISOString(),
      task_id: 7,
    });
  });

  it('sends no task_id without an Activity', async () => {
    mockedCreate.mockResolvedValue(session({ id: 53 }));
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Walk');
    await fireEvent.press(await screen.findByTestId('manual-activity-7'));
    await fireEvent.press(screen.getByTestId('manual-activity-none'));
    await setDuration('0', '15');
    const picked = new Date(2026, 8, 28, 12, 30);
    await pickStart(picked);
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    const body = sentBody();
    expect(body).toEqual({
      name: 'Walk',
      duration: 900,
      start_time: picked.toISOString(),
      end_time: new Date(picked.getTime() + 900_000).toISOString(),
    });
    expect('task_id' in body).toBe(false);
  });

  it('shows "+ New Activity: \'Laundry\'" when the typed name matches no Activity, and selecting it sends new_activity_name with no task_id (B36, D76, D77)', async () => {
    mockedCreate.mockResolvedValue(session({ id: 60 }));
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Laundry');
    await screen.findByText("+ New Activity: 'Laundry'");
    await fireEvent.press(screen.getByTestId('manual-activity-new'));
    await setDuration('0', '10');
    const picked = new Date(2026, 8, 29, 9, 0);
    await pickStart(picked);
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    const body = sentBody();
    expect(body.new_activity_name).toBe('Laundry');
    expect('task_id' in body).toBe(false);
  });

  it('shows no new-Activity row for a blank name', async () => {
    await openForm();

    expect(screen.queryByTestId('manual-activity-new')).toBeNull();
  });

  it('name "laundry " with Activity "Laundry" present shows no new row, and offers "Attach to Laundry"', async () => {
    mockedTasksGetAll.mockResolvedValue([GYM, READING, LAUNDRY]);
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'laundry ');

    expect(screen.queryByTestId('manual-activity-new')).toBeNull();
    await screen.findByText('Attach to Laundry');
    expect(screen.queryByText('Laundry')).toBeNull();
  });

  it('selecting "Attach to <name>" sends task_id and no new_activity_name, as today', async () => {
    mockedCreate.mockResolvedValue(session({ id: 61 }));
    mockedTasksGetAll.mockResolvedValue([GYM, READING, LAUNDRY]);
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'laundry ');
    await fireEvent.press(await screen.findByText('Attach to Laundry'));
    await setDuration('0', '10');
    const picked = new Date(2026, 8, 29, 9, 30);
    await pickStart(picked);
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    const body = sentBody();
    expect(body.task_id).toBe(LAUNDRY.id);
    expect(body.new_activity_name).toBeUndefined();
  });

  it('disables Save at zero duration', async () => {
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Nothing');
    await setDuration('0', '0');

    expect(screen.getByTestId('btn-manual-save')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('btn-manual-save'));
    expect(mockedCreate).not.toHaveBeenCalled();

    await setDuration('0', '5');
    expect(screen.getByTestId('btn-manual-save')).toBeEnabled();
  });

  it('shows an error on a failed save and keeps the form', async () => {
    mockedCreate.mockRejectedValue(new Error('Network Error'));
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Swim');
    await setDuration('0', '30');
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await screen.findByTestId('manual-save-error');
    expect(screen.getByTestId('manual-form')).toBeTruthy();
    expect(screen.getByTestId('manual-name').props.value).toBe('Swim');
    expect(screen.getByTestId('manual-minutes').props.value).toBe('30');
    expect(screen.getByTestId('btn-manual-save')).toBeEnabled();
  });

  it('starts hours and minutes empty with a placeholder of 0', async () => {
    await openForm();

    for (const id of ['manual-hours', 'manual-minutes']) {
      const field = screen.getByTestId(id);
      expect(field.props.value).toBe('');
      expect(field.props.placeholder).toBe('0');
    }
  });

  it('counts an empty hours field as 0', async () => {
    mockedCreate.mockResolvedValue(session({ id: 54 }));
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Stretch');
    await fireEvent.changeText(screen.getByTestId('manual-minutes'), '15');
    expect(screen.getByTestId('manual-hours').props.value).toBe('');
    await fireEvent.press(screen.getByTestId('btn-manual-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(sentBody().duration).toBe(900);
  });

  it('disables Save while both duration fields are empty', async () => {
    await openForm();

    await fireEvent.changeText(screen.getByTestId('manual-name'), 'Nothing');
    expect(screen.getByTestId('btn-manual-save')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('manual-minutes'), '5');
    expect(screen.getByTestId('btn-manual-save')).toBeEnabled();
    await fireEvent.changeText(screen.getByTestId('manual-minutes'), '');
    expect(screen.getByTestId('btn-manual-save')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('btn-manual-save'));
    expect(mockedCreate).not.toHaveBeenCalled();
  });
});

describe('recording actions (B37, D78)', () => {
  it('offers Attach to Activity and Make it an Activity for a Recording with no Activity', async () => {
    mockedGetAll.mockResolvedValue([BREAK_SESSION]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-3'));
    await screen.findByTestId('session-actions');

    expect(screen.getByTestId('action-attach')).toBeTruthy();
    expect(screen.getByTestId('action-make-activity')).toBeTruthy();
    expect(screen.queryByTestId('action-change')).toBeNull();
    expect(screen.queryByTestId('action-detach')).toBeNull();
  });

  it('offers Change Activity and Detach for an attached Recording', async () => {
    mockedGetAll.mockResolvedValue([GYM_SESSION]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-2'));
    await screen.findByTestId('session-actions');

    expect(screen.getByTestId('action-change')).toBeTruthy();
    expect(screen.getByTestId('action-detach')).toBeTruthy();
    expect(screen.queryByTestId('action-attach')).toBeNull();
    expect(screen.queryByTestId('action-make-activity')).toBeNull();
  });

  it('Attach to Activity opens a search picker; choosing an Activity sends task_id', async () => {
    mockedUpdate.mockResolvedValue({ ...BREAK_SESSION, task_id: 7 });
    mockedGetAll.mockResolvedValueOnce([BREAK_SESSION]);
    mockedGetAll.mockResolvedValueOnce([{ ...BREAK_SESSION, task_id: 7 }]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-3'));
    await fireEvent.press(await screen.findByTestId('action-attach'));
    await fireEvent.changeText(await screen.findByTestId('action-picker-search'), 'gy');
    await screen.findByTestId('action-picker-7');
    expect(screen.queryByTestId('action-picker-8')).toBeNull();
    await fireEvent.press(screen.getByTestId('action-picker-7'));

    expect(mockedUpdate).toHaveBeenCalledWith(3, { task_id: 7 });
    await waitFor(() => expect(screen.queryByTestId('session-actions')).toBeNull());
  });

  it('Make it an Activity sends new_activity_name when the trimmed name matches no Activity', async () => {
    mockedUpdate.mockResolvedValue({ ...BREAK_SESSION, task_id: 99 });
    mockedGetAll.mockResolvedValue([BREAK_SESSION]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-3'));
    await fireEvent.press(await screen.findByTestId('action-make-activity'));

    expect(mockedUpdate).toHaveBeenCalledWith(3, { new_activity_name: 'Quick Break' });
  });

  it('Make it an Activity reads "Attach to <name>" and sends task_id when the name matches an Activity (D77)', async () => {
    const matching = session({ id: 4, name: 'gym ', duration: 300 });
    mockedUpdate.mockResolvedValue({ ...matching, task_id: 7 });
    mockedGetAll.mockResolvedValue([matching]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-4'));
    await screen.findByText('Attach to Gym');
    await fireEvent.press(screen.getByTestId('action-make-activity'));

    expect(mockedUpdate).toHaveBeenCalledWith(4, { task_id: 7 });
  });

  it('Change Activity opens the picker with the current Activity marked, and switching sends the new task_id', async () => {
    mockedUpdate.mockResolvedValue({ ...GYM_SESSION, task_id: 8 });
    mockedGetAll.mockResolvedValue([GYM_SESSION]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-2'));
    await fireEvent.press(await screen.findByTestId('action-change'));

    await screen.findByText('Gym (current)');
    await fireEvent.press(await screen.findByTestId('action-picker-8'));

    expect(mockedUpdate).toHaveBeenCalledWith(2, { task_id: 8 });
  });

  it('Detach sends task_id: null', async () => {
    mockedUpdate.mockResolvedValue({ ...GYM_SESSION, task_id: undefined });
    mockedGetAll.mockResolvedValue([GYM_SESSION]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-2'));
    await fireEvent.press(await screen.findByTestId('action-detach'));

    expect(mockedUpdate).toHaveBeenCalledWith(2, { task_id: null });
  });

  it('closes the sheet and shows the updated Activity on the row after a successful change', async () => {
    mockedUpdate.mockResolvedValue({ ...BREAK_SESSION, task_id: 7 });
    mockedGetAll.mockResolvedValueOnce([BREAK_SESSION]);
    mockedGetAll.mockResolvedValueOnce([{ ...BREAK_SESSION, task_id: 7 }]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('session-row-3'));
    await fireEvent.press(await screen.findByTestId('action-attach'));
    await fireEvent.press(await screen.findByTestId('action-picker-7'));

    await waitFor(() => expect(screen.queryByTestId('session-actions')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('session-activity-3')).toHaveTextContent('Gym'));
  });
});

// B51 (D81): a Recording with `pomodoro_work_intervals` shows `session-pomodoro-<id>` under its
// name: `Pomodoro · N × avg Xm work · avg break Ym`, X = duration / N and Y = break seconds /
// breaks, both in whole minutes (rounded). ` · avg break Ym` is omitted when `pomodoro_breaks`
// is 0. A plain Recording has no such line. Since B73 (D133) these Recordings live under the
// Pomodoro section, so each test switches to it first.
describe('recordings Pomodoro summary', () => {
  it('shows the summary line on a Pomodoro Recording and none on a plain one', async () => {
    mockedGetAll.mockResolvedValue([POMODORO_SESSION, BREAK_SESSION]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('section-pomodoro'));
    await screen.findByTestId('session-row-4');
    expect(screen.getByTestId('session-pomodoro-4')).toHaveTextContent(
      'Pomodoro · 4 × avg 25m work · avg break 5m'
    );
    expect(screen.queryByTestId('session-row-3')).toBeNull();
  });

  it('omits the average break when there were no breaks', async () => {
    mockedGetAll.mockResolvedValue([ONE_INTERVAL_SESSION]);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('section-pomodoro'));
    await screen.findByTestId('session-row-5');
    expect(screen.getByTestId('session-pomodoro-5')).toHaveTextContent('Pomodoro · 1 × avg 25m work');
    expect(screen.getByTestId('session-pomodoro-5')).not.toHaveTextContent(/avg break/);
  });
});

// B73 (D133, D135): a two-way switch (`section-recordings` / `section-pomodoro`, default
// Recordings, selected one carrying `accessibilityState.selected: true`) splits the list by
// whether `pomodoro_work_intervals` is set; the visible list groups by local month of
// `created_at`, newest first, each group a header `month-<YYYY-MM>` reading
// `<Month YYYY> · <count>`; the newest group starts open, older ones closed until their header
// is pressed; search or a date filter forces open every group with a match.
describe('recordings sections and month groups (B73)', () => {
  it('default section hides Pomodoro Recordings; the Pomodoro section shows only them', async () => {
    mockedGetAll.mockResolvedValue([BREAK_SESSION, POMODORO_SESSION]);
    await renderScreen();

    await screen.findByTestId('session-row-3');
    expect(screen.getByTestId('section-recordings').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('section-pomodoro').props.accessibilityState?.selected).toBe(false);
    expect(screen.queryByTestId('session-row-4')).toBeNull();

    await fireEvent.press(screen.getByTestId('section-pomodoro'));

    expect(screen.getByTestId('section-pomodoro').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('section-recordings').props.accessibilityState?.selected).toBe(false);
    await screen.findByTestId('session-row-4');
    expect(screen.queryByTestId('session-row-3')).toBeNull();
  });

  it('months group newest first with counts; only the newest is open; a header press toggles', async () => {
    mockedGetAll.mockResolvedValue([JAN_SESSION, FEB_SESSION_1, FEB_SESSION_2]);
    await renderScreen();

    await screen.findByTestId('session-row-11');
    const headers = screen.getAllByTestId(/^month-\d{4}-\d{2}$/);
    expect(headers.map((h) => h.props.testID)).toEqual(['month-2026-02', 'month-2026-01']);
    expect(screen.getByTestId('month-2026-02')).toHaveTextContent('February 2026 · 2');
    expect(screen.getByTestId('month-2026-01')).toHaveTextContent('January 2026 · 1');

    expect(screen.getByTestId('session-row-12')).toBeTruthy();
    expect(screen.queryByTestId('session-row-10')).toBeNull();

    await fireEvent.press(screen.getByTestId('month-2026-01'));
    expect(screen.getByTestId('session-row-10')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('month-2026-02'));
    expect(screen.queryByTestId('session-row-11')).toBeNull();
    expect(screen.queryByTestId('session-row-12')).toBeNull();
  });

  it('a search opens every group with a match and searches only the chosen section', async () => {
    mockedGetAll.mockResolvedValue([JAN_SESSION, FEB_SESSION_1, FEB_SESSION_2, POMODORO_SESSION]);
    await renderScreen();

    await screen.findByTestId('session-row-11');
    expect(screen.queryByTestId('session-row-10')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('input-search'), 'january');

    await screen.findByTestId('session-row-10');
    expect(screen.queryByTestId('session-row-11')).toBeNull();
    expect(screen.queryByTestId('session-row-12')).toBeNull();

    // "Gym" (POMODORO_SESSION's name) exists but is in the Pomodoro section, not this one.
    await fireEvent.changeText(screen.getByTestId('input-search'), 'gym');
    expect(screen.queryByTestId('session-row-4')).toBeNull();

    await fireEvent.press(screen.getByTestId('section-pomodoro'));
    await screen.findByTestId('session-row-4');
  });
});

// B77 (D140): landscape. The whole screen sits inside a `screen-scroll` scroll container so
// nothing is cut off when the window is short.
describe('landscape (B77, D140)', () => {
  it('renders its main content inside a scroll container', async () => {
    mockedGetAll.mockResolvedValue([]);
    await renderScreen();

    expect(within(screen.getByTestId('screen-scroll')).getByTestId('btn-add-manual')).toBeTruthy();
  });
});
