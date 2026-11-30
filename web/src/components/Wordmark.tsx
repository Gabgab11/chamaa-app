import { LogoWord } from './Logo';

/** The MyChamaa name as drawn in the logo (curled "c"), sized by the surrounding font size. */
export function Wordmark({ className }: { className?: string }) {
  return <span className={`wordmark${className ? ` ${className}` : ''}`}><LogoWord /></span>;
}
