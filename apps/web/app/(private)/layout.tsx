import { Shell } from './shell';

export default function PrivateLayout({ children }: { children: React.ReactNode }) {
  return <Shell>{children}</Shell>;
}
