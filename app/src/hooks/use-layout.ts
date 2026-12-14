import { useWindowDimensions } from 'react-native';

import { Breakpoints } from '@/constants/theme';

/**
 * Screen-size facts for layouts that adapt to phones, foldables and tablets in either
 * orientation. Uses the window (not the device), so split screen and pop-up windows work too.
 */
export function useLayout() {
  const { width, height } = useWindowDimensions();
  return {
    width,
    height,
    /** Tablet-sized window (Android's 600 dp "smallest width" class). */
    tablet: Math.min(width, height) >= Breakpoints.tablet,
    /** Wide enough to show a scan and its details side by side. */
    wide: width >= Breakpoints.wide,
    landscape: width > height,
  };
}
