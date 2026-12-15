import { useState, type FormEvent } from "react";

type Props = {
  openLabel: string;
  placeholder: string;
  buttonLabel: string;
  pending?: boolean;
  onSubmit: (value: string) => void;
  multiline?: boolean;
};

// A "+ Add something" button that turns into a one-field form.
// Used for new boards, lists and cards.
export function InlineForm({ openLabel, placeholder, buttonLabel, pending, onSubmit, multiline }: Props) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  if (!open) {
    return (
      <button className="btn btn--add" onClick={() => setOpen(true)}>
        {openLabel}
      </button>
    );
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
    setValue(""); // stay open so several items can be added in a row
  }

  const close = () => {
    setOpen(false);
    setValue("");
  };

  return (
    <form className="inline-form" onSubmit={submit}>
      {multiline ? (
        <textarea
          autoFocus
          rows={2}
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
            if (e.key === "Escape") close();
          }}
        />
      ) : (
        <input
          autoFocus
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && close()}
        />
      )}
      <div className="inline-form__actions">
        <button className="btn btn--primary btn--sm" disabled={pending}>
          {buttonLabel}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={close} aria-label="Cancel">
          ✕
        </button>
      </div>
    </form>
  );
}
