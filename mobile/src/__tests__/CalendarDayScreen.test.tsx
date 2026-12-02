import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import CalendarDayScreen from '../app/(tabs)/calendar';
import { scheduleAPI, taskAPI, calendarImportAPI } from '../services/api';
import type { ScheduleItem, Task } from '../types';

// B6 contract (Build 2a, ADR 0003): the day view plans Activities, not Recordings.
// Its Blocks are the day's Schedule Items, fetched with `scheduleAPI.getRange(day, day)`
// where both args are the shown day's LOCAL `YYYY-MM-DD`. A Block is positioned by the
// Item's `scheduled_time`, sized by its `estimated_duration`, and labelled with the
// Activity name (`item.task.name`).
//
// testIDs this file locks in:
//   - `item-block-{itemId}` — draggable Block (replaces P15's `session-block-{id}`)
//   - `google-block-{id}` — read-only Google event, no gesture attached (D34)
//   - `day-nav-prev` / `day-nav-next` / `day-label`, `google-events-error` /
//     `btn-retry-google`, `current-time-line` — unchanged from P15
//
// Moving a Block (15-minute snap, within its own day) calls
// `scheduleAPI.updateItem(scheduleId, itemId, { scheduled_time })` — the snapped time
// ONLY. Sending `estimated_duration` too would make the server patch Google for an
// unchanged length (B3.impl: "changes" means "present in the body").
//
// Drag is exercised through the mocked gesture-handler registry (keyed by the
// gestured child's testID), calling `.onEnd(event)` directly — see P15.tests.
//
// B29 contract: a Block is drawn at its true length (3 px/min) with a 12 px floor.
// A Block under 44 px gets a vertical hitSlop — via the gesture's `.hitSlop({ top, bottom })`
// (recorded by the mock below) and the select Pressable's `hitSlop` prop — topping its touch
// area up to 44 px, centred. Later-starting Blocks get a higher `zIndex`. A short Block's name
// renders with `numberOfLines={1}`.
//
// B43 contract (D73): a Block whose Item has `is_frog` shows a `frog-marker-{itemId}` marker;
// a Block whose Item does not has none.
jest.mock('../services/api', () => ({
  taskAPI: { getAll: jest.fn() },
  scheduleAPI: {
    getRange: jest.fn(),
    placeActivity: jest.fn(),
    updateItem: jest.fn(),
    deleteItem: jest.fn(),
    removeItemFromCalendar: jest.fn(),
    clearDay: jest.fn(),
    pushToCalendar: jest.fn(),
    removeFromCalendar: jest.fn(),
  },
  calendarImportAPI: { getEvents: jest.fn() },
}));

// B77 (D140) / B78 (D141): landscape. `useWindowDimensions` is mocked via a lazy Proxy over the
// real `react-native` module (see CoachScreen.test.tsx's B71 note on why not a spread).
// `mockDimensions` is reassigned by individual tests (before rendering) to switch between
// landscape and portrait; `beforeEach` resets it back to B77's landscape default.
let mockDimensions = { width: 844, height: 390, scale: 2, fontScale: 1 };
jest.mock('react-native', () => {
  const RNActual = jest.requireActual('react-native');
  return new Proxy(RNActual, {
    get(target, prop, receiver) {
      if (prop === 'useWindowDimensions') return () => mockDimensions;
      return Reflect.get(target, prop, receiver);
    },
  });
});

