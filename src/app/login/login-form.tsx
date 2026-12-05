"use client";

import { useActionState, useId, useState } from "react";
import { loginAction, type LoginState } from "./actions";
import { ALLOWED_DOMAIN, extractIndex } from "@/lib/email";
import type { Dictionary } from "@/i18n/dictionaries/pl";

type Texts = Dictionary["login"]["form"];

const initialState: LoginState = { step: "email", email: "" };

/** Admins: the PG index number, then the code from the email. */
export function LoginForm({ t }: { t: Texts }) {
  const [state, formAction, pending] = useActionState(loginAction, initialState);

  if (state.step === "code") {
    return (
      <form action={formAction} className="space-y-4" key="code">
        <input type="hidden" name="email" value={state.email} />
        {state.info && <p className="notice">{state.info}</p>}
        <label className="field">
          <span>{t.codeLabel}</span>
          <input
            name="token"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            required
            autoFocus
            className="input text-center text-2xl tracking-[0.4em]"
            placeholder="••••••"
          />
        </label>
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <button className="btn-primary w-full" name="intent" value="verify" disabled={pending}>
          {pending ? t.verifying : t.verify}
        </button>
        <div className="flex justify-between text-sm">
          <button className="link" name="intent" value="send" formNoValidate disabled={pending}>
            {t.resend}
          </button>
          <button className="link" name="intent" value="change-email" formNoValidate disabled={pending}>
            {t.changeAddress}
          </button>
        </div>
      </form>
    );
  }

  return <IndexForm t={t} state={state} formAction={formAction} pending={pending} key="email" />;
}

/** First step: just the index number between a fixed "s" and "@student.pg.edu.pl". */
function IndexForm({
  t,
  state,
  formAction,
  pending,
}: {
  t: Texts;
  state: LoginState;
  formAction: (formData: FormData) => void;
  pending: boolean;
}) {
  const [index, setIndex] = useState(() => extractIndex(state.email));
  const id = useId();

  return (
    <form action={formAction} className="space-y-4">
      <div className="field">
        <label htmlFor={id}>{t.indexLabel}</label>
        <div className="flex items-stretch overflow-hidden min-h-11 rounded-[10px] border border-border-strong bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30">
          <span aria-hidden="true" className="muted flex items-center pl-3 text-base select-none">
            s
          </span>
          <input
            id={id}
            name="index"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="username"
            required
            autoFocus
            value={index}
            onChange={(e) => setIndex(extractIndex(e.target.value))}
            placeholder="123456"
            className="min-w-0 flex-1 bg-transparent py-2.5 pl-0.5 text-base text-foreground outline-none"
          />
          <span
            aria-hidden="true"
            className="muted flex items-center pr-3 text-sm whitespace-nowrap select-none"
            data-testid="email-suffix"
          >
            {ALLOWED_DOMAIN}
          </span>
        </div>
      </div>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <button className="btn-primary w-full" name="intent" value="send" disabled={pending}>
        {pending ? t.sending : t.send}
      </button>
    </form>
  );
}
