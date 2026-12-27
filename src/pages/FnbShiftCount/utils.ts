import type {
  IFnbShiftCountTemplateItem,
  IMatrixItem,
  IShiftMeta,
  ShiftNo,
} from "@/apis/fnbShiftCount.apis";
import type { Dayjs } from "dayjs";
import dayjs from "@/lib/dayjs";
import type { FnbShiftCountFormItem, ShiftCountCellValue, ShiftCountView } from "./types";

export const SHIFT_NUMBERS: ShiftNo[] = [1, 2, 3];

/** Gợi ý ca hiện tại theo giờ Việt Nam; nhân viên vẫn có thể đổi ca. */
export const getCurrentShiftView = (at?: Dayjs): ShiftCountView => {
  const hour = (at ?? dayjs()).tz("Asia/Ho_Chi_Minh").hour();
  if (hour < 1 || hour >= 19) return "3";
  if (hour >= 14) return "2";
  return "1";
};

export const getVisibleShifts = (view: ShiftCountView): ShiftNo[] =>
  view === "all" ? SHIFT_NUMBERS : view === "day" ? [] : [Number(view) as ShiftNo];

/** Ca 3 kết thúc 01:00 — trước giờ này vẫn thuộc ngày kinh doanh hôm trước */
export const FNB_BUSINESS_DAY_END_HOUR = 1;

export const getFnbBusinessDate = (at?: Dayjs): string => {
  const now = (at ?? dayjs()).tz("Asia/Ho_Chi_Minh");
  if (now.hour() < FNB_BUSINESS_DAY_END_HOUR) {
    return now.subtract(1, "day").format("YYYY-MM-DD");
  }
  return now.format("YYYY-MM-DD");
};

export const isFnbBusinessDate = (date: string, at?: Dayjs): boolean =>
  date === getFnbBusinessDate(at);

/** Chỉ khóa sửa khi staff đã khóa ca thủ công, không theo editable từ BE khi qua 0h */
export const resolveShiftsForBusinessDay = (
  shifts: Record<ShiftNo, IShiftMeta> | undefined,
  date: string,
): Record<ShiftNo, IShiftMeta> | undefined => {
  if (!shifts) return undefined;
  if (!isFnbBusinessDate(date)) return shifts;

  return SHIFT_NUMBERS.reduce<Record<ShiftNo, IShiftMeta>>(
    (acc, shiftNo) => {
      const shift = shifts[shiftNo];
      acc[shiftNo] = {
        ...shift,
        editable: !shift?.locked,
      };
      return acc;
    },
    {} as Record<ShiftNo, IShiftMeta>,
  );
};

const toCountValue = (value?: number | null): number | "" =>
  value === undefined || value === null ? "" : value;

const mapShiftCells = (
  shifts?: IMatrixItem["shifts"],
): Record<ShiftNo, ShiftCountCellValue> => ({
  1: {
    openingCount: toCountValue(shifts?.[1]?.openingCount),
    closingCount: toCountValue(shifts?.[1]?.closingCount),
  },
  2: {
    openingCount: toCountValue(shifts?.[2]?.openingCount),
    closingCount: toCountValue(shifts?.[2]?.closingCount),
  },
  3: {
    openingCount: toCountValue(shifts?.[3]?.openingCount),
    closingCount: toCountValue(shifts?.[3]?.closingCount),
  },
});

export const toFormItemFromTemplate = (
  template: IFnbShiftCountTemplateItem,
  saved?: IMatrixItem,
): FnbShiftCountFormItem => ({
  itemId: template.itemId,
  itemName: template.name,
  category: template.category,
  currentInventory: template.currentInventory,
  shifts: mapShiftCells(saved?.shifts),
  totalStockIn: saved?.totalStockIn ?? "",
  systemSold: saved?.systemSold ?? 0,
  expectedClosing: saved?.expectedClosing,
  latestClosing: saved?.latestClosing,
  latestClosingShiftNo: saved?.latestClosingShiftNo,
  hasLatestClosing: saved?.hasLatestClosing,
  variance: saved?.variance,
  note: saved?.note ?? "",
});

export const toFormItemFromDay = (saved: IMatrixItem): FnbShiftCountFormItem => ({
  itemId: saved.itemId,
  itemName: saved.itemName,
  category: saved.category,
  shifts: mapShiftCells(saved.shifts),
  totalStockIn: saved.totalStockIn ?? "",
  systemSold: saved.systemSold ?? 0,
  expectedClosing: saved.expectedClosing,
  latestClosing: saved.latestClosing,
  latestClosingShiftNo: saved.latestClosingShiftNo,
  hasLatestClosing: saved.hasLatestClosing,
  variance: saved.variance,
  note: saved.note ?? "",
});

