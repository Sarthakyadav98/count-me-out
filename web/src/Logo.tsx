/** A person stepping out of the light: counted out. */
export function Logo({ className }: { className?: string }) {
  const person = (
    <>
      <circle cx="45.5" cy="27" r="7.6" />
      <path d="M45.5 37.2c-6.6 0-9.6 7.6-10.8 20.4-.1 1.4.9 2.4 2.3 2.4h17c1.4 0 2.4-1 2.3-2.4-1.2-12.8-4.2-20.4-10.8-20.4z" />
    </>
  );
  return (
    <svg viewBox="3 5 54.5 56" className={className} aria-hidden="true">
      <mask id="logo-gap">
        <rect width="64" height="64" fill="#fff" />
        <g stroke="#000" strokeWidth="6.5" strokeLinejoin="round">{person}</g>
      </mask>
      <circle cx="27" cy="29" r="23" className="fill-lamp" mask="url(#logo-gap)" />
      <g className="fill-moon">{person}</g>
    </svg>
  );
}
