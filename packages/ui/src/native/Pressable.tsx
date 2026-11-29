import React from 'react';
import {
  Pressable as NativePressable,
  type GestureResponderEvent,
  type PressableProps,
  type PressableStateCallbackType,
  type View,
} from 'react-native';

/**
 * React Native's `Pressable`, with `style={({ pressed }) => ...}` resolved here.
 *
 * NativeWind's JSX interop wraps the stock `Pressable` and drops a function `style`, so every
 * row that used one lost its layout (icon, text and chevron stacked vertically). This wrapper
 * tracks the pressed state itself and hands the native component a plain style.
 * Import it instead of `Pressable` from `react-native`.
 */
export const Pressable = React.forwardRef<View, PressableProps>(function Pressable(
  { style, children, onPressIn, onPressOut, onHoverIn, onHoverOut, ...rest },
  ref,
) {
  const [pressed, setPressed] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  const state = { pressed, hovered } as PressableStateCallbackType;
  return (
    <NativePressable
      ref={ref}
      {...rest}
      style={typeof style === 'function' ? style(state) : style}
      onPressIn={(event: GestureResponderEvent) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      onHoverIn={(event) => {
        setHovered(true);
        onHoverIn?.(event);
      }}
      onHoverOut={(event) => {
        setHovered(false);
        onHoverOut?.(event);
      }}
    >
      {typeof children === 'function' ? children(state) : children}
    </NativePressable>
  );
});
