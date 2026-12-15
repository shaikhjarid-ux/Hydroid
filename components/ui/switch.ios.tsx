import * as React from "react";
import { Switch as RNSwitch, type SwitchProps as RNSwitchProps } from "react-native";

interface SwitchProps extends Omit<RNSwitchProps, "value" | "onValueChange"> {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

const Switch = React.forwardRef<
  React.ElementRef<typeof RNSwitch>,
  SwitchProps
>(({ checked = false, onCheckedChange, disabled, ...props }, ref) => {
  return (
    <RNSwitch
      ref={ref}
      value={checked}
      onValueChange={onCheckedChange}
      disabled={disabled}
      trackColor={{ false: "#27272A", true: "#FFFFFF" }}
      thumbColor={checked ? "#000000" : "#A1A1AA"}
      ios_backgroundColor="#27272A"
      {...props}
    />
  );
});
Switch.displayName = "Switch";

export { Switch };