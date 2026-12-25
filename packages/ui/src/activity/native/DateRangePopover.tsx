import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { CalendarDays, CaretRight } from '@finapp/ui/icons/native';
import { Typography, useTheme } from '@finapp/ui/native';
import {
  calendarMonthDays,
  calendarMonthKey,
  formatCalendarDate,
  localCalendarDateKey,
  shiftCalendarMonth,
} from '../dateRangeCalendar';
import type { DateRangePreset } from '../dateRangeCalendar';

export function DateRangePopover({
  label,
  startDate,
  endDate,
  presets,
  onPresetSelect,
  onRangeApply,
}: {
  label: string;
  startDate: string;
  endDate: string;
  presets: readonly DateRangePreset[];
  onPresetSelect: (value: string) => void;
  onRangeApply: (startDate: string, endDate: string) => void;
}) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() =>
    calendarMonthKey(startDate || localCalendarDateKey(new Date())),
  );
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const days = useMemo(() => calendarMonthDays(month), [month]);
  const [year = 1970, monthNumber = 1] = month.split('-').map(Number);
  const monthLabel = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
  const chooseDay = (date: string) => {
    if (!draftStart || draftEnd) {
      setDraftStart(date);
      setDraftEnd('');
    } else if (date < draftStart) {
      setDraftEnd(draftStart);
      setDraftStart(date);
    } else {
      setDraftEnd(date);
    }
  };
  const close = () => setOpen(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Date range: ${label}. Change date range`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setDraftStart(startDate);
          setDraftEnd(endDate);
          setMonth(calendarMonthKey(endDate || startDate || localCalendarDateKey(new Date())));
          setOpen(true);
        }}
        style={({ pressed }) => ({
          flexBasis: 0,
          flexGrow: 1,
          minWidth: 140,
          minHeight: 48,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 7,
          paddingHorizontal: 12,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: pressed ? tokens.primary : tokens.borderSubtle,
          backgroundColor: tokens.surfaceSubtle,
        })}
      >
        <CalendarDays size={15} color={tokens.foregroundMuted} />
        <Typography variant="small" style={{ flex: 1, minWidth: 0 }}>
          {label}
        </Typography>
        <CaretRight size={13} color={tokens.foregroundMuted} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <Pressable
            accessible={false}
            importantForAccessibility="no"
            onPress={close}
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              backgroundColor: tokens.overlay,
            }}
          />
          <View
            accessibilityLabel="Choose activity date range"
            accessibilityViewIsModal
            style={{
              width: '100%',
              maxWidth: 440,
              maxHeight: '90%',
              gap: 14,
              padding: 18,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surfaceRaised,
              elevation: 12,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="heading">Date range</Typography>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close date picker"
                onPress={close}
                style={({ pressed }) => ({
                  minWidth: 44,
                  minHeight: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Typography variant="bodyLarge">×</Typography>
              </Pressable>
            </View>
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 10 }}>
              <View style={{ gap: 7 }}>
                <Typography variant="caption">Quick ranges</Typography>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                  {presets.map((preset) => (
                    <Pressable
                      key={preset.value}
                      accessibilityRole="button"
                      onPress={() => {
                        onPresetSelect(preset.value);
                        close();
                      }}
                      style={({ pressed }) => ({
                        borderRadius: 18,
                        borderWidth: 1,
                        borderColor: tokens.borderSubtle,
                        paddingHorizontal: 11,
                        minHeight: 44,
                        justifyContent: 'center',
                        opacity: pressed ? 0.2 : 1,
                      })}
                    >
                      <Typography variant="caption">{preset.label}</Typography>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                  onPress={() => setMonth((value) => shiftCalendarMonth(value, -1))}
                  style={({ pressed }) => ({
                    minWidth: 44,
                    minHeight: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.65 : 1,
                  })}
                >
                  <Typography variant="bodyLarge">‹</Typography>
                </Pressable>
                <Typography variant="bodyLarge">{monthLabel}</Typography>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                  onPress={() => setMonth((value) => shiftCalendarMonth(value, 1))}
                  style={({ pressed }) => ({
                    minWidth: 44,
                    minHeight: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.65 : 1,
                  })}
                >
                  <Typography variant="bodyLarge">›</Typography>
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row' }}>
                {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                  <View
                    key={day}
                    style={{ width: '14.2857%', alignItems: 'center', paddingVertical: 5 }}
                  >
                    <Typography variant="caption">{day}</Typography>
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {days.map((date, index) => {
                  if (!date)
                    return (
                      <View key={`empty-${index}`} style={{ width: '14.2857%', aspectRatio: 1 }} />
                    );
                  const selected = date === draftStart || date === draftEnd;
                  const inRange =
                    !!draftStart && !!draftEnd && date > draftStart && date < draftEnd;
                  return (
                    <Pressable
                      key={date}
                      accessibilityRole="button"
                      accessibilityLabel={formatCalendarDate(date)}
                      accessibilityState={{ selected }}
                      onPress={() => chooseDay(date)}
                      style={({ pressed }) => ({
                        width: '14.2857%',
                        aspectRatio: 1,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: selected ? 99 : inRange ? 0 : 99,
                        backgroundColor: selected
                          ? tokens.primary
                          : inRange
                            ? tokens.surfaceSubtle
                            : 'transparent',
                        opacity: pressed ? 0.2 : 1,
                      })}
                    >
                      <Typography
                        variant="small"
                        style={{ color: selected ? tokens.primaryForeground : tokens.foreground }}
                      >
                        {Number(date.slice(-2))}
                      </Typography>
                    </Pressable>
                  );
                })}
              </View>
              <Typography variant="caption">
                {draftStart
                  ? `${formatCalendarDate(draftStart)}${draftEnd ? ` – ${formatCalendarDate(draftEnd)}` : ' – Choose an end date or apply this day'}`
                  : 'Choose a date range'}
              </Typography>
            </ScrollView>
            <View
              style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={close}
                style={({ pressed }) => ({
                  paddingHorizontal: 12,
                  minHeight: 44,
                  justifyContent: 'center',
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Typography variant="small">Cancel</Typography>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !draftStart }}
                disabled={!draftStart}
                onPress={() => {
                  if (!draftStart) return;
                  onRangeApply(draftStart, draftEnd || draftStart);
                  close();
                }}
                style={({ pressed }) => ({
                  borderRadius: 10,
                  paddingHorizontal: 14,
                  minHeight: 44,
                  justifyContent: 'center',
                  backgroundColor: !draftStart ? tokens.surfaceSubtle : tokens.primary,
                  opacity: pressed ? 0.2 : 1,
                })}
              >
                <Typography
                  variant="small"
                  style={{
                    color: !draftStart ? tokens.foregroundMuted : tokens.primaryForeground,
                  }}
                >
                  {draftEnd ? 'Apply range' : 'Apply this day'}
                </Typography>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}
