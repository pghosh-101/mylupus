import { useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, View, type GestureResponderEvent, type ViewInstance } from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';

import { Segmented } from '@/components/meds/controls';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { select } from '@/lib/haptics';
import type { Minutes } from '@/lib/meds';

const SIZE = 248;
const C = SIZE / 2;
const R = C - 4;
const NUMBER_R = R - 24;

/** Point on the face at `deg` degrees clockwise from 12 o'clock, `r` from the center. */
function at(deg: number, r: number) {
  const rad = (deg * Math.PI) / 180;
  return { x: C + r * Math.sin(rad), y: C - r * Math.cos(rad) };
}

/**
 * An analog clock for picking a time: drag the hour hand, then the minute hand, and switch
 * AM/PM. Tap the hour or minutes above the clock to choose which hand to move.
 * `value` is minutes from midnight (0–1439).
 */
export function ClockPicker({ value, onChange }: { value: Minutes; onChange: (m: Minutes) => void }) {
  const theme = useTheme();
  const [mode, setMode] = useState<'hour' | 'minute'>('hour');
  const face = useRef<ViewInstance>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);

  const h24 = Math.floor(value / 60) % 24;
  const minute = value % 60;
  const pm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;

  // Keep the latest values for the gesture handlers, which are created once.
  const live = useRef({ value, mode, onChange });
  live.current = { value, mode, onChange };

  const setFromPoint = (pageX: number, pageY: number) => {
    const o = origin.current;
    if (!o) return;
    const dx = pageX - o.x;
    const dy = pageY - o.y;
    if (dx * dx + dy * dy < 16 * 16) return; // too close to the center to tell the direction
    const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const { value: v, mode: m, onChange: change } = live.current;
    const hours = Math.floor(v / 60) % 24;
    const mins = v % 60;
    let next: number;
    if (m === 'hour') {
      const h = Math.round(deg / 30) % 12; // 0 means 12 o'clock
      next = (h + (hours >= 12 ? 12 : 0)) * 60 + mins;
    } else {
      next = hours * 60 + (Math.round(deg / 6) % 60);
    }
    if (next !== v) {
      if (m === 'hour' || next % 5 === 0) select();
      change(next);
    }
  };

  const measure = (then?: () => void) =>
    face.current?.measure((_x, _y, w, h, pageX, pageY) => {
      origin.current = { x: pageX + w / 2, y: pageY + h / 2 };
      then?.();
    });

  // After setting the hour, move on to the minutes, like most clock pickers.
  const finish = () => {
    if (live.current.mode === 'hour') setMode('minute');
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e: GestureResponderEvent) => {
        const { pageX, pageY } = e.nativeEvent;
        // Re-measure in case the sheet moved, then use where the finger landed.
        measure(() => setFromPoint(pageX, pageY));
      },
      onPanResponderMove: (e: GestureResponderEvent) => setFromPoint(e.nativeEvent.pageX, e.nativeEvent.pageY),
      onPanResponderRelease: () => finish(),
    }),
  ).current;

  const hourDeg = ((h24 % 12) + minute / 60) * 30;
  const minuteDeg = minute * 6;
  const activeDeg = mode === 'hour' ? (h24 % 12) * 30 : minuteDeg;
  const hourEnd = at(hourDeg, R * 0.5);
  const minuteEnd = at(minuteDeg, NUMBER_R);
  const knob = at(activeDeg, NUMBER_R);

  const labels =
    mode === 'hour'
      ? Array.from({ length: 12 }, (_, i) => ({ deg: (i + 1) * 30, text: String(i + 1), on: i + 1 === h12 }))
      : Array.from({ length: 12 }, (_, i) => ({
          deg: i * 30,
          text: String(i * 5).padStart(2, '0'),
          on: i * 5 === minute,
        }));

  const digit = (text: string, which: 'hour' | 'minute') => {
    const on = mode === which;
    return (
      <Pressable
        onPress={() => {
          select();
          setMode(which);
        }}
        accessibilityRole="button"
        accessibilityLabel={which === 'hour' ? `Hour ${h12}, tap to set` : `Minutes ${minute}, tap to set`}
        style={[styles.digit, { backgroundColor: on ? theme.accentFill : theme.backgroundSelected }]}>
        <ThemedText style={[styles.digitText, { color: on ? theme.onAccent : theme.text }]}>{text}</ThemedText>
      </Pressable>
    );
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        {digit(String(h12), 'hour')}
        <ThemedText style={styles.colon}>:</ThemedText>
        {digit(String(minute).padStart(2, '0'), 'minute')}
        <View style={styles.ampm}>
          <Segmented
            options={[
              { value: 'am', label: 'AM' },
              { value: 'pm', label: 'PM' },
            ]}
            value={pm ? 'pm' : 'am'}
            onChange={(v) => {
              if ((v === 'pm') !== pm) onChange((value + 720) % 1440);
            }}
          />
        </View>
      </View>

      <ThemedText type="small" themeColor="textSecondary">
        {mode === 'hour' ? 'Drag the hand to the hour' : 'Drag the hand to the minutes'}
      </ThemedText>

      <View
        ref={face}
        onLayout={() => setTimeout(() => measure(), 0)}
        style={styles.face}
        // On the web, pressing the clock moves focus to it; without this the focus change
        // cancels the drag.
        focusable
        accessibilityLabel={`Clock set to ${h12}:${String(minute).padStart(2, '0')} ${pm ? 'PM' : 'AM'}`}
        {...pan.panHandlers}>
        <Svg width={SIZE} height={SIZE} pointerEvents="none">
          <Circle cx={C} cy={C} r={R} fill={theme.background} stroke={theme.backgroundSelected} strokeWidth={2} />
          {/* Minute ticks */}
          {Array.from({ length: 60 }, (_, i) => {
            const big = i % 5 === 0;
            const a = at(i * 6, R - 4);
            const b = at(i * 6, R - (big ? 11 : 7));
            return (
              <Line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={theme.textSecondary}
                strokeOpacity={big ? 0.7 : 0.35}
                strokeWidth={big ? 2 : 1}
              />
            );
          })}
          {/* The hand you're not moving, drawn faintly */}
          {mode === 'minute' ? (
            <Line x1={C} y1={C} x2={hourEnd.x} y2={hourEnd.y} stroke={theme.text} strokeOpacity={0.45} strokeWidth={5} strokeLinecap="round" />
          ) : (
            <Line x1={C} y1={C} x2={minuteEnd.x} y2={minuteEnd.y} stroke={theme.text} strokeOpacity={0.3} strokeWidth={3} strokeLinecap="round" />
          )}
          {/* The hand you're moving */}
          <Line
            x1={C}
            y1={C}
            x2={knob.x}
            y2={knob.y}
            stroke={theme.accentFill}
            strokeWidth={mode === 'hour' ? 5 : 3}
            strokeLinecap="round"
          />
          <Circle cx={knob.x} cy={knob.y} r={18} fill={theme.accentFill} />
          <Circle cx={C} cy={C} r={6} fill={theme.accentFill} />
          {labels.map((l) => {
            const p = at(l.deg, NUMBER_R);
            return (
              <SvgText
                key={l.text}
                x={p.x}
                y={p.y + 5}
                fontSize={15}
                fontWeight="600"
                fontFamily="Helvetica"
                textAnchor="middle"
                fill={l.on ? theme.onAccent : theme.text}>
                {l.text}
              </SvgText>
            );
          })}
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // No text selection or page scrolling while dragging on the web.
  face: { width: SIZE, height: SIZE, userSelect: 'none', touchAction: 'none' } as object,
  wrap: { alignItems: 'center', gap: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  digit: { borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, minWidth: 64, alignItems: 'center' },
  digitText: { fontSize: 34, lineHeight: 42, fontWeight: '700' },
  colon: { fontSize: 34, lineHeight: 42, fontWeight: '700' },
  ampm: { marginLeft: Spacing.two, width: 110 },
});
