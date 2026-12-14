import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  PointerType,
  usePanGesture,
} from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { ThemedText } from "@/components/themed-text";
import { Brand, Radius, Spacing } from "@/constants/theme";
import { imageSize } from "../../modules/fourscan-pdf";
import type { HighlightStroke } from "@/lib/page-tools";

/**
 * Ink colours. `ink` is what is painted into the page (multiplied, so text under a light
 * highlighter stays black). On screen the full `show` colour is drawn at `opacity`, which looks
 * the same on white paper. Dark blue and black are solid markers: they cover what is under them.
 */
const COLORS = [
  {
    key: "yellow",
    label: "Yellow",
    show: "#FFE600",
    ink: "#FFF280",
    opacity: 0.5,
    dark: false,
  },
  {
    key: "green",
    label: "Green",
    show: "#5BE36B",
    ink: "#ADF1B5",
    opacity: 0.5,
    dark: false,
  },
  {
    key: "pink",
    label: "Pink",
    show: "#FF5FC8",
    ink: "#FFAFE3",
    opacity: 0.5,
    dark: false,
  },
  {
    key: "blue",
    label: "Blue",
    show: "#4FC3FF",
    ink: "#A7E1FF",
    opacity: 0.5,
    dark: false,
  },
  {
    key: "darkblue",
    label: "Dark blue",
    show: "#1B3A8C",
    ink: "#1B3A8C",
    opacity: 1,
    dark: true,
  },
  {
    key: "black",
    label: "Black",
    show: "#000000",
    ink: "#000000",
    opacity: 1,
    dark: true,
  },
] as const;
/** Swatches and pen dots for dark inks get a light ring so they show on the dark toolbar. */
const DARK_RING = "rgba(255,255,255,0.45)";

/** Pen widths as a share of the page width (a line of text on an A4 scan is about 2–2.5%). */
const SIZES = [
  { key: "fine", label: "Fine", share: 0.014, dot: 8 },
  { key: "medium", label: "Medium", share: 0.024, dot: 13 },
  { key: "broad", label: "Broad", share: 0.04, dot: 19 },
] as const;

/** The stroke being drawn and where it last was (read in gesture callbacks only). */
type Live = { stroke: HighlightStroke; lastX: number; lastY: number };

/**
 * Full-screen highlighter for one page. Draws with a finger, or with a stylus (S Pen): once a
 * stylus touches the page, finger and palm touches no longer draw, so a hand can rest on a tablet.
 * `uri` must be the upright page image; strokes are returned in its pixels.
 *
 * Input goes through react-native-gesture-handler, not RN pointer events: on Android a Modal is
 * its own window, and RN's pointer events did not reach views inside it (nothing drew on device).
 */
