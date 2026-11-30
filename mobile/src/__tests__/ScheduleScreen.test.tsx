import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import ScheduleScreen from '../app/(tabs)/schedule';
import { calendarImportAPI, taskAPI, scheduleAPI, insightsAPI } from '../services/api';
import type { GenerateResponse, Schedule, ScheduleItem, StrategyOption, Task } from '../types';

// P8d contract: src/app/(tabs)/schedule.tsx is a three-step flow on one screen.
//
// Step 1 (setup): activities come from `['tasks']`; each selected row gets an
// editable `input-duration-{id}` displaying its average_duration in whole
// minutes. `durations` holds only what the user typed: an untouched row
// sends its average rounded UP to the next whole minute (a cushion, and
// it keeps the block on a minute boundary), an edited one sends minutes
// x60. `estimated_duration` is always seconds, the unit the backend stores. A single `picker-start-time`
// and `picker-day-end` (mocked datetime pickers, same convention as
// RecordingsScreen's date-range pickers) supply the request's `start_time`
// and `day_end`; this screen sends `day_start` equal to `start_time` since
// the contract exposes no separate day-start control. `btn-generate` posts
// `scheduleAPI.generate`. A rejected generate
// renders `btn-retry-generate` instead of crashing, and retry re-calls
// generate with the same request.
//
// Step 2 (options): superseded by B41 below — there is no longer a card per
// Strategy. See the B41 paragraph for the current contract.
//
// B8 contract (Build 2a, D44/D47 context, ADR 0003):
//
// The plan's date is the LOCAL `YYYY-MM-DD` of the start-time picker's value.
//
// Generate: before calling `scheduleAPI.generate`, the screen fetches that date's
// Schedule Items with `scheduleAPI.getRange(date, date)` and its Google events with
// `calendarImportAPI.getEvents(date)`, and sends both as `existing_events`
// (`{ name, start, end }`, UTC Z). An Item becomes `{ name: task.name ?? custom_name,
// start: scheduled_time, end: scheduled_time + estimated_duration }`; Items without a
// `scheduled_time` are skipped. A Google event becomes `{ name: summary, start, end }`.
//
// Save (Step 3): ONE `scheduleAPI.create` call carrying the timeline as `items`
// (`task_id`, `position`, `scheduled_time`, `estimated_duration` per entry, in order).
// No `addItem` calls.
//   - Day plan (`checkbox-regimen` off): body has `target_date` (the local date), `items`,
//     `is_regimen: false`, and NO `name` key. `input-schedule-name` is not rendered.
//   - Regimen (`checkbox-regimen` on): `input-schedule-name` appears, starts empty, and is
//     required — Save calls nothing while it is blank. Body has `name`, `items`,
//     `is_regimen: true`, and no `target_date` key.
//   - `btn-save` reads "Saving…" (disabled) in flight, then "Saved" (disabled until the
//     request, option, name or regimen switch changes — the P8d-reopened guard). A failure
//     shows `save-error` and leaves Save enabled; retrying calls `create` again.
//
// Apply (Regimens): `btn-apply-{id}` reveals `picker-apply-{id}`; its onChange calls
// `scheduleAPI.applyRegimen(id, { target_date: <local YYYY-MM-DD>, tz_offset:
// new Date().getTimezoneOffset() })` — exactly those two keys. Success shows `apply-success`
// whose text includes that `YYYY-MM-DD`; failure shows `apply-error`.
//
// Push / Remove on this tab (`btn-push-schedule`, `btn-push-{id}`, `btn-remove-calendar-{id}`,
// `btn-remove-schedule-calendar`) report like B7: `schedule-action-working` in flight, then
// `schedule-action-success` (a push's text includes the number of Items carrying a
// `calendar_event_id`) or `schedule-action-error`. A 401 shows text matching
// /authorize from a laptop/i (in `schedule-action-error` or the `google-auth-error` banner);
// any other failure must not show it.
//
// B14 contract: Generate survives Google being unavailable.
//   - If `calendarImportAPI.getEvents` rejects, Generate still calls `scheduleAPI.generate`
//     with only the day's Items as `existing_events`, and shows `google-events-skipped`
//     whose text matches /Planned without Google events/i. On a 401 that notice also
//     matches /authorize from a laptop/i; on any other status it does not.
//   - If `scheduleAPI.getRange` rejects, `generate` is not called and `btn-retry-generate`
//     shows, as before — planning over unknown Items could overlap the user's own plan.
//   - When both succeed, `google-events-skipped` is not rendered.
//
// B27 contract: the plan's date is picked, and plans avoid busy time.
//   - `picker-date` (a `PickerField`, `mode="date"`) sits above Start time and defaults to
//     today. Picking a date keeps Start time's and Day end's clock times but moves both to
//     the picked date.
//   - The plan's date is the local `YYYY-MM-DD` of the picked date: Generate fetches that
//     date's Items and Google events, and sends `avoid_existing: true`. Save sends that date
//     as `target_date`.
//   - The chosen plan's `excluded` Activities are listed under it as "Didn't fit: <names>".
//     A plan that is not chosen, or has nothing excluded, shows no such line.
//
// B33 contract (D40): an Activity with no history (`average_duration` 0 or
// `total_recordings` 0) shows 10 in `input-duration-{id}` and is sent as 600 s unless the
// user types another value. Activities with history are unchanged.
//
// B41 contract (D71, D72): one Strategy dropdown replaces the per-Strategy cards, and
// Generate no longer sends a `strategies` key at all (the server then computes all seven).
// The PRD names only one testID (`strategy-picker`); the rest below are this session's
// choice, documented here for B41.impl to follow:
//   - `strategy-picker` wraps one row per response option, testID
//     `strategy-picker-option-{strategy}`, labelled with `option.label`. Tapping a row sets
//     the selection — no new request. The selected row's label gets a " (selected)" suffix
//     (the " (current)" convention used elsewhere in this app, e.g. the quadrant picker).
//   - Right after Generate succeeds, the selection is `your-order` (never null) — Save no
//     longer needs an explicit pick to appear.
//   - `strategy-description` is the selected option's `description`.
//   - `strategy-timeline` wraps one row per selected-option timeline entry, testID
//     `timeline-entry-{i}`, whose text includes the entry's `name`. Switching the dropdown
//     re-renders this list from the already-fetched response — `generate` is not called again.
//   - The existing "Didn't fit: <names>" line (from `excluded`) and a new "Consider
//     delegating: <names>" line (from `flagged`, D72's Eisenhower Q3 reason
//     `consider-delegating`) still render under the selected option, unless the Eisenhower
//     empty case below applies.
//   - Eisenhower empty (D72): when the selected option's `strategy` is `eisenhower`, its
//     `timeline` is empty, and `excluded` is non-empty with every entry's `reason` equal to
//     `not-urgent-not-important`, a `eisenhower-empty-notice` renders
//     "None of these Activities have a quadrant yet. Set them on the Activities tab." in
//     place of `strategy-timeline` and the excluded/flagged lines.
//
// B43 contract (D73, D74): the day's Frog. Not in the PRD by testID — this session's choice,
// documented here for B43.impl to follow:
//   - Each selected Activity's row gets a `frog-toggle-{task_id}` Switch (same convention as
//     `checkbox-regimen`). Turning one on sets local state to that task's id; since only one
//     id can be held, turning another on turns the previous Switch's `value` back to false —
//     no explicit "turn off" of the old one is needed.
//   - Generate's `activities` entries carry `is_frog: true` only for the Activity whose
//     `task_id` matches the held frog id; every other entry's `is_frog` is not `true` (absent
//     or false — the contract does not say which, so tests only assert it is not `true`).
//   - Save maps the selected option's `timeline` into `items` as today, and marks `is_frog:
//     true` on the one entry whose `task_id` matches the held frog id — found by id, not by
//     position, so it survives a Strategy switch reordering the timeline.
//   - Before create, Save (day plans only — a Regimen has no `target_date` to check) calls
//     `scheduleAPI.getRange(date, date)` for the date being saved to and looks for an existing
//     Item with `is_frog` true across its Schedules. If one exists and the save's own Frog
//     (by name, from the timeline entry) differs from it, a `frog-replace-notice` renders
//     "Frog is now <new> (was <old>)." No held Frog, or the same name, or no existing Frog —
//     no notice.
//
// B45 contract (D75): a peak-hours hint under Start time. Not in the PRD by testID — this
// session's choice, documented here for B45.impl to follow:
//   - On mount the screen calls `insightsAPI.getPeakHours()` once (no arguments — the
//     `tz_offset` query param is built inside the API client itself, same convention as
//     `calendarImportAPI.getEvents`).
//   - When the response's `peak_hour` is not null, a `peak-hour-hint` Pressable renders under
//     the Start time row reading "Your peak hour: <h> <AM/PM>. Use it." in 12-hour clock, hour
//     only (no minutes) — e.g. 9 -> "9 AM", 14 -> "2 PM".
//   - Tapping it sets Start time to that hour, minute zero, on the currently selected date (the
//     `picker-date` value); it does not touch Day end and does not call Generate.
//   - `peak_hour: null`, or `getPeakHours` rejecting, renders no hint and never touches Start
//     time.
jest.mock('../services/api', () => ({
  taskAPI: { getAll: jest.fn() },
  scheduleAPI: {
    getAll: jest.fn(),
    getRange: jest.fn(),
    generate: jest.fn(),
    create: jest.fn(),
    addItem: jest.fn(),
    applyRegimen: jest.fn(),
    pushToCalendar: jest.fn(),
    removeFromCalendar: jest.fn(),
  },
  calendarImportAPI: { getEvents: jest.fn() },
  insightsAPI: { getPeakHours: jest.fn() },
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

let mockPickerValue = new Date('2026-02-01T09:00:00.000Z');
const mockPickerProps: Record<string, { value: Date; mode: string }> = {};
jest.mock('@react-native-community/datetimepicker', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    __esModule: true,
    default: ({
      testID,
      value,
      mode,
      onChange,
    }: {
      testID: string;
      value: Date;
      mode: string;
      onChange: (e: unknown, d: Date) => void;
    }) => {
      mockPickerProps[testID] = { value, mode };
      return ReactLib.createElement(RN.Pressable, {
        testID,
        accessibilityRole: 'button',
        onPress: () => onChange({ type: 'set' }, mockPickerValue),
      });
    },
  };
});

const mockedScheduleAPI = scheduleAPI as unknown as Record<string, jest.Mock>;
const mockedTasksGetAll = taskAPI.getAll as jest.Mock;
const mockedGetEvents = calendarImportAPI.getEvents as jest.Mock;
const mockedGetPeakHours = insightsAPI.getPeakHours as jest.Mock;
const mockedSchedulesGetAll = mockedScheduleAPI.getAll;
const mockedGetRange = mockedScheduleAPI.getRange;
const mockedGenerate = mockedScheduleAPI.generate;
const mockedCreate = mockedScheduleAPI.create;
const mockedAddItem = mockedScheduleAPI.addItem;
const mockedApplyRegimen = mockedScheduleAPI.applyRegimen;
const mockedPushToCalendar = mockedScheduleAPI.pushToCalendar;
const mockedRemoveFromCalendar = mockedScheduleAPI.removeFromCalendar;

const GYM: Task = {
  id: 7,
  name: 'Gym',
  average_duration: 1800,
  total_recordings: 3,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const READING: Task = { ...GYM, id: 8, name: 'Reading', average_duration: 900, total_recordings: 5 };

function option(overrides: Partial<StrategyOption>): StrategyOption {
  return {
    strategy: 'your-order',
    label: 'Your Order',
    description: 'Keeps the order you picked',
    timeline: [],
    flagged: [],
    excluded: [],
    ...overrides,
  };
}

const REGIMEN: Schedule = {
  id: 99,
  name: 'Morning Routine',
  schedule_type: 'day',
  is_regimen: true,
  items: [],
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const TIMELINE = [
  { task_id: 7, name: 'Gym', start: '2026-02-03T08:00:00.000Z', end: '2026-02-03T08:30:00.000Z' },
  { task_id: 8, name: 'Reading', start: '2026-02-03T08:30:00.000Z', end: '2026-02-03T08:45:00.000Z' },
];

function localKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function scheduleItem(overrides: Partial<ScheduleItem>): ScheduleItem {
  return {
    id: 1,
    schedule_id: 50,
    estimated_duration: 1800,
    position: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function httpError(status: number) {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

async function renderScreen() {
  return render(
    <QueryClientProvider client={client()}>
      <ScheduleScreen />
    </QueryClientProvider>
  );
}

async function selectActivity(id: number) {
  await fireEvent.press(screen.getByTestId(`activity-row-${id}`));
}

async function pickStart(value: Date) {
  mockPickerValue = value;
  await fireEvent.press(screen.getByTestId('picker-start-time-open'));
  await fireEvent.press(screen.getByTestId('picker-start-time'));
}

async function reachSaveStep() {
  await screen.findByTestId('activity-row-7');
  await selectActivity(7);
  await pickStart(new Date('2026-02-03T08:00:00.000Z'));
  await fireEvent.press(screen.getByTestId('btn-generate'));
  await screen.findByTestId('strategy-picker');
}

beforeEach(() => {
  for (const mock of Object.values(mockedScheduleAPI)) mock.mockReset();
  mockedTasksGetAll.mockReset();
  mockedGetEvents.mockReset();
  mockedGetPeakHours.mockReset();
  mockedTasksGetAll.mockResolvedValue([GYM, READING]);
  mockedSchedulesGetAll.mockResolvedValue([]);
  mockedGetRange.mockResolvedValue([]);
  mockedGetEvents.mockResolvedValue([]);
  mockedAddItem.mockResolvedValue({});
  mockedGetPeakHours.mockResolvedValue({ peak_hour: null });
  mockPickerValue = new Date('2026-02-01T09:00:00.000Z');
});

describe('setup step', () => {
  it('pre-fills duration from the average and respects an edit in the request', async () => {
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    expect(screen.getByTestId('input-duration-7')).toHaveProp('value', '30');

    await fireEvent.changeText(screen.getByTestId('input-duration-7'), '40');
    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    const request = mockedGenerate.mock.calls[0][0];
    expect(request.activities).toEqual([
      expect.objectContaining({ task_id: 7, name: 'Gym', estimated_duration: 2400 }), // 40 min
    ]);
  });

  it('a no-history Activity shows 10 and is sent as 600; one with history is sent as its rounded average', async () => {
    const NEW: Task = { ...GYM, id: 9, name: 'New thing', average_duration: 0, total_recordings: 0 };
    const ODD: Task = { ...GYM, id: 10, name: 'Odd', average_duration: 1530, total_recordings: 2 };
    mockedTasksGetAll.mockResolvedValue([GYM, NEW, ODD]);
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await renderScreen();

    await screen.findByTestId('activity-row-9');
    await selectActivity(9);
    await selectActivity(10);
    expect(screen.getByTestId('input-duration-9')).toHaveProp('value', '10');
    expect(screen.getByTestId('input-duration-10')).toHaveProp('value', '26');

    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    const request = mockedGenerate.mock.calls[0][0];
    expect(request.activities).toEqual([
      expect.objectContaining({ task_id: 9, estimated_duration: 600 }),
      expect.objectContaining({ task_id: 10, estimated_duration: 1560 }),
    ]);
  });

  it('a no-history Activity sends what the user types instead of 600', async () => {
    const NEW: Task = { ...GYM, id: 9, name: 'New thing', average_duration: 0, total_recordings: 0 };
    mockedTasksGetAll.mockResolvedValue([NEW]);
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await renderScreen();

    await screen.findByTestId('activity-row-9');
    await selectActivity(9);
    await fireEvent.changeText(screen.getByTestId('input-duration-9'), '25');
    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    expect(mockedGenerate.mock.calls[0][0].activities).toEqual([
      expect.objectContaining({ task_id: 9, estimated_duration: 1500 }),
    ]);
  });

  // B64 (D108): the seed is average → Intended length → 10 min.
  it('a no-history Activity with an Intended length seeds from it; history still wins', async () => {
    const INTENDED = { ...GYM, id: 9, name: 'Tango', average_duration: 0, total_recordings: 0, intended_length: 1500 } as Task;
    const BOTH = { ...GYM, id: 10, name: 'Run', average_duration: 1530, total_recordings: 2, intended_length: 3600 } as Task;
    mockedTasksGetAll.mockResolvedValue([INTENDED, BOTH]);
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await renderScreen();

    await screen.findByTestId('activity-row-9');
    await selectActivity(9);
    await selectActivity(10);
    expect(screen.getByTestId('input-duration-9')).toHaveProp('value', '25');
    expect(screen.getByTestId('input-duration-10')).toHaveProp('value', '26');

    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    expect(mockedGenerate.mock.calls[0][0].activities).toEqual([
      expect.objectContaining({ task_id: 9, estimated_duration: 1500 }),
      expect.objectContaining({ task_id: 10, estimated_duration: 1560 }),
    ]);
  });

  it('calls generate with no strategies field, and UTC Z datetimes', async () => {
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    await selectActivity(7);

    await pickStart(new Date('2026-02-03T08:00:00.000Z'));
    mockPickerValue = new Date('2026-02-03T23:00:00.000Z');
    await fireEvent.press(screen.getByTestId('picker-day-end-open'));
    await fireEvent.press(screen.getByTestId('picker-day-end'));

    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    const request = mockedGenerate.mock.calls[0][0];
    expect('strategies' in request).toBe(false);
    expect(request.start_time).toBe('2026-02-03T08:00:00.000Z');
    expect(request.day_start).toBe('2026-02-03T08:00:00.000Z');
    expect(request.day_end).toBe('2026-02-03T23:00:00.000Z');
  });

  it('renders a retry control instead of crashing when generate fails', async () => {
    mockedGenerate.mockRejectedValue(new Error('network down'));
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    await fireEvent.press(screen.getByTestId('btn-generate'));

    await screen.findByTestId('btn-retry-generate');
    expect(screen.queryByTestId('strategy-picker')).toBeNull();

    mockedGenerate.mockResolvedValueOnce({ options: [option({})] });
    await fireEvent.press(screen.getByTestId('btn-retry-generate'));

    await screen.findByTestId('strategy-picker');
    expect(mockedGenerate).toHaveBeenCalledTimes(2);
  });

  it("sends the date's existing Items and Google events to generate as existing_events", async () => {
    const start = new Date('2026-02-03T08:00:00.000Z');
    const key = localKey(start);
    mockedGetRange.mockResolvedValue([
      {
        ...REGIMEN,
        id: 50,
        name: null,
        is_regimen: false,
        target_date: key,
        items: [
          scheduleItem({
            id: 1,
            task_id: 8,
            task: READING,
            scheduled_time: '2026-02-03T10:00:00Z',
            estimated_duration: 1800,
          }),
          scheduleItem({ id: 2, custom_name: 'Dentist', scheduled_time: '2026-02-03T13:00:00Z', estimated_duration: 3600 }),
          scheduleItem({ id: 3, task_id: 7, task: GYM }),
        ],
      },
    ]);
    mockedGetEvents.mockResolvedValue([
      { id: 'g1', summary: 'Standup', start: '2026-02-03T15:00:00Z', end: '2026-02-03T15:15:00Z' },
    ]);
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    await pickStart(start);
    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    expect(mockedGetRange).toHaveBeenCalledWith(key, key);
    expect(mockedGetEvents).toHaveBeenCalledWith(key);

    const events = mockedGenerate.mock.calls[0][0].existing_events;
    expect(events).toHaveLength(3);
    const byName = Object.fromEntries(
      events.map((e: { name: string; start: string; end: string }) => [
        e.name,
        [new Date(e.start).getTime(), new Date(e.end).getTime()],
      ])
    );
    expect(byName.Reading).toEqual([Date.parse('2026-02-03T10:00:00Z'), Date.parse('2026-02-03T10:30:00Z')]);
    expect(byName.Dentist).toEqual([Date.parse('2026-02-03T13:00:00Z'), Date.parse('2026-02-03T14:00:00Z')]);
    expect(byName.Standup).toEqual([Date.parse('2026-02-03T15:00:00Z'), Date.parse('2026-02-03T15:15:00Z')]);
    for (const e of events) {
      expect(e.start).toMatch(/Z$/);
      expect(e.end).toMatch(/Z$/);
    }
  });
});

describe('Generate when Google is unavailable', () => {
  const START = new Date('2026-02-03T08:00:00.000Z');

  function daySchedule() {
    return {
      ...REGIMEN,
      id: 50,
      name: null,
      is_regimen: false,
      target_date: localKey(START),
      items: [
        scheduleItem({ id: 1, task_id: 8, task: READING, scheduled_time: '2026-02-03T10:00:00Z', estimated_duration: 1800 }),
      ],
    };
  }

  async function generate() {
    await renderScreen();
    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    await pickStart(START);
    await fireEvent.press(screen.getByTestId('btn-generate'));
  }

  it('plans with only the day Items and shows a notice when getEvents fails', async () => {
    mockedGetRange.mockResolvedValue([daySchedule()]);
    mockedGetEvents.mockRejectedValue(httpError(500));
    mockedGenerate.mockResolvedValue({ options: [option({})] });

    await generate();

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    const events = mockedGenerate.mock.calls[0][0].existing_events;
    expect(events).toHaveLength(1);
    expect(events[0].name).toBe('Reading');
    expect(new Date(events[0].start).getTime()).toBe(Date.parse('2026-02-03T10:00:00Z'));
    expect(new Date(events[0].end).getTime()).toBe(Date.parse('2026-02-03T10:30:00Z'));

    expect(await screen.findByTestId('google-events-skipped')).toHaveTextContent(/Planned without Google events/i);
    await screen.findByTestId('strategy-picker');
    expect(screen.queryByTestId('btn-retry-generate')).toBeNull();
  });

  it('a 401 from getEvents puts the laptop text in the notice', async () => {
    mockedGetEvents.mockRejectedValue(httpError(401));
    mockedGenerate.mockResolvedValue({ options: [option({})] });

    await generate();

    const notice = await screen.findByTestId('google-events-skipped');
    expect(notice).toHaveTextContent(/Planned without Google events/i);
    expect(notice).toHaveTextContent(/authorize from a laptop/i);
    expect(mockedGenerate).toHaveBeenCalledTimes(1);
  });

  it('a 500 from getEvents leaves the laptop text out', async () => {
    mockedGetEvents.mockRejectedValue(httpError(500));
    mockedGenerate.mockResolvedValue({ options: [option({})] });

    await generate();

    const notice = await screen.findByTestId('google-events-skipped');
    expect(notice).not.toHaveTextContent(/authorize from a laptop/i);
    expect(screen.queryAllByText(/authorize from a laptop/i)).toHaveLength(0);
  });

  it('does not generate when getRange fails, and offers Retry', async () => {
    mockedGetRange.mockRejectedValue(httpError(500));
    mockedGenerate.mockResolvedValue({ options: [option({})] });

    await generate();

    await screen.findByTestId('btn-retry-generate');
    expect(mockedGenerate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('strategy-picker')).toBeNull();
  });

  it('shows no notice when both fetches succeed', async () => {
    mockedGetRange.mockResolvedValue([daySchedule()]);
    mockedGenerate.mockResolvedValue({ options: [option({})] });

    await generate();

    await screen.findByTestId('strategy-picker');
    expect(mockedGenerate).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('google-events-skipped')).toBeNull();
  });
});

describe('plan date picker and busy time', () => {
  // Only Date is faked, so "today" is fixed and react-query/waitFor timers stay real.
  const NOW = new Date(2026, 1, 3, 10, 7);
  const TODAY = '2026-02-03';
  const TOMORROW = '2026-02-04';

  beforeEach(() => {
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function pickTomorrow() {
    mockPickerValue = new Date(2026, 1, 4, 12, 0);
    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await fireEvent.press(screen.getByTestId('picker-date'));
  }

  async function setupWithActivity() {
    await renderScreen();
    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
  }

  it('defaults to today, and picking tomorrow moves start_time and day_end to tomorrow at the same clock times', async () => {
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await setupWithActivity();

    await fireEvent.press(screen.getByTestId('picker-date-open'));
    expect(mockPickerProps['picker-date'].mode).toBe('date');
    expect(localKey(mockPickerProps['picker-date'].value)).toBe(TODAY);
    mockPickerValue = new Date(2026, 1, 3, 12, 0);
    await fireEvent.press(screen.getByTestId('picker-date'));

    await fireEvent.press(screen.getByTestId('btn-generate'));
    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    expect(mockedGenerate.mock.calls[0][0].start_time).toBe(new Date(2026, 1, 3, 10, 15).toISOString());
    expect(mockedGenerate.mock.calls[0][0].day_end).toBe(new Date(2026, 1, 3, 23, 0).toISOString());

    await pickTomorrow();
    await fireEvent.press(screen.getByTestId('btn-generate'));
    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(2));
    const request = mockedGenerate.mock.calls[1][0];
    expect(request.start_time).toBe(new Date(2026, 1, 4, 10, 15).toISOString());
    expect(request.day_start).toBe(request.start_time);
    expect(request.day_end).toBe(new Date(2026, 1, 4, 23, 0).toISOString());
  });

  it('keeps a picked Start time clock time when the date changes', async () => {
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await setupWithActivity();

    await pickStart(new Date(2026, 1, 3, 14, 30));
    await pickTomorrow();
    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    expect(mockedGenerate.mock.calls[0][0].start_time).toBe(new Date(2026, 1, 4, 14, 30).toISOString());
  });

  it("Generate after picking tomorrow fetches tomorrow's Items and events and sends avoid_existing", async () => {
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await setupWithActivity();

    await pickTomorrow();
    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    expect(mockedGetRange).toHaveBeenCalledWith(TOMORROW, TOMORROW);
    expect(mockedGetEvents).toHaveBeenCalledWith(TOMORROW);
    expect(mockedGetRange).not.toHaveBeenCalledWith(TODAY, TODAY);
    expect(mockedGenerate.mock.calls[0][0].avoid_existing).toBe(true);
  });

  it('Save after picking tomorrow sends tomorrow as target_date', async () => {
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 55, name: null, is_regimen: false, items: [] });
    await setupWithActivity();

    await pickTomorrow();
    await fireEvent.press(screen.getByTestId('btn-generate'));
    await screen.findByTestId('strategy-picker');
    await fireEvent.press(screen.getByTestId('btn-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0].target_date).toBe(TOMORROW);
  });

  it("lists the chosen plan's excluded Activities", async () => {
    mockedGenerate.mockResolvedValue({
      options: [
        option({
          strategy: 'your-order',
          excluded: [
            { name: 'Reading', reason: 'no-free-slot' },
            { name: 'Gym', reason: 'no-free-slot' },
          ],
        }),
        option({ strategy: 'shortest-first', label: 'Shortest First' }),
      ],
    });
    await setupWithActivity();
    await fireEvent.press(screen.getByTestId('btn-generate'));
    await screen.findByTestId('strategy-picker');

    await fireEvent.press(screen.getByTestId('strategy-picker-option-shortest-first'));
    expect(screen.queryAllByText(/Didn't fit/)).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('strategy-picker-option-your-order'));
    const line = screen.getByText(/Didn't fit:/);
    expect(line).toHaveTextContent(/Reading/);
    expect(line).toHaveTextContent(/Gym/);
  });
});

describe('strategy dropdown (B41, D71/D72)', () => {
  const SHORTEST_TIMELINE = [
    { task_id: 8, name: 'Reading', start: '2026-02-03T08:00:00.000Z', end: '2026-02-03T08:15:00.000Z' },
  ];

  async function generateTwoOptions() {
    mockedGenerate.mockResolvedValue({
      options: [
        option({ strategy: 'your-order', label: 'Your Order', description: 'Keeps the order you picked', timeline: TIMELINE }),
        option({
          strategy: 'shortest-first',
          label: 'Shortest First',
          description: 'Shortest activities first to build momentum.',
          timeline: SHORTEST_TIMELINE,
        }),
      ],
    });
    await renderScreen();
    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    await fireEvent.press(screen.getByTestId('btn-generate'));
    await screen.findByTestId('strategy-picker');
  }

  it('defaults to Your Order and renders only its timeline, with Save already enabled', async () => {
    await generateTwoOptions();

    expect(screen.getByTestId('strategy-picker-option-your-order')).toHaveTextContent(/Your Order.*\(selected\)/);
    expect(screen.getByTestId('strategy-picker-option-shortest-first')).not.toHaveTextContent(/\(selected\)/);
    expect(screen.getByTestId('strategy-description')).toHaveTextContent('Keeps the order you picked');
    expect(screen.getAllByTestId(/^timeline-entry-/)).toHaveLength(TIMELINE.length);
    expect(screen.getByTestId('btn-save')).toBeTruthy();
  });

  it('choosing another Strategy swaps the description and timeline with no second Generate call', async () => {
    await generateTwoOptions();

    await fireEvent.press(screen.getByTestId('strategy-picker-option-shortest-first'));

    expect(screen.getByTestId('strategy-picker-option-shortest-first')).toHaveTextContent(/Shortest First.*\(selected\)/);
    expect(screen.getByTestId('strategy-picker-option-your-order')).not.toHaveTextContent(/\(selected\)/);
    expect(screen.getByTestId('strategy-description')).toHaveTextContent('Shortest activities first to build momentum.');
    expect(screen.getAllByTestId(/^timeline-entry-/)).toHaveLength(SHORTEST_TIMELINE.length);
    expect(mockedGenerate).toHaveBeenCalledTimes(1);
  });

  it('Save sends the selected plan\'s timeline after switching Strategy', async () => {
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 60, name: null, is_regimen: false, items: [] });
    await generateTwoOptions();

    await fireEvent.press(screen.getByTestId('strategy-picker-option-shortest-first'));
    await fireEvent.press(screen.getByTestId('btn-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const body = mockedCreate.mock.calls[0][0];
    expect(body.items).toEqual([
      expect.objectContaining({
        task_id: 8,
        scheduled_time: SHORTEST_TIMELINE[0].start,
        estimated_duration: 900,
      }),
    ]);
  });

  it('Eisenhower with every selected Activity in Q4 shows the quadrant message in place of the timeline', async () => {
    mockedGenerate.mockResolvedValue({
      options: [
        option({ strategy: 'your-order', timeline: TIMELINE }),
        option({
          strategy: 'eisenhower',
          label: 'Eisenhower',
          description: 'Q1 (urgent+important) first, Q2 (important) next, Q3 (urgent) last; Q4 dropped.',
          timeline: [],
          excluded: [
            { name: 'Gym', reason: 'not-urgent-not-important' },
            { name: 'Reading', reason: 'not-urgent-not-important' },
          ],
        }),
      ],
    });
    await renderScreen();
    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    await fireEvent.press(screen.getByTestId('btn-generate'));
    await screen.findByTestId('strategy-picker');

    await fireEvent.press(screen.getByTestId('strategy-picker-option-eisenhower'));

    expect(await screen.findByTestId('eisenhower-empty-notice')).toHaveTextContent(
      "None of these Activities have a quadrant yet. Set them on the Activities tab."
    );
    expect(screen.queryAllByTestId(/^timeline-entry-/)).toHaveLength(0);
    expect(screen.queryAllByText(/Didn't fit/)).toHaveLength(0);
  });
});

describe("the day's Frog (B43, D73/D74)", () => {
  async function selectBothAndToggleFrog(frogId: number) {
    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    await selectActivity(8);
    await fireEvent(screen.getByTestId(`frog-toggle-${frogId}`), 'valueChange', true);
    await pickStart(new Date('2026-02-03T08:00:00.000Z'));
  }

  it('only one toggle can be on, and Generate sends is_frog on that Activity only', async () => {
    mockedGenerate.mockResolvedValue({ options: [] } as GenerateResponse);
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    await selectActivity(7);
    await selectActivity(8);

    await fireEvent(screen.getByTestId('frog-toggle-7'), 'valueChange', true);
    expect(screen.getByTestId('frog-toggle-7')).toHaveProp('value', true);

    await fireEvent(screen.getByTestId('frog-toggle-8'), 'valueChange', true);
    expect(screen.getByTestId('frog-toggle-8')).toHaveProp('value', true);
    expect(screen.getByTestId('frog-toggle-7')).toHaveProp('value', false);

    await fireEvent.press(screen.getByTestId('btn-generate'));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(1));
    const activities = mockedGenerate.mock.calls[0][0].activities;
    expect(activities.find((a: { task_id: number }) => a.task_id === 8).is_frog).toBe(true);
    expect(activities.find((a: { task_id: number }) => a.task_id === 7).is_frog).not.toBe(true);
  });

  it("saving the Shortest First plan still sends is_frog on the Frog's Item", async () => {
    mockedGenerate.mockResolvedValue({
      options: [
        option({ strategy: 'your-order', label: 'Your Order', timeline: TIMELINE }),
        option({ strategy: 'shortest-first', label: 'Shortest First', timeline: [TIMELINE[1], TIMELINE[0]] }),
      ],
    });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 61, name: null, is_regimen: false, items: [] });
    await renderScreen();

    await selectBothAndToggleFrog(8);
    await fireEvent.press(screen.getByTestId('btn-generate'));
    await screen.findByTestId('strategy-picker');
    await fireEvent.press(screen.getByTestId('strategy-picker-option-shortest-first'));
    await fireEvent.press(screen.getByTestId('btn-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const items = mockedCreate.mock.calls[0][0].items;
    expect(items.find((i: { task_id: number }) => i.task_id === 8).is_frog).toBe(true);
    expect(items.find((i: { task_id: number }) => i.task_id === 7).is_frog).not.toBe(true);
  });

  it('with an existing Frog on the date, the confirmation names new and old', async () => {
    const start = new Date('2026-02-03T08:00:00.000Z');
    mockedGetRange.mockResolvedValue([
      {
        ...REGIMEN,
        id: 70,
        name: null,
        is_regimen: false,
        target_date: localKey(start),
        items: [
          scheduleItem({
            id: 40,
            task_id: 20,
            task: { ...GYM, id: 20, name: 'Laundry' },
            is_frog: true,
            scheduled_time: '2026-02-01T07:00:00Z',
          }),
        ],
      },
    ]);
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 71, name: null, is_regimen: false, items: [] });
    await renderScreen();

    await selectBothAndToggleFrog(8);
    await fireEvent.press(screen.getByTestId('btn-generate'));
    await screen.findByTestId('strategy-picker');
    await fireEvent.press(screen.getByTestId('btn-save'));

    expect(await screen.findByTestId('frog-replace-notice')).toHaveTextContent(
      'Frog is now Reading (was Laundry).'
    );
  });

  it('no held Frog and an existing one on the date shows no replace notice', async () => {
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 72, name: null, is_regimen: false, items: [] });
    await renderScreen();

    await reachSaveStep();
    await fireEvent.press(screen.getByTestId('btn-save'));

    await screen.findByText('Saved');
    expect(screen.queryByTestId('frog-replace-notice')).toBeNull();
  });
});

describe('save step', () => {
  it('saves a day plan in one create call with target_date and items, and no name', async () => {
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 55, name: null, is_regimen: false, items: [] });
    await renderScreen();

    await reachSaveStep();
    expect(screen.queryByTestId('input-schedule-name')).toBeNull();
    await fireEvent.press(screen.getByTestId('btn-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const body = mockedCreate.mock.calls[0][0];
    expect(body.target_date).toBe(localKey(new Date('2026-02-03T08:00:00.000Z')));
    expect(body.is_regimen).toBe(false);
    expect('name' in body).toBe(false);
    expect(body.items).toEqual([
      expect.objectContaining({ task_id: 7, position: 0, scheduled_time: TIMELINE[0].start, estimated_duration: 1800 }),
      expect.objectContaining({ task_id: 8, position: 1, scheduled_time: TIMELINE[1].start, estimated_duration: 900 }),
    ]);
    await screen.findByText('Saved');
    expect(mockedAddItem).not.toHaveBeenCalled();
  });

  it('shows the name field only for a Regimen, and requires it', async () => {
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 57, name: 'Mornings', items: [] });
    await renderScreen();

    await reachSaveStep();
    expect(screen.queryByTestId('input-schedule-name')).toBeNull();

    await fireEvent(screen.getByTestId('checkbox-regimen'), 'valueChange', true);
    const nameInput = await screen.findByTestId('input-schedule-name');
    expect(nameInput).toHaveProp('value', '');

    await fireEvent.press(screen.getByTestId('btn-save'));
    await fireEvent.changeText(nameInput, '   ');
    await fireEvent.press(screen.getByTestId('btn-save'));
    expect(mockedCreate).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('input-schedule-name'), 'Mornings');
    await fireEvent.press(screen.getByTestId('btn-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const body = mockedCreate.mock.calls[0][0];
    expect(body.name).toBe('Mornings');
    expect(body.is_regimen).toBe(true);
    expect('target_date' in body).toBe(false);
    expect(body.items).toHaveLength(2);
    expect(mockedAddItem).not.toHaveBeenCalled();
  });

  it('reads Saving… while in flight, then Saved', async () => {
    const pending = deferred<Schedule>();
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate.mockReturnValue(pending.promise);
    await renderScreen();

    await reachSaveStep();
    await fireEvent.press(screen.getByTestId('btn-save'));

    await screen.findByText('Saving…');
    await fireEvent.press(screen.getByTestId('btn-save'));
    expect(mockedCreate).toHaveBeenCalledTimes(1);

    pending.resolve({ ...REGIMEN, id: 55, is_regimen: false, items: [] });
    await screen.findByText('Saved');
    expect(screen.queryByTestId('save-error')).toBeNull();
  });

  it('shows an error on failure and leaves Save enabled to retry', async () => {
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate
      .mockRejectedValueOnce(httpError(500))
      .mockResolvedValueOnce({ ...REGIMEN, id: 55, is_regimen: false, items: [] });
    await renderScreen();

    await reachSaveStep();
    await fireEvent.press(screen.getByTestId('btn-save'));

    await screen.findByTestId('save-error');
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.getByTestId('btn-save')).not.toBeDisabled();

    await fireEvent.press(screen.getByTestId('btn-save'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(2));
    await screen.findByText('Saved');
    expect(screen.queryByTestId('save-error')).toBeNull();
  });

  it('cannot save the same schedule twice, but can save again after a change', async () => {
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order' })] });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 56, name: 'Twice', is_regimen: false, items: [] });
    await renderScreen();

    await reachSaveStep();

    await fireEvent.press(screen.getByTestId('btn-save'));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    await screen.findByText('Saved');
    await fireEvent.press(screen.getByTestId('btn-save'));
    expect(mockedCreate).toHaveBeenCalledTimes(1);

    await fireEvent(screen.getByTestId('checkbox-regimen'), 'valueChange', true);
    await fireEvent.changeText(await screen.findByTestId('input-schedule-name'), 'Twice');
    await fireEvent.press(screen.getByTestId('btn-save'));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(2));
  });
});

describe('regimens', () => {
  it('applies a regimen with a local date and tz_offset, and reports the date', async () => {
    const picked = new Date(2026, 2, 1, 12, 0, 0);
    const key = localKey(picked);
    mockedSchedulesGetAll.mockResolvedValue([REGIMEN]);
    mockedApplyRegimen.mockResolvedValue({ ...REGIMEN, id: 200, name: null, is_regimen: false, target_date: key });
    await renderScreen();

    await screen.findByTestId('regimen-row-99');
    await fireEvent.press(screen.getByTestId('btn-apply-99'));

    mockPickerValue = picked;
    await fireEvent.press(screen.getByTestId('picker-apply-99'));

    await waitFor(() => expect(mockedApplyRegimen).toHaveBeenCalledTimes(1));
    expect(mockedApplyRegimen).toHaveBeenCalledWith(99, {
      target_date: key,
      tz_offset: new Date().getTimezoneOffset(),
    });
    expect(await screen.findByTestId('apply-success')).toHaveTextContent(new RegExp(key));
    expect(screen.queryByTestId('apply-error')).toBeNull();
  });

  it('shows an error when Apply fails', async () => {
    mockedSchedulesGetAll.mockResolvedValue([REGIMEN]);
    mockedApplyRegimen.mockRejectedValue(httpError(422));
    await renderScreen();

    await screen.findByTestId('regimen-row-99');
    await fireEvent.press(screen.getByTestId('btn-apply-99'));
    mockPickerValue = new Date(2026, 2, 1, 12, 0, 0);
    await fireEvent.press(screen.getByTestId('picker-apply-99'));

    await screen.findByTestId('apply-error');
    expect(screen.queryByTestId('apply-success')).toBeNull();
  });
});

describe('push and remove feedback', () => {
  async function saveDayPlan() {
    mockedGenerate.mockResolvedValue({ options: [option({ strategy: 'your-order', timeline: TIMELINE })] });
    mockedCreate.mockResolvedValue({ ...REGIMEN, id: 55, name: null, is_regimen: false, items: [] });
    await renderScreen();
    await reachSaveStep();
    await fireEvent.press(screen.getByTestId('btn-save'));
    await screen.findByTestId('btn-push-schedule');
  }

  it('a push shows working, then success with the event count', async () => {
    const pending = deferred<Schedule>();
    mockedPushToCalendar.mockReturnValue(pending.promise);
    await saveDayPlan();

    await fireEvent.press(screen.getByTestId('btn-push-schedule'));
    await screen.findByTestId('schedule-action-working');
    expect(mockedPushToCalendar).toHaveBeenCalledWith(55);

    pending.resolve({
      ...REGIMEN,
      id: 55,
      is_regimen: false,
      items: [
        scheduleItem({ id: 1, calendar_event_id: 'evt1' }),
        scheduleItem({ id: 2, calendar_event_id: 'evt2' }),
        scheduleItem({ id: 3, calendar_event_id: 'evt3' }),
      ],
    });
    expect(await screen.findByTestId('schedule-action-success')).toHaveTextContent(/3/);
    expect(screen.queryByTestId('schedule-action-working')).toBeNull();
  });

  it('a failed push is shown, not silent, and is not called an auth problem', async () => {
    mockedPushToCalendar.mockRejectedValue(httpError(500));
    await saveDayPlan();

    await fireEvent.press(screen.getByTestId('btn-push-schedule'));

    await screen.findByTestId('schedule-action-error');
    expect(screen.queryByTestId('schedule-action-success')).toBeNull();
    expect(screen.queryAllByText(/authorize from a laptop/i)).toHaveLength(0);
  });

  it('a 401 on a Regimen push shows the laptop message', async () => {
    mockedSchedulesGetAll.mockResolvedValue([REGIMEN]);
    mockedPushToCalendar.mockRejectedValue(httpError(401));
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('btn-push-99'));

    await waitFor(() => expect(screen.queryAllByText(/authorize from a laptop/i).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('schedule-action-success')).toBeNull();
  });

  it('a failed remove is shown, not silent', async () => {
    mockedSchedulesGetAll.mockResolvedValue([
      { ...REGIMEN, items: [scheduleItem({ id: 1, schedule_id: 99, calendar_event_id: 'evt1' })] },
    ]);
    mockedRemoveFromCalendar.mockRejectedValue(httpError(500));
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('btn-remove-calendar-99'));

    await waitFor(() => expect(mockedRemoveFromCalendar).toHaveBeenCalledWith(99));
    await screen.findByTestId('schedule-action-error');
    expect(screen.queryByTestId('schedule-action-success')).toBeNull();
  });

  it('a successful remove reports success', async () => {
    mockedSchedulesGetAll.mockResolvedValue([
      { ...REGIMEN, items: [scheduleItem({ id: 1, schedule_id: 99, calendar_event_id: 'evt1' })] },
    ]);
    mockedRemoveFromCalendar.mockResolvedValue(undefined);
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('btn-remove-calendar-99'));

    await screen.findByTestId('schedule-action-success');
    expect(screen.queryByTestId('schedule-action-error')).toBeNull();
  });
});

describe('peak-hours hint (B45, D75)', () => {
  // Only Date is faked, so Start time's default value is fixed and react-query/waitFor timers
  // stay real — same convention as the "plan date picker" describe block above.
  const NOW = new Date(2026, 1, 3, 10, 7);

  beforeEach(() => {
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows a morning peak hour in 12-hour clock, hour only', async () => {
    mockedGetPeakHours.mockResolvedValue({ peak_hour: 9 });
    await renderScreen();

    expect(await screen.findByTestId('peak-hour-hint')).toHaveTextContent('Your peak hour: 9 AM. Use it.');
  });

  it('shows an afternoon peak hour in 12-hour clock, hour only', async () => {
    mockedGetPeakHours.mockResolvedValue({ peak_hour: 14 });
    await renderScreen();

    expect(await screen.findByTestId('peak-hour-hint')).toHaveTextContent('Your peak hour: 2 PM. Use it.');
  });

  it('tapping the hint sets Start time to that hour on the selected date, minutes zero', async () => {
    mockedGetPeakHours.mockResolvedValue({ peak_hour: 9 });
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('peak-hour-hint'));

    expect(screen.getByTestId('picker-start-time-open')).toHaveTextContent('9:00 AM');
  });

  it('shows no hint when peak_hour is null, and leaves Start time unchanged', async () => {
    mockedGetPeakHours.mockResolvedValue({ peak_hour: null });
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    expect(screen.queryByTestId('peak-hour-hint')).toBeNull();
    expect(screen.getByTestId('picker-start-time-open')).toHaveTextContent('10:15 AM');
  });

  it('shows no hint when the call fails, and leaves Start time unchanged', async () => {
    mockedGetPeakHours.mockRejectedValue(new Error('network'));
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    expect(screen.queryByTestId('peak-hour-hint')).toBeNull();
    expect(screen.getByTestId('picker-start-time-open')).toHaveTextContent('10:15 AM');
  });
});

// B77 (D140): landscape. The whole screen sits inside a `screen-scroll` scroll container so
// nothing is cut off when the window is short.
describe('landscape (B77, D140)', () => {
  it('renders its main content inside a scroll container', async () => {
    await renderScreen();

    await screen.findByTestId('activity-row-7');
    expect(within(screen.getByTestId('screen-scroll')).getByTestId('input-activity-search')).toBeTruthy();
  });
});
