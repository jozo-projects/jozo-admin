import { Page, PageHeader } from "@/components/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsAdmin } from "@/hooks/usePermission";
import dayjs from "@/lib/dayjs";
import { ClipboardList } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import ShiftCountFilters from "./components/ShiftCountFilters";
import ShiftCountGrid from "./components/ShiftCountGrid";
import ShiftCountHistoryTable from "./components/ShiftCountHistoryTable";
import ShiftCountSummary from "./components/ShiftCountSummary";
import {
  useFnbShiftCount,
  useFnbShiftCountItemsTemplate,
} from "./hooks/useFnbShiftCount";
import { useFnbShiftCountHistory } from "./hooks/useFnbShiftCountHistory";
import {
  useFnbShiftCountLockShift,
  useFnbShiftCountSaveDayItems,
  useFnbShiftCountSaveShift,
  useFnbShiftCountUnlockShift,
} from "./hooks/useFnbShiftCountMutations";
import { useFnbShiftCountQueryConfig } from "./hooks/useFnbShiftCountQueryConfig";
import type { ShiftCountField } from "./types";
import type { ShiftNo } from "@/apis/fnbShiftCount.apis";
import {
  formItemsFromResponse,
  isFnbBusinessDate,
  resolveShiftsForBusinessDay,
  SHIFT_LABELS,
} from "./utils";

