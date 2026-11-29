// *Sign in a TV*, from the account menu, as the Android phone app has it (`SignInTv.kt`): type
// the code a TV's *Sign in with your phone* screen shows, confirm, and the TV signs in as this
// account. An error keeps the code, so a typo is fixed rather than typed again; approval is never
// automatic. The approved line shows for a moment, then the dialog closes. (`/link/`, where a TV
// sends people, is the same approval as a page of its own.)
import { useMutation } from "@tanstack/react-query";
import { type SubmitEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import { failureMessage, formatCode, isCompleteCode } from "../lib/signInTv";
import { Button } from "./ui/button";
import { Dialog, Field, inputClass } from "./ui/primitives";

/** How long "Your TV is signing in." shows before the dialog closes. */
const DONE_MS = 1_500;
/** Enough for the code with a dash and a space or two; anything longer is not a code. */
const MAX_TYPED = 16;

type Props = { open: boolean; onOpenChange: (open: boolean) => void; name: string };

export function SignInTvDialog({ open, onOpenChange, name }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Sign in a TV" className="w-[26rem]">
      {open && <SignInTv name={name} onDone={() => onOpenChange(false)} />}
    </Dialog>
  );
}

type SignInTvProps = { name: string; onDone: () => void };

function SignInTv({ name, onDone }: SignInTvProps) {
  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const approve = useMutation({
    mutationFn: api.approveDeviceCode,
    onError: () => setConfirming(false),
  });

  useEffect(() => {
    if (!approve.isSuccess) return;
    const t = setTimeout(onDone, DONE_MS);
    return () => clearTimeout(t);
  }, [approve.isSuccess, onDone]);

  if (approve.isSuccess) {
    return (
      <p role="status" className="px-3 pb-3 text-base text-slate-200">
        Your TV is signing in.
      </p>
    );
  }
  if (confirming) {
    return (
      <div className="grid gap-4 px-3 pb-3">
        <p className="text-base text-slate-200">
          Sign in a TV to {location.host} as {name}?
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Button autoFocus disabled={approve.isPending} onClick={() => approve.mutate(formatCode(code))}>
            {approve.isPending ? "Approving…" : "Approve"}
          </Button>
          <Button variant="outline" disabled={approve.isPending} onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }
  const submit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isCompleteCode(code)) setConfirming(true);
  };
  return (
    <form onSubmit={submit} className="grid gap-4 px-3 pb-3">
      <p className="text-[15px] text-slate-300">Enter the code your TV is showing.</p>
      <Field label="TV code">
        {/* Kept as typed: rewriting it while it is typed drops keystrokes on a phone keyboard.
            It is normalised only to check it and to send it. */}
        <input
          name="code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.slice(0, MAX_TYPED));
            approve.reset();
          }}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          required
          autoFocus
          className={`${inputClass} font-mono`}
        />
      </Field>
      {approve.isError && (
        <p role="alert" className="text-sm text-red-300">
          {failureMessage(approve.error)}
        </p>
      )}
      <Button type="submit" disabled={!isCompleteCode(code)}>
        Continue
      </Button>
    </form>
  );
}
