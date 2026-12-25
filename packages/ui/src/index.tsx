import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';

export function Button({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={['button', className].filter(Boolean).join(' ')} {...props} />;
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={['input', className].filter(Boolean).join(' ')} {...props} />;
});
