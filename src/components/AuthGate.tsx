import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

type User = { username: string; phone: string };

export function AuthGate({ children }: { children: (logout: () => void) => ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [register, setRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/auth/session').then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { user: User | null };
      setUser(data.user);
    }).catch(() => setError('ارتباط با سرور برقرار نشد.')).finally(() => setLoading(false));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/auth/${register ? 'register' : 'login'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, phone, password }),
      });
      const data = await response.json() as { user?: User; error?: string };
      if (!response.ok || !data.user) throw new Error(data.error || 'خطایی رخ داد.');
      setPassword('');
      setUser(data.user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ارتباط با سرور برقرار نشد.');
    } finally { setBusy(false); }
  }

  async function logout() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error();
      setUser(null);
      setPassword('');
    } catch { window.alert('خروج انجام نشد. لطفاً دوباره تلاش کنید.'); }
  }

  if (loading) return <main className='grid min-h-dvh place-items-center'>در حال بارگذاری...</main>;
  if (user) return children(() => { void logout(); });
  return (
    <main dir='rtl' className='grid min-h-dvh place-items-center bg-[var(--pomi-bg)] p-4'>
      <section className='w-full max-w-sm rounded-3xl border border-[var(--pomi-border)] bg-[var(--pomi-surface)] p-7 shadow-lg'>
        <h1 className='text-center text-2xl font-bold'>به پومی خوش آمدید</h1>
        <p className='mt-2 text-center text-sm text-[var(--pomi-text-secondary)]'>{register ? 'حساب شخصی خود را بسازید' : 'وارد حساب شخصی خود شوید'}</p>
        <form onSubmit={submit} className='mt-6 space-y-4'>
          <label className='block text-sm font-medium'>نام کاربری<input dir='ltr' autoComplete='username' required value={username} onChange={(event) => setUsername(event.target.value)} className='mt-2 w-full rounded-xl border border-[var(--pomi-border-strong)] px-3 py-2' /></label>
          {register && <label className='block text-sm font-medium'>شماره موبایل<input dir='ltr' type='tel' autoComplete='tel' required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder='09123456789' className='mt-2 w-full rounded-xl border border-[var(--pomi-border-strong)] px-3 py-2' /></label>}
          <label className='block text-sm font-medium'>رمز عبور<input dir='ltr' type='password' minLength={8} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} required value={password} onChange={(event) => setPassword(event.target.value)} className='mt-2 w-full rounded-xl border border-[var(--pomi-border-strong)] px-3 py-2' /></label>
          {register && <p className='text-xs text-[var(--pomi-text-secondary)]'>نام کاربری با حروف انگلیسی، عدد یا زیرخط و رمز عبور با حداقل ۸ کاراکتر انتخاب کنید.</p>}
          {error && <p role='alert' className='text-sm text-[var(--pomi-error)]'>{error}</p>}
          <button disabled={busy} className='w-full rounded-xl bg-[var(--pomi-primary)] px-4 py-3 font-bold text-white disabled:opacity-60'>{busy ? 'لطفاً صبر کنید...' : register ? 'ساخت حساب' : 'ورود'}</button>
        </form>
        <button type='button' onClick={() => { setRegister(!register); setError(''); }} className='mt-5 w-full text-sm text-[var(--pomi-primary)]'>{register ? 'حساب دارید؟ وارد شوید' : 'حساب ندارید؟ ثبت‌نام کنید'}</button>
      </section>
    </main>
  );
}
