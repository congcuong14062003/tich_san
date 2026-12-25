import { notFound } from 'next/navigation';
import { AuthForm, type Mode } from '../form';
import { GuestOnly } from '../guest-only';

const modes: Mode[] = ['login', 'register', 'forgot', 'reset', 'verify', 'resend'];

export default async function AuthPage({ params }: { params: Promise<{ mode: string }> }) {
  const { mode } = await params;
  if (!modes.includes(mode as Mode)) notFound();
  const form = <AuthForm key={mode} mode={mode as Mode} />;
  return mode === 'login' || mode === 'register' ? <GuestOnly key={mode}>{form}</GuestOnly> : form;
}
