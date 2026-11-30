import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi, type Mock } from 'vitest';
import HomePage from '../pages/HomePage';
import { scheduleAPI, sessionAPI, taskAPI } from '../services/api';

// B76 (D137 on the web; mirrors mobile's B74 Coach tab). The web's Coach screen itself
// (`CoachPanel.tsx`) is pinned in `CoachPanel.test.tsx`, including B76's own D138 change
// there (`btn-reject` renamed "End conversation", confirms first). This file only pins the
// wiring HomePage adds around it:
//
//   - `HomePage`'s tabs gain `{ key: 'coach', label: 'Coach' }` (plain, no count) before
//     Options. Its content is a date chooser: `data-testid="plan-date"`, an
//     `<input type="date">` with `min` = the local today and defaulting to the local
//     tomorrow, and `btn-plan-coach` ("Plan with Coach"), which renders `CoachPanel` for the
//     input's chosen date. `CoachPanel`'s `onClose` returns to the date chooser (this tab
//     stays active; it does not jump back to the Calendar tab).
//   - Offline (`navigator.onLine === false`), `btn-plan-coach` is disabled with the same
//     message CalendarView's own Plan with Coach uses: `coach-offline`,
//     "You're offline — the Coach needs a connection." (em dash).
//
// `CoachPanel` is mocked here (the same way `ScheduleBuilder.test.tsx` mocks
// `ScheduleTimeline`) so this file only has to assert the `date` prop HomePage passes and the
// `onClose` wiring, not re-test the panel's own behaviour. Frozen at 10:00 local on Wed
// 2026-09-30 (America/Chicago), matching `CoachPanel.test.tsx`.

process.env.TZ = 'America/Chicago';

vi.mock('../services/api', () => ({
  taskAPI: { getAll: vi.fn() },
  timeLogAPI: { create: vi.fn() },
  sessionAPI: { getAll: vi.fn() },
  scheduleAPI: { getAll: vi.fn(), getRange: vi.fn(), applyRegimen: vi.fn() },
  googleCalendarAPI: { checkAuthStatus: vi.fn().mockResolvedValue({ authenticated: false }) },
  calendarImportAPI: { getEvents: vi.fn().mockResolvedValue([]) },
  insightsAPI: { getPeakHours: vi.fn() },
  settingsAPI: { getDisplay: vi.fn() },
}));

vi.mock('../components/calendar', () => ({ CalendarView: () => null }));

vi.mock('../components/CoachPanel', () => ({
  CoachPanel: (props: { date: string; onClose: () => void }) => (
    <div data-testid="coach-panel-mock">
      <span data-testid="coach-panel-date">{props.date}</span>
      <button data-testid="mock-coach-close" onClick={props.onClose}>
        Mock close
      </button>
    </div>
  ),
}));

const tasksApi = taskAPI as unknown as Record<string, Mock>;
const sessions = sessionAPI as unknown as Record<string, Mock>;
const schedules = scheduleAPI as unknown as Record<string, Mock>;

const TODAY = '2026-09-30';
const TOMORROW = '2026-10-01';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 30, 10, 0));
  tasksApi.getAll.mockResolvedValue([]);
  sessions.getAll.mockResolvedValue([]);
  schedules.getAll.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

async function openCoachTab() {
  render(<HomePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Coach' }));
  return screen.getByTestId('plan-date') as HTMLInputElement;
}

describe('Coach tab (B76, D137)', () => {
  it('defaults to tomorrow with today as the minimum, and opens the panel for the chosen date', async () => {
    const input = await openCoachTab();
    expect(input.value).toBe(TOMORROW);
    expect(input).toHaveAttribute('min', TODAY);
    expect(screen.queryByTestId('coach-panel-mock')).toBeNull();

    fireEvent.click(screen.getByTestId('btn-plan-coach'));
    expect(await screen.findByTestId('coach-panel-date')).toHaveTextContent(TOMORROW);

    fireEvent.click(screen.getByTestId('mock-coach-close'));
    await waitFor(() => expect(screen.queryByTestId('coach-panel-mock')).toBeNull());
    expect(screen.getByTestId('plan-date')).toBeInTheDocument();
  });

  it('opens the panel for a date chosen in the picker, not just the default', async () => {
    const input = await openCoachTab();
    fireEvent.change(input, { target: { value: '2026-10-05' } });

    fireEvent.click(screen.getByTestId('btn-plan-coach'));

    expect(await screen.findByTestId('coach-panel-date')).toHaveTextContent('2026-10-05');
  });

  it('is disabled offline with the message', async () => {
    const onLineSpy = vi.spyOn(Navigator.prototype, 'onLine', 'get').mockReturnValue(false);
    await openCoachTab();

    const button = screen.getByTestId('btn-plan-coach');
    expect(button).toBeDisabled();
    expect(screen.getByTestId('coach-offline')).toHaveTextContent("You're offline — the Coach needs a connection.");
    fireEvent.click(button);
    expect(screen.queryByTestId('coach-panel-mock')).toBeNull();

    onLineSpy.mockRestore();
  });
});
