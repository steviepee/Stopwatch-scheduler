import { useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';

import { colors, radii, spacing, touchTarget, typography } from '@/theme/tokens';
import { formatDayLong, nextDay, previousDay } from '@/utils/calendarUtils';

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function PlanScreen() {
  const [day, setDay] = useState(() => nextDay(new Date()));
  const isOnline = useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline()
  );
  const atToday = dayKey(day) <= dayKey(new Date());

  return (
    <View style={styles.container}>
      <View style={styles.nav}>
        <Pressable
          testID="btn-plan-prev"
          accessibilityRole="button"
          disabled={atToday}
          style={[styles.navButton, atToday && styles.dimmed]}
          onPress={() => setDay((current) => (dayKey(current) <= dayKey(new Date()) ? current : previousDay(current)))}>
          <Text style={styles.navLabel}>‹</Text>
        </Pressable>
        <Text testID="plan-day-label" style={styles.dayLabel}>
          {formatDayLong(day)}
        </Text>
        <Pressable
          testID="btn-plan-next"
          accessibilityRole="button"
          style={styles.navButton}
          onPress={() => setDay((current) => nextDay(current))}>
          <Text style={styles.navLabel}>›</Text>
        </Pressable>
      </View>

      <View style={styles.actionRow}>
        <Pressable
          testID="btn-plan-coach"
          accessibilityRole="button"
          disabled={!isOnline}
          style={[styles.actionButton, !isOnline && styles.dimmed]}
          onPress={() => router.push(`/coach/${dayKey(day)}` as Href)}>
          <Text style={styles.buttonLabel}>Plan with Coach</Text>
        </Pressable>
      </View>
      {!isOnline && (
        <Text testID="coach-offline" style={styles.statusText}>
          You're offline — the Coach needs a connection.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  navButton: {
    minWidth: touchTarget,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navLabel: {
    ...typography.heading,
    color: colors.text,
  },
  dayLabel: {
    ...typography.body,
    color: colors.text,
  },
  dimmed: {
    opacity: 0.4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  actionButton: {
    minHeight: touchTarget,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: {
    ...typography.label,
    color: colors.text,
  },
  statusText: {
    ...typography.caption,
    color: colors.textMuted,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
});
