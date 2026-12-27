import type { IShiftMeta, ShiftNo } from "@/apis/fnbShiftCount.apis";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import dayjs from "@/lib/dayjs";
import { cn } from "@/lib/utils";
import { Loader2, Lock, LockOpen } from "lucide-react";
import type { FnbShiftCountFormItem, ShiftCountField, ShiftCountView } from "../types";
import {
  SHIFT_LABELS,
  SHIFT_NUMBERS,
  formatVariance,
  getVisibleShifts,
  groupFormItemsByCategory,
  groupShiftCountVariants,
  isShortageVariance,
  parseCountInput,
} from "../utils";

const SAVE_DEBOUNCE_MS = 1000;

type DayField = "totalStockIn" | "note";

interface ShiftCountGridProps {
  view: ShiftCountView;
  items: FnbShiftCountFormItem[];
  shifts?: Record<ShiftNo, IShiftMeta>;
  dayItemsEditable: boolean;
  isAdmin: boolean;
  search: string;
  isLoading?: boolean;
  lockingShiftNo?: ShiftNo | null;
  onShiftCellSave: (
    itemId: string,
    shiftNo: ShiftNo,
    field: ShiftCountField,
    value: number,
  ) => void | Promise<void>;
  onDayFieldSave: (
    itemId: string,
    field: DayField,
    value: number | string,
  ) => void | Promise<void>;
  onPendingChange?: (pending: boolean) => void;
  onLockShift?: (shiftNo: ShiftNo) => void | Promise<void>;
  onUnlockShift?: (shiftNo: ShiftNo) => void | Promise<void>;
}

type NavigableField =
  | { type: "shift"; shiftNo: ShiftNo; field: ShiftCountField }
  | { type: "day"; field: DayField };

const inputRefKey = (
  itemId: string,
  nav: NavigableField,
) => {
  if (nav.type === "shift") {
    return `${itemId}-s${nav.shiftNo}-${nav.field}`;
  }
  return `${itemId}-day-${nav.field}`;
};

const getNavOrder = (view: ShiftCountView): NavigableField[] => [
  ...getVisibleShifts(view).flatMap((shiftNo) => [
    { type: "shift" as const, shiftNo, field: "openingCount" as const },
    { type: "shift" as const, shiftNo, field: "closingCount" as const },
  ]),
  ...(view === "all" || view === "day" ? [
    { type: "day" as const, field: "totalStockIn" as const },
    { type: "day" as const, field: "note" as const },
  ] : []),
];

const navEquals = (a: NavigableField, b: NavigableField) => {
  if (a.type !== b.type) return false;
  if (a.type === "day") return b.type === "day" && a.field === b.field;
  return b.type === "shift" && a.shiftNo === b.shiftNo && a.field === b.field;
};

const shouldNavigateHorizontally = (
  input: HTMLInputElement,
  direction: "left" | "right",
) => {
  const { selectionStart, selectionEnd, value } = input;
  if (selectionStart === null || selectionEnd === null) return true;
  if (selectionStart !== selectionEnd) return true;
  if (direction === "left") return selectionStart === 0;
  return selectionEnd === value.length;
};

