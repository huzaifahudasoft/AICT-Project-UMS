'use client';
import Link from 'next/link';
import { useState, type SyntheticEvent } from 'react';

export function SetupForm() {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/setup/admin', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(data)),
      });
      if (!response.ok) {
        if (response.status === 403) setError('Access denied. Check the setup secret.');
        else if (response.status === 422)
          setError(
            'Check your email, password, and confirmation. Passwords need 8 characters, an uppercase and lowercase letter, and a number or symbol (maximum 72 bytes).',
          );
        else if (response.status === 404 || response.status === 409)
          setError('Setup is unavailable or an administrator already exists.');
        else if (response.status === 429) setError('Too many attempts. Please try again later.');
        else setError('Unable to complete setup. Please try again.');
        return;
      }
      form.reset();
      setDone(true);
    } catch {
      setError('Unable to reach UMS. Please try again.');
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <h1 className="heading">Administrator setup</h1>
      {done ? (
        <div className="mt-5 space-y-4">
          <p role="status">Administrator created. Sign in with your new account.</p>
          <Link className="primary w-full" href="/login">
            Go to sign in
          </Link>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            void submit(event);
          }}
          className="mt-5 grid gap-4"
          autoComplete="off"
        >
          <label className="field">
            Setup Secret
            <input
              className="control"
              name="setupSecret"
              type="password"
              required
              maxLength={1024}
              autoComplete="off"
            />
          </label>
          <label className="field">
            Admin Name (optional)
            <input className="control" name="fullName" maxLength={120} autoComplete="name" />
          </label>
          <label className="field">
            Admin Email
            <input
              className="control"
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="username"
            />
          </label>
          <label className="field">
            Password
            <input
              className="control"
              name="password"
              type="password"
              required
              autoComplete="new-password"
            />
          </label>
          <label className="field">
            Confirm Password
            <input
              className="control"
              name="confirmPassword"
              type="password"
              required
              autoComplete="new-password"
            />
          </label>
          <p className="text-sm text-muted">
            Use at least 8 characters with an uppercase letter, a lowercase letter, and a number or
            symbol. Maximum 72 bytes.
          </p>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <button type="submit" className="primary w-full" disabled={pending}>
            {pending ? 'Creating…' : 'Create administrator'}
          </button>
          <Link href="/login" className="text-link text-center">
            Back to sign in
          </Link>
        </form>
      )}
    </>
  );
}
