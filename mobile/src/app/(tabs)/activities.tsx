import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';

import { colors, radii, spacing, touchTarget, typography } from '@/theme/tokens';
import { taskAPI } from '@/services/api';
import { useUserOptions } from '@/services/options';
import { formatElapsed } from '@/timer/format';
import type { Task, TaskCreate } from '@/types';

function quadrantBadge(task: Task): string | null {
  if (task.is_urgent && task.is_important) return 'Q1';
  if (!task.is_urgent && task.is_important) return 'Q2';
  if (task.is_urgent && !task.is_important) return 'Q3';
  return null;
}

export default function ActivitiesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const options = useUserOptions();
  const { data: tasks, isError, refetch } = useQuery({ queryKey: ['tasks'], queryFn: taskAPI.getAll });

  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('');

  const createTask = useMutation({
    mutationFn: (task: TaskCreate) => taskAPI.create(task),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      setSheetOpen(false);
      setName('');
    },
  });

  const closeSheet = () => {
    setSheetOpen(false);
    setName('');
  };

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    createTask.mutate({ name: trimmed });
  };

  if (isError && !onlineManager.isOnline()) {
    return (
      <View style={styles.container}>
        <Text style={styles.offline}>Offline — showing nothing</Text>
      </View>
    );
  }

  if (isError) {
    return (
      <View style={styles.container}>
        <Text testID="activities-error" style={styles.offline}>
          Couldn't load Activities
        </Text>
        <Pressable
          testID="activities-retry"
          accessibilityRole="button"
          style={styles.addButton}
          onPress={() => refetch()}>
          <Text style={styles.addButtonLabel}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.outer}>
      <ScrollView testID="screen-scroll" style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={styles.listContent}>
          {(tasks ?? []).map((task) => (
            <Pressable
              key={task.id}
              testID={`activity-row-${task.id}`}
              accessibilityRole="button"
              style={styles.row}
              onPress={() => router.push(`/activity/${task.id}` as Href)}>
              <Text style={styles.rowName}>{task.name}</Text>
              <View style={styles.rowMeta}>
                {quadrantBadge(task) && (
                  <Text testID={`activity-quadrant-${task.id}`} style={styles.quadrantBadge}>
                    {quadrantBadge(task)}
                  </Text>
                )}
                {options.showAverage && (
                  <Text testID={`activity-average-${task.id}`} style={styles.rowMetaText}>
                    {formatElapsed(task.average_duration * 1000)}
                  </Text>
                )}
                <Text testID={`activity-count-${task.id}`} style={styles.rowMetaText}>
                  {task.total_recordings}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>

        {!sheetOpen && (
          <Pressable
            testID="btn-add-activity"
            accessibilityRole="button"
            style={styles.addButton}
            onPress={() => setSheetOpen(true)}>
            <Text style={styles.addButtonLabel}>+ Add Activity</Text>
          </Pressable>
        )}

        {sheetOpen && (
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>New Activity</Text>
            <TextInput
              testID="input-activity-name"
              style={styles.input}
              placeholder="Name"
              placeholderTextColor={colors.placeholder}
              value={name}
              onChangeText={setName}
            />
            <View style={styles.sheetActions}>
              <Pressable
                testID="btn-activity-cancel"
                accessibilityRole="button"
                style={[styles.button, styles.buttonMuted]}
                onPress={closeSheet}>
                <Text style={styles.buttonLabel}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="btn-activity-save"
                accessibilityRole="button"
                style={styles.button}
                onPress={handleSave}>
                <Text style={styles.buttonLabel}>Save</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
    padding: spacing.lg,
    gap: spacing.md,
  },
  offline: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
  outer: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  listContent: {
    gap: spacing.sm,
  },
  row: {
    minHeight: touchTarget,
    borderRadius: radii.md,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  rowName: {
    ...typography.body,
    color: colors.text,
  },
  rowMeta: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  rowMetaText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  quadrantBadge: {
    ...typography.caption,
    color: colors.text,
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  addButton: {
    minHeight: touchTarget,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonLabel: {
    ...typography.label,
    color: colors.text,
  },
  sheet: {
    gap: spacing.md,
  },
  sheetTitle: {
    ...typography.heading,
    color: colors.text,
  },
  input: {
    minHeight: touchTarget,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    paddingHorizontal: spacing.md,
    color: colors.text,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'flex-end',
  },
  button: {
    minHeight: touchTarget,
    minWidth: touchTarget,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonMuted: {
    backgroundColor: colors.glass,
  },
  buttonLabel: {
    ...typography.label,
    color: colors.text,
  },
});