export const mergeTemplateWithDayData = (
  template: IFnbShiftCountTemplateItem[],
  dayItems?: IMatrixItem[],
): FnbShiftCountFormItem[] => {
  const dayMap = new Map((dayItems ?? []).map((item) => [item.itemId, item]));
  const templateIds = new Set(template.map((item) => item.itemId));

  const fromTemplate = template.map((item) =>
    toFormItemFromTemplate(item, dayMap.get(item.itemId)),
  );

  const orphanItems = (dayItems ?? [])
    .filter((item) => !templateIds.has(item.itemId))
    .map(toFormItemFromDay);

  return sortFormItems([...fromTemplate, ...orphanItems]);
};

const sortFormItems = (items: FnbShiftCountFormItem[]): FnbShiftCountFormItem[] =>
  [...items].sort((a, b) => {
    const categoryOrder =
      CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
    if (categoryOrder !== 0) return categoryOrder;
    return a.itemName.localeCompare(b.itemName, "vi");
  });

export const formItemsFromResponse = (
  template: IFnbShiftCountTemplateItem[],
  response: { items?: IMatrixItem[] },
): FnbShiftCountFormItem[] =>
  mergeTemplateWithDayData(template, response.items);

/** Chênh lệch âm = hụt tồn */
export const isShortageVariance = (variance: number | undefined): boolean =>
  variance !== undefined && variance < 0;

export const formatVariance = (variance: number): string => {
  if (variance > 0) return `+${variance}`;
  return String(variance);
};

export const parseCountInput = (value: string): number | "" => {
  const trimmed = value.trim();
  if (trimmed === "") return "";
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return "";
  return Math.floor(parsed);
};

export const CATEGORY_LABELS: Record<string, string> = {
  drink: "Đồ uống",
  snack: "Đồ ăn",
};

export const CATEGORY_ORDER = ["drink", "snack"] as const;

export const groupFormItemsByCategory = (
  items: FnbShiftCountFormItem[],
): Array<{
  category: (typeof CATEGORY_ORDER)[number];
  label: string;
  items: FnbShiftCountFormItem[];
}> => {
  const groups = new Map<(typeof CATEGORY_ORDER)[number], FnbShiftCountFormItem[]>();

  for (const item of items) {
    const list = groups.get(item.category) ?? [];
    list.push(item);
    groups.set(item.category, list);
  }

  return CATEGORY_ORDER.filter((category) => groups.has(category)).map(
    (category) => ({
      category,
      label: CATEGORY_LABELS[category],
      items: groups.get(category)!,
    }),
  );
};

export const SHIFT_LABELS: Record<ShiftNo, string> = {
  1: "Ca 1",
  2: "Ca 2",
  3: "Ca 3",
};


export interface ShiftCountDisplayGroup {
  key: string;
  parentLabel?: string;
  rows: Array<{ item: FnbShiftCountFormItem; label: string }>;
}

/**
 * The shift-count API currently sends a flattened "parent - child" display name.
 * Group only repeated, exact prefixes within one category, and keep original
 * names/IDs on every row for search, accessibility and persistence.
 */
export const groupShiftCountVariants = (
  items: FnbShiftCountFormItem[],
  search = "",
): ShiftCountDisplayGroup[] => {
  const parsed = items.map((item) => {
    const separator = item.itemName.indexOf(" - ");
    const parent = separator > 0 ? item.itemName.slice(0, separator).trim() : "";
    const child = separator > 0 ? item.itemName.slice(separator + 3).trim() : "";
    return { item, parent: parent && child ? parent : "", child };
  });
  const counts = new Map<string, number>();
  for (const { parent } of parsed) {
    if (parent) counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }

  const keyword = search.trim().toLocaleLowerCase("vi");
  const groups = new Map<string, ShiftCountDisplayGroup>();
  for (const { item, parent, child } of parsed) {
    if (keyword && !item.itemName.toLocaleLowerCase("vi").includes(keyword)) continue;
    const grouped = parent && (counts.get(parent) ?? 0) > 1;
    const key = grouped ? `parent:${parent}` : `item:${item.itemId}`;
    let label = item.itemName;
    if (grouped) {
      label = child;
      // Avoid repeating the group name in "Sting - Sting dâu", for example.
      const prefix = parent.toLocaleLowerCase("vi") + " ";
      if (child.toLocaleLowerCase("vi").startsWith(prefix)) {
        const suffix = child.slice(parent.length).trim();
        if (suffix) label = suffix.charAt(0).toLocaleUpperCase("vi") + suffix.slice(1);
      }
    }
    const existing = groups.get(key);
    if (existing) existing.rows.push({ item, label });
    else groups.set(key, { key, parentLabel: grouped ? parent : undefined, rows: [{ item, label }] });
  }
  return [...groups.values()];
};