jest.mock('react-native-gesture-handler', () => {
  const registry: Record<string, { onEnd: (e: Record<string, unknown>) => void; hitSlop?: Record<string, number> }> = {};

  function makeGesture() {
    const handlers: { onEnd?: (e: Record<string, unknown>) => void; hitSlop?: Record<string, number> } = {};
    const gesture: any = {
      onBegin: () => gesture,
      onUpdate: () => gesture,
      onFinalize: () => gesture,
      minDistance: () => gesture,
      activeOffsetY: () => gesture,
      activeOffsetX: () => gesture,
      activateAfterLongPress: () => gesture,
      hitSlop: (slop: Record<string, number>) => {
        handlers.hitSlop = slop;
        return gesture;
      },
      onEnd: (fn: (e: Record<string, unknown>) => void) => {
        handlers.onEnd = fn;
        return gesture;
      },
      __handlers: handlers,
    };
    return gesture;
  }

  const ReactLib = require('react');

  return {
    __esModule: true,
    __registry: registry,
    Gesture: { Pan: makeGesture },
    ScrollView: require('react-native').ScrollView,
    GestureDetector: ({ children, gesture }: { children: any; gesture: any }) => {
      const testID = children?.props?.testID;
      if (testID) {
        registry[testID] = { onEnd: (e) => gesture.__handlers.onEnd?.(e), hitSlop: gesture.__handlers.hitSlop };
      }
      return children;
    },
    GestureHandlerRootView: ({ children }: { children: any }) => ReactLib.createElement(ReactLib.Fragment, null, children),
  };
});

// The new scheduleAPI methods do not exist on the real type until B6.impl adds them.
const mockedScheduleAPI = scheduleAPI as unknown as Record<string, jest.Mock>;
const mockedGetRange = mockedScheduleAPI.getRange;
const mockedUpdateItem = mockedScheduleAPI.updateItem;
const mockedPlaceActivity = mockedScheduleAPI.placeActivity;
const mockedDeleteItem = mockedScheduleAPI.deleteItem;
const mockedTasksGetAll = taskAPI.getAll as jest.Mock;
const mockedGetEvents = calendarImportAPI.getEvents as jest.Mock;

type DaySchedule = { id: number; target_date: string; is_regimen: false; items: ScheduleItem[] };
let schedules: DaySchedule[] = [];

function gestureRegistry(): Record<string, { onEnd: (e: Record<string, unknown>) => void; hitSlop?: Record<string, number> }> {
  return (require('react-native-gesture-handler') as any).__registry;
}

function blockStyle(id: number) {
  const { StyleSheet } = require('react-native');
  return StyleSheet.flatten(screen.getByTestId(`item-block-${id}`).props.style);
}

function verticalSlop(slop: Record<string, number> | undefined): { top: number; bottom: number } {
  return { top: slop?.top ?? 0, bottom: slop?.bottom ?? 0 };
}

function localKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayAt(hour: number, minute = 0): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function task(overrides: Partial<Task>): Task {
  return {
    id: 1,
    name: 'Activity',
    average_duration: 1800,
    total_recordings: 3,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function item(overrides: Partial<ScheduleItem>): ScheduleItem {
  return {
    id: 1,
    schedule_id: 50,
    task_id: 1,
    estimated_duration: 1800,
    position: 0,
    scheduled_time: todayAt(9),
    task: task({ id: overrides.task_id ?? 1 }),
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function today(items: ScheduleItem[]): DaySchedule {
  return { id: 50, target_date: localKey(new Date()), is_regimen: false, items };
}

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

async function renderScreen() {
  return render(
    <QueryClientProvider client={client()}>
      <CalendarDayScreen />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  for (const mock of Object.values(mockedScheduleAPI)) mock.mockReset();
  mockedTasksGetAll.mockReset();
  mockedGetEvents.mockReset();
  schedules = [];
  mockedGetRange.mockImplementation((start: string, end: string) =>
    Promise.resolve(schedules.filter((s) => s.target_date >= start && s.target_date <= end))
  );
  mockedTasksGetAll.mockResolvedValue([]);
  mockedGetEvents.mockResolvedValue([]);
  mockDimensions = { width: 844, height: 390, scale: 2, fontScale: 1 };
  for (const key of Object.keys(gestureRegistry())) delete gestureRegistry()[key];
});

describe('Blocks from Schedule Items', () => {
  it('fetches the shown local day with getRange(day, day)', async () => {
    await renderScreen();

    const key = localKey(new Date());
    await waitFor(() => expect(mockedGetRange).toHaveBeenCalledWith(key, key));
  });

  it('positions by scheduled_time, sizes by estimated_duration, and labels with the Activity name', async () => {
    schedules = [
      today([
        item({ id: 1, task_id: 11, task: task({ id: 11, name: 'Reading' }), scheduled_time: todayAt(9), estimated_duration: 900 }),
        item({ id: 2, task_id: 12, task: task({ id: 12, name: 'Gym' }), scheduled_time: todayAt(14), estimated_duration: 1800 }),
      ]),
    ];
    await renderScreen();

    await screen.findByTestId('item-block-1');
    const { StyleSheet } = require('react-native');
    const earlyStyle = StyleSheet.flatten(screen.getByTestId('item-block-1').props.style);
    const lateStyle = StyleSheet.flatten(screen.getByTestId('item-block-2').props.style);

    expect(lateStyle.top).toBeGreaterThan(earlyStyle.top);
    expect(lateStyle.height).toBe(earlyStyle.height * 2);
    expect(within(screen.getByTestId('item-block-1')).getByText('Reading')).toBeTruthy();
    expect(within(screen.getByTestId('item-block-2')).getByText('Gym')).toBeTruthy();
  });
});

describe('short Blocks (B29)', () => {
  it('draws a Block at its true length, 3 px/min, with a 12 px floor', async () => {
    schedules = [
      today([
        item({ id: 1, scheduled_time: todayAt(9), estimated_duration: 600 }),
        item({ id: 2, scheduled_time: todayAt(11), estimated_duration: 90 }),
      ]),
    ];
    await renderScreen();

    await screen.findByTestId('item-block-1');
    expect(blockStyle(1).height).toBe(30);
    expect(blockStyle(2).height).toBe(12);
  });

  it('gives a short Block a centred vertical hitSlop up to 44 px, and a long Block none', async () => {
    schedules = [
      today([
        item({ id: 1, task_id: 11, task: task({ id: 11, name: 'Short' }), scheduled_time: todayAt(9), estimated_duration: 600 }),
        item({ id: 2, task_id: 12, task: task({ id: 12, name: 'Long' }), scheduled_time: todayAt(11), estimated_duration: 1800 }),
      ]),
    ];
    await renderScreen();

    await screen.findByTestId('item-block-1');

    expect(verticalSlop(gestureRegistry()['item-block-1'].hitSlop)).toEqual({ top: 7, bottom: 7 });
    const shortPressable = within(screen.getByTestId('item-block-1')).getByRole('button');
    expect(verticalSlop(shortPressable.props.hitSlop)).toEqual({ top: 7, bottom: 7 });

    expect(verticalSlop(gestureRegistry()['item-block-2'].hitSlop)).toEqual({ top: 0, bottom: 0 });
    const longPressable = within(screen.getByTestId('item-block-2')).getByRole('button');
    expect(verticalSlop(longPressable.props.hitSlop)).toEqual({ top: 0, bottom: 0 });
  });

  it('stacks a later-starting Block above an earlier one', async () => {
    schedules = [
      today([
        item({ id: 2, scheduled_time: todayAt(9, 10), estimated_duration: 600 }),
        item({ id: 1, scheduled_time: todayAt(9), estimated_duration: 600 }),
      ]),
    ];
    await renderScreen();

    await screen.findByTestId('item-block-1');
    expect(blockStyle(2).zIndex).toBeGreaterThan(blockStyle(1).zIndex ?? 0);
  });

  it('renders a short Block’s name on one line', async () => {
    schedules = [today([item({ id: 1, task_id: 11, task: task({ id: 11, name: 'Stretch' }), estimated_duration: 600 })])];
    await renderScreen();

    await screen.findByTestId('item-block-1');
    expect(within(screen.getByTestId('item-block-1')).getByText('Stretch').props.numberOfLines).toBe(1);
  });
});

describe('moving a Block', () => {
  it('calls updateItem with only a 15-minute-snapped UTC Z scheduled_time on the same day', async () => {
    const original = todayAt(9);
    schedules = [today([item({ id: 5, scheduled_time: original, estimated_duration: 1800 })])];
    mockedUpdateItem.mockResolvedValue({});
    await renderScreen();

    await screen.findByTestId('item-block-5');
    await fireEvent(screen.getByTestId('bank-panel'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 600, width: 400, height: 200 } },
    });
    gestureRegistry()['item-block-5'].onEnd({ translationY: 100, absoluteY: 300 });

    await waitFor(() => expect(mockedUpdateItem).toHaveBeenCalledTimes(1));
    const [scheduleId, itemId, body] = mockedUpdateItem.mock.calls[0];
    expect(scheduleId).toBe(50);
    expect(itemId).toBe(5);
    expect(Object.keys(body)).toEqual(['scheduled_time']);
    expect(body.scheduled_time).toMatch(/Z$/);

    const moved = new Date(body.scheduled_time);
    expect(moved.getTime()).toBeGreaterThan(new Date(original).getTime());
    expect(moved.getUTCMinutes() % 15).toBe(0);
    expect(moved.getUTCSeconds()).toBe(0);
    expect(localKey(moved)).toBe(localKey(new Date()));
    expect(mockedDeleteItem).not.toHaveBeenCalled();
  });
});

describe('google events overlay', () => {
  it('renders read-only blocks with no gesture attached, so a drag calls no API', async () => {
    schedules = [today([item({ id: 3 })])];
    mockedGetEvents.mockResolvedValue([
      { id: 'g1', summary: 'Standup', start: todayAt(10), end: todayAt(10, 15) },
    ]);
    await renderScreen();

    await screen.findByTestId('google-block-g1');
    await screen.findByTestId('item-block-3');
    expect(gestureRegistry()['google-block-g1']).toBeUndefined();
    expect(mockedUpdateItem).not.toHaveBeenCalled();
    expect(mockedPlaceActivity).not.toHaveBeenCalled();
    expect(mockedDeleteItem).not.toHaveBeenCalled();
  });
});

describe('frog marker (B43, D73)', () => {
  it('shows the marker only on a frog Item’s Block', async () => {
    schedules = [
      today([
        item({ id: 1, task_id: 11, task: task({ id: 11, name: 'Taxes' }), is_frog: true }),
        item({ id: 2, task_id: 12, task: task({ id: 12, name: 'Laundry' }) }),
      ]),
    ];
    await renderScreen();

    await screen.findByTestId('item-block-1');
    expect(screen.getByTestId('frog-marker-1')).toBeTruthy();
    expect(screen.queryByTestId('frog-marker-2')).toBeNull();
  });
});

describe('day navigation', () => {
  it('refetches the day’s Items and Google events for the new date', async () => {
    await renderScreen();

    await waitFor(() => expect(mockedGetEvents).toHaveBeenCalledTimes(1));
    const firstDate = mockedGetEvents.mock.calls[0][0];

    await fireEvent.press(screen.getByTestId('day-nav-next'));

    await waitFor(() => expect(mockedGetEvents).toHaveBeenCalledTimes(2));
    const secondDate = mockedGetEvents.mock.calls[1][0];
    expect(new Date(secondDate).getTime() - new Date(firstDate).getTime()).toBe(24 * 60 * 60 * 1000);

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const key = localKey(tomorrow);
    await waitFor(() => expect(mockedGetRange).toHaveBeenCalledWith(key, key));
  });
});

describe('google fetch failure', () => {
  it('keeps Blocks visible and offers a retry instead of hiding the day', async () => {
    schedules = [today([item({ id: 9, estimated_duration: 900 })])];
    mockedGetEvents.mockRejectedValue(new Error('network down'));
    await renderScreen();

    await screen.findByTestId('item-block-9');
    await screen.findByTestId('btn-retry-google');
    expect(screen.getByTestId('item-block-9')).toBeTruthy();

    mockedGetEvents.mockResolvedValueOnce([]);
    await fireEvent.press(screen.getByTestId('btn-retry-google'));

    await waitFor(() => expect(mockedGetEvents).toHaveBeenCalledTimes(2));
  });
});

describe('current time indicator', () => {
  it('shows only when the displayed day is today', async () => {
    await renderScreen();

    await screen.findByTestId('day-label');
    expect(screen.getByTestId('current-time-line')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('day-nav-next'));

    expect(screen.queryByTestId('current-time-line')).toBeNull();
  });
});

// B77 (D140): landscape. The whole screen sits inside a `screen-scroll` scroll container so
// nothing is cut off when the window is short.
describe('landscape (B77, D140)', () => {
  it('renders its main content inside a scroll container', async () => {
    await renderScreen();

    await screen.findByTestId('day-label');
    expect(within(screen.getByTestId('screen-scroll')).getByTestId('day-label')).toBeTruthy();
  });
});

// B78 (D141): the day grid keeps a usable, scrollable height in landscape, with its chrome
// capped above it and the bank panel's search/chips sharing one row.
describe('calendar day view in landscape (B78, D141)', () => {
  it('caps the chrome strip, gives the grid its minimum height, and keeps the hour labels', async () => {
    mockDimensions = { width: 844, height: 390, scale: 2, fontScale: 1 };
    await renderScreen();

    await screen.findByTestId('day-label');
    const { StyleSheet } = require('react-native');

    const chromeStyle = StyleSheet.flatten(screen.getByTestId('screen-scroll').props.style);
    expect(chromeStyle.maxHeight).toBeLessThanOrEqual(390 * 0.3);

    const grid = screen.getByTestId('day-grid');
    const gridStyle = StyleSheet.flatten(grid.props.style);
    expect(gridStyle.minHeight).toBeGreaterThanOrEqual(390 * 0.4);

    expect(within(grid).getByTestId('hour-label-0')).toBeTruthy();
    expect(within(grid).getByTestId('hour-label-23')).toBeTruthy();
  });

  it('holds the bank search and chips in one row with the hint hidden in landscape; the hint shows in portrait', async () => {
    mockedTasksGetAll.mockResolvedValue([task({ id: 1, name: 'Reading' })]);
    const { StyleSheet } = require('react-native');

    mockDimensions = { width: 844, height: 390, scale: 2, fontScale: 1 };
    const landscape = await renderScreen();
    await landscape.findByTestId('bank-item-1');

    const bankRow = landscape.getByTestId('bank-row');
    expect(StyleSheet.flatten(bankRow.props.style).flexDirection).toBe('row');
    expect(within(bankRow).getByTestId('bank-search')).toBeTruthy();
    expect(within(bankRow).getByTestId('bank-item-1')).toBeTruthy();
    expect(landscape.queryByText('Hold an activity, then drag it onto the day.')).toBeNull();
    landscape.unmount();

    mockDimensions = { width: 390, height: 844, scale: 2, fontScale: 1 };
    const portrait = await renderScreen();
    await portrait.findByTestId('bank-item-1');
    expect(portrait.getByText('Hold an activity, then drag it onto the day.')).toBeTruthy();
  });

  it('still schedules a Block when a Bank Activity is dropped on the grid', async () => {
    mockDimensions = { width: 844, height: 390, scale: 2, fontScale: 1 };
    const deepWork = task({ id: 7, name: 'Deep work', average_duration: 1800 });
    mockedTasksGetAll.mockResolvedValue([deepWork]);
    mockedPlaceActivity.mockImplementation((date: string, body: { task_id: number; scheduled_time: string }) => {
      const placed = item({
        id: 70,
        schedule_id: 50,
        task_id: 7,
        task: deepWork,
        scheduled_time: body.scheduled_time,
        estimated_duration: 1800,
      });
      schedules = [{ id: 50, target_date: date, is_regimen: false, items: [placed] }];
      return Promise.resolve(placed);
    });
    await renderScreen();

    await screen.findByTestId('bank-item-7');
    await fireEvent(screen.getByTestId('bank-panel'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 600, width: 400, height: 200 } },
    });
    gestureRegistry()['bank-item-7'].onEnd({ absoluteY: 540 });

    await waitFor(() => expect(mockedPlaceActivity).toHaveBeenCalledTimes(1));
    await screen.findByTestId('item-block-70');
  });
});
