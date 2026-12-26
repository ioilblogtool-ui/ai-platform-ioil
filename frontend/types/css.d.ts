import 'react';

// style에 CSS 변수를 적을 수 있게 한다 (칸 나누기 --cols 등)
declare module 'react' {
  interface CSSProperties {
    [name: `--${string}`]: string | number | undefined;
  }
}
