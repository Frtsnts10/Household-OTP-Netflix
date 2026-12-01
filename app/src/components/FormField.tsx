"use client";

import type { ReactNode } from "react";
import { InputGroup, Label, TextField } from "@heroui/react";

type FormFieldProps = {
  label?: string;
  // Accessible name when there is no visible label.
  ariaLabel?: string;
  icon?: ReactNode;
  suffix?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  isRequired?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  autoComplete?: string;
  className?: string;
  inputClassName?: string;
  // Darker, smaller field for dense forms (the IMAP and 2FA inputs).
  compact?: boolean;
};

// A labelled text input with an optional leading icon and trailing element, styled
// like the app's HeroUI 2 inputs (dark field, grey border, red on hover/focus).
export function FormField({
  label, ariaLabel, icon, suffix, value, onChange, type = "text", placeholder,
  isRequired, autoFocus, maxLength, autoComplete, className, inputClassName, compact,
}: FormFieldProps) {
  const groupClass = compact
    ? "bg-[#050505] border border-neutral-800 focus-within:border-red-500/50"
    : "bg-neutral-900/50 border border-neutral-700 hover:border-red-500/50 focus-within:border-red-500";
  return (
    <TextField
      value={value}
      onChange={onChange}
      isRequired={isRequired}
      autoFocus={autoFocus}
      aria-label={label ? undefined : ariaLabel}
      className={`flex flex-col gap-1.5 min-w-0 ${className ?? ""}`}
    >
      {label && (
        <Label className="text-sm text-neutral-300 font-medium">
          {label}
        </Label>
      )}
      <InputGroup className={`${groupClass} w-full rounded-xl transition-colors`}>
        {icon && <InputGroup.Prefix className="text-neutral-500">{icon}</InputGroup.Prefix>}
        <InputGroup.Input
          type={type}
          placeholder={placeholder}
          maxLength={maxLength}
          autoComplete={autoComplete}
          className={`min-w-0 text-white text-sm placeholder:text-neutral-500 ${inputClassName ?? ""}`}
        />
        {suffix && <InputGroup.Suffix>{suffix}</InputGroup.Suffix>}
      </InputGroup>
    </TextField>
  );
}