const ShiftCountGrid = ({
  view,
  items,
  shifts,
  dayItemsEditable,
  isAdmin,
  search,
  isLoading,
  lockingShiftNo,
  onShiftCellSave,
  onDayFieldSave,
  onPendingChange,
  onLockShift,
  onUnlockShift,
}: ShiftCountGridProps) => {
  const fullView = view === "all";
  const showDayFields = view === "all" || view === "day";
  const visibleShifts = useMemo(() => getVisibleShifts(view), [view]);
  const navOrder = useMemo(() => getNavOrder(view), [view]);
  const columnCount = (fullView ? 2 : 1) + visibleShifts.length * 2 + (showDayFields ? 2 : 0) + (fullView && isAdmin ? 2 : 0);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const debounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {},
  );
  const draftValuesRef = useRef<Record<string, string>>({});
  const itemsRef = useRef(items);
  const shiftsRef = useRef(shifts);
  const onShiftCellSaveRef = useRef(onShiftCellSave);
  const onDayFieldSaveRef = useRef(onDayFieldSave);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const inFlightRef = useRef<Record<string, { value: number | string; token: symbol }>>({});
  const retryRef = useRef<Record<string, () => void>>({});
  const [pendingCells, setPendingCells] = useState<Record<string, boolean>>({});
  const [savingCells, setSavingCells] = useState<Record<string, boolean>>({});
  const [failedCells, setFailedCells] = useState<Record<string, boolean>>({});

  itemsRef.current = items;
  draftValuesRef.current = draftValues;
  shiftsRef.current = shifts;
  onShiftCellSaveRef.current = onShiftCellSave;
  onDayFieldSaveRef.current = onDayFieldSave;

  useEffect(() => {
    const timers = debounceTimersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  useEffect(() => {
    setDraftValues((prev) => {
      if (Object.keys(prev).length === 0) return prev;

      const next = { ...prev };
      let changed = false;

      for (const item of items) {
        for (const shiftNo of SHIFT_NUMBERS) {
          for (const field of ["openingCount", "closingCount"] as const) {
            const key = inputRefKey(item.itemId, {
              type: "shift",
              shiftNo,
              field,
            });
            if (!(key in next)) continue;
            const parsed = parseCountInput(next[key]);
            const saved = item.shifts[shiftNo][field];
            if (parsed === saved) {
              delete next[key];
              changed = true;
            }
          }
        }

        for (const field of ["totalStockIn", "note"] as const) {
          const key = inputRefKey(item.itemId, { type: "day", field });
          if (!(key in next)) continue;
          if (field === "totalStockIn") {
            const parsed = parseCountInput(next[key]);
            if (parsed === item.totalStockIn) {
              delete next[key];
              changed = true;
            }
          } else if (next[key].trim() === item.note) {
            delete next[key];
            changed = true;
          }
        }
      }

      return changed ? next : prev;
    });
  }, [items]);

  const groupedItems = useMemo(
    () => groupFormItemsByCategory(items)
      .map((category) => ({
        ...category,
        displayGroups: groupShiftCountVariants(category.items, search),
      }))
      .filter((category) => category.displayGroups.length > 0),
    [items, search],
  );

  const navigableRows = useMemo(
    () => groupedItems.flatMap((category) =>
      category.displayGroups.flatMap((group) => group.rows.map(({ item }) => item))),
    [groupedItems],
  );

  const getDraftKey = (itemId: string, nav: NavigableField) =>
    inputRefKey(itemId, nav);

  const getShiftDisplayValue = (
    item: FnbShiftCountFormItem,
    shiftNo: ShiftNo,
    field: ShiftCountField,
  ) => {
    const key = getDraftKey(item.itemId, { type: "shift", shiftNo, field });
    if (key in draftValues) return draftValues[key];
    const value = item.shifts[shiftNo][field];
    return value === "" ? "" : String(value);
  };

  const getDayDisplayValue = (
    item: FnbShiftCountFormItem,
    field: DayField,
  ) => {
    const key = getDraftKey(item.itemId, { type: "day", field });
    if (key in draftValues) return draftValues[key];
    if (field === "totalStockIn") {
      return item.totalStockIn === "" ? "" : String(item.totalStockIn);
    }
    return item.note;
  };

  const getEffectiveOpeningCount = (
    item: FnbShiftCountFormItem,
    shiftNo: ShiftNo,
    drafts: Record<string, string>,
  ): number | "" => {
    const openingKey = inputRefKey(item.itemId, {
      type: "shift",
      shiftNo,
      field: "openingCount",
    });
    if (openingKey in drafts) {
      const parsed = parseCountInput(drafts[openingKey]);
      if (parsed !== "") return parsed;
    }
    return item.shifts[shiftNo].openingCount;
  };

  const scheduleDebounced = (key: string, commit: () => void) => {
    if (debounceTimersRef.current[key]) {
      clearTimeout(debounceTimersRef.current[key]);
    }
    setPendingCells((prev) => ({ ...prev, [key]: true }));
    debounceTimersRef.current[key] = setTimeout(() => {
      delete debounceTimersRef.current[key];
      setPendingCells((prev) => ({ ...prev, [key]: false }));
      commit();
    }, SAVE_DEBOUNCE_MS);
  };

  const runSavingCell = async (
    cellKey: string,
    value: number | string,
    retry: () => void,
    save: () => void | Promise<void>,
  ) => {
    if (inFlightRef.current[cellKey]?.value === value) return;
    const token = Symbol();
    inFlightRef.current[cellKey] = { value, token };
    setSavingCells((prev) => ({ ...prev, [cellKey]: true }));
    setFailedCells((prev) => ({ ...prev, [cellKey]: false }));
    delete retryRef.current[cellKey];
    try {
      await save();
    } catch {
      if (inFlightRef.current[cellKey]?.token === token) {
        retryRef.current[cellKey] = retry;
        setFailedCells((prev) => ({ ...prev, [cellKey]: true }));
      }
    } finally {
      if (inFlightRef.current[cellKey]?.token === token) {
        delete inFlightRef.current[cellKey];
        setSavingCells((prev) => ({ ...prev, [cellKey]: false }));
      }
    }
  };

  const flushCell = (key: string, commit: () => void) => {
    if (debounceTimersRef.current[key]) {
      clearTimeout(debounceTimersRef.current[key]);
      delete debounceTimersRef.current[key];
      setPendingCells((prev) => ({ ...prev, [key]: false }));
      commit();
    }
  };

  const clearFailure = (key: string) => {
    if (!retryRef.current[key]) return;
    delete retryRef.current[key];
    setFailedCells((prev) => ({ ...prev, [key]: false }));
  };

  const commitShiftSave = (
    itemId: string,
    shiftNo: ShiftNo,
    field: ShiftCountField,
  ) => {
    const key = inputRefKey(itemId, { type: "shift", shiftNo, field });
    const raw = draftValuesRef.current[key];
    if (raw === undefined) return;

    const shiftMeta = shiftsRef.current?.[shiftNo];
    if (shiftMeta?.locked || shiftMeta?.editable === false) return;

    const item = itemsRef.current.find((row) => row.itemId === itemId);
    if (!item) return;

    const parsed = parseCountInput(raw);
    if (parsed === "") {
      // Empty is not a count. Keep previously saved value rather than implying zero.
      setDraftValues((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      clearFailure(key);
      return;
    }

    if (
      field === "closingCount" &&
      getEffectiveOpeningCount(item, shiftNo, draftValuesRef.current) === ""
    ) {
      return;
    }

    const saved = item.shifts[shiftNo][field];
    if (saved === parsed && !inFlightRef.current[key]) { clearFailure(key); return; }

    void runSavingCell(key, parsed, () => commitShiftSave(itemId, shiftNo, field), () =>
      onShiftCellSaveRef.current(itemId, shiftNo, field, parsed),
    );
  };

  const commitDaySave = (itemId: string, field: DayField) => {
    const key = inputRefKey(itemId, { type: "day", field });
    const raw = draftValuesRef.current[key];
    if (raw === undefined) return;

    const item = itemsRef.current.find((row) => row.itemId === itemId);
    if (!item) return;

    if (field === "totalStockIn") {
      const parsed = parseCountInput(raw);
      if (parsed === "") {
        if (item.totalStockIn !== "" || inFlightRef.current[key]) {
          void runSavingCell(key, 0, () => commitDaySave(itemId, field), () =>
            onDayFieldSaveRef.current(itemId, field, 0),
          );
        }
        return;
      }
      if (item.totalStockIn === parsed && !inFlightRef.current[key]) { clearFailure(key); return; }
      void runSavingCell(key, parsed, () => commitDaySave(itemId, field), () =>
        onDayFieldSaveRef.current(itemId, field, parsed),
      );
      return;
    }

    const trimmed = raw.trim();
    if (trimmed === item.note && !inFlightRef.current[key]) { clearFailure(key); return; }
    void runSavingCell(key, trimmed, () => commitDaySave(itemId, field), () =>
      onDayFieldSaveRef.current(itemId, field, trimmed),
    );
  };

  const handleShiftChange = (
    item: FnbShiftCountFormItem,
    shiftNo: ShiftNo,
    field: ShiftCountField,
    value: string,
  ) => {
    const key = inputRefKey(item.itemId, { type: "shift", shiftNo, field });
    draftValuesRef.current = { ...draftValuesRef.current, [key]: value };
    setDraftValues((prev) => ({ ...prev, [key]: value }));
    scheduleDebounced(key, () =>
      commitShiftSave(item.itemId, shiftNo, field),
    );
  };

  const handleDayChange = (
    item: FnbShiftCountFormItem,
    field: DayField,
    value: string,
  ) => {
    const key = inputRefKey(item.itemId, { type: "day", field });
    draftValuesRef.current = { ...draftValuesRef.current, [key]: value };
    setDraftValues((prev) => ({ ...prev, [key]: value }));
    scheduleDebounced(key, () => commitDaySave(item.itemId, field));
  };

  const focusInput = useCallback((itemId: string, nav: NavigableField) => {
    const input = inputRefs.current[inputRefKey(itemId, nav)];
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const focusNextInput = useCallback(
    (itemId: string, currentNav: NavigableField) => {
      const currentIndex = navigableRows.findIndex((item) => item.itemId === itemId);
      const columnIndex = navOrder.findIndex((nav) =>
        navEquals(nav, currentNav),
      );

      if (currentIndex < 0 || columnIndex < 0) return;

      for (let row = currentIndex; row < navigableRows.length; row++) {
        for (let col = row === currentIndex ? columnIndex + 1 : 0; col < navOrder.length; col++) {
          const nextItemId = navigableRows[row].itemId;
          const nextField = navOrder[col];
          if (inputRefs.current[inputRefKey(nextItemId, nextField)]) {
            focusInput(nextItemId, nextField);
            return;
          }
        }
      }
    },
    [focusInput, navigableRows, navOrder],
  );

  const focusAdjacentInput = useCallback(
    (
      itemId: string,
      currentNav: NavigableField,
      direction: "up" | "down" | "left" | "right",
    ) => {
      const rowIndex = navigableRows.findIndex((item) => item.itemId === itemId);
      const colIndex = navOrder.findIndex((nav) =>
        navEquals(nav, currentNav),
      );
      if (rowIndex < 0 || colIndex < 0) return false;

      let nextRow = rowIndex;
      let nextCol = colIndex;

      switch (direction) {
        case "up":
          nextRow -= 1;
          break;
        case "down":
          nextRow += 1;
          break;
        case "left":
          nextCol -= 1;
          break;
        case "right":
          nextCol += 1;
          break;
      }

      if (nextRow < 0 || nextRow >= navigableRows.length) return false;
      if (nextCol < 0 || nextCol >= navOrder.length) return false;

      focusInput(navigableRows[nextRow].itemId, navOrder[nextCol]);
      return true;
    },
    [focusInput, navigableRows, navOrder],
  );

  const handleInputKeyDown = useCallback(
    (
      event: KeyboardEvent<HTMLInputElement>,
      itemId: string,
      nav: NavigableField,
    ) => {
      if (event.key === "Enter") {
        event.preventDefault();
        focusNextInput(itemId, nav);
        return;
      }

      const arrowMap = {
        ArrowUp: "up",
        ArrowDown: "down",
        ArrowLeft: "left",
        ArrowRight: "right",
      } as const;

      const direction = arrowMap[event.key as keyof typeof arrowMap];
      if (!direction) return;

      if (
        (direction === "left" || direction === "right") &&
        !shouldNavigateHorizontally(event.currentTarget, direction)
      ) {
        return;
      }

      if (focusAdjacentInput(itemId, nav, direction)) {
        event.preventDefault();
      }
    },
    [focusAdjacentInput, focusNextInput],
  );

  const isShiftEditable = (shiftNo: ShiftNo) =>
    !shifts?.[shiftNo]?.locked && (shifts?.[shiftNo]?.editable ?? false);

  const renderShiftCell = (
    item: FnbShiftCountFormItem,
    shiftNo: ShiftNo,
    field: ShiftCountField,
    isLastInShift: boolean,
  ) => {
    const nav: NavigableField = { type: "shift", shiftNo, field };
    const cellKey = inputRefKey(item.itemId, nav);
    const isSaving = savingCells[cellKey];
    const isLocked = shifts?.[shiftNo]?.locked;
    const shiftEditable = isShiftEditable(shiftNo);
    const openingMissing =
      field === "closingCount" &&
      getEffectiveOpeningCount(item, shiftNo, draftValues) === "";

    return (
      <td
        key={cellKey}
        className={cn(
          "border-b border-r p-0",
          isLastInShift && "border-r-primary/20",
          isLocked ? "bg-muted/30" : "bg-primary/[0.03]",
        )}
      >
        {shiftEditable && !openingMissing ? (
          <Input
            ref={(element) => {
              inputRefs.current[cellKey] = element;
            }}
            type="number"
            min={0}
            inputMode="numeric"
            enterKeyHint="next"
            value={getShiftDisplayValue(item, shiftNo, field)}
            onChange={(event) =>
              handleShiftChange(item, shiftNo, field, event.target.value)
            }
            onBlur={() => flushCell(cellKey, () => commitShiftSave(item.itemId, shiftNo, field))}
            aria-label={`${item.itemName} · ${SHIFT_LABELS[shiftNo]} · ${field === "openingCount" ? "Mở ca" : "Kết ca"}`}
            aria-invalid={failedCells[cellKey] || undefined}
            onKeyDown={(event) => handleInputKeyDown(event, item.itemId, nav)}
            className={cn(
              fullView ? "h-10" : "h-12 text-base",
              "rounded-none border-0 bg-transparent px-1 text-center shadow-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
              isSaving && "opacity-60",
              failedCells[cellKey] && "bg-destructive/10",
            )}
            placeholder="—"
          />
        ) : (
          <div
            className={cn(
              "flex h-10 items-center justify-center text-muted-foreground",
              openingMissing && shiftEditable && "text-xs",
            )}
            title={
              isLocked
                ? "Ca đã khóa"
                : openingMissing && shiftEditable
                  ? "Nhập mở ca trước khi nhập kết ca"
                  : undefined
            }
          >
            {openingMissing && shiftEditable
              ? "—"
              : getShiftDisplayValue(item, shiftNo, field) || "—"}
          </div>
        )}
      </td>
    );
  };

  const renderDayCell = (
    item: FnbShiftCountFormItem,
    field: DayField,
    className?: string,
  ) => {
    const nav: NavigableField = { type: "day", field };
    const cellKey = inputRefKey(item.itemId, nav);
    const isSaving = savingCells[cellKey];

    if (field === "note") {
      return (
        <td
          key={cellKey}
          className={cn("border-b border-r p-0", className)}
        >
          {dayItemsEditable ? (
            <Input
              ref={(element) => {
                inputRefs.current[cellKey] = element;
              }}
              value={getDayDisplayValue(item, field)}
              onChange={(event) =>
                handleDayChange(item, field, event.target.value)
              }
              onBlur={() => flushCell(cellKey, () => commitDaySave(item.itemId, field))}
              aria-label={`${item.itemName} · Ghi chú cả ngày`}
              aria-invalid={failedCells[cellKey] || undefined}
              onKeyDown={(event) =>
                handleInputKeyDown(event, item.itemId, nav)
              }
              className={cn(
                fullView ? "h-10" : "h-12 text-base",
                "rounded-none border-0 bg-transparent px-2 shadow-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                isSaving && "opacity-60",
                failedCells[cellKey] && "bg-destructive/10",
              )}
              placeholder="Ghi chú..."
            />
          ) : (
            <div className="flex h-10 items-center px-2 text-sm">
              {item.note || "—"}
            </div>
          )}
        </td>
      );
    }

    return (
      <td key={cellKey} className={cn("border-b border-r p-0 bg-amber-500/5", className)}>
        {dayItemsEditable ? (
          <Input
            ref={(element) => {
              inputRefs.current[cellKey] = element;
            }}
            type="number"
            min={0}
            inputMode="numeric"
            enterKeyHint="next"
            value={getDayDisplayValue(item, field)}
            onChange={(event) =>
              handleDayChange(item, field, event.target.value)
            }
            onBlur={() => flushCell(cellKey, () => commitDaySave(item.itemId, field))}
            aria-label={`${item.itemName} · Nhập thêm cả ngày`}
            aria-invalid={failedCells[cellKey] || undefined}
            onKeyDown={(event) => handleInputKeyDown(event, item.itemId, nav)}
            className={cn(
              fullView ? "h-10" : "h-12 text-base",
              "rounded-none border-0 bg-transparent px-1 text-center shadow-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
              isSaving && "opacity-60",
              failedCells[cellKey] && "bg-destructive/10",
            )}
            placeholder="—"
          />
        ) : (
          <div className="flex h-10 items-center justify-center">
            {item.totalStockIn === "" ? "—" : item.totalStockIn}
          </div>
        )}
      </td>
    );
  };

  const renderShiftLockControl = (shiftNo: ShiftNo) => {
    const shift = shifts?.[shiftNo];
    if (!shift) return null;

    const isLocked = shift.locked;
    const isClosed = shift.status === "closed";
    const isProcessing = lockingShiftNo === shiftNo;

    const statusText = isLocked
      ? `Đã khóa${shift.lockedAt ? ` lúc ${dayjs(shift.lockedAt).format("HH:mm DD/MM")}` : ""}`
      : isClosed
        ? "Đã kết ca"
        : "Đang mở ca";

    let tooltip = statusText;
    let icon = <Lock className="h-3.5 w-3.5" />;
    let clickable = false;
    let onClick: (() => void) | undefined;

    if (isLocked) {
      if (shift.canUnlock && onUnlockShift) {
        tooltip = `${statusText} · Bấm để mở khóa`;
        icon = <LockOpen className="h-3.5 w-3.5" />;
        clickable = true;
        onClick = () => {
          void onUnlockShift(shiftNo);
        };
      } else {
        tooltip = statusText;
        icon = <Lock className="h-3.5 w-3.5" />;
      }
    } else if (shift.canLock && onLockShift) {
      tooltip = `${statusText} · Bấm để khóa ca`;
      icon = <LockOpen className="h-3.5 w-3.5" />;
      clickable = true;
      onClick = () => {
        void onLockShift(shiftNo);
      };
    } else {
      tooltip = isClosed
        ? "Đã kết ca · Chưa đủ điều kiện khóa"
        : "Đang mở ca · Cần nhập kết ca trước khi khóa";
      icon = <Lock className="h-3.5 w-3.5 opacity-50" />;
    }

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            disabled={!clickable || isProcessing || Object.keys(pendingCells).some((key) => pendingCells[key] && key.includes(`-s${shiftNo}-`)) || Object.keys(inFlightRef.current).some((key) => key.includes(`-s${shiftNo}-`)) || Object.keys(retryRef.current).some((key) => key.includes(`-s${shiftNo}-`))}
            onClick={onClick}
            className={cn(
              "inline-flex h-8 w-8 items-center justify-center rounded transition-colors sm:h-6 sm:w-6",
              clickable
                ? "hover:bg-background/80 cursor-pointer"
                : "cursor-default",
            )}
            aria-label={tooltip}
          >
            {isProcessing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              icon
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    );
  };

  const isSaving = Object.values(savingCells).some(Boolean);
  const hasFailed = Object.values(failedCells).some(Boolean);
  const hasPending = Object.values(pendingCells).some(Boolean) || isSaving || hasFailed;
  useEffect(() => {
    onPendingChange?.(hasPending);
  }, [hasPending, onPendingChange]);
  useEffect(() => {
    if (!hasPending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasPending]);
  let rowNumber = 0;

  if (isLoading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center rounded-md border">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (groupedItems.length === 0) {
    return (
      <div className="flex min-h-[200px] items-center justify-center rounded-md border text-sm text-muted-foreground">
        Không có món phù hợp với bộ lọc.
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={150}>
    <div className="space-y-2 sm:space-y-4">
      <div className="flex min-h-5 flex-wrap items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
        {hasFailed ? <><span className="text-destructive">Có ô chưa lưu được.</span><button type="button" className="rounded border px-3 py-1 font-medium text-destructive" onClick={() => Object.values(retryRef.current).forEach((retry) => retry())}>Thử lưu lại</button></> : hasPending ? <span>Đang lưu...</span> : <span>Tự lưu sau khi nhập hoặc chuyển ô</span>}
        {view === "day" && <span>· Dùng chung cho cả 3 ca</span>}
      </div>
      <div className={cn("rounded-md border shadow-sm", fullView ? "max-h-[min(70vh,720px)] overflow-auto" : "min-w-0 overflow-hidden")}>
        <table className={cn("w-full border-collapse text-sm", fullView ? "min-w-[1280px]" : "table-fixed")}>
          <thead>
            <tr className="bg-muted">
              {fullView && <th
                rowSpan={2}
                className="sticky left-0 top-0 z-30 w-12 border-b border-r bg-muted px-2 py-2 text-center font-semibold shadow-[1px_1px_0_0_hsl(var(--border))]"
              >
                #
              </th>}
              <th
                rowSpan={visibleShifts.length ? 2 : 1}
                className={cn("border-b border-r bg-muted px-2 py-2 text-left font-semibold", fullView ? "sticky left-12 top-0 z-30 min-w-[200px] px-3 shadow-[1px_1px_0_0_hsl(var(--border))]" : view === "day" ? "w-[36%]" : "w-[44%]")}
              >
                Tên món
              </th>
              {visibleShifts.map((shiftNo) => {
                const isLocked = shifts?.[shiftNo]?.locked;
                return (
                  <th
                    key={`group-${shiftNo}`}
                    colSpan={2}
                    className={cn(
                      "border-b border-r border-r-primary/20 px-2 py-1.5 font-semibold",
                      fullView && "sticky top-0 z-20 shadow-[0_1px_0_0_hsl(var(--border))]",
                      isLocked
                        ? "bg-muted text-muted-foreground"
                        : "bg-primary/10 text-primary",
                    )}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>{SHIFT_LABELS[shiftNo]}{isLocked ? " · Đã khóa" : ""}</span>
                      {renderShiftLockControl(shiftNo)}
                    </div>
                  </th>
                );
              })}
              {showDayFields && <th
                rowSpan={visibleShifts.length ? 2 : 1}
                className={cn("border-b border-r bg-amber-500/10 px-1 py-2 text-center font-semibold", fullView ? "sticky top-0 z-20 min-w-[90px] shadow-[0_1px_0_0_hsl(var(--border))]" : "w-[25%]")}
              >
                Nhập thêm
              </th>}
              {fullView && isAdmin && (
                <>
                  <th
                    rowSpan={2}
                    className="sticky top-0 z-20 min-w-[80px] border-b border-r bg-muted px-2 py-2 text-center font-semibold shadow-[0_1px_0_0_hsl(var(--border))]"
                  >
                    Hệ thống bán
                  </th>
                  <th
                    rowSpan={2}
                    className="sticky top-0 z-20 min-w-[90px] border-b border-r bg-muted px-2 py-2 text-center font-semibold shadow-[0_1px_0_0_hsl(var(--border))]"
                  >
                    Chênh lệch
                  </th>
                </>
              )}
              {showDayFields && <th
                rowSpan={visibleShifts.length ? 2 : 1}
                className={cn("border-b bg-muted px-2 py-2 text-left font-semibold", fullView && "sticky top-0 z-20 min-w-[140px] shadow-[0_1px_0_0_hsl(var(--border))]")}
              >
                Ghi chú
              </th>}
            </tr>
            {visibleShifts.length > 0 && <tr className="bg-muted">
              {visibleShifts.map((shiftNo) => (
                <Fragment key={`sub-${shiftNo}`}>
                  <th className={cn("border-b border-r bg-primary/5 px-1 py-2 text-center text-xs font-medium text-primary", fullView && "sticky top-[41px] z-20 min-w-[72px] shadow-[0_1px_0_0_hsl(var(--border))]")}>
                    Mở ca
                  </th>
                  <th className={cn("border-b border-r border-r-primary/20 bg-primary/5 px-1 py-2 text-center text-xs font-medium text-primary", fullView && "sticky top-[41px] z-20 min-w-[72px] shadow-[0_1px_0_0_hsl(var(--border))]")}>
                    Kết ca
                  </th>
                </Fragment>
              ))}
            </tr>}
          </thead>
          <tbody>
            {groupedItems.map((group) => (
              <Fragment key={group.category}>
                <tr className="bg-accent/40">
                    <td
                      colSpan={columnCount}
                      className="sticky left-0 z-10 border-b px-3 py-2 text-left text-xs font-bold uppercase tracking-wide"
                  >
                    {group.label}
                  </td>
                </tr>
                {group.displayGroups.map((displayGroup) => (
                  <Fragment key={displayGroup.key}>
                    {displayGroup.parentLabel && (
                      <tr className="bg-muted/60">
                        <td colSpan={columnCount} className="border-b border-t px-2 py-1.5 text-sm font-semibold text-foreground">
                          <span className="sticky left-2">{displayGroup.parentLabel}</span>
                        </td>
                      </tr>
                    )}
                    {displayGroup.rows.map(({ item, label }) => {
                      rowNumber += 1;
                      const isShortage = isShortageVariance(item.variance);

                      return (
                        <tr key={item.itemId} className="group hover:bg-muted/30">
                          {fullView && <td className="sticky left-0 z-10 border-b border-r bg-background px-2 py-0 text-center text-muted-foreground group-hover:bg-muted/30">
                            {rowNumber}
                          </td>}
                          <td
                            title={item.itemName}
                            className={cn(
                              "border-b border-r bg-background px-2 py-2 font-medium group-hover:bg-muted/30 break-words",
                              fullView && "sticky left-12 z-10 px-3",
                              displayGroup.parentLabel && "pl-5 font-normal sm:pl-6",
                            )}
                          >
                            {displayGroup.parentLabel && <span aria-hidden="true" className="mr-1.5 inline-block size-1.5 rounded-full bg-muted-foreground/45 align-middle" />}
                            <span>{label}</span>
                            {view === "day" && isAdmin && <p className="mt-1 text-xs font-normal text-muted-foreground">Bán: {item.systemSold ?? "—"} · Lệch: <span className={cn(isShortage && "text-destructive")}>{item.variance === undefined ? "—" : formatVariance(item.variance)}</span></p>}
                          </td>
                          {visibleShifts.map((shiftNo) => (
                            <Fragment key={`${item.itemId}-${shiftNo}`}>
                              {renderShiftCell(item, shiftNo, "openingCount", false)}
                              {renderShiftCell(item, shiftNo, "closingCount", true)}
                            </Fragment>
                          ))}
                          {showDayFields && renderDayCell(item, "totalStockIn")}
                          {fullView && isAdmin && (
                            <>
                              <td className="border-b border-r px-2 py-2 text-center text-muted-foreground">
                                {item.systemSold ?? "—"}
                              </td>
                              <td
                                className={cn(
                                  "border-b border-r px-2 py-2 text-center font-semibold",
                                  isShortage && "bg-destructive/15 text-destructive",
                                )}
                              >
                                {item.variance === undefined
                                  ? "—"
                                  : formatVariance(item.variance)}
                              </td>
                            </>
                          )}
                          {showDayFields && renderDayCell(item, "note")}
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {dayItemsEditable && (
        <p className="text-xs text-muted-foreground">
          {fullView ? "Mẹo: Dùng phím mũi tên hoặc Enter để chuyển giữa các ô. Chênh lệch âm (đỏ) = hụt tồn." : view === "day" ? "Số lượng nhập thêm và ghi chú chỉ cần điền một lần cho cả ngày." : "Nhập số tồn trực tiếp. Nhập mở ca trước khi nhập kết ca. Dữ liệu tự lưu; không cần ghi lại ra ngoài."}
        </p>
      )}
    </div>
    </TooltipProvider>
  );
};

export default memo(ShiftCountGrid);
