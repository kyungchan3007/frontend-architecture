"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Item = { type: "title" | "author"; text: string };

// 자동완성 요청 방식 (#90). 같은 코드로 번갈아 비교하려고 설정으로 고른다. 기준선은 지우지 않고 남긴다
// - baseline: 기준선. 글자마다 바로 요청, 한글은 조합이 끝날 때만 요청 (마지막 글자가 늘 한 글자 늦음)
// - debounce: 입력을 멈추고 300ms 뒤 요청, 한글 조합 중에도 보냄 (2단계 검색창과 같은 방식)
// - cancel: debounce + 새 요청을 보낼 때 이전 요청을 끊음 (늦게 온 응답이 최신 후보를 덮지 못하게)
export type ClientMode = "baseline" | "debounce" | "cancel";
const DEBOUNCE_MS = 300;

export default function SearchBox({ mode = "baseline" }: { mode?: ClientMode }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [shown, setShown] = useState<{ query: string; items: Item[] } | null>(null);
  const lastRequested = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      inflight.current?.abort();
    },
    [],
  );

  async function request(q: string) {
    lastRequested.current = q;
    if (mode === "cancel") {
      inflight.current?.abort();
      inflight.current = null;
    }
    if (!q) {
      setShown(null);
      return;
    }
    const controller = mode === "cancel" ? new AbortController() : null;
    inflight.current = controller;
    try {
      const res = await fetch(`/api/autocomplete?q=${encodeURIComponent(q)}`, { signal: controller?.signal });
      const data = await res.json();
      setShown({ query: data.query, items: data.items });
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // 새 요청이 이전 요청을 끊은 경우
      throw e;
    }
  }

  // debounce · cancel: 한글 조합 중이어도 지금 보이는 글자 그대로, 멈춘 뒤 한 번만 보낸다
  function schedule(q: string) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => request(q), DEBOUNCE_MS);
  }

  return (
    <div>
      <input
        type="search"
        data-testid="search-input"
        placeholder="제목이나 저자를 입력하세요"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          if (mode !== "baseline") return schedule(e.target.value);
          if ((e.nativeEvent as InputEvent).isComposing) return;
          request(e.target.value);
        }}
        onCompositionEnd={(e) => {
          const v = e.currentTarget.value;
          if (mode !== "baseline") return schedule(v);
          if (v !== lastRequested.current) request(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            router.push(`/search?q=${encodeURIComponent(e.currentTarget.value)}`);
          }
        }}
      />
      {shown && (
        <ul className="ac" data-testid="autocomplete-list" data-query={shown.query}>
          {shown.items.map((it) => (
            <li key={`${it.type}:${it.text}`}>
              <Link prefetch={false} href={`/search?q=${encodeURIComponent(it.text)}`}>
                <span className="tag">{it.type === "title" ? "제목" : "저자"}</span>
                {it.text}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
