import type { ReactNode } from 'react';

export function Card({
  title,
  right,
  className = '',
  children,
}: {
  title?: ReactNode;
  right?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`card ${className}`}>
      {title && (
        <h3>
          {title}
          {right && <span className="r">{right}</span>}
        </h3>
      )}
      {children}
    </div>
  );
}

export function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="l">{label}</div>
      <div className="v">{value}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