export function HighlightEditor({
  uri,
  busy,
  onCancel,
  onDone,
}: {
  uri: string;
  busy: boolean;
  onCancel: () => void;
  onDone: (strokes: HighlightStroke[]) => void;
}) {
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [color, setColor] = useState<(typeof COLORS)[number]>(COLORS[0]);
  const [pen, setPen] = useState<(typeof SIZES)[number]>(SIZES[1]);
  const [strokes, setStrokes] = useState<HighlightStroke[]>([]);
  const [penOnly, setPenOnlyState] = useState(false);
  // Mirrors `penOnly` for the gesture callbacks, which may hold an older render's closure.
  const penOnlyRef = useRef(false);
  const setPenOnly = (on: boolean) => {
    penOnlyRef.current = on;
    setPenOnlyState(on);
  };
  const live = useRef<Live | null>(null);
  // A copy of the stroke being drawn, for rendering.
  const [drawing, setDrawing] = useState<HighlightStroke | null>(null);

  useEffect(() => {
    let cancelled = false;
    imageSize(uri).then(
      (s) => !cancelled && setSize(s),
      (e: Error) => !cancelled && setError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [uri]);

  // The page fitted into the drawing area; `scale` is screen points per image pixel.
  const scale =
    size && box.width > 0
      ? Math.min(box.width / size.width, box.height / size.height)
      : 0;
  const shown = size
    ? { width: size.width * scale, height: size.height * scale }
    : null;

  const begin = (x: number, y: number, kind: PointerType) => {
    if (!size || busy || scale === 0) return;
    if (kind === PointerType.STYLUS) {
      if (!penOnlyRef.current) setPenOnly(true);
    } else if (penOnlyRef.current) {
      return; // palm or finger while using the stylus
    }
    const px = x / scale;
    const py = y / scale;
    live.current = {
      stroke: {
        color: color.ink,
        width: size.width * pen.share,
        points: [px, py],
      },
      lastX: px,
      lastY: py,
    };
    setDrawing({ ...live.current.stroke, points: [px, py] });
  };

  const move = (x: number, y: number) => {
    const l = live.current;
    if (!l) return;
    const px = x / scale;
    const py = y / scale;
    // Skip points closer than about one screen point: smoother lines, smaller data.
    if (Math.hypot(px - l.lastX, py - l.lastY) * scale < 1) return;
    l.stroke.points.push(px, py);
    l.lastX = px;
    l.lastY = py;
    setDrawing({ ...l.stroke, points: [...l.stroke.points] });
  };

  const end = () => {
    const l = live.current;
    if (!l) return;
    live.current = null;
    setDrawing(null);
    setStrokes((s) => [...s, l.stroke]);
  };

  const pan = usePanGesture({
    disableReanimated: true,
    runOnJS: true,
    minDistance: 0,
    shouldCancelWhenOutside: false,
    onBegin: (e) => begin(e.x, e.y, e.pointerType),
    onUpdate: (e) => move(e.x, e.y),
    onFinalize: () => end(),
  });

  const all = drawing ? [...strokes, drawing] : strokes;

  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      <GestureHandlerRootView
        style={[
          styles.root,
          { paddingTop: insets.top, paddingBottom: insets.bottom },
        ]}
      >
        <View style={styles.bar}>
          <BarButton label="Cancel" onPress={onCancel} disabled={busy} />
          <ThemedText style={styles.title}>Highlight</ThemedText>
          <BarButton
            label="Done"
            onPress={() => onDone(strokes)}
            disabled={busy || strokes.length === 0}
            primary
            busy={busy}
          />
        </View>

        <View
          style={styles.area}
          onLayout={(e: LayoutChangeEvent) => setBox(e.nativeEvent.layout)}
        >
          {error ? (
            <ThemedText style={styles.message}>
              Could not open this page. {error}
            </ThemedText>
          ) : !size || !shown ? (
            <ActivityIndicator color="#fff" size="large" />
          ) : (
            <GestureDetector gesture={pan}>
              <View
                style={{ width: shown.width, height: shown.height }}
                collapsable={false}
                accessibilityLabel="Page. Draw over text to highlight it."
              >
                <Image
                  source={{ uri }}
                  style={StyleSheet.absoluteFill}
                  contentFit="fill"
                  pointerEvents="none"
                />
                <Svg
                  style={StyleSheet.absoluteFill}
                  viewBox={`0 0 ${size.width} ${size.height}`}
                  pointerEvents="none"
                >
                  {all.map((s, i) => (
                    <Path
                      key={i}
                      d={pathData(s.points)}
                      stroke={
                        COLORS.find((c) => c.ink === s.color)?.show ?? s.color
                      }
                      strokeOpacity={
                        COLORS.find((c) => c.ink === s.color)?.opacity ?? 0.5
                      }
                      strokeWidth={s.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  ))}
                </Svg>
              </View>
            </GestureDetector>
          )}
        </View>

        {penOnly && (
          <Pressable
            onPress={() => setPenOnly(false)}
            accessibilityRole="button"
            style={styles.penNote}
          >
            <ThemedText
              type="small"
              style={{ color: "#fff", textAlign: "center" }}
            >
              Stylus in use: fingers and palm do not draw. Tap here to draw with
              a finger.
            </ThemedText>
          </Pressable>
        )}

        <View style={styles.tools}>
          <View style={styles.row}>
            {COLORS.map((c) => (
              <Pressable
                key={c.key}
                onPress={() => setColor(c)}
                accessibilityRole="button"
                accessibilityLabel={`${c.label} highlighter`}
                accessibilityState={{ selected: c.key === color.key }}
                hitSlop={6}
                style={[
                  styles.swatch,
                  { backgroundColor: c.show },
                  c.dark && { borderColor: DARK_RING },
                  c.key === color.key && styles.swatchOn,
                ]}
              />
            ))}
            <View style={styles.gap} />
            {SIZES.map((s) => (
              <Pressable
                key={s.key}
                onPress={() => setPen(s)}
                accessibilityRole="button"
                accessibilityLabel={`${s.label} pen`}
                accessibilityState={{ selected: s.key === pen.key }}
                hitSlop={6}
                style={[styles.sizeButton, s.key === pen.key && styles.sizeOn]}
              >
                <View
                  style={{
                    width: s.dot,
                    height: s.dot,
                    borderRadius: s.dot / 2,
                    backgroundColor: color.show,
                    borderWidth: color.dark ? 1 : 0,
                    borderColor: DARK_RING,
                  }}
                />
              </Pressable>
            ))}
          </View>
          <View style={styles.row}>
            <BarButton
              label="↶ Undo"
              onPress={() => setStrokes((s) => s.slice(0, -1))}
              disabled={busy || strokes.length === 0}
            />
            <BarButton
              label="Clear all"
              onPress={() => setStrokes([])}
              disabled={busy || strokes.length === 0}
            />
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function pathData(points: number[]): string {
  const r = (n: number) => Math.round(n * 10) / 10;
  if (points.length < 4)
    return `M${r(points[0])} ${r(points[1])}L${r(points[0] + 0.1)} ${r(points[1])}`;
  let d = `M${r(points[0])} ${r(points[1])}`;
  for (let i = 2; i + 1 < points.length; i += 2)
    d += `L${r(points[i])} ${r(points[i + 1])}`;
  return d;
}

function BarButton({
  label,
  onPress,
  disabled,
  primary,
  busy,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  busy?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      hitSlop={6}
      style={({ pressed }) => [
        styles.barButton,
        primary && { backgroundColor: Brand.ember },
        { opacity: disabled && !busy ? 0.4 : pressed ? 0.75 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <ThemedText style={styles.barText}>{label}</ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#14161C" },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  title: { color: "#fff", fontWeight: 700, fontSize: 17 },
  area: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    margin: Spacing.two,
  },
  message: { color: "#fff", textAlign: "center", padding: Spacing.four },
  penNote: {
    marginHorizontal: Spacing.three,
    padding: Spacing.two,
    borderRadius: Radius.sm,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  tools: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    gap: Spacing.two,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.three,
    flexWrap: "wrap",
  },
  gap: { width: Spacing.three },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: "transparent",
  },
  swatchOn: { borderColor: "#fff", transform: [{ scale: 1.12 }] },
  sizeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  sizeOn: { backgroundColor: "rgba(255,255,255,0.25)" },
  barButton: {
    minWidth: 84,
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  barText: { color: "#fff", fontWeight: 600 },
});
