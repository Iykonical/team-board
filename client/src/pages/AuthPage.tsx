import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { errorMessage } from "../api.ts";
import { useLogin, useMe, useSignup } from "../auth.tsx";

export function AuthPage({ mode }: { mode: "login" | "signup" }) {
  const { data: user } = useMe();
  const login = useLogin();
  const signup = useSignup();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ name: "", email: "", password: "" });

  const isSignup = mode === "signup";
  const mutation = isSignup ? signup : login;
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  if (user) return <Navigate to={from} replace />;

  function submit(e: FormEvent) {
    e.preventDefault();
    const onSuccess = () => navigate(from, { replace: true });
    if (isSignup) signup.mutate(form, { onSuccess });
    else login.mutate({ email: form.email, password: form.password }, { onSuccess });
  }

  const set = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });

  return (
    <main className="page-center">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand brand--lg">
          <span className="brand__mark" aria-hidden="true" />
          Team Board
        </div>
        <h1>{isSignup ? "Create your account" : "Welcome back"}</h1>

        {isSignup && (
          <label>
            Name
            <input value={form.name} onChange={set("name")} autoComplete="name" required autoFocus />
          </label>
        )}
        <label>
          Email
          <input type="email" value={form.email} onChange={set("email")} autoComplete="email" required autoFocus={!isSignup} />
        </label>
        <label>
          Password
          <input
            type="password"
            value={form.password}
            onChange={set("password")}
            autoComplete={isSignup ? "new-password" : "current-password"}
            minLength={isSignup ? 8 : undefined}
            required
          />
        </label>

        {mutation.isError && <p className="error">{errorMessage(mutation.error)}</p>}

        <button className="btn btn--primary btn--block" disabled={mutation.isPending}>
          {mutation.isPending ? "Please wait…" : isSignup ? "Sign up" : "Log in"}
        </button>

        <p className="muted center">
          {isSignup ? "Already have an account? " : "New here? "}
          <Link to={isSignup ? "/login" : "/signup"} state={location.state}>
            {isSignup ? "Log in" : "Create an account"}
          </Link>
        </p>
      </form>
    </main>
  );
}
