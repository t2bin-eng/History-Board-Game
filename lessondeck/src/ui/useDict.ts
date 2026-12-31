import { useEffect, useState } from "react";
import { loadDict, readyDict, type Dict } from "../lib/dict";

/** 앱에 든 영어사전 (v1.12). 여는 중이면 null, 열지 못하면 "failed" */
export function useDict(on = true): Dict | null | "failed" {
  const [dict, setDict] = useState<Dict | null | "failed">(readyDict);
  useEffect(() => {
    if (!on || (dict && dict !== "failed")) return;
    let live = true;
    loadDict().then(
      (d) => live && setDict(d),
      (err) => {
        console.error(err);
        if (live) setDict("failed");
      },
    );
    return () => {
      live = false;
    };
    // 처음 한 번 (못 열었으면 창을 다시 열 때)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  return dict;
}
