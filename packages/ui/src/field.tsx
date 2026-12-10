'use client';
import { createContext, useContext, useId, type ComponentProps, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from './cn';

interface FieldContextValue {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
}
const FieldContext = createContext<FieldContextValue | null>(null);

function useField() {
  return useContext(FieldContext);
}

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | string[] | undefined;
  children: ReactNode;
  className?: string;
  /** Visually hide the label (it remains available to screen readers). */
  hideLabel?: boolean;
}

/** Label + control + hint + error, wired together with ids and aria attributes. */
export function Field({ label, hint, error, children, className, hideLabel }: FieldProps) {
  const id = useId();
  const errorText = Array.isArray(error) ? error[0] : error;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = errorText ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(errorText) }}>
      <div className={cn('flex flex-col gap-1.5', className)}>
        <label htmlFor={id} className={cn('text-sm font-medium text-ink', hideLabel && 'sr-only')}>
          {label}
        </label>
        {children}
        {hint && (
          <p id={hintId} className="text-sm text-ink-muted">
            {hint}
          </p>
        )}
        {errorText && (
          <p id={errorId} className="text-sm font-medium text-danger">
            {errorText}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}

const controlClass =
  'w-full rounded-control border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-ink-subtle transition-colors hover:border-ink-subtle focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 aria-invalid:border-danger disabled:opacity-60';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  const field = useField();
  return (
    <input
      id={field?.id}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      className={cn(controlClass, 'h-10', className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const field = useField();
  return (
    <textarea
      id={field?.id}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      className={cn(controlClass, 'min-h-24 py-2 leading-relaxed', className)}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  const field = useField();
  return (
    <select
      id={field?.id}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      className={cn(controlClass, 'h-10 appearance-none bg-[length:1rem] bg-[right_0.75rem_center] bg-no-repeat pr-9', className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2356625f' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
      {...props}
    >
      {children}
    </select>
  );
}

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  description?: ReactNode;
  error?: string | string[] | undefined;
}

export function Checkbox({ label, description, error, className, ...props }: CheckboxProps) {
  const id = useId();
  const errorText = Array.isArray(error) ? error[0] : error;
  return (
    <div className={className}>
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          aria-describedby={[description && `${id}-d`, errorText && `${id}-e`].filter(Boolean).join(' ') || undefined}
          aria-invalid={errorText ? true : undefined}
          className="mt-0.5 size-5 shrink-0 cursor-pointer rounded accent-[var(--lm-accent)]"
          {...props}
        />
        <label htmlFor={id} className="cursor-pointer">
          <span className="font-medium">{label}</span>
          {description && (
            <span id={`${id}-d`} className="mt-0.5 block text-sm text-ink-muted">
              {description}
            </span>
          )}
        </label>
      </div>
      {errorText && (
        <p id={`${id}-e`} className="mt-1.5 text-sm font-medium text-danger">
          {errorText}
        </p>
      )}
    </div>
  );
}

export interface ChoiceOption {
  value: string;
  label: ReactNode;
  hint?: ReactNode;
}

/** A radio group shown as selectable rows. Native radios keep keyboard behaviour correct. */
export function ChoiceGroup({
  name,
  legend,
  options,
  value,
  defaultValue,
  onChange,
  error,
  columns = 1,
}: {
  name: string;
  legend: ReactNode;
  options: ChoiceOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  error?: string | string[] | undefined;
  columns?: 1 | 2 | 3;
}) {
  const id = useId();
  const errorText = Array.isArray(error) ? error[0] : error;
  const cols = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' }[columns];
  return (
    <fieldset aria-describedby={errorText ? `${id}-e` : undefined}>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className={cn('grid gap-2', cols)}>
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-control border border-line-strong bg-surface px-3.5 py-3 transition-colors hover:border-ink-subtle has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              className="mt-1 size-4 shrink-0 accent-[var(--lm-accent)] focus-visible:outline-none"
              {...(value !== undefined ? { checked: value === option.value, onChange: () => onChange?.(option.value) } : { defaultChecked: defaultValue === option.value })}
            />
            <span>
              <span className="block font-medium">{option.label}</span>
              {option.hint && <span className="mt-0.5 block text-sm text-ink-muted">{option.hint}</span>}
            </span>
          </label>
        ))}
      </div>
      {errorText && (
        <p id={`${id}-e`} className="mt-1.5 text-sm font-medium text-danger">
          {errorText}
        </p>
      )}
    </fieldset>
  );
}
