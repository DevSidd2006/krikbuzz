import type { ReactNode } from "react";

interface PageIntroProps {
  eyebrow: string;
  title: string;
  lede: string;
  children?: ReactNode;
}

/**
 * Page-level heading and context for secondary routes so they do not open
 * straight into cards with no orientation.
 */
export function PageIntro({ eyebrow, title, lede, children }: PageIntroProps) {
  return (
    <header className="page-intro">
      <div className="page-intro-copy">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="page-title">{title}</h1>
        <p className="page-lede">{lede}</p>
      </div>
      {children ? <div className="page-intro-side">{children}</div> : null}
    </header>
  );
}
