"use client";

import { Input } from "velune-ui";

type FormFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  isRequired?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  autoComplete?: string;
  className?: string;
  // Smaller field for dense forms (the IMAP and 2FA inputs).
  compact?: boolean;
};

// Velune's labelled input with a string onChange and Indonesian password-toggle labels.
export function FormField({ label, onChange, isRequired, compact, type = "text", ...props }: FormFieldProps) {
  return (
    <Input
      {...props}
      type={type}
      label={label}
      required={isRequired}
      size={compact ? "sm" : "md"}
      onChange={e => onChange(e.target.value)}
      showPasswordText="Tampilkan sandi"
      hidePasswordText="Sembunyikan sandi"
      invalidEmailText="Alamat email tidak valid"
    />
  );
}
