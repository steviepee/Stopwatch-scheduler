import { onlineManager } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';

import { formatDayLong } from '../utils/calendarUtils';

// B74 (D137). The Coach tab: a new `(tabs)/plan.tsx` screen (kept apart from `coach/[date].tsx`
// so the route segment stays unambiguous), registered in `(tabs)/_layout.tsx` as the last
// `Tabs.Screen`, titled "Coach". It shows a date chooser (default tomorrow, local) and a
// "Plan with Coach" button that pushes `/coach/<YYYY-MM-DD>` for the shown date — the same
// route B65's calendar button opens. The calendar's own "Plan with Coach" button is untouched
// by this task.
//
// testIDs this file pins (not named by the PRD):
//   - `plan-day-label` — the shown date, through `formatDayLong` (no clock involved, so no
//     `useClock24h` dependency here)
//   - `btn-plan-prev` / `btn-plan-next` — day navigation; `btn-plan-prev` is `disabled` once the
//     shown date is today (it never goes earlier) and pressing it again at that point is a no-op
//   - `btn-plan-coach` / `coach-offline` — reused from B65's calendar button and its offline
//     message (`onlineManager.isOnline() === false`), word for word: "You're offline — the Coach
//     needs a connection." (em dash). Nothing is queued while offline.

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
}));

// The route file does not exist until B74.impl.
function PlanScreen() {
  const Screen = require('../app/(tabs)/plan').default;
  return <Screen />;
}

function localKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysFromNow(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}

const TODAY = daysFromNow(0);
const TOMORROW = daysFromNow(1);
const DAY_AFTER = daysFromNow(2);

beforeEach(() => {
  mockPush.mockReset();
});

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('the Coach tab', () => {
  it('defaults to tomorrow; prev stops at today; Plan with Coach pushes the chosen date’s route', async () => {
    await render(<PlanScreen />);

    expect(screen.getByTestId('plan-day-label')).toHaveTextContent(formatDayLong(TOMORROW));
    expect(screen.getByTestId('btn-plan-prev')).not.toBeDisabled();

    await fireEvent.press(screen.getByTestId('btn-plan-coach'));
    expect(mockPush).toHaveBeenCalledWith(`/coach/${localKey(TOMORROW)}`);

    await fireEvent.press(screen.getByTestId('btn-plan-prev'));
    expect(screen.getByTestId('plan-day-label')).toHaveTextContent(formatDayLong(TODAY));
    expect(screen.getByTestId('btn-plan-prev')).toBeDisabled();

    // Already at today: pressing again stays put.
    await fireEvent.press(screen.getByTestId('btn-plan-prev'));
    expect(screen.getByTestId('plan-day-label')).toHaveTextContent(formatDayLong(TODAY));

    await fireEvent.press(screen.getByTestId('btn-plan-next'));
    await fireEvent.press(screen.getByTestId('btn-plan-next'));
    expect(screen.getByTestId('plan-day-label')).toHaveTextContent(formatDayLong(DAY_AFTER));

    await fireEvent.press(screen.getByTestId('btn-plan-coach'));
    expect(mockPush).toHaveBeenLastCalledWith(`/coach/${localKey(DAY_AFTER)}`);
  });

  it('is disabled offline with the message', async () => {
    onlineManager.setOnline(false);
    await render(<PlanScreen />);

    const button = screen.getByTestId('btn-plan-coach');
    expect(button).toBeDisabled();
    expect(screen.getByTestId('coach-offline')).toHaveTextContent(
      "You're offline — the Coach needs a connection."
    );
    await fireEvent.press(button);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('tabs layout (B74, D137)', () => {
  it('has a plan screen titled Coach, last in the bar', () => {
    const source = readFileSync(join(__dirname, '../app/(tabs)/_layout.tsx'), 'utf8');
    const screens = [...source.matchAll(/<Tabs\.Screen\b[\s\S]*?\/>/g)].map((m) => m[0]);

    expect(screens.length).toBeGreaterThan(0);
    const last = screens[screens.length - 1];
    expect(last).toContain('name="plan"');
    expect(last).toContain("title: 'Coach'");
  });
});
