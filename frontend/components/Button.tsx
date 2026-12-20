interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

// 색과 상태(올림·누름·비활성)는 globals.css의 ui-btn이 정한다. style에는 크기와 배치만 넘긴다
export default function Button({ variant = 'secondary', size = 'md', children, className, ...props }: ButtonProps) {
  const classes = ['ui-btn', variant !== 'secondary' && `ui-btn-${variant}`, size !== 'md' && `ui-btn-${size}`, className];
  return <button {...props} className={classes.filter(Boolean).join(' ')}>{children}</button>;
}
