import DiagLoader from "@/components/DiagLoader";
import SearchBox, { type ClientMode } from "@/components/SearchBox";
import { diagEnabled } from "@/lib/diag";

// 진단 플래그를 요청 때마다 읽어야 해서 동적으로 렌더링한다.
export const dynamic = "force-dynamic";

// 자동완성 요청 방식 (#90): baseline | debounce | cancel. 서버에서 읽어 검색창에 넘긴다 (요청 때마다 읽으려고 동적 렌더링)
function clientMode(): ClientMode {
  const m = process.env.AUTOCOMPLETE_CLIENT;
  return m === "debounce" || m === "cancel" ? m : "baseline";
}

export default function Home() {
  return (
    <div>
      <h1>도서 검색</h1>
      <SearchBox mode={clientMode()} />
      {diagEnabled() && <DiagLoader kind="home" data={null} />}
    </div>
  );
}
