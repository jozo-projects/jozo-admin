import { useState } from "react";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { SHIFT_COUNT_VIEWS } from "../types";
import { getCurrentShiftView, getFnbBusinessDate } from "../utils";

export const useFnbShiftCountQueryConfig = () => {
  // Do not change the default date/shift mid-entry when the clock crosses a boundary.
  const [defaultDate] = useState(() => getFnbBusinessDate());
  const [defaultShiftView] = useState(() => getCurrentShiftView());
  const [queryConfig, setQueryConfig] = useQueryStates({
    tab: parseAsString.withDefault("entry"),
    date: parseAsString.withDefault(defaultDate),
    search: parseAsString.withDefault(""),
    shiftView: parseAsStringLiteral(SHIFT_COUNT_VIEWS).withDefault(defaultShiftView),
    historyFrom: parseAsString.withDefault(""),
    historyTo: parseAsString.withDefault(""),
    historyPage: parseAsInteger.withDefault(1),
    historyLimit: parseAsInteger.withDefault(20),
  });

  return {
    queryConfig,
    setQueryConfig,
  };
};