const FnbShiftCountPage = () => {
  const isAdmin = useIsAdmin();
  const { queryConfig, setQueryConfig } = useFnbShiftCountQueryConfig();
  const isEntryTab = queryConfig.tab === "entry";
  const [hasPendingCount, setHasPendingCount] = useState(false);
  const [lockingShiftNo, setLockingShiftNo] = useState<ShiftNo | null>(null);

  const dateParams = useMemo(
    () => ({ date: queryConfig.date }),
    [queryConfig.date],
  );

  const { data: shiftCount, isLoading: isLoadingShiftCount } = useFnbShiftCount(
    dateParams,
    isEntryTab,
  );

  const { data: templateItems = [], isLoading: isLoadingTemplate } =
    useFnbShiftCountItemsTemplate(isEntryTab);

  const historyParams = useMemo(
    () => ({
      ...(queryConfig.historyFrom ? { from: queryConfig.historyFrom } : {}),
      ...(queryConfig.historyTo ? { to: queryConfig.historyTo } : {}),
      page: queryConfig.historyPage,
      limit: queryConfig.historyLimit,
    }),
    [
      queryConfig.historyFrom,
      queryConfig.historyTo,
      queryConfig.historyPage,
      queryConfig.historyLimit,
    ],
  );

  const { data: historyData, isLoading: isLoadingHistory } =
    useFnbShiftCountHistory(
      historyParams,
      isAdmin && queryConfig.tab === "history",
    );

  const { mutateAsync: saveShift } = useFnbShiftCountSaveShift();
  const { mutateAsync: saveDayItems } = useFnbShiftCountSaveDayItems();
  const { mutateAsync: lockShift } = useFnbShiftCountLockShift();
  const { mutateAsync: unlockShift } = useFnbShiftCountUnlockShift();

  const formItems = useMemo(() => {
    if (!templateItems.length && !shiftCount?.items?.length) return [];
    return formItemsFromResponse(
      templateItems,
      shiftCount ?? { items: [] },
    );
  }, [templateItems, shiftCount]);

  const isLoading = isLoadingShiftCount || isLoadingTemplate;

  const resolvedShifts = useMemo(
    () => resolveShiftsForBusinessDay(shiftCount?.shifts, queryConfig.date),
    [shiftCount?.shifts, queryConfig.date],
  );

  const dayItemsEditable = useMemo(() => {
    if (isFnbBusinessDate(queryConfig.date)) return true;
    return shiftCount?.editable ?? false;
  }, [queryConfig.date, shiftCount?.editable]);

  const handleShiftCellSave = useCallback(
    async (
      itemId: string,
      shiftNo: ShiftNo,
      field: ShiftCountField,
      value: number,
    ) => {
      if (!resolvedShifts?.[shiftNo]?.editable) return;

      await saveShift({
        shiftNo,
        date: queryConfig.date,
        body: {
          items: [{ itemId, [field]: value }],
        },
      });
    },
    [queryConfig.date, resolvedShifts, saveShift],
  );

  const handleDayFieldSave = useCallback(
    async (
      itemId: string,
      field: "totalStockIn" | "note",
      value: number | string,
    ) => {
      if (!dayItemsEditable) return;

      await saveDayItems({
        date: queryConfig.date,
        body: {
          items: [
            {
              itemId,
              ...(field === "totalStockIn"
                ? { totalStockIn: value as number }
                : { note: value as string }),
            },
          ],
        },
      });
    },
    [dayItemsEditable, queryConfig.date, saveDayItems],
  );

  const handleLockShift = useCallback(
    async (shiftNo: ShiftNo) => {
      setLockingShiftNo(shiftNo);
      try {
        await lockShift({ shiftNo, date: queryConfig.date });
      } finally {
        setLockingShiftNo(null);
      }
    },
    [lockShift, queryConfig.date],
  );

  const handleUnlockShift = useCallback(
    async (shiftNo: ShiftNo) => {
      setLockingShiftNo(shiftNo);
      try {
        await unlockShift({ shiftNo, date: queryConfig.date });
      } finally {
        setLockingShiftNo(null);
      }
    },
    [queryConfig.date, unlockShift],
  );

  const handleViewHistoryRecord = useCallback(
    (record: NonNullable<typeof shiftCount>) => {
      setQueryConfig({
        tab: "entry",
        shiftView: "all",
        date: dayjs(record.businessDate).format("YYYY-MM-DD"),
      });
    },
    [setQueryConfig],
  );

  return (
    <Page className="gap-2 md:gap-3">
      <PageHeader
        title="Kiểm kê số lượng tồn"
        showSeparator={false}
        icon={ClipboardList}
      />

      <Tabs
        value={queryConfig.tab}
        onValueChange={(value) => { if (!hasPendingCount) setQueryConfig({ tab: value }); }}
      >
        {isAdmin && (
          <TabsList className="h-9">
            <TabsTrigger value="entry">Kiểm kê</TabsTrigger>
            <TabsTrigger value="history" disabled={hasPendingCount}>Lịch sử</TabsTrigger>
          </TabsList>
        )}

        <TabsContent value="entry" className="mt-1.5 space-y-2 sm:space-y-3">
          {/* The app's sticky top bar is h-14; keep filters directly below it. */}
          <Card className="sticky top-14 z-20 bg-card shadow-sm">
            <CardContent className="p-2">
              <ShiftCountFilters
                date={queryConfig.date}
                search={queryConfig.search}
                shiftView={queryConfig.shiftView}
                dateChangeDisabled={hasPendingCount}
                onShiftViewChange={(shiftView) => setQueryConfig({ shiftView })}
                onDateChange={(date) => setQueryConfig({ date })}
                onSearchChange={(search) => setQueryConfig({ search })}
              />
            </CardContent>
          </Card>

          <ShiftCountSummary summary={shiftCount?.summary} isAdmin={isAdmin} />

          <Card className="relative z-0">
            <CardTitle className="sr-only">
              {queryConfig.shiftView === "all" ? "Bảng kiểm kê cả ngày" : queryConfig.shiftView === "day" ? "Thông tin cả ngày" : `Kiểm kê · ${SHIFT_LABELS[Number(queryConfig.shiftView) as ShiftNo]}`}
            </CardTitle>
            <CardContent className="min-w-0 p-2">
              <ShiftCountGrid
                key={queryConfig.date}
                view={queryConfig.shiftView}
                onPendingChange={setHasPendingCount}
                items={formItems}
                shifts={resolvedShifts}
                dayItemsEditable={dayItemsEditable}
                isAdmin={isAdmin}
                search={queryConfig.search}
                isLoading={isLoading}
                lockingShiftNo={lockingShiftNo}
                onShiftCellSave={handleShiftCellSave}
                onDayFieldSave={handleDayFieldSave}
                onLockShift={handleLockShift}
                onUnlockShift={handleUnlockShift}
              />
            </CardContent>
          </Card>
        </TabsContent>

        {isAdmin && (
          <TabsContent value="history" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Lịch sử kiểm kê</CardTitle>
              </CardHeader>
              <CardContent>
                <ShiftCountHistoryTable
                  records={historyData?.items ?? []}
                  total={historyData?.total ?? 0}
                  page={historyData?.page ?? queryConfig.historyPage}
                  limit={historyData?.limit ?? queryConfig.historyLimit}
                  isLoading={isLoadingHistory}
                  historyFrom={queryConfig.historyFrom}
                  historyTo={queryConfig.historyTo}
                  onHistoryFromChange={(historyFrom) =>
                    setQueryConfig({ historyFrom, historyPage: 1 })
                  }
                  onHistoryToChange={(historyTo) =>
                    setQueryConfig({ historyTo, historyPage: 1 })
                  }
                  onPageChange={(historyPage) =>
                    setQueryConfig({ historyPage })
                  }
                  onViewRecord={handleViewHistoryRecord}
                />
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </Page>
  );
};

export default FnbShiftCountPage;
