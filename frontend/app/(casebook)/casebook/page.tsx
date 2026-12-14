import { redirect } from 'next/navigation';

// 대시보드(P3) 전까지는 케이스 목록으로 보낸다
export default function CasebookIndex() {
  redirect('/casebook/cases');
}
