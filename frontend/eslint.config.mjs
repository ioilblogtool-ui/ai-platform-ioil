// ESLint (flat config). Next.js 권장 규칙 + Core Web Vitals + TypeScript.
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: ['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'node_modules/**'] },
  {
    // 기존 코드에 많이 남아 있어 CI를 막지 않고 경고로 둔다. 새 코드는 경고도 남기지 않는 것을 목표로 한다.
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      'react/no-unescaped-entities': 'warn',
      // React Compiler 규칙(eslint-plugin-react-hooks 7). 기존 데이터 로딩 패턴(useEffect 안 setState, 아래에 선언한 함수 호출)에 걸린다
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/refs': 'warn',
    },
  },
];

export default config;
